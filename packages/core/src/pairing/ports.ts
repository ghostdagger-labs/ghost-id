import {
  CreateSessionRequestSchema,
  CreateSessionResponseSchema,
  DataChannelControlMessageSchema,
  DtlsFingerprintSchema,
  IceConfigurationRequestSchema,
  IceConfigurationResponseSchema,
  MAX_TRANSFER_BYTES,
  PROTOCOL_VERSION,
  RelayBindMessageSchema,
  RelayErrorMessageSchema,
  RelayRoutableMessageSchema,
  RelayServerMessageSchema,
  RelayUrlSchema,
  canonicalizeJson,
  type CreateSessionResponse,
  type DataChannelControlMessage,
  type DtlsFingerprint,
  type IceCandidate,
  type IceConfigurationResponse,
  type RelayRole,
  type RelayRoutableMessage,
  type RelayServerMessage,
  type SessionDescription
} from "@ghostdagger/ghostid-signaling-protocol";

import { GhostIdError } from "../errors.js";

export interface PairingRelayConnection {
  readonly role: RelayRole;
  readonly sessionId: string;
  readonly expiresAt: number;
  readonly peerConnected: boolean;
  send(message: RelayRoutableMessage): void;
  subscribe(listener: (message: RelayServerMessage) => void): () => void;
  onClose(listener: () => void): () => void;
  close(): void;
}

export interface PairingRelayPort {
  createSession(
    signalingUrl: string,
    appId: string,
    ttlMs?: number,
    signal?: AbortSignal
  ): Promise<CreateSessionResponse>;
  requestIce(
    signalingUrl: string,
    sessionId: string,
    role: RelayRole,
    capability: string,
    signal?: AbortSignal
  ): Promise<IceConfigurationResponse>;
  connect(
    signalingUrl: string,
    sessionId: string,
    role: RelayRole,
    capability: string,
    signal?: AbortSignal
  ): Promise<PairingRelayConnection>;
}

function relayHttpEndpoint(
  signalingUrl: string,
  operation: "sessions" | "ice",
  sessionId?: string
): string {
  let url: URL;
  try {
    url = new URL(RelayUrlSchema.parse(signalingUrl));
  } catch (error) {
    throw new GhostIdError("CONFIG_INVALID", { cause: error });
  }
  if ((url.protocol !== "wss:" && url.protocol !== "ws:") || !url.pathname.endsWith("/v1/ws")) {
    throw new GhostIdError("CONFIG_INVALID", {
      message: "The signaling URL must end in /v1/ws."
    });
  }
  url.protocol = url.protocol === "wss:" ? "https:" : "http:";
  url.pathname =
    operation === "sessions"
      ? url.pathname.replace(/\/v1\/ws$/u, "/v1/sessions")
      : url.pathname.replace(
          /\/v1\/ws$/u,
          `/v1/sessions/${encodeURIComponent(sessionId ?? "")}/ice`
        );
  url.search = "";
  url.hash = "";
  return url.href;
}

function relayWebSocketEndpoint(signalingUrl: string): string {
  // Use the same endpoint validation as the HTTP derivation without ever
  // appending a role capability to the URL.
  relayHttpEndpoint(signalingUrl, "sessions");
  return new URL(RelayUrlSchema.parse(signalingUrl)).href;
}

const MAX_SIGNALING_RESPONSE_BYTES = 64 * 1024;

