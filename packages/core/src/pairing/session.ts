import {
  AppIdSchema,
  CreateSessionResponseSchema,
  DEFAULT_SAS_WORD_COUNT,
  DEFAULT_SESSION_TTL_MS,
  IceConfigurationResponseSchema,
  IceServerSchema,
  JoinMetadataMessageSchema,
  MAX_SESSION_TTL_MS,
  MIN_SESSION_TTL_MS,
  PairingLinkError,
  PROTOCOL_VERSION,
  RelayUrlSchema,
  canonicalizeJson,
  decodePairingLink,
  encodePairingLink,
  type DataChannelControlMessage,
  type EncryptedIdentityEnvelope,
  type IceConfigurationResponse,
  type PairingLinkPayload,
  type RelayRoutableMessage,
  type RelayServerMessage
} from "@ghostdagger/ghostid-signaling-protocol";

import { GhostIdError, operationError } from "../errors.js";
import type { Clock, IdentityTransferDto, RandomSource, Scheduler } from "../types.js";
import {
  PairingCryptoSession,
  X25519KeyAgreement,
  createPairingTranscript,
  normalizePairingAppContext,
  verifyAdminCommitment,
  type PairingAeadPort
} from "./crypto.js";
import type {
  PairingDataChannelPort,
  PairingRelayConnection,
  PairingRelayPort,
  PairingRtcPeerPort,
  PairingRtcPort
} from "./ports.js";

const defaultClock: Clock = Object.freeze({ now: () => Date.now() });
const defaultScheduler: Scheduler = Object.freeze({
  setTimeout: (callback: () => void, delayMs: number) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle: unknown) =>
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>)
});

type PairAbortCode = Extract<RelayRoutableMessage, { type: "pair.abort" }>["code"];

export type AdminPairingState =
  | "idle"
  | "creating-session"
  | "waiting-for-joiner"
  | "negotiating"
  | "compare-sas"
  | "ready-to-transfer"
  | "transferring"
  | "success"
  | "denied"
  | "cancelled"
  | "timeout"
  | "error"
  | "disposed";

export interface AdminPairingSnapshot {
  readonly role: "admin";
  readonly state: AdminPairingState;
  readonly revision: number;
  readonly pairingLink?: string;
  readonly sessionId?: string;
  readonly expiresAt?: number;
  readonly joiner?: {
    readonly deviceName: string;
    readonly appName?: string;
    readonly appContext?: string;
  };
  readonly sasWords: readonly string[];
  readonly localSasConfirmed: boolean;
  readonly remoteSasConfirmed: boolean;
  readonly transferId?: string;
  readonly error?: GhostIdError;
}

export type JoinerPairingState =
  | "idle"
  | "connecting"
  | "negotiating"
  | "compare-sas"
  | "waiting-for-approval"
  | "receiving"
  | "saved-locked"
  | "denied"
  | "cancelled"
  | "timeout"
  | "error"
  | "disposed";

export interface JoinerPairingSnapshot {
  readonly role: "joiner";
  readonly state: JoinerPairingState;
  readonly revision: number;
  readonly sessionId?: string;
  readonly expiresAt?: number;
  readonly sasWords: readonly string[];
  readonly localSasConfirmed: boolean;
  readonly remoteSasConfirmed: boolean;
  readonly transferId?: string;
  readonly importedIdentityId?: string;
  readonly error?: GhostIdError;
}

export type PairingSnapshot = AdminPairingSnapshot | JoinerPairingSnapshot;
export type PairingListener<Snapshot extends PairingSnapshot> = (
  snapshot: Readonly<Snapshot>
) => void;

interface CommonCoordinatorOptions {
  readonly appId: string;
  readonly appContext?: string;
  readonly relay: PairingRelayPort;
  readonly rtc: PairingRtcPort;
  readonly sasWordCount?: number;
  readonly sessionTtlMs?: number;
  readonly random?: RandomSource;
  readonly aead?: PairingAeadPort;
  readonly clock?: Clock;
  readonly scheduler?: Scheduler;
  /** Optional developer-provided ICE entries merged after relay-issued entries. */
  readonly staticIceServers?: readonly RTCIceServer[];
}

export interface AdminPairingCoordinatorOptions extends CommonCoordinatorOptions {
  readonly signalingUrl: string;
}

export interface JoinerPairingCoordinatorOptions extends Omit<
  CommonCoordinatorOptions,
  "sasWordCount" | "sessionTtlMs"
> {
  readonly pairingLink: string;
  /** Developer-approved relays. Pairing links cannot redirect the client elsewhere. */
  readonly allowedSignalingUrls: readonly string[];
  readonly deviceName: string;
  readonly appName?: string;
  /** Must resolve only after the identity is durably saved as locked. */
  readonly importIdentity: (dto: IdentityTransferDto, signal: AbortSignal) => Promise<void>;
}

type StoredJoinerPairingCoordinatorOptions = Omit<JoinerPairingCoordinatorOptions, "pairingLink">;
type AuthorizedJoinLink = Omit<PairingLinkPayload, "joinCapability">;

function safeError(error: unknown, sessionId?: string): GhostIdError {
  if (error instanceof PairingLinkError) {
    return new GhostIdError(
      error.code === "PAIRING_LINK_EXPIRED" ? "TIMEOUT" : "SIGNALING_FAILED",
      {
        retryable: error.code === "PAIRING_LINK_EXPIRED",
        ...(sessionId ? { context: { sessionId } } : {})
      }
    );
  }
  const source = operationError(error);
  return new GhostIdError(source.code, {
    retryable: source.retryable,
    context: sessionId ? { sessionId } : undefined
  });
}

function frozenWords(words: readonly string[]): readonly string[] {
  return Object.freeze([...words]);
}

function immutableStaticIceServers(
  servers: readonly RTCIceServer[] | undefined
): readonly RTCIceServer[] | undefined {
  if (!servers) return undefined;
  return Object.freeze(
    servers.map((server) =>
      Object.freeze({
        ...server,
        urls: Array.isArray(server.urls) ? [...server.urls] : server.urls
      })
    )
  );
}

