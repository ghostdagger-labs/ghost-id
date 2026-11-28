import {
  CreateSessionResponseSchema,
  type AppId,
  type CreateSessionResponse,
  type RelayErrorCode,
  type RelayRole,
  type RelayRoutableMessage,
  type RelayServerMessage,
  encodeBase64Url
} from "@ghostdagger/ghostid-signaling-protocol";

export interface RelayConnection {
  readonly id: string;
  send(message: RelayServerMessage): void;
  close(code: number, reason: string): void;
}

export type RelayLogEvent =
  | { readonly event: "session.created" }
  | { readonly event: "session.completed" }
  | { readonly event: "session.expired" }
  | { readonly event: "session.disconnect-timeout" }
  | { readonly event: "session.aborted" }
  | { readonly event: "role.bound"; readonly role: RelayRole }
  | { readonly event: "role.disconnected"; readonly role: RelayRole }
  | { readonly event: "relay.rejected"; readonly code: RelayErrorCode };

interface PeerSlots {
  admin?: RelayConnection;
  joiner?: RelayConnection;
}

interface RelaySession {
  readonly id: CreateSessionResponse["sessionId"];
  readonly appId: AppId;
  readonly adminCapabilityHash: Uint8Array;
  readonly joinCapabilityHash: Uint8Array;
  readonly expiresAt: number;
  readonly peers: PeerSlots;
  readonly confirmed: Set<RelayRole>;
  readonly usedTransferIds: Set<string>;
  readonly disconnectDeadlines: Partial<Record<RelayRole, number>>;
}

interface Binding {
  readonly sessionId: string;
  readonly role: RelayRole;
}

interface PendingBinding {
  cancelled: boolean;
}

export interface AuthorizedSession {
  readonly appId: AppId;
  readonly expiresAt: number;
}

const ERROR_DETAILS: Record<RelayErrorCode, { message: string; retryable: boolean }> = {
  INVALID_MESSAGE: { message: "The relay message is invalid.", retryable: false },
  NOT_BOUND: { message: "Bind to a relay session first.", retryable: false },
  SESSION_NOT_FOUND: { message: "The linking session was not found.", retryable: false },
  SESSION_EXPIRED: { message: "The linking session has expired.", retryable: false },
  CAPABILITY_INVALID: { message: "The session capability is invalid.", retryable: false },
  ROLE_OCCUPIED: { message: "That session role is already connected.", retryable: true },
  ROLE_FORBIDDEN: { message: "That role cannot send this message.", retryable: false },
  PEER_UNAVAILABLE: { message: "The other device is not connected.", retryable: true },
  RATE_LIMITED: { message: "Too many relay requests.", retryable: true },
  MESSAGE_TOO_LARGE: { message: "The relay message is too large.", retryable: false },
  PROTOCOL_VIOLATION: { message: "The relay protocol state is invalid.", retryable: false },
  SAS_CONFIRMATION_REQUIRED: {
    message: "Both devices must confirm the matching words first.",
    retryable: true
  },
  TRANSFER_REPLAY: { message: "That transfer identifier was already used.", retryable: false },
  ORIGIN_FORBIDDEN: { message: "This origin is not allowed.", retryable: false },
  TURN_UNAVAILABLE: { message: "Relay ICE credentials are unavailable.", retryable: true },
  INTERNAL: { message: "The relay could not complete the request.", retryable: true }
};

export class RelayProtocolError extends Error {
  public readonly retryable: boolean;

  public constructor(public readonly code: RelayErrorCode) {
    const detail = ERROR_DETAILS[code];
    super(detail.message);
    this.name = "RelayProtocolError";
    this.retryable = detail.retryable;
  }

