import { afterEach, describe, expect, test } from "bun:test";
import { createConnection, createServer } from "node:net";
import {
  CreateSessionResponseSchema,
  IceConfigurationResponseSchema,
  RelayServerMessageSchema,
  encodeBase64Url,
  type RelayServerMessage
} from "@ghostdagger/ghostid-signaling-protocol";

import { loadSignalingConfig } from "../src/config.js";
import { startSignalingServer, type RunningSignalingServer } from "../src/server.js";

const runningServers: RunningSignalingServer[] = [];

afterEach(async () => {
  await Promise.all(runningServers.splice(0).map(async (running) => running.stop()));
});

async function unusedPort(): Promise<number> {
  const reservation = createServer();
  await new Promise<void>((resolve, reject) => {
    reservation.once("error", reject);
    reservation.listen(0, "127.0.0.1", () => resolve());
  });
  const address = reservation.address();
  if (address === null || typeof address === "string")
    throw new Error("Could not reserve a test port.");
  await new Promise<void>((resolve, reject) =>
    reservation.close((error) => (error === undefined ? resolve() : reject(error)))
  );
  return address.port;
}

async function startTestServer(
  environment: Readonly<Record<string, string>> = {}
): Promise<RunningSignalingServer> {
  const port = await unusedPort();
  const base = loadSignalingConfig({
    PORT: String(port),
    HOST: "127.0.0.1",
    GHOSTID_ALLOWED_ORIGINS: "*",
    GHOSTID_ALLOW_MISSING_ORIGIN: "true",
    GHOSTID_STUN_URLS: "stun:localhost:3478",
    ...environment
  });
  const running = startSignalingServer({ config: base });
  runningServers.push(running);
  return running;
}

function rawHttpRequest(port: number, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let response = "";
    const socket = createConnection({ host: "127.0.0.1", port }, () => socket.end(request));
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      response += chunk;
    });
    socket.once("end", () => resolve(response));
    socket.once("error", reject);
  });
}

interface WebSocketInbox {
  readonly socket: WebSocket;
  next(): Promise<RelayServerMessage>;
}

async function openInbox(url: string): Promise<WebSocketInbox> {
  const socket = new WebSocket(url);
  const queued: RelayServerMessage[] = [];
  const waiters: ((message: RelayServerMessage) => void)[] = [];
  socket.addEventListener("message", (event) => {
    const parsed = RelayServerMessageSchema.parse(JSON.parse(String(event.data)) as unknown);
    const waiter = waiters.shift();
    if (waiter === undefined) queued.push(parsed);
    else waiter(parsed);
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error("WebSocket failed to open.")), {
      once: true
    });
  });
  return {
    socket,
    next() {
      const queuedMessage = queued.shift();
      if (queuedMessage !== undefined) return Promise.resolve(queuedMessage);
      return new Promise<RelayServerMessage>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("Timed out waiting for relay message.")),
          2000
        );
        waiters.push((message) => {
          clearTimeout(timeout);
          resolve(message);
        });
      });
    }
  };
}

