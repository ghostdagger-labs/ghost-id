import { describe, expect, test } from "bun:test";
import {
  PROTOCOL_VERSION,
  decodePairingLink,
  encodeBase64Url,
  encodePairingLink,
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

import { GhostIdError } from "../src/errors.js";
import {
  LiveJoinIdentityFlowController,
  LiveShareIdentityFlowController
} from "../src/pairing/flows.js";
import { X25519KeyAgreement } from "../src/pairing/crypto.js";
import type {
  PairingDataChannelPort,
  PairingRelayConnection,
  PairingRelayPort,
  PairingRtcPeerPort,
  PairingRtcPort,
  SelectedCandidatePairDiagnostic
} from "../src/pairing/ports.js";
import { AdminPairingCoordinator, JoinerPairingCoordinator } from "../src/pairing/session.js";
import type { Clock, IdentityTransferDto, RandomSource, Scheduler } from "../src/types.js";
import type { Vault } from "../src/vault.js";

const NOW = Date.UTC(2026, 8, 11, 12);
const SIGNALING_URL = "wss://relay.example.test/v1/ws";

function token(value: number): string {
  return encodeBase64Url(new Uint8Array(32).fill(value));
}

function fingerprint(value: string): DtlsFingerprint {
  return { algorithm: "sha-256", value: Array.from({ length: 32 }, () => value).join(":") };
}

const ADMIN_FINGERPRINT = fingerprint("AA");
const JOINER_FINGERPRINT = fingerprint("BB");

function dto(): IdentityTransferDto {
  return {
    v: 1,
    id: `identity_${"A".repeat(64)}`,
    fingerprint: "A1B2C3D4",
    publicKey: `02${"AB".repeat(32)}`,
    label: "Linked identity",
    metadata: { purpose: "pairing-test" },
    createdAt: "2026-09-11T12:00:00.000Z",
    keystore: "{}"
  };
}

class FixedRandom implements RandomSource {
  constructor(private readonly value: number) {}
  bytes(length: number): Uint8Array {
    return new Uint8Array(length).fill(this.value);
  }
}

class FakeRelayConnection implements PairingRelayConnection {
  readonly #listeners = new Set<(message: RelayServerMessage) => void>();
  readonly #closeListeners = new Set<() => void>();
  readonly #queue: RelayServerMessage[] = [];
  closed = false;
  peerConnected = false;

  constructor(
    private readonly owner: FakeRelay,
    readonly role: RelayRole,
    readonly sessionId: string,
    readonly expiresAt: number
  ) {}

  send(message: RelayRoutableMessage): void {
    if (this.closed) throw new GhostIdError("SIGNALING_FAILED");
    this.owner.route(this, message);
  }

  subscribe(listener: (message: RelayServerMessage) => void): () => void {
    this.#listeners.add(listener);
    for (const message of this.#queue.splice(0)) listener(message);
    return () => this.#listeners.delete(listener);
  }

  onClose(listener: () => void): () => void {
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const listener of [...this.#closeListeners]) listener();
    this.#listeners.clear();
    this.#closeListeners.clear();
  }

  deliver(message: RelayServerMessage): void {
    if (this.closed) return;
    if (this.#listeners.size === 0) this.#queue.push(message);
    else for (const listener of [...this.#listeners]) listener(message);
  }
}

class FakeRelay implements PairingRelayPort {
  readonly connections = new Map<RelayRole, FakeRelayConnection>();
  readonly confirmations = new Set<RelayRole>();
  readonly transferIds = new Set<string>();
  readonly completedTransferIds = new Set<string>();
  connectCount = 0;
  transformForwardedMessage?: (
    role: RelayRole,
    message: RelayRoutableMessage
  ) => RelayRoutableMessage;
  iceServers: IceConfigurationResponse["iceServers"] = [];
  readonly session: CreateSessionResponse;

  constructor(private readonly now = NOW) {
    this.session = {
      v: PROTOCOL_VERSION,
      type: "session.created",
      sessionId: token(10),
      adminCapability: token(11),
      joinCapability: token(12),
      expiresAt: now + 300_000
    };
  }

  async createSession(
    _url: string,
    _appId: string,
    ttlMs = 300_000
  ): Promise<CreateSessionResponse> {
    return { ...this.session, expiresAt: this.now + ttlMs };
  }

  async requestIce(): Promise<IceConfigurationResponse> {
    return {
      v: PROTOCOL_VERSION,
      type: "session.ice",
      iceServers: structuredClone(this.iceServers),
      iceTransportPolicy: "all",
      expiresAt: this.session.expiresAt
    };
  }

  async connect(
    _url: string,
    sessionId: string,
    role: RelayRole,
    capability: string
  ): Promise<PairingRelayConnection> {
    this.connectCount += 1;
    if (sessionId !== this.session.sessionId) throw new GhostIdError("SIGNALING_FAILED");
    const expected = role === "admin" ? this.session.adminCapability : this.session.joinCapability;
    if (capability !== expected) throw new GhostIdError("SIGNALING_FAILED");
    const connection = new FakeRelayConnection(this, role, sessionId, this.session.expiresAt);
    const peerRole = role === "admin" ? "joiner" : "admin";
    const peer = this.connections.get(peerRole);
    connection.peerConnected = Boolean(peer && !peer.closed);
    this.connections.set(role, connection);
    if (peer && !peer.closed) {
      peer.peerConnected = true;
      queueMicrotask(() => {
        peer.deliver({ v: 1, type: "relay.peer", role, state: "connected" });
        connection.deliver({ v: 1, type: "relay.peer", role: peerRole, state: "connected" });
      });
    }
    return connection;
  }

  route(sender: FakeRelayConnection, message: RelayRoutableMessage): void {
    if (message.type === "pair.confirmed") {
      if (message.role !== sender.role) throw new GhostIdError("SIGNALING_FAILED");
      this.confirmations.add(sender.role);
    }
    if (message.type === "pair.complete") {
      if (sender.role !== "admin" || !this.transferIds.has(message.transferId)) {
        throw new GhostIdError("SIGNALING_FAILED");
      }
      this.completedTransferIds.add(message.transferId);
      for (const connection of this.connections.values()) {
        if (!connection.closed) {
          connection.deliver({
            v: PROTOCOL_VERSION,
            type: "relay.session.completed",
            transferId: message.transferId
          });
        }
      }
      queueMicrotask(() => {
        for (const connection of this.connections.values()) connection.close();
      });
      return;
    }
    if (message.type === "transfer.approved") {
      if (!this.confirmations.has("admin") || !this.confirmations.has("joiner")) {
        throw new GhostIdError("PAIR_SAS_REJECTED");
      }
      if (this.transferIds.has(message.transferId)) throw new GhostIdError("TRANSFER_INVALID");
      this.transferIds.add(message.transferId);
    }
    const peerRole = sender.role === "admin" ? "joiner" : "admin";
    const peer = this.connections.get(peerRole);
    if (!peer || peer.closed) throw new GhostIdError("SIGNALING_FAILED");
    const forwarded: RelayServerMessage = {
      v: PROTOCOL_VERSION,
      type: "relay.forward",
      from: sender.role,
      message: this.transformForwardedMessage?.(sender.role, structuredClone(message)) ?? message
    };
    queueMicrotask(() => peer.deliver(forwarded));
  }

  disconnect(role: RelayRole): void {
    const connection = this.connections.get(role);
    if (!connection) return;
    connection.close();
    const peerRole = role === "admin" ? "joiner" : "admin";
    const peer = this.connections.get(peerRole);
    if (peer && !peer.closed) {
      peer.peerConnected = false;
      queueMicrotask(() =>
        peer.deliver({ v: PROTOCOL_VERSION, type: "relay.peer", role, state: "disconnected" })
      );
    }
  }
}

class DeferredCreateRelay extends FakeRelay {
  readonly #pendingSession: Promise<CreateSessionResponse>;
  #resolveSession!: (session: CreateSessionResponse) => void;

  constructor() {
    super();
    this.#pendingSession = new Promise((resolve) => {
      this.#resolveSession = resolve;
    });
  }

  override async createSession(): Promise<CreateSessionResponse> {
    return this.#pendingSession;
  }

  releaseSession(): void {
    this.#resolveSession({ ...this.session });
  }
}

class FakeDataChannel implements PairingDataChannelPort {
  readonly ordered = true as const;
  readonly #listeners = new Set<(message: DataChannelControlMessage) => void>();
  readonly #closeListeners = new Set<() => void>();
  readonly #queue: DataChannelControlMessage[] = [];
  peer?: FakeDataChannel;
  closed = false;

  async ready(): Promise<void> {}

  async send(message: DataChannelControlMessage): Promise<void> {
    if (this.closed || !this.peer) throw new GhostIdError("WEBRTC_FAILED");
    const copy = structuredClone(message);
    await Promise.resolve();
    this.peer.deliver(copy);
  }

  subscribe(listener: (message: DataChannelControlMessage) => void): () => void {
    this.#listeners.add(listener);
    for (const message of this.#queue.splice(0)) listener(message);
    return () => this.#listeners.delete(listener);
  }

  onClose(listener: () => void): () => void {
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const listener of [...this.#closeListeners]) listener();
    this.#listeners.clear();
    this.#closeListeners.clear();
    this.#queue.length = 0;
  }

  private deliver(message: DataChannelControlMessage): void {
    if (this.closed) return;
    if (this.#listeners.size === 0) this.#queue.push(message);
    else for (const listener of [...this.#listeners]) listener(message);
  }
}

class FakeRtcPeer implements PairingRtcPeerPort {
  readonly #iceListeners = new Set<(candidate: IceCandidate | null) => void>();
  closed = false;

  constructor(
    readonly role: RelayRole,
    private readonly network: FakeRtc
  ) {}

  createOrderedDataChannel(): PairingDataChannelPort {
    if (this.role !== "admin") throw new GhostIdError("WEBRTC_FAILED");
    this.network.adminChannel ??= new FakeDataChannel();
    return this.network.adminChannel;
  }

  async receiveOrderedDataChannel(): Promise<PairingDataChannelPort> {
    if (this.role !== "joiner" || !this.network.adminChannel)
      throw new GhostIdError("WEBRTC_FAILED");
    const joiner = new FakeDataChannel();
    this.network.adminChannel.peer = joiner;
    joiner.peer = this.network.adminChannel;
    this.network.joinerChannel = joiner;
    return joiner;
  }

  async createOffer(): Promise<{
    description: SessionDescription & { type: "offer" };
    fingerprint: DtlsFingerprint;
  }> {
    return { description: { type: "offer", sdp: "fake-offer" }, fingerprint: ADMIN_FINGERPRINT };
  }

  async acceptOffer(
    description: SessionDescription & { type: "offer" },
    suppliedFingerprint: DtlsFingerprint
  ): Promise<void> {
    if (description.sdp !== "fake-offer" || suppliedFingerprint.value !== ADMIN_FINGERPRINT.value) {
      throw new GhostIdError("WEBRTC_FAILED");
    }
  }

  async createAnswer(): Promise<{
    description: SessionDescription & { type: "answer" };
    fingerprint: DtlsFingerprint;
  }> {
    return { description: { type: "answer", sdp: "fake-answer" }, fingerprint: JOINER_FINGERPRINT };
  }

  async acceptAnswer(
    description: SessionDescription & { type: "answer" },
    suppliedFingerprint: DtlsFingerprint
  ): Promise<void> {
    if (
      description.sdp !== "fake-answer" ||
      suppliedFingerprint.value !== JOINER_FINGERPRINT.value
    ) {
      throw new GhostIdError("WEBRTC_FAILED");
    }
  }

  async addRemoteIceCandidate(candidate: IceCandidate | null): Promise<void> {
    void candidate;
  }

  onLocalIceCandidate(listener: (candidate: IceCandidate | null) => void): () => void {
    this.#iceListeners.add(listener);
    return () => this.#iceListeners.delete(listener);
  }

  async getSelectedCandidatePair(): Promise<SelectedCandidatePairDiagnostic> {
    return { localCandidateType: "relay", remoteCandidateType: "relay" };
  }

  close(): void {
    this.closed = true;
    this.#iceListeners.clear();
  }
}

class FakeRtc implements PairingRtcPort {
  adminChannel?: FakeDataChannel;
  joinerChannel?: FakeDataChannel;
  readonly peers: FakeRtcPeer[] = [];
  readonly configurations: IceConfigurationResponse[] = [];

  createPeer(role: RelayRole, configuration: IceConfigurationResponse): PairingRtcPeerPort {
    this.configurations.push(structuredClone(configuration));
    const peer = new FakeRtcPeer(role, this);
    this.peers.push(peer);
    return peer;
  }
}

class ManualScheduler implements Scheduler {
  readonly callbacks = new Map<number, () => void>();
  #next = 1;
  setTimeout(callback: () => void): unknown {
    const id = this.#next++;
    this.callbacks.set(id, callback);
    return id;
  }
  clearTimeout(handle: unknown): void {
    this.callbacks.delete(handle as number);
  }
  fireAll(): void {
    for (const callback of [...this.callbacks.values()]) callback();
  }
}

const clock: Clock = { now: () => NOW };

function adminOptions(relay: FakeRelay, rtc: FakeRtc, scheduler?: Scheduler) {
  return {
    appId: "com.example.ghostid",
    appContext: "desktop:live",
    signalingUrl: SIGNALING_URL,
    relay,
    rtc,
    random: new FixedRandom(1),
    clock,
    ...(scheduler ? { scheduler } : {})
  };
}

function joinerOptions(
  pairingLink: string,
  relay: FakeRelay,
  rtc: FakeRtc,
  importIdentity: (value: IdentityTransferDto, signal: AbortSignal) => Promise<void>
) {
  return {
    appId: "com.example.ghostid",
    appContext: "desktop:live",
    pairingLink,
    allowedSignalingUrls: [SIGNALING_URL],
    deviceName: "Joiner laptop",
    appName: "GhostID tests",
    relay,
    rtc,
    importIdentity,
    random: new FixedRandom(2),
    clock
  };
}

async function waitFor(check: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for pairing state.");
    await new Promise<void>((resolve) => setTimeout(resolve, 1));
  }
}

describe("live admin/joiner pairing coordinators", () => {
  test("does not resume setup after cancellation when a port ignores its AbortSignal", async () => {
    const relay = new DeferredCreateRelay();
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));

    const starting = admin.start();
    admin.cancel();
    relay.releaseSession();

    await expect(starting).rejects.toBeInstanceOf(GhostIdError);
    expect(admin.snapshot().state).toBe("cancelled");
    expect(relay.connectCount).toBe(0);
    expect(rtc.peers).toHaveLength(0);
  });

  test("requires dual SAS confirmation and waits for durable import before authenticated ACK", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const pairingLink = await admin.start();

    let imported: IdentityTransferDto | undefined;
    let releaseImport!: () => void;
    let reportImportStarted!: () => void;
    const importStarted = new Promise<void>((resolve) => (reportImportStarted = resolve));
    const importGate = new Promise<void>((resolve) => (releaseImport = resolve));
    const joiner = new JoinerPairingCoordinator(
      joinerOptions(pairingLink, relay, rtc, async (value) => {
        imported = value;
        reportImportStarted();
        await importGate;
      })
    );
    await joiner.start();
    await waitFor(
      () => admin.snapshot().state === "compare-sas" && joiner.snapshot().state === "compare-sas"
    );
    expect(admin.snapshot().sasWords).toEqual(joiner.snapshot().sasWords);
    expect(admin.snapshot().sasWords).toHaveLength(4);

    admin.confirmSas(true);
    expect(admin.snapshot().state).toBe("compare-sas");
    joiner.confirmSas(true);
    await waitFor(
      () =>
        admin.snapshot().state === "ready-to-transfer" &&
        joiner.snapshot().state === "waiting-for-approval"
    );

    await admin.transferIdentity(dto());
    await importStarted;
    expect(imported).toEqual(dto());
    expect(admin.snapshot().state).toBe("transferring");
    expect(joiner.snapshot().state).toBe("receiving");
    expect(relay.completedTransferIds.size).toBe(0);

    releaseImport();
    await waitFor(
      () => admin.snapshot().state === "success" && joiner.snapshot().state === "saved-locked"
    );
    expect(joiner.snapshot().importedIdentityId).toBe(dto().id);
    expect(relay.confirmations).toEqual(new Set(["admin", "joiner"]));
    expect(relay.transferIds.size).toBe(1);
    expect(relay.completedTransferIds).toEqual(relay.transferIds);
    expect(rtc.peers.every((peer) => peer.closed)).toBe(true);
    expect(admin.snapshot().pairingLink).toBeUndefined();
  });

  test("returns an authenticated IDENTITY_EXISTS failure without overwriting", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const pairingLink = await admin.start();
    const joiner = new JoinerPairingCoordinator(
      joinerOptions(pairingLink, relay, rtc, async () => {
        throw new GhostIdError("IDENTITY_EXISTS");
      })
    );
    await joiner.start();
    await waitFor(
      () => admin.snapshot().state === "compare-sas" && joiner.snapshot().state === "compare-sas"
    );
    admin.confirmSas(true);
    joiner.confirmSas(true);
    await waitFor(() => admin.snapshot().state === "ready-to-transfer");
    await admin.transferIdentity(dto());
    await waitFor(() => admin.snapshot().state === "error" && joiner.snapshot().state === "error");
    expect(admin.snapshot().error?.code).toBe("IDENTITY_EXISTS");
    expect(joiner.snapshot().error?.code).toBe("IDENTITY_EXISTS");
  });

  test("aborts a pending durable import and never sends completion after cancellation", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const link = await admin.start();
    let importSignal: AbortSignal | undefined;
    let releaseImport!: () => void;
    const importGate = new Promise<void>((resolve) => (releaseImport = resolve));
    const joiner = new JoinerPairingCoordinator(
      joinerOptions(link, relay, rtc, async (_value, signal) => {
        importSignal = signal;
        await importGate;
      })
    );
    await joiner.start();
    await waitFor(
      () => admin.snapshot().state === "compare-sas" && joiner.snapshot().state === "compare-sas"
    );
    admin.confirmSas(true);
    joiner.confirmSas(true);
    await waitFor(() => admin.snapshot().state === "ready-to-transfer");
    await admin.transferIdentity(dto());
    await waitFor(() => importSignal !== undefined);

    joiner.cancel();
    expect(importSignal?.aborted).toBe(true);
    releaseImport();
    await waitFor(() => admin.snapshot().state === "cancelled");
    expect(joiner.snapshot().state).toBe("cancelled");
    expect(relay.completedTransferIds.size).toBe(0);
  });

  test("rejects a SAS mismatch on both peers and tears down", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const link = await admin.start();
    const joiner = new JoinerPairingCoordinator(
      joinerOptions(link, relay, rtc, async () => undefined)
    );
    await joiner.start();
    await waitFor(
      () => admin.snapshot().state === "compare-sas" && joiner.snapshot().state === "compare-sas"
    );
    joiner.confirmSas(false);
    await waitFor(() => admin.snapshot().state === "denied");
    expect(joiner.snapshot().state).toBe("denied");
    expect(rtc.peers.every((peer) => peer.closed)).toBe(true);
  });

  test("detects signaling-only joiner-key substitution through different SAS words", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const attackerJoiner = X25519KeyAgreement.generate(new FixedRandom(42));
    relay.transformForwardedMessage = (role, message) => {
      if (role === "joiner" && message.type === "pair.join") {
        return { ...message, joinerPublicKey: attackerJoiner.publicKeyBase64Url() };
      }
      return message;
    };

    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const honestLink = await admin.start();
    const joiner = new JoinerPairingCoordinator(
      joinerOptions(honestLink, relay, rtc, async () => undefined)
    );

    try {
      await joiner.start();
      await waitFor(
        () => admin.snapshot().state === "compare-sas" && joiner.snapshot().state === "compare-sas"
      );
      expect(admin.snapshot().sasWords).not.toEqual(joiner.snapshot().sasWords);

      joiner.confirmSas(false);
      await waitFor(() => admin.snapshot().state === "denied");
      expect(joiner.snapshot().error?.code).toBe("PAIR_SAS_REJECTED");
      expect(admin.snapshot().error?.code).toBe("PAIR_SAS_REJECTED");
      expect(relay.transferIds.size).toBe(0);
      expect(rtc.peers.every((peer) => peer.closed)).toBe(true);
    } finally {
      attackerJoiner.dispose();
      admin.dispose();
      joiner.dispose();
    }
  });

  test("rejects a relay-forged SAS confirmation before transfer approval", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const link = await admin.start();
    const joiner = new JoinerPairingCoordinator(
      joinerOptions(link, relay, rtc, async () => undefined)
    );
    await joiner.start();
    await waitFor(
      () => admin.snapshot().state === "compare-sas" && joiner.snapshot().state === "compare-sas"
    );

    relay.connections.get("admin")?.deliver({
      v: PROTOCOL_VERSION,
      type: "relay.forward",
      from: "joiner",
      message: {
        v: PROTOCOL_VERSION,
        type: "pair.confirmed",
        role: "joiner",
        sessionId: relay.session.sessionId,
        transcriptDigest: token(90),
        authenticator: token(91)
      }
    });
    await waitFor(() => admin.snapshot().state === "error");
    expect(admin.snapshot().error?.code).toBe("PAIR_COMMITMENT_MISMATCH");
    expect(admin.snapshot().remoteSasConfirmed).toBe(false);
    expect(rtc.peers.every((peer) => peer.closed)).toBe(true);
  });

  test("rejects cross-app and non-allowlisted relay links before connecting", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const link = await admin.start();
    const connectionsBefore = relay.connectCount;

    const wrongApp = new JoinerPairingCoordinator({
      ...joinerOptions(link, relay, rtc, async () => undefined),
      appId: "com.other.application"
    });
    await expect(wrongApp.start()).rejects.toEqual(
      expect.objectContaining({ code: "PAIR_COMMITMENT_MISMATCH" })
    );
    expect(relay.connectCount).toBe(connectionsBefore);

    const wrongRelayPayload = decodePairingLink(link, { now: NOW });
    const wrongRelayLink = encodePairingLink({
      ...wrongRelayPayload,
      signalingUrl: "wss://other.example.test/v1/ws"
    });
    const wrongRelay = new JoinerPairingCoordinator(
      joinerOptions(wrongRelayLink, relay, rtc, async () => undefined)
    );
    await expect(wrongRelay.start()).rejects.toEqual(
      expect.objectContaining({ code: "SIGNALING_FAILED" })
    );
    expect(relay.connectCount).toBe(connectionsBefore);
    admin.dispose();
  });

  test("verifies the committed admin key before showing SAS words", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const link = await admin.start();
    const parsed = decodePairingLink(link, { now: NOW });
    const tampered = encodePairingLink({ ...parsed, adminCommitment: token(99) });
    const joiner = new JoinerPairingCoordinator(
      joinerOptions(tampered, relay, rtc, async () => undefined)
    );
    await joiner.start();
    await waitFor(() => joiner.snapshot().state === "error");
    expect(joiner.snapshot().error?.code).toBe("PAIR_COMMITMENT_MISMATCH");
    expect(joiner.snapshot().sasWords).toEqual([]);
  });

  test("uses the injected scheduler for five-minute terminal teardown", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const scheduler = new ManualScheduler();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc, scheduler));
    await admin.start();
    expect(scheduler.callbacks.size).toBe(1);
    scheduler.fireAll();
    expect(admin.snapshot().state).toBe("timeout");
    expect(admin.snapshot().error?.code).toBe("TIMEOUT");
    expect(admin.snapshot().pairingLink).toBeUndefined();
    expect(rtc.peers.every((peer) => peer.closed)).toBe(true);
    admin.dispose();
    admin.dispose();
  });

  test("merges validated static ICE entries after relay-issued configuration", async () => {
    const relay = new FakeRelay();
    relay.iceServers = [{ urls: "stun:relay.example.test:3478" }];
    const rtc = new FakeRtc();
    const duplicate = { urls: "stun:relay.example.test:3478" };
    const extra = { urls: ["stun:static.example.test:3478"] };
    const admin = new AdminPairingCoordinator({
      ...adminOptions(relay, rtc),
      staticIceServers: [duplicate, extra]
    });
    extra.urls[0] = "stun:mutated.example.test:3478";
    await admin.start();
    expect(rtc.configurations[0]?.iceServers).toEqual([
      { urls: "stun:relay.example.test:3478" },
      { urls: ["stun:static.example.test:3478"] }
    ]);
    admin.dispose();
  });

  test("uses a local five-minute link deadline across small relay clock skew", async () => {
    const relay = new FakeRelay(NOW + 50);
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const link = await admin.start();
    expect(decodePairingLink(link, { now: NOW }).expiresAt).toBe(NOW + 300_000);
    expect(admin.snapshot().expiresAt).toBe(NOW + 300_000);
    admin.dispose();
  });

  test("fails both sides on peer disconnect instead of attempting unsafe reconnect", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const admin = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const link = await admin.start();
    const joiner = new JoinerPairingCoordinator(
      joinerOptions(link, relay, rtc, async () => undefined)
    );
    await joiner.start();
    await waitFor(
      () => admin.snapshot().state === "compare-sas" && joiner.snapshot().state === "compare-sas"
    );

    const exposed = admin.snapshot();
    expect(() => {
      (exposed.joiner as { deviceName: string }).deviceName = "mutated";
    }).toThrow();
    expect(() => (exposed.sasWords as string[]).push("mutated")).toThrow();
    expect(admin.snapshot().joiner?.deviceName).toBe("Joiner laptop");
    expect(admin.snapshot().joiner?.appContext).toBe("desktop:live");

    relay.disconnect("joiner");
    await waitFor(() => admin.snapshot().state === "error" && joiner.snapshot().state === "error");
    expect(admin.snapshot().error).toEqual(
      expect.objectContaining({ code: "SIGNALING_FAILED", retryable: true })
    );
    expect(joiner.snapshot().error).toEqual(
      expect.objectContaining({ code: "SIGNALING_FAILED", retryable: true })
    );

    const reconnect = new JoinerPairingCoordinator(
      joinerOptions(link, relay, rtc, async () => undefined)
    );
    await expect(reconnect.start()).rejects.toEqual(
      expect.objectContaining({ code: "SIGNALING_FAILED" })
    );
    expect(reconnect.snapshot().sasWords).toEqual([]);
  });

  test("exposes relay-only selected-pair diagnostics without candidate addresses", async () => {
    const rtc = new FakeRtc();
    const peer = rtc.createPeer("admin", {
      v: 1,
      type: "session.ice",
      iceServers: [],
      iceTransportPolicy: "relay",
      expiresAt: NOW + 300_000
    });
    expect(await peer.getSelectedCandidatePair()).toEqual({
      localCandidateType: "relay",
      remoteCandidateType: "relay"
    });
  });
});