async function boundedResponseBytes(response: Response): Promise<Uint8Array> {
  const contentLength = response.headers.get("content-length")?.trim();
  if (contentLength && /^\d+$/u.test(contentLength)) {
    const declaredBytes = Number(contentLength);
    if (!Number.isSafeInteger(declaredBytes) || declaredBytes > MAX_SIGNALING_RESPONSE_BYTES) {
      throw new Error("The signaling response is too large.");
    }
  }

  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new Error("The signaling response is invalid.");
      byteLength += value.byteLength;
      if (byteLength > MAX_SIGNALING_RESPONSE_BYTES) {
        try {
          await reader.cancel("The signaling response is too large.");
        } catch {
          // The size violation remains the only externally observable failure.
        }
        throw new Error("The signaling response is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function checkedJson(response: Response): Promise<unknown> {
  let value: unknown;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      await boundedResponseBytes(response)
    );
    value = JSON.parse(text) as unknown;
  } catch (error) {
    throw new GhostIdError("SIGNALING_FAILED", { cause: error, retryable: response.status >= 500 });
  }
  if (!response.ok) {
    const relayError = RelayErrorMessageSchema.safeParse(value);
    throw new GhostIdError(
      "SIGNALING_FAILED",
      relayError.success
        ? { message: relayError.data.message, retryable: relayError.data.retryable }
        : { retryable: response.status >= 500 }
    );
  }
  return value;
}

class BrowserRelayConnection implements PairingRelayConnection {
  readonly #socket: WebSocket;
  readonly #listeners = new Set<(message: RelayServerMessage) => void>();
  readonly #closeListeners = new Set<() => void>();
  readonly #queued: RelayServerMessage[] = [];
  readonly #boundPromise: Promise<void>;
  #resolveBound!: () => void;
  #rejectBound!: (error: unknown) => void;
  #clearPreBindListeners?: () => void;
  #closed = false;
  #bound = false;
  expiresAt = 0;
  peerConnected = false;