  public toMessage(): RelayServerMessage {
    return {
      v: 1,
      type: "relay.error",
      code: this.code,
      message: this.message,
      retryable: this.retryable
    };
  }
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  let difference = left.byteLength ^ right.byteLength;
  const length = Math.max(left.byteLength, right.byteLength);
  for (let index = 0; index < length; index += 1) {
    difference |= (left[index % left.byteLength] ?? 0) ^ (right[index % right.byteLength] ?? 0);
  }
  return difference === 0;
}

function randomToken(byteLength: number): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

function otherRole(role: RelayRole): RelayRole {
  return role === "admin" ? "joiner" : "admin";
}

function roleMaySend(role: RelayRole, message: RelayRoutableMessage): boolean {
  switch (message.type) {
    case "pair.join":
    case "signal.answer":
      return role === "joiner";
    case "signal.offer":
    case "transfer.approved":
    case "pair.complete":
      return role === "admin";
    case "signal.ice":
    case "pair.confirmed":
    case "pair.abort":
      return true;
  }
}

export class RelayRegistry {
  readonly #sessions = new Map<string, RelaySession>();
  readonly #bindings = new Map<string, Binding>();
  readonly #pendingSessionIds = new Set<string>();
  readonly #pendingBindings = new Map<string, PendingBinding>();

  public constructor(
    private readonly maximumSessions: number,
    private readonly onEvent: (event: RelayLogEvent) => void = () => undefined,
    private readonly disconnectTimeoutMs = 15_000,
    private readonly digestCapability: (capability: string) => Promise<Uint8Array> = sha256
  ) {}

  public get size(): number {
    return this.#sessions.size;
  }