describe("flow-compatible live pairing adapters", () => {
  test("maps headless Vue actions while keeping joiner unlock local and post-ACK", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const identity = dto();
    let exportCount = 0;
    let imported = false;
    let unlockedWith: string | undefined;
    const shareVault = {
      async exportIdentityTransfer(identityId?: string) {
        expect(identityId).toBe(identity.id);
        exportCount += 1;
        return identity;
      }
    } as unknown as Vault;
    const joinVault = {
      async importLinkedIdentity(value: IdentityTransferDto) {
        expect(value).toEqual(identity);
        imported = true;
        const { v: _version, ...stored } = value;
        void _version;
        return stored;
      },
      async getIdentity(identityId: string) {
        expect(identityId).toBe(identity.id);
        return {
          id: identity.id,
          fingerprint: identity.fingerprint,
          publicKey: identity.publicKey,
          label: identity.label,
          metadata: identity.metadata,
          createdAt: identity.createdAt,
          locked: true
        };
      },
      async unlock(identityId: string, password: string) {
        expect(identityId).toBe(identity.id);
        unlockedWith = password;
      }
    } as unknown as Vault;

    const adminCoordinator = new AdminPairingCoordinator(adminOptions(relay, rtc));
    const share = new LiveShareIdentityFlowController(identity.id, shareVault, adminCoordinator);
    const join = new LiveJoinIdentityFlowController(
      joinVault,
      (pairingLink, importIdentity) =>
        new JoinerPairingCoordinator(joinerOptions(pairingLink, relay, rtc, importIdentity))
    );

    await share.begin();
    expect(share.snapshot().state).toBe("share-code");
    expect(share.snapshot().shareKey?.startsWith("ghostid://link/v1/")).toBe(true);
    expect(share.snapshot().expiresAt).toBeGreaterThan(0);
    await join.connect(share.snapshot().shareKey!);
    await waitFor(
      () => share.snapshot().state === "review-device" && join.snapshot().state === "compare-words"
    );
    expect(share.snapshot().sasWords).toEqual(join.snapshot().sasWords);
    expect(join.snapshot().expiresAt).toBe(share.snapshot().expiresAt);
    expect(share.snapshot().appContext).toBe("desktop:live");

    share.affirmWordsMatch(true);
    join.affirmWordsMatch(true);
    join.beginReceiving();
    await waitFor(() => join.snapshot().awaitingApproval === true);
    expect(join.snapshot().state).toBe("compare-words");
    expect(join.snapshot().awaitingApproval).toBe(true);
    expect(join.snapshot().busy).toBe(true);
    const approval = share.approve();
    await approval;
    await waitFor(
      () => share.snapshot().state === "success" && join.snapshot().state === "join-unlock"
    );
    expect(exportCount).toBe(1);
    expect(imported).toBe(true);
    expect(unlockedWith).toBeUndefined();
    expect(share.snapshot().importAcknowledged).toBe(true);
    expect(join.snapshot().identity?.locked).toBe(true);

    await join.unlock("local original password");
    expect(join.snapshot().state).toBe("success");
    expect(unlockedWith).toBe("local original password");
    share.dispose();
    join.dispose();
    share.dispose();
    join.dispose();
  });

  test("aborts a deferred local unlock and never transitions after cancellation", async () => {
    const relay = new FakeRelay();
    const rtc = new FakeRtc();
    const identity = dto();
    let unlockSignal: AbortSignal | undefined;
    let finishUnlock!: () => void;
    const unlockGate = new Promise<void>((resolve) => (finishUnlock = resolve));
    const shareVault = {
      exportIdentityTransfer: async () => identity
    } as unknown as Vault;
    const joinVault = {
      async importLinkedIdentity(value: IdentityTransferDto, signal?: AbortSignal) {
        expect(value).toEqual(identity);
        expect(signal?.aborted).toBe(false);
        const { v: _version, ...stored } = value;
        void _version;
        return stored;
      },
      async getIdentity() {
        return {
          id: identity.id,
          fingerprint: identity.fingerprint,
          publicKey: identity.publicKey,
          label: identity.label,
          metadata: identity.metadata,
          createdAt: identity.createdAt,
          locked: true
        };
      },
      async unlock(_identityId: string, _password: string, signal?: AbortSignal) {
        unlockSignal = signal;
        await unlockGate;
      }
    } as unknown as Vault;

    const share = new LiveShareIdentityFlowController(
      identity.id,
      shareVault,
      new AdminPairingCoordinator(adminOptions(relay, rtc))
    );
    const join = new LiveJoinIdentityFlowController(
      joinVault,
      (pairingLink, importIdentity) =>
        new JoinerPairingCoordinator(joinerOptions(pairingLink, relay, rtc, importIdentity))
    );
    await share.begin();
    await join.connect(share.snapshot().shareKey!);
    await waitFor(
      () => share.snapshot().state === "review-device" && join.snapshot().state === "compare-words"
    );
    share.affirmWordsMatch(true);
    const approval = share.approve();
    join.affirmWordsMatch(true);
    join.beginReceiving();
    await approval;
    await waitFor(() => join.snapshot().state === "join-unlock");

    const unlock = join.unlock("local password");
    await waitFor(() => unlockSignal !== undefined);
    join.cancel();
    expect(unlockSignal?.aborted).toBe(true);
    expect(join.snapshot().state).toBe("cancelled");
    finishUnlock();
    await unlock;
    expect(join.snapshot().state).toBe("cancelled");
    share.dispose();
    join.dispose();
  });
});