  constructor(
    socket: WebSocket,
    readonly sessionId: string,
    readonly role: RelayRole,
    capability: string,
    signal?: AbortSignal
  ) {
    this.#socket = socket;
    this.#boundPromise = new Promise<void>((resolve, reject) => {
      this.#resolveBound = resolve;
      this.#rejectBound = reject;
    });
    let pendingCapability: string | undefined = capability;
    const clearPreBindListeners = (): void => {
      pendingCapability = undefined;
      socket.removeEventListener("open", onOpen);
      socket.removeEventListener("error", onErrorBeforeBound);
    };
    this.#clearPreBindListeners = clearPreBindListeners;
    const onOpen = (): void => {
      try {
        if (!pendingCapability) throw new GhostIdError("SIGNALING_FAILED");
        const bind = RelayBindMessageSchema.parse({
          v: PROTOCOL_VERSION,
          type: "relay.bind",
          sessionId,
          role,
          capability: pendingCapability
        });
        socket.send(JSON.stringify(bind));
      } catch (error) {
        this.#rejectBound(new GhostIdError("SIGNALING_FAILED", { cause: error }));
        this.close();
      } finally {
        pendingCapability = undefined;
      }
    };
    const onErrorBeforeBound = (): void => {
      if (!this.#bound)
        this.#rejectBound(new GhostIdError("SIGNALING_FAILED", { retryable: true }));
    };
    const onAbort = (): void => {
      if (!this.#bound)
        this.#rejectBound(new GhostIdError("SIGNALING_FAILED", { retryable: true }));
      this.close();
    };
    socket.addEventListener("open", onOpen, { once: true });
    socket.addEventListener("message", (event: MessageEvent<unknown>) => this.#receive(event.data));
    socket.addEventListener("error", onErrorBeforeBound, { once: true });
    if (signal?.aborted) queueMicrotask(onAbort);
    else signal?.addEventListener("abort", onAbort, { once: true });
    socket.addEventListener("close", () => {
      this.#clearPreBindListeners?.();
      this.#clearPreBindListeners = undefined;
      signal?.removeEventListener("abort", onAbort);
      if (this.#closed) return;
      this.#closed = true;
      if (!this.#bound)
        this.#rejectBound(new GhostIdError("SIGNALING_FAILED", { retryable: true }));
      for (const listener of [...this.#closeListeners]) listener();
      this.#listeners.clear();
      this.#closeListeners.clear();
      this.#queued.length = 0;
    });
  }

  waitUntilBound(): Promise<void> {
    return this.#boundPromise;
  }

  send(message: RelayRoutableMessage): void {
    if (this.#closed || this.#socket.readyState !== WebSocket.OPEN) {
      throw new GhostIdError("SIGNALING_FAILED", { retryable: true });
    }
    this.#socket.send(JSON.stringify(RelayRoutableMessageSchema.parse(message)));
  }

  subscribe(listener: (message: RelayServerMessage) => void): () => void {
    if (this.#closed) throw new GhostIdError("DISPOSED");
    this.#listeners.add(listener);
    for (const message of this.#queued.splice(0)) listener(message);
    return () => this.#listeners.delete(listener);
  }

  onClose(listener: () => void): () => void {
    if (this.#closed) {
      listener();
      return () => undefined;
    }
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#clearPreBindListeners?.();
    this.#clearPreBindListeners = undefined;
    if (
      this.#socket.readyState === WebSocket.CONNECTING ||
      this.#socket.readyState === WebSocket.OPEN
    ) {
      this.#socket.close(1000, "Pairing complete");
    }
    for (const listener of [...this.#closeListeners]) listener();
    this.#listeners.clear();
    this.#closeListeners.clear();
    this.#queued.length = 0;
  }

  #receive(raw: unknown): void {
    if (typeof raw !== "string" || new TextEncoder().encode(raw).byteLength > 64 * 1024) {
      this.#protocolFailure();
      return;
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw) as unknown;
    } catch {
      this.#protocolFailure();
      return;
    }
    const result = RelayServerMessageSchema.safeParse(decoded);
    if (!result.success) {
      this.#protocolFailure();
      return;
    }
    const message = result.data;
    if (!this.#bound) {
      if (message.type === "relay.bound") {
        if (message.sessionId !== this.sessionId || message.role !== this.role) {
          this.#protocolFailure();
          return;
        }
        this.#bound = true;
        this.#clearPreBindListeners?.();
        this.#clearPreBindListeners = undefined;
        this.expiresAt = message.expiresAt;
        this.peerConnected = message.peerConnected;
        this.#resolveBound();
        return;
      }
      if (message.type === "relay.error") {
        this.#rejectBound(
          new GhostIdError("SIGNALING_FAILED", {
            message: message.message,
            retryable: message.retryable,
            context: { sessionId: this.sessionId }
          })
        );
        this.close();
        return;
      }
      this.#protocolFailure();
      return;
    }
    if (message.type === "relay.peer" && message.role !== this.role) {
      this.peerConnected = message.state === "connected";
    }
    if (this.#listeners.size === 0) {
      if (this.#queued.length >= 64) {
        this.#protocolFailure();
        return;
      }
      this.#queued.push(message);
    } else for (const listener of [...this.#listeners]) listener(message);
  }

  #protocolFailure(): void {
    if (!this.#bound) this.#rejectBound(new GhostIdError("SIGNALING_FAILED"));
    this.close();
  }
}

export interface BrowserPairingRelayOptions {
  readonly fetch?: typeof globalThis.fetch;
  readonly createWebSocket?: (url: string) => WebSocket;
}

/** Browser/Tauri relay adapter. Capabilities are sent in bodies/frames, never URL query strings. */
export class BrowserPairingRelay implements PairingRelayPort {
  readonly #fetch: typeof globalThis.fetch;
  readonly #createWebSocket: (url: string) => WebSocket;

  constructor(options: BrowserPairingRelayOptions = {}) {
    this.#fetch = options.fetch ?? globalThis.fetch?.bind(globalThis);
    this.#createWebSocket =
      options.createWebSocket ??
      ((url) => {
        if (typeof WebSocket === "undefined") throw new GhostIdError("CONFIG_INVALID");
        return new WebSocket(url);
      });
    if (typeof this.#fetch !== "function") throw new GhostIdError("CONFIG_INVALID");
  }

  async createSession(
    signalingUrl: string,
    appId: string,
    ttlMs?: number,
    signal?: AbortSignal
  ): Promise<CreateSessionResponse> {
    const body = CreateSessionRequestSchema.parse({
      v: PROTOCOL_VERSION,
      type: "session.create",
      appId,
      ...(ttlMs === undefined ? {} : { ttlMs })
    });
    let response: Response;
    try {
      response = await this.#fetch(relayHttpEndpoint(signalingUrl, "sessions"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
        credentials: "omit",
        ...(signal ? { signal } : {})
      });
    } catch (error) {
      throw new GhostIdError("SIGNALING_FAILED", { cause: error, retryable: true });
    }
    try {
      return CreateSessionResponseSchema.parse(await checkedJson(response));
    } catch (error) {
      if (error instanceof GhostIdError) throw error;
      throw new GhostIdError("SIGNALING_FAILED", { cause: error });
    }
  }

  async requestIce(
    signalingUrl: string,
    sessionId: string,
    role: RelayRole,
    capability: string,
    signal?: AbortSignal
  ): Promise<IceConfigurationResponse> {
    const body = IceConfigurationRequestSchema.parse({
      v: PROTOCOL_VERSION,
      type: "session.ice.request",
      role,
      capability
    });
    let response: Response;
    try {
      response = await this.#fetch(relayHttpEndpoint(signalingUrl, "ice", sessionId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
        credentials: "omit",
        ...(signal ? { signal } : {})
      });
    } catch (error) {
      throw new GhostIdError("SIGNALING_FAILED", { cause: error, retryable: true });
    }
    try {
      return IceConfigurationResponseSchema.parse(await checkedJson(response));
    } catch (error) {
      if (error instanceof GhostIdError) throw error;
      throw new GhostIdError("SIGNALING_FAILED", { cause: error });
    }
  }

  async connect(
    signalingUrl: string,
    sessionId: string,
    role: RelayRole,
    capability: string,
    signal?: AbortSignal
  ): Promise<PairingRelayConnection> {
    let socket: WebSocket;
    try {
      socket = this.#createWebSocket(relayWebSocketEndpoint(signalingUrl));
    } catch (error) {
      throw new GhostIdError("SIGNALING_FAILED", { cause: error, retryable: true });
    }
    const connection = new BrowserRelayConnection(socket, sessionId, role, capability, signal);
    try {
      await connection.waitUntilBound();
      return connection;
    } catch (error) {
      connection.close();
      if (error instanceof GhostIdError) throw error;
      throw new GhostIdError("SIGNALING_FAILED", { cause: error, retryable: true });
    }
  }
}

export interface PairingDataChannelPort {
  readonly ordered: true;
  ready(): Promise<void>;
  /** Resolves once the browser's outbound buffer has drained. */
  send(message: DataChannelControlMessage): Promise<void>;
  subscribe(listener: (message: DataChannelControlMessage) => void): () => void;
  onClose(listener: () => void): () => void;
  close(): void;
}

export interface PairingRtcPeerPort {
  readonly role: RelayRole;
  createOrderedDataChannel(): PairingDataChannelPort;
  receiveOrderedDataChannel(): Promise<PairingDataChannelPort>;
  createOffer(): Promise<{
    readonly description: SessionDescription & { readonly type: "offer" };
    readonly fingerprint: DtlsFingerprint;
  }>;
  acceptOffer(
    description: SessionDescription & { readonly type: "offer" },
    fingerprint: DtlsFingerprint
  ): Promise<void>;
  createAnswer(): Promise<{
    readonly description: SessionDescription & { readonly type: "answer" };
    readonly fingerprint: DtlsFingerprint;
  }>;
  acceptAnswer(
    description: SessionDescription & { readonly type: "answer" },
    fingerprint: DtlsFingerprint
  ): Promise<void>;
  addRemoteIceCandidate(candidate: IceCandidate | null): Promise<void>;
  onLocalIceCandidate(listener: (candidate: IceCandidate | null) => void): () => void;
  /** Safe connectivity diagnostic; intentionally omits addresses, SDP, and candidate bodies. */
  getSelectedCandidatePair(): Promise<SelectedCandidatePairDiagnostic | undefined>;
  close(): void;
}

export interface SelectedCandidatePairDiagnostic {
  readonly localCandidateType?: RTCIceCandidateType;
  readonly remoteCandidateType?: RTCIceCandidateType;
}

export interface PairingRtcPort {
  createPeer(role: RelayRole, configuration: IceConfigurationResponse): PairingRtcPeerPort;
}

function extractSha256Fingerprint(sdp: string): DtlsFingerprint {
  const values = [...sdp.matchAll(/^a=fingerprint:sha-256\s+([^\r\n]+)$/gimu)].map((match) =>
    (match[1] ?? "").toUpperCase()
  );
  const distinct = [...new Set(values)];
  if (distinct.length !== 1) throw new GhostIdError("WEBRTC_FAILED");
  const parsed = DtlsFingerprintSchema.safeParse({ algorithm: "sha-256", value: distinct[0] });
  if (!parsed.success) throw new GhostIdError("WEBRTC_FAILED");
  return parsed.data;
}

class BrowserPairingDataChannel implements PairingDataChannelPort {
  readonly ordered = true as const;
  readonly #channel: RTCDataChannel;
  readonly #listeners = new Set<(message: DataChannelControlMessage) => void>();
  readonly #closeListeners = new Set<() => void>();
  readonly #queued: DataChannelControlMessage[] = [];
  readonly #readyPromise: Promise<void>;
  #resolveReady!: () => void;
  #rejectReady!: (error: unknown) => void;
  #closed = false;

  constructor(channel: RTCDataChannel) {
    if (!channel.ordered || channel.maxPacketLifeTime !== null || channel.maxRetransmits !== null) {
      channel.close();
      throw new GhostIdError("WEBRTC_FAILED", {
        message: "GhostID requires an ordered reliable data channel."
      });
    }
    this.#channel = channel;
    this.#readyPromise = new Promise<void>((resolve, reject) => {
      this.#resolveReady = resolve;
      this.#rejectReady = reject;
    });
    if (channel.readyState === "open") this.#resolveReady();
    else channel.addEventListener("open", () => this.#resolveReady(), { once: true });
    channel.addEventListener("message", (event: MessageEvent<unknown>) =>
      this.#receive(event.data)
    );
    channel.addEventListener("error", () => {
      if (channel.readyState !== "open") this.#rejectReady(new GhostIdError("WEBRTC_FAILED"));
    });
    channel.addEventListener("close", () => this.#notifyClosed());
  }

  ready(): Promise<void> {
    return this.#readyPromise;
  }

  async send(message: DataChannelControlMessage): Promise<void> {
    if (this.#closed || this.#channel.readyState !== "open")
      throw new GhostIdError("WEBRTC_FAILED");
    const encoded = canonicalizeJson(DataChannelControlMessageSchema.parse(message));
    if (new TextEncoder().encode(encoded).byteLength > MAX_TRANSFER_BYTES) {
      throw new GhostIdError("TRANSFER_INVALID");
    }
    this.#channel.send(encoded);
    if (this.#channel.bufferedAmount === 0) return;
    this.#channel.bufferedAmountLowThreshold = 0;
    await new Promise<void>((resolve, reject) => {
      const onLow = (): void => {
        cleanup();
        resolve();
      };
      const onClose = (): void => {
        cleanup();
        reject(new GhostIdError("WEBRTC_FAILED", { retryable: true }));
      };
      const cleanup = (): void => {
        this.#channel.removeEventListener("bufferedamountlow", onLow);
        this.#channel.removeEventListener("close", onClose);
      };
      this.#channel.addEventListener("bufferedamountlow", onLow, { once: true });
      this.#channel.addEventListener("close", onClose, { once: true });
      if (this.#channel.bufferedAmount === 0) onLow();
    });
  }

  subscribe(listener: (message: DataChannelControlMessage) => void): () => void {
    if (this.#closed) throw new GhostIdError("DISPOSED");
    this.#listeners.add(listener);
    for (const message of this.#queued.splice(0)) listener(message);
    return () => this.#listeners.delete(listener);
  }

  onClose(listener: () => void): () => void {
    if (this.#closed) {
      listener();
      return () => undefined;
    }
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  close(): void {
    if (this.#closed) return;
    this.#channel.close();
    this.#notifyClosed();
  }

  #receive(raw: unknown): void {
    if (typeof raw !== "string" || new TextEncoder().encode(raw).byteLength > MAX_TRANSFER_BYTES) {
      this.close();
      return;
    }
    try {
      const decoded = JSON.parse(raw) as unknown;
      if (canonicalizeJson(decoded) !== raw) throw new Error("Non-canonical data-channel message.");
      const message = DataChannelControlMessageSchema.parse(decoded);
      if (this.#listeners.size === 0) {
        if (this.#queued.length >= 4) {
          this.close();
          return;
        }
        this.#queued.push(message);
      } else for (const listener of [...this.#listeners]) listener(message);
    } catch {
      this.close();
    }
  }

  #notifyClosed(): void {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#channel.readyState !== "open") this.#rejectReady(new GhostIdError("WEBRTC_FAILED"));
    for (const listener of [...this.#closeListeners]) listener();
    this.#listeners.clear();
    this.#closeListeners.clear();
    this.#queued.length = 0;
  }
}

class BrowserPairingRtcPeer implements PairingRtcPeerPort {
  readonly #connection: RTCPeerConnection;
  readonly #iceListeners = new Set<(candidate: IceCandidate | null) => void>();
  readonly #pendingRemoteCandidates: (IceCandidate | null)[] = [];
  readonly #remoteChannelPromise?: Promise<PairingDataChannelPort>;
  #resolveRemoteChannel?: (channel: PairingDataChannelPort) => void;
  #rejectRemoteChannel?: (error: unknown) => void;
  #localChannel?: PairingDataChannelPort;
  #remoteChannelReceived = false;
  #closed = false;

  constructor(
    readonly role: RelayRole,
    configuration: IceConfigurationResponse,
    createPeerConnection: (configuration: RTCConfiguration) => RTCPeerConnection
  ) {
    this.#connection = createPeerConnection({
      iceServers: configuration.iceServers as RTCIceServer[],
      iceTransportPolicy: configuration.iceTransportPolicy
    });
    if (this.role === "joiner") {
      this.#remoteChannelPromise = new Promise<PairingDataChannelPort>((resolve, reject) => {
        this.#resolveRemoteChannel = resolve;
        this.#rejectRemoteChannel = reject;
      });
    }
    this.#connection.addEventListener("icecandidate", (event) => {
      const json = event.candidate?.toJSON();
      const candidate =
        json && typeof json.candidate === "string" && json.candidate.length > 0
          ? {
              candidate: json.candidate,
              ...(json.sdpMid === null || json.sdpMid === undefined ? {} : { sdpMid: json.sdpMid }),
              ...(json.sdpMLineIndex === null || json.sdpMLineIndex === undefined
                ? {}
                : { sdpMLineIndex: json.sdpMLineIndex }),
              ...(json.usernameFragment === null || json.usernameFragment === undefined
                ? {}
                : { usernameFragment: json.usernameFragment })
            }
          : null;
      for (const listener of [...this.#iceListeners]) listener(candidate);
    });
    this.#connection.addEventListener("datachannel", (event) => {
      if (
        this.role !== "joiner" ||
        this.#remoteChannelReceived ||
        event.channel.label !== "ghostid-transfer-v1"
      ) {
        event.channel.close();
        return;
      }
      this.#remoteChannelReceived = true;
      try {
        this.#resolveRemoteChannel?.(new BrowserPairingDataChannel(event.channel));
      } catch (error) {
        this.#rejectRemoteChannel?.(error);
      }
    });
    this.#connection.addEventListener("connectionstatechange", () => {
      if (["failed", "closed"].includes(this.#connection.connectionState)) {
        this.#rejectRemoteChannel?.(new GhostIdError("WEBRTC_FAILED", { retryable: true }));
      }
    });
  }

  createOrderedDataChannel(): PairingDataChannelPort {
    this.#assertUsable();
    if (this.role !== "admin" || this.#localChannel) throw new GhostIdError("WEBRTC_FAILED");
    const channel = this.#connection.createDataChannel("ghostid-transfer-v1", { ordered: true });
    this.#localChannel = new BrowserPairingDataChannel(channel);
    return this.#localChannel;
  }

  receiveOrderedDataChannel(): Promise<PairingDataChannelPort> {
    this.#assertUsable();
    if (this.role !== "joiner" || !this.#remoteChannelPromise) {
      throw new GhostIdError("WEBRTC_FAILED");
    }
    return this.#remoteChannelPromise;
  }

  async createOffer(): Promise<{
    description: SessionDescription & { type: "offer" };
    fingerprint: DtlsFingerprint;
  }> {
    this.#assertUsable();
    if (this.role !== "admin") throw new GhostIdError("WEBRTC_FAILED");
    try {
      const offer = await this.#connection.createOffer();
      await this.#connection.setLocalDescription(offer);
      const sdp = this.#connection.localDescription?.sdp;
      if (!sdp) throw new Error("Missing local offer SDP.");
      return { description: { type: "offer", sdp }, fingerprint: extractSha256Fingerprint(sdp) };
    } catch (error) {
      throw new GhostIdError("WEBRTC_FAILED", { cause: error, retryable: true });
    }
  }

  async acceptOffer(
    description: SessionDescription & { type: "offer" },
    fingerprint: DtlsFingerprint
  ): Promise<void> {
    this.#assertUsable();
    if (this.role !== "joiner") throw new GhostIdError("WEBRTC_FAILED");
    try {
      if (
        extractSha256Fingerprint(description.sdp).value !==
        DtlsFingerprintSchema.parse(fingerprint).value.toUpperCase()
      ) {
        throw new Error("The signaled DTLS fingerprint does not match the offer SDP.");
      }
      await this.#connection.setRemoteDescription(description);
      await this.#flushRemoteCandidates();
    } catch (error) {
      throw new GhostIdError("WEBRTC_FAILED", { cause: error, retryable: true });
    }
  }

  async createAnswer(): Promise<{
    description: SessionDescription & { type: "answer" };
    fingerprint: DtlsFingerprint;
  }> {
    this.#assertUsable();
    if (this.role !== "joiner") throw new GhostIdError("WEBRTC_FAILED");
    try {
      const answer = await this.#connection.createAnswer();
      await this.#connection.setLocalDescription(answer);
      const sdp = this.#connection.localDescription?.sdp;
      if (!sdp) throw new Error("Missing local answer SDP.");
      return { description: { type: "answer", sdp }, fingerprint: extractSha256Fingerprint(sdp) };
    } catch (error) {
      throw new GhostIdError("WEBRTC_FAILED", { cause: error, retryable: true });
    }
  }

  async acceptAnswer(
    description: SessionDescription & { type: "answer" },
    fingerprint: DtlsFingerprint
  ): Promise<void> {
    this.#assertUsable();
    if (this.role !== "admin") throw new GhostIdError("WEBRTC_FAILED");
    try {
      if (
        extractSha256Fingerprint(description.sdp).value !==
        DtlsFingerprintSchema.parse(fingerprint).value.toUpperCase()
      ) {
        throw new Error("The signaled DTLS fingerprint does not match the answer SDP.");
      }
      await this.#connection.setRemoteDescription(description);
      await this.#flushRemoteCandidates();
    } catch (error) {
      throw new GhostIdError("WEBRTC_FAILED", { cause: error, retryable: true });
    }
  }

  async addRemoteIceCandidate(candidate: IceCandidate | null): Promise<void> {
    this.#assertUsable();
    if (!this.#connection.remoteDescription) {
      if (this.#pendingRemoteCandidates.length >= 256) {
        throw new GhostIdError("WEBRTC_FAILED", { message: "Too many pending ICE candidates." });
      }
      this.#pendingRemoteCandidates.push(candidate);
      return;
    }
    try {
      await this.#connection.addIceCandidate(candidate);
    } catch (error) {
      throw new GhostIdError("WEBRTC_FAILED", { cause: error, retryable: true });
    }
  }

  onLocalIceCandidate(listener: (candidate: IceCandidate | null) => void): () => void {
    this.#assertUsable();
    this.#iceListeners.add(listener);
    return () => this.#iceListeners.delete(listener);
  }

  async getSelectedCandidatePair(): Promise<SelectedCandidatePairDiagnostic | undefined> {
    this.#assertUsable();
    const stats = await this.#connection.getStats();
    const records = new Map<string, Record<string, unknown>>();
    stats.forEach((entry) => records.set(entry.id, entry as unknown as Record<string, unknown>));
    let pair: Record<string, unknown> | undefined;
    for (const record of records.values()) {
      if (record.type === "transport" && typeof record.selectedCandidatePairId === "string") {
        pair = records.get(record.selectedCandidatePairId);
        if (pair) break;
      }
    }
    if (!pair) {
      pair = [...records.values()].find(
        (record) =>
          record.type === "candidate-pair" &&
          record.state === "succeeded" &&
          (record.selected === true || record.nominated === true)
      );
    }
    if (
      !pair ||
      typeof pair.localCandidateId !== "string" ||
      typeof pair.remoteCandidateId !== "string"
    ) {
      return undefined;
    }
    const local = records.get(pair.localCandidateId);
    const remote = records.get(pair.remoteCandidateId);
    const candidateType = (
      record: Record<string, unknown> | undefined
    ): RTCIceCandidateType | undefined => {
      const value = record?.candidateType;
      return value === "host" || value === "srflx" || value === "prflx" || value === "relay"
        ? value
        : undefined;
    };
    const localCandidateType = candidateType(local);
    const remoteCandidateType = candidateType(remote);
    return {
      ...(localCandidateType ? { localCandidateType } : {}),
      ...(remoteCandidateType ? { remoteCandidateType } : {})
    };
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#localChannel?.close();
    this.#connection.close();
    this.#rejectRemoteChannel?.(new GhostIdError("DISPOSED"));
    this.#iceListeners.clear();
    this.#pendingRemoteCandidates.length = 0;
  }

  async #flushRemoteCandidates(): Promise<void> {
    for (const candidate of this.#pendingRemoteCandidates.splice(0)) {
      await this.#connection.addIceCandidate(candidate);
    }
  }

  #assertUsable(): void {
    if (this.#closed) throw new GhostIdError("DISPOSED");
  }
}

export interface BrowserPairingRtcOptions {
  readonly createPeerConnection?: (configuration: RTCConfiguration) => RTCPeerConnection;
}

/** Lazy browser WebRTC adapter; importing core never touches RTCPeerConnection. */
export class BrowserPairingRtc implements PairingRtcPort {
  readonly #createPeerConnection: (configuration: RTCConfiguration) => RTCPeerConnection;

  constructor(options: BrowserPairingRtcOptions = {}) {
    this.#createPeerConnection =
      options.createPeerConnection ??
      ((configuration) => {
        if (typeof RTCPeerConnection === "undefined") throw new GhostIdError("CONFIG_INVALID");
        return new RTCPeerConnection(configuration);
      });
  }

  createPeer(role: RelayRole, configuration: IceConfigurationResponse): PairingRtcPeerPort {
    try {
      return new BrowserPairingRtcPeer(
        role,
        IceConfigurationResponseSchema.parse(configuration),
        this.#createPeerConnection
      );
    } catch (error) {
      if (error instanceof GhostIdError) throw error;
      throw new GhostIdError("WEBRTC_FAILED", { cause: error });
    }
  }
}