describe("signaling HTTP and WebSocket service", () => {
  test("rejects chunked HTTP bodies before buffering beyond the configured limit", async () => {
    const running = await startTestServer({ GHOSTID_MAX_MESSAGE_BYTES: "1024" });
    const body = JSON.stringify({ value: "x".repeat(2048) });
    const midpoint = Math.floor(body.length / 2);
    const chunks = [body.slice(0, midpoint), body.slice(midpoint)]
      .map((chunk) => `${Buffer.byteLength(chunk).toString(16)}\r\n${chunk}\r\n`)
      .join("");
    const response = await rawHttpRequest(
      running.server.port!,
      [
        "POST /v1/sessions HTTP/1.1",
        `Host: 127.0.0.1:${running.server.port}`,
        "Content-Type: application/json",
        "Transfer-Encoding: chunked",
        "Connection: close",
        "",
        `${chunks}0\r\n\r\n`
      ].join("\r\n")
    );

    expect(response).toMatch(/^HTTP\/1\.1 413 /u);
    expect((await fetch(`http://127.0.0.1:${running.server.port}/healthz`)).status).toBe(200);
  });

  test("rejects oversized WebSocket frames in the parser", async () => {
    const running = await startTestServer({ GHOSTID_MAX_MESSAGE_BYTES: "1024" });
    const socket = new WebSocket(`ws://127.0.0.1:${running.server.port}/v1/ws`);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("WebSocket failed to open.")), {
        once: true
      });
    });
    const closed = new Promise<CloseEvent>((resolve) => {
      socket.addEventListener("close", resolve, { once: true });
    });
    socket.send("x".repeat(1025));

    // Bun 1.4 closes at the parser boundary without delivering a close frame
    // (1006 at the client); other compliant runtimes may expose 1009.
    expect([1006, 1009]).toContain((await closed).code);
  });

  test("rate-limits the validated originating address behind an explicitly trusted proxy", async () => {
    const running = await startTestServer({
      GHOSTID_TRUST_PROXY_HEADERS: "true",
      GHOSTID_TRUSTED_PROXY_ADDRESSES: "127.0.0.1",
      GHOSTID_CREATE_LIMIT_PER_MINUTE: "1"
    });
    const endpoint = `http://127.0.0.1:${running.server.port}/v1/sessions`;
    const create = (address: string) =>
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": address },
        body: JSON.stringify({ v: 1, type: "session.create", appId: "com.example.ghostid" })
      });

    expect((await create("192.0.2.10")).status).toBe(201);
    expect((await create("192.0.2.10")).status).toBe(429);
    expect((await create("192.0.2.11")).status).toBe(201);
    // Invalid values never become attacker-controlled limiter keys.
    expect((await create("not-an-ip-address")).status).toBe(201);
    expect((await create("also-not-an-ip-address")).status).toBe(429);
  });

  test("creates capability-scoped sessions and returns authenticated ICE config", async () => {
    const running = await startTestServer();
    const baseUrl = `http://127.0.0.1:${running.server.port}`;
    const health = await fetch(`${baseUrl}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok" });

    const createdResponse = await fetch(`${baseUrl}/v1/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ v: 1, type: "session.create", appId: "com.example.ghostid" })
    });
    expect(createdResponse.status).toBe(201);
    expect(createdResponse.headers.get("cache-control")).toBe("no-store");
    const session = CreateSessionResponseSchema.parse(await createdResponse.json());

    const iceResponse = await fetch(`${baseUrl}/v1/sessions/${session.sessionId}/ice`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        v: 1,
        type: "session.ice.request",
        role: "joiner",
        capability: session.joinCapability
      })
    });
    expect(iceResponse.status).toBe(200);
    const ice = IceConfigurationResponseSchema.parse(await iceResponse.json());
    expect(ice.iceServers).toEqual([{ urls: ["stun:localhost:3478"] }]);

    const denied = await fetch(`${baseUrl}/v1/sessions/${session.sessionId}/ice`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        v: 1,
        type: "session.ice.request",
        role: "joiner",
        capability: session.adminCapability
      })
    });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ type: "relay.error", code: "CAPABILITY_INVALID" });
  });

  test("binds one peer per role and forwards only schema-approved introduction messages", async () => {
    const running = await startTestServer();
    const baseUrl = `http://127.0.0.1:${running.server.port}`;
    const createdResponse = await fetch(`${baseUrl}/v1/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ v: 1, type: "session.create", appId: "com.example.ghostid" })
    });
    const session = CreateSessionResponseSchema.parse(await createdResponse.json());
    const websocketUrl = `ws://127.0.0.1:${running.server.port}/v1/ws`;
    const admin = await openInbox(websocketUrl);
    const joiner = await openInbox(websocketUrl);

    admin.socket.send(
      JSON.stringify({
        v: 1,
        type: "relay.bind",
        sessionId: session.sessionId,
        role: "admin",
        capability: session.adminCapability
      })
    );
    expect(await admin.next()).toMatchObject({ type: "relay.bound", role: "admin" });

    joiner.socket.send(
      JSON.stringify({
        v: 1,
        type: "relay.bind",
        sessionId: session.sessionId,
        role: "joiner",
        capability: session.joinCapability
      })
    );
    expect(await joiner.next()).toMatchObject({ type: "relay.bound", role: "joiner" });
    expect(await admin.next()).toMatchObject({ type: "relay.peer", state: "connected" });
    expect(await joiner.next()).toMatchObject({ type: "relay.peer", state: "connected" });

    const joinMessage = {
      v: 1,
      type: "pair.join",
      joinerPublicKey: encodeBase64Url(new Uint8Array(32).fill(4)),
      deviceName: "Test laptop"
    } as const;
    joiner.socket.send(JSON.stringify(joinMessage));
    expect(await admin.next()).toEqual({
      v: 1,
      type: "relay.forward",
      from: "joiner",
      message: joinMessage
    });

    // Identity bodies and encrypted transfer envelopes must use the DataChannel, never this relay.
    joiner.socket.send(
      JSON.stringify({
        v: 1,
        type: "ghostid.identity.transfer",
        ciphertext: "must-not-be-forwarded"
      })
    );
    expect(await joiner.next()).toMatchObject({ type: "relay.error", code: "INVALID_MESSAGE" });
    admin.socket.close();
    joiner.socket.close();
  });
});