function immutableError(error: GhostIdError | undefined): GhostIdError | undefined {
  if (!error) return undefined;
  const copy = new GhostIdError(error.code, {
    retryable: error.retryable,
    ...(error.context ? { context: { ...error.context } } : {})
  });
  return Object.freeze(copy);
}

function immutableAdminSnapshot(snapshot: AdminPairingSnapshot): AdminPairingSnapshot {
  return Object.freeze({
    ...snapshot,
    ...(snapshot.joiner ? { joiner: Object.freeze({ ...snapshot.joiner }) } : {}),
    sasWords: frozenWords(snapshot.sasWords),
    ...(snapshot.error ? { error: immutableError(snapshot.error) } : {})
  });
}

function immutableJoinerSnapshot(snapshot: JoinerPairingSnapshot): JoinerPairingSnapshot {
  return Object.freeze({
    ...snapshot,
    sasWords: frozenWords(snapshot.sasWords),
    ...(snapshot.error ? { error: immutableError(snapshot.error) } : {})
  });
}

function terminalState(state: AdminPairingState | JoinerPairingState): boolean {
  return [
    "success",
    "saved-locked",
    "denied",
    "cancelled",
    "timeout",
    "error",
    "disposed"
  ].includes(state);
}

function abortCodeFor(error: GhostIdError): PairAbortCode {
  switch (error.code) {
    case "PAIR_COMMITMENT_MISMATCH":
      return "PAIR_COMMITMENT_MISMATCH";
    case "PAIR_SAS_REJECTED":
      return "PAIR_SAS_REJECTED";
    case "TIMEOUT":
      return "TIMEOUT";
    case "WEBRTC_FAILED":
      return "WEBRTC_FAILED";
    case "IDENTITY_EXISTS":
    case "LINK_IMPORT_FAILED":
      return "LINK_IMPORT_FAILED";
    default:
      return "PROTOCOL_ERROR";
  }
}

function errorForAbort(code: PairAbortCode, sessionId?: string): GhostIdError {
  const context = sessionId ? { sessionId } : undefined;
  switch (code) {
    case "USER_CANCELLED":
    case "PAIR_SAS_REJECTED":
      return new GhostIdError("PAIR_SAS_REJECTED", { context });
    case "PAIR_COMMITMENT_MISMATCH":
      return new GhostIdError("PAIR_COMMITMENT_MISMATCH", { context });
    case "WEBRTC_FAILED":
      return new GhostIdError("WEBRTC_FAILED", { context, retryable: true });
    case "LINK_IMPORT_FAILED":
      return new GhostIdError("LINK_IMPORT_FAILED", { context });
    case "TIMEOUT":
      return new GhostIdError("TIMEOUT", { context, retryable: true });
    case "PROTOCOL_ERROR":
      return new GhostIdError("SIGNALING_FAILED", { context });
  }
}

function randomForKey(
  options: CommonCoordinatorOptions
): RandomSource | PairingAeadPort | undefined {
  return options.random ?? options.aead;
}

function validateCommonConfiguration(options: CommonCoordinatorOptions): void {
  if (!AppIdSchema.safeParse(options.appId).success) throw new GhostIdError("CONFIG_INVALID");
  normalizePairingAppContext(options.appContext);
  const sasWordCount = options.sasWordCount ?? DEFAULT_SAS_WORD_COUNT;
  if (!Number.isSafeInteger(sasWordCount) || sasWordCount < 4 || sasWordCount > 8) {
    throw new GhostIdError("CONFIG_INVALID");
  }
  for (const server of options.staticIceServers ?? []) {
    if (!IceServerSchema.safeParse(server).success) throw new GhostIdError("CONFIG_INVALID");
  }
}

function withStaticIceServers(
  relayConfiguration: IceConfigurationResponse,
  staticIceServers: readonly RTCIceServer[] | undefined
): IceConfigurationResponse {
  if (!staticIceServers?.length) return relayConfiguration;
  const merged = [...relayConfiguration.iceServers];
  const seen = new Set(merged.map((server) => canonicalizeJson(server)));
  for (const input of staticIceServers) {
    const server = IceServerSchema.parse(input);
    const canonical = canonicalizeJson(server);
    if (!seen.has(canonical)) {
      seen.add(canonical);
      merged.push(server);
    }
  }
  const result = IceConfigurationResponseSchema.safeParse({
    ...relayConfiguration,
    iceServers: merged
  });
  if (!result.success) throw new GhostIdError("CONFIG_INVALID");
  return result.data;
}

function validateRelayUrl(value: string): string {
  const result = RelayUrlSchema.safeParse(value);
  if (!result.success) throw new GhostIdError("CONFIG_INVALID");
  return new URL(result.data).href;
}

