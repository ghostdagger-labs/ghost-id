import {
  CreateSessionRequestSchema,
  IceConfigurationRequestSchema,
  RelayBindMessageSchema,
  RelayClientMessageSchema,
  SessionIdSchema,
  type RelayErrorCode,
  type RelayServerMessage
} from "@ghostdagger/ghostid-signaling-protocol";
import type { Server, ServerWebSocket } from "bun";
import { isIP } from "node:net";

import { loadSignalingConfig, type SignalingConfig } from "./config.js";
import { FixedWindowRateLimiter } from "./rate-limit.js";
import {
  RelayProtocolError,
  RelayRegistry,
  relayErrorMessage,
  type RelayConnection,
  type RelayLogEvent
} from "./registry.js";
import { createIceConfiguration } from "./turn.js";

interface SocketData {
  readonly connectionId: string;
  readonly limiter: FixedWindowRateLimiter;
  bound: boolean;
  bindTimer?: ReturnType<typeof setTimeout>;
}

export interface SignalingServerOptions {
  readonly config?: SignalingConfig;
  readonly onEvent?: (event: RelayLogEvent) => void;
}

export interface RunningSignalingServer {
  readonly server: Server<SocketData>;
  readonly registry: RelayRegistry;
  readonly config: SignalingConfig;
  stop(): Promise<void>;
}

function randomConnectionId(): string {
  return crypto.randomUUID();
}