  public async createSession(
    appId: AppId,
    ttlMs: number,
    now = Date.now()
  ): Promise<CreateSessionResponse> {
    this.expireSessions(now);
    // Reserve capacity synchronously before the first digest await. Multiple
    // concurrent HTTP handlers must not all observe the same free slot.
    if (this.#sessions.size + this.#pendingSessionIds.size >= this.maximumSessions) {
      throw new RelayProtocolError("RATE_LIMITED");
    }

    let sessionId = randomToken(32);
    while (this.#sessions.has(sessionId) || this.#pendingSessionIds.has(sessionId)) {
      sessionId = randomToken(32);
    }
    this.#pendingSessionIds.add(sessionId);
    const adminCapability = randomToken(32);
    const joinCapability = randomToken(32);
    const expiresAt = now + ttlMs;
    const response = CreateSessionResponseSchema.parse({
      v: 1,
      type: "session.created",
      sessionId,
      adminCapability,
      joinCapability,
      expiresAt
    });
    try {
      const [adminCapabilityHash, joinCapabilityHash] = await Promise.all([
        this.digestCapability(adminCapability),
        this.digestCapability(joinCapability)
      ]);
      this.#sessions.set(response.sessionId, {
        id: response.sessionId,
        appId,
        adminCapabilityHash,
        joinCapabilityHash,
        expiresAt,
        peers: {},
        confirmed: new Set(),
        usedTransferIds: new Set(),
        disconnectDeadlines: {}
      });
      this.onEvent({ event: "session.created" });
      return response;
    } finally {
      this.#pendingSessionIds.delete(sessionId);
    }
  }

  public async authorize(
    sessionId: string,
    role: RelayRole,
    capability: string,
    now?: number
  ): Promise<AuthorizedSession> {
    const session = this.#sessionOrThrow(sessionId, now ?? Date.now());
    const expected = role === "admin" ? session.adminCapabilityHash : session.joinCapabilityHash;
    const supplied = await this.digestCapability(capability);
    const current = this.#sessionOrThrow(sessionId, now ?? Date.now());
    if (current !== session) throw new RelayProtocolError("SESSION_NOT_FOUND");
    if (!constantTimeEqual(expected, supplied)) throw new RelayProtocolError("CAPABILITY_INVALID");
    return { appId: current.appId, expiresAt: current.expiresAt };
  }

  public async bind(
    connection: RelayConnection,
    sessionId: string,
    role: RelayRole,
    capability: string,
    now?: number
  ): Promise<void> {
    if (this.#bindings.has(connection.id) || this.#pendingBindings.has(connection.id)) {
      throw new RelayProtocolError("PROTOCOL_VIOLATION");
    }
    const initialNow = now ?? Date.now();
    const session = this.#sessionOrThrow(sessionId, initialNow);
    const pending: PendingBinding = { cancelled: false };
    this.#pendingBindings.set(connection.id, pending);
    try {
      await this.authorize(sessionId, role, capability, now);
      if (pending.cancelled) throw new RelayProtocolError("NOT_BOUND");

      // Authorization hashes asynchronously. Re-resolve the exact session after
      // that await so expiry, abort, completion, and shutdown cannot orphan a
      // closed connection in a removed session object.
      const current = this.#sessionOrThrow(sessionId, now ?? Date.now());
      if (current !== session) throw new RelayProtocolError("SESSION_NOT_FOUND");

      const existing = current.peers[role];
      if (existing !== undefined && existing.id !== connection.id) {
        throw new RelayProtocolError("ROLE_OCCUPIED");
      }
      current.peers[role] = connection;
      delete current.disconnectDeadlines[role];
      this.#bindings.set(connection.id, { sessionId, role });

      const peer = current.peers[otherRole(role)];
      try {
        connection.send({
          v: 1,
          type: "relay.bound",
          sessionId: current.id,
          role,
          expiresAt: current.expiresAt,
          peerConnected: peer !== undefined
        });
        if (peer !== undefined) {
          connection.send({ v: 1, type: "relay.peer", role: otherRole(role), state: "connected" });
          peer.send({ v: 1, type: "relay.peer", role, state: "connected" });
        }
      } catch (error) {
        if (current.peers[role]?.id === connection.id) delete current.peers[role];
        this.#bindings.delete(connection.id);
        throw error;
      }
      this.onEvent({ event: "role.bound", role });
    } finally {
      if (this.#pendingBindings.get(connection.id) === pending) {
        this.#pendingBindings.delete(connection.id);
      }
    }
  }

  public route(connection: RelayConnection, message: RelayRoutableMessage, now = Date.now()): void {
    const binding = this.#bindings.get(connection.id);
    if (binding === undefined) throw new RelayProtocolError("NOT_BOUND");
    const session = this.#sessionOrThrow(binding.sessionId, now);
    if (session.peers[binding.role]?.id !== connection.id) {
      throw new RelayProtocolError("NOT_BOUND");
    }
    if (!roleMaySend(binding.role, message)) throw new RelayProtocolError("ROLE_FORBIDDEN");
    if (message.type === "pair.confirmed" && message.role !== binding.role) {
      throw new RelayProtocolError("ROLE_FORBIDDEN");
    }

    if (message.type === "pair.complete") {
      if (!session.usedTransferIds.has(message.transferId)) {
        throw new RelayProtocolError("PROTOCOL_VIOLATION");
      }
      this.#completeSession(session, message.transferId);
      return;
    }

    const peer = session.peers[otherRole(binding.role)];
    if (peer === undefined) throw new RelayProtocolError("PEER_UNAVAILABLE");

    if (message.type === "pair.confirmed") session.confirmed.add(binding.role);
    if (message.type === "transfer.approved") {
      if (!session.confirmed.has("admin") || !session.confirmed.has("joiner")) {
        throw new RelayProtocolError("SAS_CONFIRMATION_REQUIRED");
      }
      if (session.usedTransferIds.has(message.transferId)) {
        throw new RelayProtocolError("TRANSFER_REPLAY");
      }
      session.usedTransferIds.add(message.transferId);
    }

    peer.send({ v: 1, type: "relay.forward", from: binding.role, message });
    if (message.type === "pair.abort") this.#abortSession(session);
  }

  public disconnect(connection: RelayConnection, now = Date.now()): void {
    const pending = this.#pendingBindings.get(connection.id);
    if (pending !== undefined) pending.cancelled = true;
    const binding = this.#bindings.get(connection.id);
    if (binding === undefined) return;
    this.#bindings.delete(connection.id);
    const session = this.#sessions.get(binding.sessionId);
    if (session === undefined || session.peers[binding.role]?.id !== connection.id) return;

    delete session.peers[binding.role];
    session.disconnectDeadlines[binding.role] = now + this.disconnectTimeoutMs;
    session.confirmed.clear();
    const peer = session.peers[otherRole(binding.role)];
    peer?.send({ v: 1, type: "relay.peer", role: binding.role, state: "disconnected" });
    this.onEvent({ event: "role.disconnected", role: binding.role });
  }

  public expireSessions(now = Date.now()): void {
    for (const session of this.#sessions.values()) {
      if (session.expiresAt <= now) {
        this.#expireSession(session);
      } else if (Object.values(session.disconnectDeadlines).some((deadline) => deadline <= now)) {
        this.#disconnectTimeout(session);
      }
    }
  }

  public close(): void {
    for (const session of [...this.#sessions.values()]) {
      for (const peer of Object.values(session.peers)) {
        peer.close(1001, "Relay shutting down");
      }
    }
    this.#sessions.clear();
    this.#bindings.clear();
    this.#pendingSessionIds.clear();
    for (const pending of this.#pendingBindings.values()) pending.cancelled = true;
    this.#pendingBindings.clear();
  }

  #sessionOrThrow(sessionId: string, now: number): RelaySession {
    const session = this.#sessions.get(sessionId);
    if (session === undefined) throw new RelayProtocolError("SESSION_NOT_FOUND");
    if (session.expiresAt <= now) {
      this.#expireSession(session);
      throw new RelayProtocolError("SESSION_EXPIRED");
    }
    return session;
  }

  #expireSession(session: RelaySession): void {
    for (const peer of Object.values(session.peers)) {
      peer.send({ v: 1, type: "relay.session.expired" });
      peer.close(4001, "Session expired");
      this.#bindings.delete(peer.id);
    }
    this.#sessions.delete(session.id);
    this.onEvent({ event: "session.expired" });
  }

  #abortSession(session: RelaySession): void {
    for (const peer of Object.values(session.peers)) {
      peer.close(4000, "Session aborted");
      this.#bindings.delete(peer.id);
    }
    this.#sessions.delete(session.id);
    this.onEvent({ event: "session.aborted" });
  }

  #completeSession(session: RelaySession, transferId: string): void {
    const peers = Object.values(session.peers);
    for (const peer of peers) {
      try {
        peer.send({ v: 1, type: "relay.session.completed", transferId });
      } catch {
        // A socket can disappear between the admin's authenticated completion
        // frame and this broadcast. Completion remains single-use and consumes
        // the server-side session even when one final notification cannot land.
      }
    }
    // Remove every binding before closing either socket. Some WebSocket runtimes
    // synchronously surface close callbacks; deleting first prevents a synthetic
    // peer-disconnected frame from racing ahead of the completion frame.
    for (const peer of peers) {
      this.#bindings.delete(peer.id);
    }
    delete session.peers.admin;
    delete session.peers.joiner;
    session.confirmed.clear();
    session.usedTransferIds.clear();
    this.#sessions.delete(session.id);
    for (const peer of peers) peer.close(1000, "Session completed");
    this.onEvent({ event: "session.completed" });
  }

  #disconnectTimeout(session: RelaySession): void {
    for (const peer of Object.values(session.peers)) {
      peer.close(4004, "Peer reconnect timeout");
      this.#bindings.delete(peer.id);
    }
    this.#sessions.delete(session.id);
    this.onEvent({ event: "session.disconnect-timeout" });
  }
}

export function relayErrorMessage(code: RelayErrorCode): RelayServerMessage {
  return new RelayProtocolError(code).toMessage();
}
