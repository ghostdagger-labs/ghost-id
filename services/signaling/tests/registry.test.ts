import { describe, expect, test } from "bun:test";
import {
  AppIdSchema,
  type RelayServerMessage,
  encodeBase64Url
} from "@ghostdagger/ghostid-signaling-protocol";
import type { PairConfirmedMessage, RelayRole } from "@ghostdagger/ghostid-signaling-protocol";

import {
  RelayProtocolError,
  RelayRegistry,
  type RelayConnection,
  type RelayLogEvent
} from "../src/registry.js";

class FakeConnection implements RelayConnection {
  public readonly messages: RelayServerMessage[] = [];
  public readonly closes: { code: number; reason: string }[] = [];
  public throwOnSend = false;

  public constructor(public readonly id: string) {}

  public send(message: RelayServerMessage): void {
    if (this.throwOnSend) throw new Error("socket closed");
    this.messages.push(message);
  }

  public close(code: number, reason: string): void {
    this.closes.push({ code, reason });
  }
}

async function digestCapability(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

function controllableDigester() {
  let blocked = false;
  let release: (() => void) | undefined;
  const barrier = () =>
    new Promise<void>((resolve) => {
      release = resolve;
    });
  let pendingBarrier: Promise<void> | undefined;
  return {
    digest: async (value: string) => {
      if (blocked) await pendingBarrier;
      return digestCapability(value);
    },
    block: () => {
      blocked = true;
      pendingBarrier = barrier();
    },
    release: () => release?.()
  };
}

const appId = AppIdSchema.parse("com.example.ghostid");
const publicKey = encodeBase64Url(new Uint8Array(32).fill(7));

function confirmation(role: RelayRole, sessionId: string): PairConfirmedMessage {
  return {
    v: 1,
    type: "pair.confirmed",
    role,
    sessionId,
    transcriptDigest: publicKey,
    authenticator: publicKey
  };
}

async function connectedRegistry(now = 1_000_000) {
  const events: RelayLogEvent[] = [];
  const registry = new RelayRegistry(10, (event) => events.push(event));
  const session = await registry.createSession(appId, 300_000, now);
  const admin = new FakeConnection("admin-connection");
  const joiner = new FakeConnection("joiner-connection");
  await registry.bind(admin, session.sessionId, "admin", session.adminCapability, now);
  await registry.bind(joiner, session.sessionId, "joiner", session.joinCapability, now);
  return { registry, session, admin, joiner, events, now };
}

describe("RelayRegistry", () => {
  test("reserves capacity before asynchronous capability hashing", async () => {
    const registry = new RelayRegistry(1);
    const attempts = await Promise.allSettled(
      Array.from({ length: 32 }, () => registry.createSession(appId, 300_000, 1000))
    );

    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(31);
    for (const attempt of attempts) {
      if (attempt.status === "rejected") {
        expect(attempt.reason).toMatchObject({ code: "RATE_LIMITED" });
      }
    }
    expect(registry.size).toBe(1);
  });

  test("uses independent role capabilities and permits one socket per role", async () => {
    const registry = new RelayRegistry(10);
    const session = await registry.createSession(appId, 300_000, 1000);
    const attacker = new FakeConnection("attacker");

    await expect(
      registry.bind(attacker, session.sessionId, "joiner", session.adminCapability, 1000)
    ).rejects.toMatchObject({ code: "CAPABILITY_INVALID" });

    const first = new FakeConnection("first");
    const second = new FakeConnection("second");
    await registry.bind(first, session.sessionId, "admin", session.adminCapability, 1000);
    await expect(
      registry.bind(second, session.sessionId, "admin", session.adminCapability, 1000)
    ).rejects.toMatchObject({ code: "ROLE_OCCUPIED" });
  });

  test("does not bind a connection that closes while capability hashing is pending", async () => {
    const digester = controllableDigester();
    const registry = new RelayRegistry(10, undefined, 15_000, digester.digest);
    const session = await registry.createSession(appId, 300_000, 1000);
    const closed = new FakeConnection("closed-during-bind");
    digester.block();

    const bind = registry.bind(closed, session.sessionId, "admin", session.adminCapability, 1000);
    registry.disconnect(closed, 1000);
    digester.release();

    await expect(bind).rejects.toMatchObject({ code: "NOT_BOUND" });
    expect(closed.messages).toEqual([]);

    const replacement = new FakeConnection("replacement-after-closed-bind");
    await registry.bind(replacement, session.sessionId, "admin", session.adminCapability, 1000);
    expect(replacement.messages).toContainEqual(
      expect.objectContaining({ type: "relay.bound", role: "admin" })
    );
  });

  test("does not mutate a session removed while capability hashing is pending", async () => {
    const digester = controllableDigester();
    const registry = new RelayRegistry(10, undefined, 15_000, digester.digest);
    const session = await registry.createSession(appId, 300_000, 1000);
    const connection = new FakeConnection("bind-after-expiry");
    digester.block();

    const bind = registry.bind(
      connection,
      session.sessionId,
      "joiner",
      session.joinCapability,
      1000
    );
    registry.expireSessions(session.expiresAt);
    digester.release();

    await expect(bind).rejects.toMatchObject({ code: "SESSION_NOT_FOUND" });
    expect(registry.size).toBe(0);
    expect(connection.messages).toEqual([]);
  });

  test("enforces direction without retaining routed payloads", async () => {
    const { registry, admin, joiner, now } = await connectedRegistry();
    admin.messages.length = 0;
    joiner.messages.length = 0;

    registry.route(
      joiner,
      {
        v: 1,
        type: "pair.join",
        joinerPublicKey: publicKey,
        deviceName: "Laptop"
      },
      now
    );
    expect(admin.messages).toEqual([
      {
        v: 1,
        type: "relay.forward",
        from: "joiner",
        message: {
          v: 1,
          type: "pair.join",
          joinerPublicKey: publicKey,
          deviceName: "Laptop"
        }
      }
    ]);

    expect(() =>
      registry.route(
        admin,
        { v: 1, type: "pair.join", joinerPublicKey: publicKey, deviceName: "Spoof" },
        now
      )
    ).toThrow(expect.objectContaining({ code: "ROLE_FORBIDDEN" }));
  });

  test("requires both explicit SAS confirmations and rejects transfer-id replay", async () => {
    const { registry, session, admin, joiner, now } = await connectedRegistry();
    const approval = { v: 1, type: "transfer.approved", transferId: "transfer_12345678" } as const;

    expect(() => registry.route(admin, approval, now)).toThrow(
      expect.objectContaining({ code: "SAS_CONFIRMATION_REQUIRED" })
    );
    registry.route(admin, confirmation("admin", session.sessionId), now);
    expect(() => registry.route(admin, approval, now)).toThrow(
      expect.objectContaining({ code: "SAS_CONFIRMATION_REQUIRED" })
    );
    registry.route(joiner, confirmation("joiner", session.sessionId), now);
    registry.route(admin, approval, now);
    expect(() => registry.route(admin, approval, now)).toThrow(
      expect.objectContaining({ code: "TRANSFER_REPLAY" })
    );
    registry.route(admin, { v: 1, type: "pair.complete", transferId: approval.transferId }, now);
    expect(registry.size).toBe(0);
    expect(admin.messages).toContainEqual({
      v: 1,
      type: "relay.session.completed",
      transferId: approval.transferId
    });
    expect(joiner.messages).toContainEqual({
      v: 1,
      type: "relay.session.completed",
      transferId: approval.transferId
    });
  });

  test("only the bound admin can consume its approved transfer", async () => {
    const { registry, admin, joiner, now } = await connectedRegistry();
    const unapproved = { v: 1, type: "pair.complete", transferId: "transfer_unapproved1" } as const;
    expect(() => registry.route(joiner, unapproved, now)).toThrow(
      expect.objectContaining({ code: "ROLE_FORBIDDEN" })
    );
    expect(() => registry.route(admin, unapproved, now)).toThrow(
      expect.objectContaining({ code: "PROTOCOL_VIOLATION" })
    );
    expect(registry.size).toBe(1);
  });

  test("consumes an approved session after the joiner has already disconnected", async () => {
    const { registry, session, admin, joiner, events, now } = await connectedRegistry();
    const transferId = "transfer_disconnect1";
    registry.route(admin, confirmation("admin", session.sessionId), now);
    registry.route(joiner, confirmation("joiner", session.sessionId), now);
    registry.route(admin, { v: 1, type: "transfer.approved", transferId }, now);
    registry.disconnect(joiner, now);
    registry.route(admin, { v: 1, type: "pair.complete", transferId }, now);
    expect(registry.size).toBe(0);
    expect(admin.closes.at(-1)?.code).toBe(1000);
    expect(events).toContainEqual({ event: "session.completed" });
  });

  test("still consumes completion when the disconnected joiner socket throws on final send", async () => {
    const { registry, session, admin, joiner, events, now } = await connectedRegistry();
    const transferId = "transfer_stale_socket1";
    registry.route(admin, confirmation("admin", session.sessionId), now);
    registry.route(joiner, confirmation("joiner", session.sessionId), now);
    registry.route(admin, { v: 1, type: "transfer.approved", transferId }, now);
    joiner.throwOnSend = true;

    expect(() =>
      registry.route(admin, { v: 1, type: "pair.complete", transferId }, now)
    ).not.toThrow();
    expect(registry.size).toBe(0);
    expect(admin.messages).toContainEqual({
      v: 1,
      type: "relay.session.completed",
      transferId
    });
    expect(events).toContainEqual({ event: "session.completed" });
  });

  test("rejects a confirmation whose claimed role differs from its bound socket", async () => {
    const { registry, session, admin, joiner, now } = await connectedRegistry();
    expect(() => registry.route(admin, confirmation("joiner", session.sessionId), now)).toThrow(
      expect.objectContaining({ code: "ROLE_FORBIDDEN" })
    );
    expect(joiner.messages).not.toContainEqual(
      expect.objectContaining({ type: "relay.forward", message: { type: "pair.confirmed" } })
    );
  });

  test("clears confirmations on disconnect and supports capability-authenticated reconnect", async () => {
    const { registry, session, admin, joiner, now } = await connectedRegistry();
    registry.route(admin, confirmation("admin", session.sessionId), now);
    registry.route(joiner, confirmation("joiner", session.sessionId), now);
    registry.disconnect(joiner);

    const replacement = new FakeConnection("joiner-replacement");
    await registry.bind(replacement, session.sessionId, "joiner", session.joinCapability, now);
    expect(() =>
      registry.route(
        admin,
        { v: 1, type: "transfer.approved", transferId: "transfer_reconnect1" },
        now
      )
    ).toThrow(expect.objectContaining({ code: "SAS_CONFIRMATION_REQUIRED" }));
  });

  test("removes an interrupted session when its reconnect grace period ends", async () => {
    const now = 1_000_000;
    const registry = new RelayRegistry(10, undefined, 5000);
    const session = await registry.createSession(appId, 300_000, now);
    const admin = new FakeConnection("admin-timeout");
    const joiner = new FakeConnection("joiner-timeout");
    await registry.bind(admin, session.sessionId, "admin", session.adminCapability, now);
    await registry.bind(joiner, session.sessionId, "joiner", session.joinCapability, now);
    registry.disconnect(joiner, now);
    registry.expireSessions(now + 4999);
    expect(registry.size).toBe(1);
    registry.expireSessions(now + 5000);
    expect(registry.size).toBe(0);
    expect(admin.closes.at(-1)?.code).toBe(4004);
  });

  test("expires sessions, closes both roles, and emits only metadata-safe logs", async () => {
    const { registry, session, admin, joiner, events, now } = await connectedRegistry();
    registry.expireSessions(session.expiresAt);
    expect(registry.size).toBe(0);
    expect(admin.closes.at(-1)?.code).toBe(4001);
    expect(joiner.closes.at(-1)?.code).toBe(4001);

    const serializedEvents = JSON.stringify(events);
    expect(serializedEvents).not.toContain(session.adminCapability);
    expect(serializedEvents).not.toContain(session.joinCapability);
    expect(serializedEvents).not.toContain(session.sessionId);
    expect(events).toContainEqual({ event: "session.expired" });
    expect(() => registry.route(admin, { v: 1, type: "pair.abort", code: "TIMEOUT" }, now)).toThrow(
      RelayProtocolError
    );
  });
});