function corsHeaders(origin: string | null): HeadersInit {
  return {
    ...(origin === null ? {} : { "Access-Control-Allow-Origin": origin, Vary: "Origin" }),
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Cache-Control": "no-store",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff"
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  origin: string | null,
  headers?: HeadersInit
): Response {
  const responseHeaders = new Headers(corsHeaders(origin));
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  if (headers !== undefined) {
    for (const [name, value] of new Headers(headers)) responseHeaders.set(name, value);
  }
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

function originIsAllowed(config: SignalingConfig, origin: string | null): boolean {
  if (origin === null) return config.allowMissingOrigin;
  return config.allowedOrigins === "*" || config.allowedOrigins.has(origin);
}

/**
 * Proxy headers are ignored unless the operator opts in and prevents direct
 * traffic from reaching this process. This avoids turning a spoofable header
 * into a rate-limit bypass in the safe default deployment.
 */
function clientAddress(
  request: Request,
  directAddress: string,
  trustProxyHeaders: boolean,
  trustedProxyAddresses: ReadonlySet<string>
): string {
  if (!trustProxyHeaders || !trustedProxyAddresses.has(directAddress)) return directAddress;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim();
  return forwarded !== undefined && isIP(forwarded) !== 0 ? forwarded : directAddress;
}

function errorResponse(
  code: RelayErrorCode,
  status: number,
  origin: string | null,
  retryAfterMs?: number
): Response {
  return jsonResponse(
    relayErrorMessage(code),
    status,
    origin,
    retryAfterMs === undefined
      ? undefined
      : { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) }
  );
}

async function readBoundedJson(request: Request, maximumBytes: number): Promise<unknown> {
  const lengthHeader = request.headers.get("content-length");
  if (lengthHeader !== null) {
    const length = Number(lengthHeader);
    if (!Number.isSafeInteger(length) || length < 0 || length > maximumBytes) {
      throw new RelayProtocolError("MESSAGE_TOO_LARGE");
    }
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maximumBytes) {
    throw new RelayProtocolError("MESSAGE_TOO_LARGE");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new RelayProtocolError("INVALID_MESSAGE");
  }
}

function websocketConnection(socket: ServerWebSocket<SocketData>): RelayConnection {
  return {
    id: socket.data.connectionId,
    send(message) {
      if (socket.readyState === 1) socket.send(JSON.stringify(message));
    },
    close(code, reason) {
      if (socket.readyState === 0 || socket.readyState === 1) socket.close(code, reason);
    }
  };
}

function sendSocketError(socket: ServerWebSocket<SocketData>, code: RelayErrorCode): void {
  const message: RelayServerMessage = relayErrorMessage(code);
  if (socket.readyState === 1) socket.send(JSON.stringify(message));
}

export function startSignalingServer(options: SignalingServerOptions = {}): RunningSignalingServer {
  const config = options.config ?? loadSignalingConfig();
  const registry = new RelayRegistry(
    config.maximumSessions,
    options.onEvent,
    config.disconnectTimeoutMs
  );
  const createLimiter = new FixedWindowRateLimiter(config.sessionCreateLimitPerMinute);
  const iceLimiter = new FixedWindowRateLimiter(config.iceRequestLimitPerMinute);
  const upgradeLimiter = new FixedWindowRateLimiter(config.sessionCreateLimitPerMinute * 4);

  const server = Bun.serve<SocketData>({
    hostname: config.hostname,
    port: config.port,
    // Enforce the protocol limit before Bun materializes an HTTP request body.
    // `readBoundedJson` remains a second, content-aware line of defense.
    maxRequestBodySize: config.maximumMessageBytes,
    async fetch(request, bunServer) {
      const url = new URL(request.url);
      const origin = request.headers.get("origin");

      if (request.method === "GET" && url.pathname === "/healthz") {
        return jsonResponse({ status: "ok" }, 200, null);
      }

      if (!originIsAllowed(config, origin)) {
        options.onEvent?.({ event: "relay.rejected", code: "ORIGIN_FORBIDDEN" });
        return errorResponse("ORIGIN_FORBIDDEN", 403, null);
      }

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
      }

      const rateLimitAddress = clientAddress(
        request,
        bunServer.requestIP(request)?.address ?? "unknown",
        config.trustProxyHeaders,
        config.trustedProxyAddresses
      );

      if (request.method === "GET" && url.pathname === "/v1/ws") {
        const limit = upgradeLimiter.consume(rateLimitAddress);
        if (!limit.allowed) return errorResponse("RATE_LIMITED", 429, origin, limit.retryAfterMs);
        const upgraded = bunServer.upgrade(request, {
          data: {
            connectionId: randomConnectionId(),
            limiter: new FixedWindowRateLimiter(config.messagesPerMinute),
            bound: false
          }
        });
        return upgraded ? undefined : errorResponse("INTERNAL", 500, origin);
      }

      if (request.method === "POST" && url.pathname === "/v1/sessions") {
        const limit = createLimiter.consume(rateLimitAddress);
        if (!limit.allowed) return errorResponse("RATE_LIMITED", 429, origin, limit.retryAfterMs);
        try {
          const parsed = CreateSessionRequestSchema.safeParse(
            await readBoundedJson(request, config.maximumMessageBytes)
          );
          if (!parsed.success) return errorResponse("INVALID_MESSAGE", 400, origin);
          const ttlMs = parsed.data.ttlMs ?? config.defaultSessionTtlMs;
          if (ttlMs > config.maximumSessionTtlMs)
            return errorResponse("INVALID_MESSAGE", 400, origin);
          const session = await registry.createSession(parsed.data.appId, ttlMs);
          return jsonResponse(session, 201, origin);
        } catch (error) {
          if (error instanceof RelayProtocolError) {
            const status = error.code === "RATE_LIMITED" ? 429 : 400;
            return errorResponse(error.code, status, origin);
          }
          options.onEvent?.({ event: "relay.rejected", code: "INTERNAL" });
          return errorResponse("INTERNAL", 500, origin);
        }
      }

      const iceMatch = /^\/v1\/sessions\/([^/]+)\/ice$/u.exec(url.pathname);
      if (request.method === "POST" && iceMatch !== null) {
        const limit = iceLimiter.consume(rateLimitAddress);
        if (!limit.allowed) return errorResponse("RATE_LIMITED", 429, origin, limit.retryAfterMs);
        try {
          const sessionIdResult = SessionIdSchema.safeParse(iceMatch[1]);
          const requestResult = IceConfigurationRequestSchema.safeParse(
            await readBoundedJson(request, config.maximumMessageBytes)
          );
          if (!sessionIdResult.success || !requestResult.success) {
            return errorResponse("INVALID_MESSAGE", 400, origin);
          }
          const authorization = await registry.authorize(
            sessionIdResult.data,
            requestResult.data.role,
            requestResult.data.capability
          );
          const iceConfiguration = await createIceConfiguration(
            config,
            sessionIdResult.data,
            authorization.expiresAt
          );
          return jsonResponse(iceConfiguration, 200, origin);
        } catch (error) {
          if (error instanceof RelayProtocolError) {
            const status = error.code === "SESSION_NOT_FOUND" ? 404 : 403;
            return errorResponse(error.code, status, origin);
          }
          options.onEvent?.({ event: "relay.rejected", code: "TURN_UNAVAILABLE" });
          return errorResponse("TURN_UNAVAILABLE", 503, origin);
        }
      }

      return jsonResponse({ error: "not_found" }, 404, origin);
    },
    websocket: {
      // Reject an oversized frame in the WebSocket parser instead of buffering
      // Bun's substantially larger default before the message handler runs.
      maxPayloadLength: config.maximumMessageBytes,
      backpressureLimit: config.maximumMessageBytes * 2,
      closeOnBackpressureLimit: true,
      open(socket) {
        socket.data.bindTimer = setTimeout(() => {
          if (!socket.data.bound) {
            sendSocketError(socket, "NOT_BOUND");
            socket.close(4002, "Bind timeout");
          }
        }, config.bindTimeoutMs);
      },
      async message(socket, rawMessage) {
        if (typeof rawMessage !== "string") {
          sendSocketError(socket, "INVALID_MESSAGE");
          socket.close(1003, "Text messages only");
          return;
        }

        const byteLength = new TextEncoder().encode(rawMessage).byteLength;
        if (byteLength > config.maximumMessageBytes) {
          sendSocketError(socket, "MESSAGE_TOO_LARGE");
          socket.close(1009, "Message too large");
          return;
        }
        const limit = socket.data.limiter.consume("messages");
        if (!limit.allowed) {
          sendSocketError(socket, "RATE_LIMITED");
          return;
        }

        let decoded: unknown;
        try {
          decoded = JSON.parse(rawMessage) as unknown;
        } catch {
          sendSocketError(socket, "INVALID_MESSAGE");
          return;
        }
        const parsed = RelayClientMessageSchema.safeParse(decoded);
        if (!parsed.success) {
          sendSocketError(socket, "INVALID_MESSAGE");
          return;
        }

        const connection = websocketConnection(socket);
        try {
          if (!socket.data.bound) {
            const bind = RelayBindMessageSchema.safeParse(parsed.data);
            if (!bind.success) throw new RelayProtocolError("NOT_BOUND");
            await registry.bind(
              connection,
              bind.data.sessionId,
              bind.data.role,
              bind.data.capability
            );
            socket.data.bound = true;
            if (socket.data.bindTimer !== undefined) clearTimeout(socket.data.bindTimer);
            socket.data.bindTimer = undefined;
            return;
          }

          if (parsed.data.type === "relay.bind") {
            throw new RelayProtocolError("PROTOCOL_VIOLATION");
          }
          if (parsed.data.type === "relay.ping") {
            socket.send(JSON.stringify({ v: 1, type: "relay.pong", nonce: parsed.data.nonce }));
            return;
          }
          registry.route(connection, parsed.data);
        } catch (error) {
          if (error instanceof RelayProtocolError) {
            options.onEvent?.({ event: "relay.rejected", code: error.code });
            connection.send(error.toMessage());
            if (!error.retryable) socket.close(4003, "Protocol rejected");
          } else {
            options.onEvent?.({ event: "relay.rejected", code: "INTERNAL" });
            sendSocketError(socket, "INTERNAL");
          }
        }
      },
      close(socket) {
        if (socket.data.bindTimer !== undefined) clearTimeout(socket.data.bindTimer);
        registry.disconnect(websocketConnection(socket));
      }
    }
  });

  const cleanupTimer = setInterval(
    () => {
      registry.expireSessions();
      createLimiter.prune();
      iceLimiter.prune();
      upgradeLimiter.prune();
    },
    Math.min(5000, config.disconnectTimeoutMs, config.defaultSessionTtlMs)
  );
  (cleanupTimer as unknown as { unref?: () => void }).unref?.();

  return {
    server,
    registry,
    config,
    async stop() {
      clearInterval(cleanupTimer);
      registry.close();
      await server.stop(true);
    }
  };
}