export class AdminPairingCoordinator {
  readonly #options: AdminPairingCoordinatorOptions;
  readonly #clock: Clock;
  readonly #scheduler: Scheduler;
  readonly #listeners = new Set<PairingListener<AdminPairingSnapshot>>();
  readonly #unsubscribers: (() => void)[] = [];
  readonly #abortController = new AbortController();
  #snapshot: AdminPairingSnapshot = immutableAdminSnapshot({
    role: "admin",
    state: "idle",
    revision: 0,
    sasWords: Object.freeze([]),
    localSasConfirmed: false,
    remoteSasConfirmed: false
  });
  #keyAgreement?: X25519KeyAgreement;
  #crypto?: PairingCryptoSession;
  #relay?: PairingRelayConnection;
  #peer?: PairingRtcPeerPort;
  #channel?: PairingDataChannelPort;
  #channelReady = false;
  #joinerPublicKey?: string;
  #adminFingerprint?: Extract<RelayRoutableMessage, { type: "signal.offer" }>["dtlsFingerprint"];
  #importAcknowledgedTransferId?: string;
  #timer?: unknown;
  #relayWork: Promise<void> = Promise.resolve();
  #channelWork: Promise<void> = Promise.resolve();
  #tearingDown = false;

  constructor(options: AdminPairingCoordinatorOptions) {
    this.#clock = options.clock ?? defaultClock;
    this.#scheduler = options.scheduler ?? defaultScheduler;
    this.#options = Object.freeze({
      ...options,
      ...(options.staticIceServers
        ? { staticIceServers: immutableStaticIceServers(options.staticIceServers) }
        : {})
    });
  }

  snapshot(): Readonly<AdminPairingSnapshot> {
    return this.#snapshot;
  }

  subscribe(listener: PairingListener<AdminPairingSnapshot>): () => void {
    this.#assertUsable();
    this.#listeners.add(listener);
    listener(this.#snapshot);
    return () => this.#listeners.delete(listener);
  }

  async start(): Promise<string> {
    this.#assertState("idle");
    this.#update({ state: "creating-session" });
    try {
      validateCommonConfiguration(this.#options);
      validateRelayUrl(this.#options.signalingUrl);
      const ttlMs = this.#options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
      if (
        !Number.isSafeInteger(ttlMs) ||
        ttlMs < MIN_SESSION_TTL_MS ||
        ttlMs > MAX_SESSION_TTL_MS
      ) {
        throw new GhostIdError("CONFIG_INVALID");
      }
      const localExpiresAt = this.#clock.now() + ttlMs;
      this.#armTimeout(localExpiresAt);
      const random = randomForKey(this.#options);
      this.#keyAgreement = random
        ? X25519KeyAgreement.generate(random)
        : X25519KeyAgreement.generate();
      const sessionResponse = await this.#options.relay.createSession(
        this.#options.signalingUrl,
        this.#options.appId,
        ttlMs,
        this.#abortController.signal
      );
      this.#assertState("creating-session");
      const sessionResult = CreateSessionResponseSchema.safeParse(sessionResponse);
      if (!sessionResult.success) throw new GhostIdError("SIGNALING_FAILED");
      const session = sessionResult.data;
      const sasWords = this.#options.sasWordCount ?? DEFAULT_SAS_WORD_COUNT;
      const linkPayload: PairingLinkPayload = {
        v: PROTOCOL_VERSION,
        signalingUrl: this.#options.signalingUrl,
        sessionId: session.sessionId,
        joinCapability: session.joinCapability,
        expiresAt: localExpiresAt,
        appId: this.#options.appId,
        sasWords,
        adminCommitment: this.#keyAgreement.adminCommitment()
      };
      const pairingLink = encodePairingLink(linkPayload);
      const relay = await this.#options.relay.connect(
        this.#options.signalingUrl,
        session.sessionId,
        "admin",
        session.adminCapability,
        this.#abortController.signal
      );
      if (this.#snapshot.state !== "creating-session") {
        relay.close();
        throw new GhostIdError("OPERATION_FAILED");
      }
      this.#relay = relay;
      if (relay.role !== "admin" || relay.sessionId !== session.sessionId) {
        throw new GhostIdError("SIGNALING_FAILED");
      }
      const iceResponse = await this.#options.relay.requestIce(
        this.#options.signalingUrl,
        session.sessionId,
        "admin",
        session.adminCapability,
        this.#abortController.signal
      );
      this.#assertState("creating-session");
      const iceResult = IceConfigurationResponseSchema.safeParse(iceResponse);
      if (!iceResult.success) throw new GhostIdError("SIGNALING_FAILED");
      const relayIce = iceResult.data;
      if (relayIce.expiresAt > relay.expiresAt) {
        throw new GhostIdError("SIGNALING_FAILED");
      }
      const ice = withStaticIceServers(relayIce, this.#options.staticIceServers);
      this.#peer = this.#options.rtc.createPeer("admin", ice);
      this.#channel = this.#peer.createOrderedDataChannel();
      this.#installCommonListeners();
      this.#unsubscribers.push(relay.subscribe((message) => this.#enqueueRelay(message)));
      this.#unsubscribers.push(
        this.#peer.onLocalIceCandidate((candidate) => {
          try {
            relay.send({ v: PROTOCOL_VERSION, type: "signal.ice", candidate });
          } catch (error) {
            this.#fail(error);
          }
        })
      );
      this.#unsubscribers.push(this.#channel.subscribe((message) => this.#enqueueChannel(message)));
      this.#armTimeout(localExpiresAt);
      this.#update({
        state: "waiting-for-joiner",
        pairingLink,
        sessionId: session.sessionId,
        expiresAt: localExpiresAt
      });
      void this.#channel.ready().then(
        () => {
          if (terminalState(this.#snapshot.state)) return;
          this.#channelReady = true;
          this.#maybeReadyToTransfer();
        },
        (error: unknown) => this.#fail(error)
      );
      return pairingLink;
    } catch (error) {
      this.#fail(error);
      throw this.#snapshot.error ?? safeError(error, this.#snapshot.sessionId);
    }
  }

  confirmSas(matches: boolean): void {
    this.#assertState("compare-sas");
    if (!matches) {
      this.#sendAbort("PAIR_SAS_REJECTED");
      this.#update({
        state: "denied",
        error: new GhostIdError("PAIR_SAS_REJECTED", {
          ...(this.#snapshot.sessionId ? { context: { sessionId: this.#snapshot.sessionId } } : {})
        }),
        sasWords: frozenWords([])
      });
      this.#teardown();
      return;
    }
    try {
      if (!this.#crypto) throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
      this.#relay!.send(this.#crypto.createSasConfirmation());
    } catch (error) {
      this.#fail(error);
      throw this.#snapshot.error ?? safeError(error, this.#snapshot.sessionId);
    }
    this.#update({ localSasConfirmed: true });
    this.#maybeReadyToTransfer();
  }

  async transferIdentity(dto: IdentityTransferDto): Promise<void> {
    this.#assertState("ready-to-transfer");
    if (!this.#crypto || !this.#channel || !this.#channelReady || !this.#relay) {
      throw new GhostIdError("WEBRTC_FAILED");
    }
    const transferId = this.#crypto.generateTransferId();
    this.#update({ state: "transferring", transferId, sasWords: frozenWords([]) });
    try {
      this.#relay.send({ v: PROTOCOL_VERSION, type: "transfer.approved", transferId });
      const envelope = await this.#crypto.encryptIdentity(dto, transferId);
      await this.#channel.send(envelope);
    } catch (error) {
      this.#fail(error);
      throw this.#snapshot.error ?? safeError(error, this.#snapshot.sessionId);
    }
  }

  cancel(): void {
    if (terminalState(this.#snapshot.state)) return;
    this.#sendAbort("USER_CANCELLED");
    this.#update({ state: "cancelled", sasWords: frozenWords([]) });
    this.#teardown();
  }

  dispose(): void {
    if (this.#snapshot.state === "disposed") return;
    if (!terminalState(this.#snapshot.state)) this.#sendAbort("USER_CANCELLED");
    this.#update({ state: "disposed", sasWords: frozenWords([]) });
    this.#teardown();
    this.#listeners.clear();
  }

  #installCommonListeners(): void {
    const relay = this.#relay!;
    const channel = this.#channel!;
    this.#unsubscribers.push(
      relay.onClose(() => {
        // WebSocket guarantees message events before close, but relay messages are
        // intentionally handled through a serialized async queue. Check closure at
        // the end of that queue so a final session-completed frame wins the race.
        this.#relayWork = this.#relayWork
          .then(() => {
            if (!this.#tearingDown && !terminalState(this.#snapshot.state)) {
              this.#fail(new GhostIdError("SIGNALING_FAILED", { retryable: true }));
            }
          })
          .catch((error: unknown) => this.#fail(error));
      })
    );
    this.#unsubscribers.push(
      channel.onClose(() => {
        // A remote close can be delivered immediately after the final ACK
        // message event. Drain the serialized channel queue before classifying it.
        this.#channelWork = this.#channelWork
          .then(() => {
            if (
              !this.#tearingDown &&
              !terminalState(this.#snapshot.state) &&
              this.#importAcknowledgedTransferId === undefined
            ) {
              this.#fail(new GhostIdError("WEBRTC_FAILED", { retryable: true }));
            }
          })
          .catch((error: unknown) => this.#fail(error));
      })
    );
  }

  #enqueueRelay(message: RelayServerMessage): void {
    this.#relayWork = this.#relayWork
      .then(() => this.#handleRelay(message))
      .catch((error: unknown) => this.#fail(error));
  }

  async #handleRelay(message: RelayServerMessage): Promise<void> {
    if (terminalState(this.#snapshot.state)) return;
    if (message.type === "relay.error") {
      throw new GhostIdError("SIGNALING_FAILED", { retryable: message.retryable });
    }
    if (message.type === "relay.session.expired") throw new GhostIdError("TIMEOUT");
    if (message.type === "relay.session.completed") {
      this.#assertState("transferring");
      if (
        message.transferId !== this.#snapshot.transferId ||
        message.transferId !== this.#importAcknowledgedTransferId
      ) {
        throw new GhostIdError("SIGNALING_FAILED");
      }
      this.#update({ state: "success" });
      this.#teardown();
      return;
    }
    if (message.type === "relay.peer" && message.state === "disconnected") {
      // Once the authenticated durable-import acknowledgement has arrived, the
      // joiner has completed its role and may tear down before the relay consumes
      // the admin's pair.complete frame. No peer transport is needed after this gate.
      if (this.#snapshot.state === "transferring") await this.#channelWork;
      if (this.#importAcknowledgedTransferId !== undefined) return;
      throw new GhostIdError("SIGNALING_FAILED", { retryable: true });
    }
    if (message.type !== "relay.forward") return;
    if (message.from !== "joiner") throw new GhostIdError("SIGNALING_FAILED");
    const forwarded = message.message;
    switch (forwarded.type) {
      case "pair.join": {
        this.#assertState("waiting-for-joiner");
        if ((forwarded.appContext ?? "") !== (this.#options.appContext ?? "")) {
          throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
        }
        this.#joinerPublicKey = forwarded.joinerPublicKey;
        this.#update({
          state: "negotiating",
          joiner: {
            deviceName: forwarded.deviceName,
            ...(forwarded.appName ? { appName: forwarded.appName } : {}),
            ...(forwarded.appContext ? { appContext: forwarded.appContext } : {})
          }
        });
        const offer = await this.#peer!.createOffer();
        this.#assertState("negotiating");
        this.#adminFingerprint = offer.fingerprint;
        this.#relay!.send({
          v: PROTOCOL_VERSION,
          type: "signal.offer",
          adminPublicKey: this.#keyAgreement!.publicKeyBase64Url(),
          description: offer.description,
          dtlsFingerprint: offer.fingerprint
        });
        return;
      }
      case "signal.answer": {
        this.#assertState("negotiating");
        if (!this.#joinerPublicKey || !this.#adminFingerprint)
          throw new GhostIdError("SIGNALING_FAILED");
        await this.#peer!.acceptAnswer(forwarded.description, forwarded.dtlsFingerprint);
        this.#assertState("negotiating");
        const transcript = createPairingTranscript({
          sessionId: this.#snapshot.sessionId!,
          appId: this.#options.appId,
          appContext: this.#options.appContext,
          adminPublicKey: this.#keyAgreement!.publicKey(),
          joinerPublicKey: this.#joinerPublicKey,
          adminDtlsFingerprint: this.#adminFingerprint,
          joinerDtlsFingerprint: forwarded.dtlsFingerprint
        });
        const keyAgreement = this.#keyAgreement!;
        this.#crypto = new PairingCryptoSession({
          role: "admin",
          keyAgreement,
          transcript,
          aead: this.#options.aead
        });
        keyAgreement.dispose();
        this.#keyAgreement = undefined;
        this.#joinerPublicKey = undefined;
        this.#adminFingerprint = undefined;
        this.#update({
          state: "compare-sas",
          sasWords: this.#crypto.sasWords(this.#options.sasWordCount)
        });
        return;
      }
      case "signal.ice":
        await this.#peer!.addRemoteIceCandidate(forwarded.candidate);
        return;
      case "pair.confirmed":
        this.#assertState("compare-sas", "ready-to-transfer");
        if (!this.#crypto?.verifySasConfirmation(forwarded)) {
          throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
        }
        this.#update({ remoteSasConfirmed: true });
        this.#maybeReadyToTransfer();
        return;
      case "pair.abort": {
        const error = errorForAbort(forwarded.code, this.#snapshot.sessionId);
        this.#update({
          state: forwarded.code === "USER_CANCELLED" ? "cancelled" : "denied",
          error,
          sasWords: frozenWords([])
        });
        this.#teardown();
        return;
      }
      default:
        throw new GhostIdError("SIGNALING_FAILED");
    }
  }

  #enqueueChannel(message: DataChannelControlMessage): void {
    this.#channelWork = this.#channelWork
      .then(() => this.#handleChannel(message))
      .catch((error: unknown) => this.#fail(error));
  }

  async #handleChannel(message: DataChannelControlMessage): Promise<void> {
    this.#assertState("transferring");
    if (!this.#crypto) throw new GhostIdError("WEBRTC_FAILED");
    if (message.type === "ghostid.identity.imported") {
      if (!this.#crypto.verifyImportAcknowledgement(message)) {
        throw new GhostIdError("LINK_IMPORT_FAILED");
      }
      this.#importAcknowledgedTransferId = message.transferId;
      this.#relay!.send({
        v: PROTOCOL_VERSION,
        type: "pair.complete",
        transferId: message.transferId
      });
      return;
    }
    if (message.type === "ghostid.identity.import-failed") {
      const failure = this.#crypto.verifyImportFailure(message);
      if (!failure) throw new GhostIdError("LINK_IMPORT_FAILED");
      throw new GhostIdError(
        failure.code === "IDENTITY_EXISTS" ? "IDENTITY_EXISTS" : "LINK_IMPORT_FAILED"
      );
    }
    throw new GhostIdError("LINK_IMPORT_FAILED");
  }

  #maybeReadyToTransfer(): void {
    if (
      this.#snapshot.localSasConfirmed &&
      this.#snapshot.remoteSasConfirmed &&
      this.#channelReady &&
      this.#snapshot.state !== "ready-to-transfer"
    ) {
      this.#update({ state: "ready-to-transfer" });
    }
  }

  #armTimeout(expiresAt: number): void {
    if (this.#timer !== undefined) this.#scheduler.clearTimeout(this.#timer);
    const delay = Math.max(0, expiresAt - this.#clock.now());
    this.#timer = this.#scheduler.setTimeout(() => {
      if (terminalState(this.#snapshot.state)) return;
      this.#sendAbort("TIMEOUT");
      this.#update({
        state: "timeout",
        error: new GhostIdError("TIMEOUT"),
        sasWords: frozenWords([])
      });
      this.#teardown();
    }, delay);
  }

  #sendAbort(code: PairAbortCode): void {
    try {
      this.#relay?.send({ v: PROTOCOL_VERSION, type: "pair.abort", code });
    } catch {
      // Teardown still proceeds when the signaling path has already failed.
    }
  }

  #fail(error: unknown): void {
    if (terminalState(this.#snapshot.state)) return;
    const safe = safeError(error, this.#snapshot.sessionId);
    this.#sendAbort(abortCodeFor(safe));
    this.#update({
      state: safe.code === "TIMEOUT" ? "timeout" : "error",
      error: safe,
      sasWords: frozenWords([])
    });
    this.#teardown();
  }

  #teardown(): void {
    if (this.#tearingDown) return;
    this.#tearingDown = true;
    if (this.#snapshot.pairingLink !== undefined) this.#update({ pairingLink: undefined });
    if (this.#timer !== undefined) this.#scheduler.clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#abortController.abort();
    for (const unsubscribe of this.#unsubscribers.splice(0)) unsubscribe();
    this.#channel?.close();
    this.#peer?.close();
    this.#relay?.close();
    this.#crypto?.dispose();
    this.#keyAgreement?.dispose();
    this.#crypto = undefined;
    this.#keyAgreement = undefined;
    this.#channel = undefined;
    this.#peer = undefined;
    this.#relay = undefined;
    this.#channelReady = false;
    this.#joinerPublicKey = undefined;
    this.#adminFingerprint = undefined;
    this.#importAcknowledgedTransferId = undefined;
  }

  #update(patch: Partial<Omit<AdminPairingSnapshot, "role" | "revision">>): void {
    this.#snapshot = immutableAdminSnapshot({
      ...this.#snapshot,
      ...patch,
      sasWords: patch.sasWords ?? this.#snapshot.sasWords,
      revision: this.#snapshot.revision + 1
    });
    for (const listener of [...this.#listeners]) {
      try {
        listener(this.#snapshot);
      } catch {
        // View listeners never alter protocol state.
      }
    }
  }

  #assertUsable(): void {
    if (this.#snapshot.state === "disposed") throw new GhostIdError("DISPOSED");
  }

  #assertState(...states: readonly AdminPairingState[]): void {
    this.#assertUsable();
    if (!states.includes(this.#snapshot.state)) throw new GhostIdError("OPERATION_FAILED");
  }
}

export class JoinerPairingCoordinator {
  readonly #options: StoredJoinerPairingCoordinatorOptions;
  readonly #clock: Clock;
  readonly #scheduler: Scheduler;
  readonly #listeners = new Set<PairingListener<JoinerPairingSnapshot>>();
  readonly #unsubscribers: (() => void)[] = [];
  readonly #abortController = new AbortController();
  #snapshot: JoinerPairingSnapshot = immutableJoinerSnapshot({
    role: "joiner",
    state: "idle",
    revision: 0,
    sasWords: Object.freeze([]),
    localSasConfirmed: false,
    remoteSasConfirmed: false
  });
  #pairingLink?: string;
  #link?: AuthorizedJoinLink;
  #keyAgreement?: X25519KeyAgreement;
  #crypto?: PairingCryptoSession;
  #relay?: PairingRelayConnection;
  #peer?: PairingRtcPeerPort;
  #channel?: PairingDataChannelPort;
  #expectedTransferId?: string;
  #importedTransferId?: string;
  #importedIdentityId?: string;
  #pendingEnvelope?: EncryptedIdentityEnvelope;
  #timer?: unknown;
  #relayWork: Promise<void> = Promise.resolve();
  #channelWork: Promise<void> = Promise.resolve();
  #tearingDown = false;

  constructor(options: JoinerPairingCoordinatorOptions) {
    const { pairingLink, ...storedOptions } = options;
    this.#pairingLink = pairingLink;
    this.#clock = options.clock ?? defaultClock;
    this.#scheduler = options.scheduler ?? defaultScheduler;
    this.#options = Object.freeze({
      ...storedOptions,
      allowedSignalingUrls: Object.freeze([...storedOptions.allowedSignalingUrls]),
      ...(storedOptions.staticIceServers
        ? { staticIceServers: immutableStaticIceServers(storedOptions.staticIceServers) }
        : {})
    });
  }

  snapshot(): Readonly<JoinerPairingSnapshot> {
    return this.#snapshot;
  }

  subscribe(listener: PairingListener<JoinerPairingSnapshot>): () => void {
    this.#assertUsable();
    this.#listeners.add(listener);
    listener(this.#snapshot);
    return () => this.#listeners.delete(listener);
  }

  async start(): Promise<void> {
    this.#assertState("idle");
    this.#update({ state: "connecting" });
    try {
      validateCommonConfiguration(this.#options);
      const pairingLink = this.#pairingLink;
      this.#pairingLink = undefined;
      if (!pairingLink) throw new GhostIdError("SIGNALING_FAILED");
      const decodedLink = decodePairingLink(pairingLink, { now: this.#clock.now() });
      if (decodedLink.appId !== this.#options.appId) {
        throw new GhostIdError("PAIR_COMMITMENT_MISMATCH", {
          message: "The pairing link belongs to a different application."
        });
      }
      const linkRelay = validateRelayUrl(decodedLink.signalingUrl);
      const allowedRelays = this.#options.allowedSignalingUrls.map((value) =>
        validateRelayUrl(value)
      );
      const relayAllowed = allowedRelays.includes(linkRelay);
      if (!relayAllowed) {
        throw new GhostIdError("SIGNALING_FAILED", {
          message:
            "The pairing link uses a signaling relay that is not allowed by this application."
        });
      }
      this.#armTimeout(decodedLink.expiresAt);
      const random = randomForKey(this.#options);
      this.#keyAgreement = random
        ? X25519KeyAgreement.generate(random)
        : X25519KeyAgreement.generate();
      const joinMessageResult = JoinMetadataMessageSchema.safeParse({
        v: PROTOCOL_VERSION,
        type: "pair.join",
        joinerPublicKey: this.#keyAgreement.publicKeyBase64Url(),
        deviceName: this.#options.deviceName,
        ...(this.#options.appName ? { appName: this.#options.appName } : {}),
        ...(this.#options.appContext ? { appContext: this.#options.appContext } : {})
      });
      if (!joinMessageResult.success) throw new GhostIdError("CONFIG_INVALID");
      const joinMessage = joinMessageResult.data;
      const relay = await this.#options.relay.connect(
        decodedLink.signalingUrl,
        decodedLink.sessionId,
        "joiner",
        decodedLink.joinCapability,
        this.#abortController.signal
      );
      if (this.#snapshot.state !== "connecting") {
        relay.close();
        throw new GhostIdError("OPERATION_FAILED");
      }
      this.#relay = relay;
      if (relay.role !== "joiner" || relay.sessionId !== decodedLink.sessionId) {
        throw new GhostIdError("SIGNALING_FAILED");
      }
      const iceResponse = await this.#options.relay.requestIce(
        decodedLink.signalingUrl,
        decodedLink.sessionId,
        "joiner",
        decodedLink.joinCapability,
        this.#abortController.signal
      );
      this.#assertState("connecting");
      const iceResult = IceConfigurationResponseSchema.safeParse(iceResponse);
      if (!iceResult.success) throw new GhostIdError("SIGNALING_FAILED");
      const relayIce = iceResult.data;
      if (relayIce.expiresAt > relay.expiresAt) {
        throw new GhostIdError("SIGNALING_FAILED");
      }
      const ice = withStaticIceServers(relayIce, this.#options.staticIceServers);
      this.#link = {
        v: decodedLink.v,
        signalingUrl: decodedLink.signalingUrl,
        sessionId: decodedLink.sessionId,
        expiresAt: decodedLink.expiresAt,
        appId: decodedLink.appId,
        sasWords: decodedLink.sasWords,
        adminCommitment: decodedLink.adminCommitment
      };
      this.#peer = this.#options.rtc.createPeer("joiner", ice);
      this.#unsubscribers.push(relay.subscribe((message) => this.#enqueueRelay(message)));
      this.#unsubscribers.push(
        relay.onClose(() => {
          this.#relayWork = this.#relayWork
            .then(() => {
              if (!this.#tearingDown && !terminalState(this.#snapshot.state)) {
                this.#fail(new GhostIdError("SIGNALING_FAILED", { retryable: true }));
              }
            })
            .catch((error: unknown) => this.#fail(error));
        })
      );
      this.#unsubscribers.push(
        this.#peer.onLocalIceCandidate((candidate) => {
          try {
            relay.send({ v: PROTOCOL_VERSION, type: "signal.ice", candidate });
          } catch (error) {
            this.#fail(error);
          }
        })
      );
      void this.#peer.receiveOrderedDataChannel().then(
        (channel) => this.#installChannel(channel),
        (error: unknown) => this.#fail(error)
      );
      this.#armTimeout(this.#link.expiresAt);
      this.#update({
        state: "negotiating",
        sessionId: this.#link.sessionId,
        expiresAt: this.#link.expiresAt
      });
      relay.send(joinMessage);
    } catch (error) {
      this.#fail(error);
      throw safeError(error, this.#snapshot.sessionId);
    }
  }

  confirmSas(matches: boolean): void {
    this.#assertState("compare-sas");
    if (!matches) {
      this.#sendAbort("PAIR_SAS_REJECTED");
      this.#update({
        state: "denied",
        error: new GhostIdError("PAIR_SAS_REJECTED", {
          ...(this.#snapshot.sessionId ? { context: { sessionId: this.#snapshot.sessionId } } : {})
        }),
        sasWords: frozenWords([])
      });
      this.#teardown();
      return;
    }
    try {
      if (!this.#crypto) throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
      this.#relay!.send(this.#crypto.createSasConfirmation());
    } catch (error) {
      this.#fail(error);
      throw this.#snapshot.error ?? safeError(error, this.#snapshot.sessionId);
    }
    this.#update({ localSasConfirmed: true });
    this.#maybeWaitingForApproval();
  }

  cancel(): void {
    if (terminalState(this.#snapshot.state)) return;
    this.#sendAbort("USER_CANCELLED");
    this.#update({ state: "cancelled", sasWords: frozenWords([]) });
    this.#teardown();
  }

  dispose(): void {
    if (this.#snapshot.state === "disposed") return;
    if (!terminalState(this.#snapshot.state)) this.#sendAbort("USER_CANCELLED");
    this.#update({ state: "disposed", sasWords: frozenWords([]) });
    this.#teardown();
    this.#listeners.clear();
  }

  #installChannel(channel: PairingDataChannelPort): void {
    if (terminalState(this.#snapshot.state)) {
      channel.close();
      return;
    }
    this.#channel = channel;
    this.#unsubscribers.push(channel.subscribe((message) => this.#enqueueChannel(message)));
    this.#unsubscribers.push(
      channel.onClose(() => {
        if (
          !this.#tearingDown &&
          !terminalState(this.#snapshot.state) &&
          this.#importedTransferId === undefined
        ) {
          this.#fail(new GhostIdError("WEBRTC_FAILED", { retryable: true }));
        }
      })
    );
    void channel.ready().catch((error: unknown) => this.#fail(error));
  }

  #enqueueRelay(message: RelayServerMessage): void {
    this.#relayWork = this.#relayWork
      .then(() => this.#handleRelay(message))
      .catch((error: unknown) => this.#fail(error));
  }

  async #handleRelay(message: RelayServerMessage): Promise<void> {
    if (terminalState(this.#snapshot.state)) return;
    if (message.type === "relay.error")
      throw new GhostIdError("SIGNALING_FAILED", { retryable: message.retryable });
    if (message.type === "relay.session.expired") throw new GhostIdError("TIMEOUT");
    if (message.type === "relay.session.completed") {
      this.#assertState("receiving");
      if (
        message.transferId !== this.#expectedTransferId ||
        message.transferId !== this.#importedTransferId ||
        this.#importedIdentityId === undefined
      ) {
        throw new GhostIdError("SIGNALING_FAILED");
      }
      this.#update({
        state: "saved-locked",
        importedIdentityId: this.#importedIdentityId
      });
      this.#teardown();
      return;
    }
    if (message.type === "relay.peer" && message.state === "disconnected") {
      throw new GhostIdError("SIGNALING_FAILED", { retryable: true });
    }
    if (message.type !== "relay.forward") return;
    if (message.from !== "admin") throw new GhostIdError("SIGNALING_FAILED");
    const forwarded = message.message;
    switch (forwarded.type) {
      case "signal.offer": {
        this.#assertState("negotiating");
        if (!this.#link || !this.#keyAgreement) throw new GhostIdError("SIGNALING_FAILED");
        if (!verifyAdminCommitment(forwarded.adminPublicKey, this.#link.adminCommitment)) {
          throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
        }
        await this.#peer!.acceptOffer(forwarded.description, forwarded.dtlsFingerprint);
        this.#assertState("negotiating");
        const answer = await this.#peer!.createAnswer();
        this.#assertState("negotiating");
        const transcript = createPairingTranscript({
          sessionId: this.#link.sessionId,
          appId: this.#link.appId,
          appContext: this.#options.appContext,
          adminPublicKey: forwarded.adminPublicKey,
          joinerPublicKey: this.#keyAgreement.publicKey(),
          adminDtlsFingerprint: forwarded.dtlsFingerprint,
          joinerDtlsFingerprint: answer.fingerprint
        });
        const keyAgreement = this.#keyAgreement;
        this.#crypto = new PairingCryptoSession({
          role: "joiner",
          keyAgreement,
          transcript,
          aead: this.#options.aead
        });
        this.#relay!.send({
          v: PROTOCOL_VERSION,
          type: "signal.answer",
          description: answer.description,
          dtlsFingerprint: answer.fingerprint
        });
        const sasWordCount = this.#link.sasWords;
        keyAgreement.dispose();
        this.#keyAgreement = undefined;
        this.#link = undefined;
        this.#update({ state: "compare-sas", sasWords: this.#crypto.sasWords(sasWordCount) });
        return;
      }
      case "signal.ice":
        await this.#peer!.addRemoteIceCandidate(forwarded.candidate);
        return;
      case "pair.confirmed":
        this.#assertState("compare-sas", "waiting-for-approval");
        if (!this.#crypto?.verifySasConfirmation(forwarded)) {
          throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
        }
        this.#update({ remoteSasConfirmed: true });
        this.#maybeWaitingForApproval();
        return;
      case "transfer.approved":
        this.#assertState("waiting-for-approval");
        if (!this.#snapshot.localSasConfirmed || !this.#snapshot.remoteSasConfirmed) {
          throw new GhostIdError("PAIR_SAS_REJECTED");
        }
        if (this.#expectedTransferId) throw new GhostIdError("TRANSFER_INVALID");
        this.#expectedTransferId = forwarded.transferId;
        this.#update({
          state: "receiving",
          transferId: forwarded.transferId,
          sasWords: frozenWords([])
        });
        if (this.#pendingEnvelope) {
          const pending = this.#pendingEnvelope;
          this.#pendingEnvelope = undefined;
          this.#enqueueChannel(pending);
        }
        return;
      case "pair.abort": {
        const error = errorForAbort(forwarded.code, this.#snapshot.sessionId);
        this.#update({
          state: forwarded.code === "USER_CANCELLED" ? "cancelled" : "denied",
          error,
          sasWords: frozenWords([])
        });
        this.#teardown();
        return;
      }
      default:
        throw new GhostIdError("SIGNALING_FAILED");
    }
  }

  #enqueueChannel(message: DataChannelControlMessage): void {
    this.#channelWork = this.#channelWork
      .then(() => this.#handleChannel(message))
      .catch((error: unknown) => this.#fail(error));
  }

  async #handleChannel(message: DataChannelControlMessage): Promise<void> {
    if (
      message.type === "ghostid.identity.transfer" &&
      (this.#snapshot.state === "compare-sas" || this.#snapshot.state === "waiting-for-approval")
    ) {
      if (this.#pendingEnvelope) throw new GhostIdError("TRANSFER_INVALID");
      this.#pendingEnvelope = message;
      return;
    }
    this.#assertState("receiving");
    if (message.type !== "ghostid.identity.transfer" || !this.#crypto || !this.#channel) {
      throw new GhostIdError("TRANSFER_INVALID");
    }
    const envelope = message as EncryptedIdentityEnvelope;
    if (envelope.aad.transferId !== this.#expectedTransferId)
      throw new GhostIdError("TRANSFER_INVALID");
    let dto: IdentityTransferDto;
    try {
      dto = await this.#crypto.decryptIdentity(envelope);
      this.#assertState("receiving");
      if (this.#abortController.signal.aborted) throw new GhostIdError("LINK_IMPORT_FAILED");
    } catch (error) {
      await this.#sendImportFailure(envelope, "INVALID_TRANSFER");
      throw error;
    }
    try {
      await this.#options.importIdentity(dto, this.#abortController.signal);
      if (this.#abortController.signal.aborted || terminalState(this.#snapshot.state)) {
        throw new GhostIdError("LINK_IMPORT_FAILED");
      }
    } catch (error) {
      const safe = safeError(error, this.#snapshot.sessionId);
      await this.#sendImportFailure(
        envelope,
        safe.code === "IDENTITY_EXISTS" ? "IDENTITY_EXISTS" : "LINK_IMPORT_FAILED"
      );
      throw safe;
    }
    this.#crypto.markIdentityImported(envelope.aad.transferId);
    const acknowledgement = this.#crypto.createImportAcknowledgement(envelope);
    this.#importedTransferId = envelope.aad.transferId;
    this.#importedIdentityId = dto.id;
    await this.#channel.send(acknowledgement);
  }

  async #sendImportFailure(
    envelope: EncryptedIdentityEnvelope,
    code: "IDENTITY_EXISTS" | "LINK_IMPORT_FAILED" | "INVALID_TRANSFER"
  ): Promise<void> {
    try {
      const failure = this.#crypto?.createImportFailure(envelope, code);
      if (failure && this.#channel) await this.#channel.send(failure);
    } catch {
      // A malformed envelope may not support an authenticated failure response.
    }
  }

  #maybeWaitingForApproval(): void {
    if (
      this.#snapshot.localSasConfirmed &&
      this.#snapshot.remoteSasConfirmed &&
      this.#snapshot.state !== "waiting-for-approval"
    ) {
      this.#update({ state: "waiting-for-approval" });
    }
  }

  #armTimeout(expiresAt: number): void {
    if (this.#timer !== undefined) this.#scheduler.clearTimeout(this.#timer);
    const delay = Math.max(0, expiresAt - this.#clock.now());
    this.#timer = this.#scheduler.setTimeout(() => {
      if (terminalState(this.#snapshot.state)) return;
      this.#sendAbort("TIMEOUT");
      this.#update({
        state: "timeout",
        error: new GhostIdError("TIMEOUT"),
        sasWords: frozenWords([])
      });
      this.#teardown();
    }, delay);
  }

  #sendAbort(code: PairAbortCode): void {
    try {
      this.#relay?.send({ v: PROTOCOL_VERSION, type: "pair.abort", code });
    } catch {
      // Teardown still proceeds when signaling is already unavailable.
    }
  }

  #fail(error: unknown): void {
    if (terminalState(this.#snapshot.state)) return;
    const safe = safeError(error, this.#snapshot.sessionId);
    this.#sendAbort(abortCodeFor(safe));
    this.#update({
      state: safe.code === "TIMEOUT" ? "timeout" : "error",
      error: safe,
      sasWords: frozenWords([])
    });
    this.#teardown();
  }

  #teardown(): void {
    if (this.#tearingDown) return;
    this.#tearingDown = true;
    if (this.#timer !== undefined) this.#scheduler.clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#abortController.abort();
    for (const unsubscribe of this.#unsubscribers.splice(0)) unsubscribe();
    this.#channel?.close();
    this.#peer?.close();
    this.#relay?.close();
    this.#crypto?.dispose();
    this.#keyAgreement?.dispose();
    this.#crypto = undefined;
    this.#keyAgreement = undefined;
    this.#channel = undefined;
    this.#peer = undefined;
    this.#relay = undefined;
    this.#pendingEnvelope = undefined;
    this.#expectedTransferId = undefined;
    this.#importedTransferId = undefined;
    this.#importedIdentityId = undefined;
    this.#pairingLink = undefined;
    this.#link = undefined;
  }

  #update(patch: Partial<Omit<JoinerPairingSnapshot, "role" | "revision">>): void {
    this.#snapshot = immutableJoinerSnapshot({
      ...this.#snapshot,
      ...patch,
      sasWords: patch.sasWords ?? this.#snapshot.sasWords,
      revision: this.#snapshot.revision + 1
    });
    for (const listener of [...this.#listeners]) {
      try {
        listener(this.#snapshot);
      } catch {
        // View listeners never alter protocol state.
      }
    }
  }

  #assertUsable(): void {
    if (this.#snapshot.state === "disposed") throw new GhostIdError("DISPOSED");
  }

  #assertState(...states: readonly JoinerPairingState[]): void {
    this.#assertUsable();
    if (!states.includes(this.#snapshot.state)) throw new GhostIdError("OPERATION_FAILED");
  }
}
