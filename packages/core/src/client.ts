import { GhostIdError } from "./errors.js";
import type { GhostIdEvent, GhostIdListener } from "./events.js";
import {
  IdentityExperience,
  type GhostIdExperienceCoordinator,
  type GhostIdExperienceRequest,
  type GhostIdExperienceOptions
} from "./experience.js";
import {
  BootFlowController,
  CreateIdentityFlowController,
  type CreateFlowOptions,
  ManagementFlowController,
  RestoreIdentityFlowController,
  UnlockFlowController
} from "./flows.js";
import {
  LiveJoinIdentityFlowController,
  LiveShareIdentityFlowController
} from "./pairing/flows.js";
import {
  BrowserPairingRelay,
  BrowserPairingRtc,
  type PairingRelayPort,
  type PairingRtcPort
} from "./pairing/ports.js";
import { AdminPairingCoordinator, JoinerPairingCoordinator } from "./pairing/session.js";
import type {
  GhostIdConfig,
  GhostIdSnapshot,
  LifecycleEventSource,
  LinkingConfig,
  SignMessageInput,
  VerifyMessageInput
} from "./types.js";
import { deepClone, deepFreeze } from "./utils.js";
import { IdentityVault, type Vault } from "./vault.js";

export interface GhostIdClient {
  readonly vault: Vault;
  readonly capabilities: Readonly<{ linking: boolean }>;
  ready(): Promise<void>;
  snapshot(): Readonly<GhostIdSnapshot>;
  subscribe(listener: GhostIdListener): () => void;
  recordActivity(): void;
  signMessage(input: SignMessageInput): Promise<string>;
  verifyMessage(input: VerifyMessageInput): Promise<boolean>;
  createBootFlow(): BootFlowController;
  createIdentityFlow(options?: CreateFlowOptions): CreateIdentityFlowController;
  createRestoreFlow(): RestoreIdentityFlowController;
  createUnlockFlow(identityId?: string): Promise<UnlockFlowController>;
  createManagementFlow(identityId?: string): Promise<ManagementFlowController>;
  createShareFlow(identityId?: string): LiveShareIdentityFlowController;
  createJoinFlow(): LiveJoinIdentityFlowController;
  createExperience(
    request?: GhostIdExperienceRequest,
    options?: GhostIdExperienceOptions
  ): GhostIdExperienceCoordinator;
  dispose(): void;
}

interface DisposableFlow {
  dispose(): void;
}

interface FlowTrackingCleanup {
  unsubscribe: () => void;
  readonly restoreDispose: () => void;
  snapshot?: Readonly<{
    readonly flow: string;
    readonly state: string;
    readonly identityId?: string;
    readonly identity?: { readonly id?: string };
  }>;
}

function isTerminalFlowSnapshot(snapshot: {
  readonly flow: string;
  readonly state: string;
}): boolean {
  switch (snapshot.flow) {
    case "boot":
      return snapshot.state === "complete";
    case "create":
    case "restore":
      return ["complete", "cancelled", "error"].includes(snapshot.state);
    case "unlock":
      return ["complete", "cancelled"].includes(snapshot.state);
    case "management":
      // A completed management controller may be reopened for another action.
      return snapshot.state === "cancelled";
    case "share":
    case "join":
      return ["success", "denied", "cancelled", "timeout", "error"].includes(snapshot.state);
    default:
      return false;
  }
}

class GhostIdClientImpl implements GhostIdClient {
  readonly vault: IdentityVault;
  readonly capabilities: Readonly<{ linking: boolean }>;
  readonly #wordCount: 12 | 24;
  #experience?: IdentityExperience;
  readonly #listeners = new Set<GhostIdListener>();
  readonly #activeFlows = new Set<DisposableFlow>();
  readonly #flowTracking = new Map<DisposableFlow, FlowTrackingCleanup>();
  readonly #unsubscribeVault: () => void;
  readonly #appId: string;
  readonly #linking?: LinkingConfig;
  readonly #clock: GhostIdConfig["clock"];
  readonly #scheduler: GhostIdConfig["scheduler"];
  readonly #lifecycleSource?: LifecycleEventSource;
  readonly #lockOnHidden: boolean;
  readonly #lockOnNavigateAway: boolean;
  readonly #visibilityListener: EventListener;
  readonly #navigationListener: EventListener;
  #pairingRelay?: PairingRelayPort;
  #pairingRtc?: PairingRtcPort;
  #snapshot: GhostIdSnapshot = Object.freeze({
    status: "booting",
    identities: Object.freeze([]),
    revision: 0
  });
  #ready?: Promise<void>;
  #refreshTail: Promise<void> = Promise.resolve();
  #disposed = false;

  constructor(config: GhostIdConfig) {
    this.vault = new IdentityVault(config);
    this.capabilities = Object.freeze({ linking: Boolean(config.linking?.relayUrls.length) });
    this.#wordCount = config.wordCount ?? 12;
    this.#appId = config.appId;
    this.#clock = config.clock;
    this.#scheduler = config.scheduler;
    this.#linking = config.linking
      ? Object.freeze({
          ...config.linking,
          relayUrls: Object.freeze([...config.linking.relayUrls]),
          ...(config.linking.iceServers
            ? { iceServers: Object.freeze([...config.linking.iceServers]) }
            : {})
        })
      : undefined;
    this.#lockOnHidden = config.lifecycle?.lockOnHidden ?? false;
    this.#lockOnNavigateAway = config.lifecycle?.lockOnNavigateAway ?? false;
    this.#lifecycleSource =
      this.#lockOnHidden || this.#lockOnNavigateAway
        ? (config.lifecycle?.source ?? defaultLifecycleSource())
        : undefined;
    this.#visibilityListener = () => {
      if (this.#lifecycleSource?.visibilityState === "hidden") {
        this.#experience?.interrupt();
        this.#disposeActiveFlows();
      }
    };
    this.#navigationListener = () => {
      this.#experience?.interrupt();
      this.#disposeActiveFlows();
    };
    if (this.#lockOnHidden) {
      this.#lifecycleSource?.addEventListener("visibilitychange", this.#visibilityListener);
    }
    if (this.#lockOnNavigateAway) {
      this.#lifecycleSource?.addEventListener("pagehide", this.#navigationListener);
    }
    this.#unsubscribeVault = this.vault.subscribe((event) => {
      this.#experience?.handleVaultEvent(event);
      if (
        event.type === "LOCKED" ||
        (event.type === "VAULT_INVALIDATED" && event.action !== "updated")
      ) {
        this.#disposeFlowsBoundToIdentity(event.identityId);
      }
      this.#refreshTail = this.#refreshTail.then(() => this.#refresh(event));
    });
  }

  ready(): Promise<void> {
    this.#assertUsable();
    if (!this.#ready) {
      this.#snapshot = deepFreeze({
        ...this.#snapshot,
        status: "booting",
        lastError: undefined,
        revision: this.#snapshot.revision + 1
      });
      this.#notify();
      this.#ready = this.vault
        .initialize()
        .then(async () => {
          await this.#refreshTail;
          await this.#refresh();
          if (this.#snapshot.status === "error") throw this.#snapshot.lastError;
        })
        .catch((error: unknown) => {
          this.#ready = undefined;
          if (!this.#disposed) {
            this.#snapshot = deepFreeze({
              ...this.#snapshot,
              status: "error",
              lastError:
                error instanceof GhostIdError
                  ? error
                  : new GhostIdError("OPERATION_FAILED", {
                      context: { operation: "initialize" },
                      retryable: true
                    }),
              revision: this.#snapshot.revision + 1
            });
            this.#notify();
          }
          throw error;
        });
    }
    return this.#ready;
  }

  createExperience(
    request: GhostIdExperienceRequest = {},
    options: GhostIdExperienceOptions = {}
  ): GhostIdExperienceCoordinator {
    this.#assertUsable();
    return new IdentityExperience(this, request, options, {
      acquire: (experience) => {
        this.#assertUsable();
        if (this.#experience && this.#experience !== experience)
          throw new GhostIdError("EXPERIENCE_BUSY");
        this.#experience = experience;
      },
      release: (experience) => {
        if (this.#experience === experience) this.#experience = undefined;
      }
    });
  }

  snapshot(): Readonly<GhostIdSnapshot> {
    return deepFreeze(deepClone(this.#snapshot));
  }

  subscribe(listener: GhostIdListener): () => void {
    this.#assertUsable();
    this.#listeners.add(listener);
    listener(this.snapshot());
    return () => this.#listeners.delete(listener);
  }

  recordActivity(): void {
    this.#assertUsable();
    this.vault.recordActivity();
  }

  signMessage(input: SignMessageInput): Promise<string> {
    this.#assertUsable();
    return this.vault.signMessage(input);
  }

  verifyMessage(input: VerifyMessageInput): Promise<boolean> {
    this.#assertUsable();
    return this.vault.verifyMessage(input);
  }

  createBootFlow(): BootFlowController {
    this.#assertUsable();
    return this.#track(new BootFlowController(this.vault));
  }

  createIdentityFlow(options?: CreateFlowOptions): CreateIdentityFlowController {
    this.#assertUsable();
    return this.#track(
      new CreateIdentityFlowController(this.vault, { wordCount: this.#wordCount, ...options })
    );
  }

  createRestoreFlow(): RestoreIdentityFlowController {
    this.#assertUsable();
    return this.#track(new RestoreIdentityFlowController(this.vault));
  }

  async createUnlockFlow(
    identityId = this.vault.getActiveIdentityId()
  ): Promise<UnlockFlowController> {
    this.#assertUsable();
    await this.ready();
    this.#assertUsable();
    if (!identityId) throw new GhostIdError("IDENTITY_NOT_ACTIVE");
    await this.vault.selectIdentity(identityId);
    return this.#track(
      new UnlockFlowController(this.vault, await this.vault.getIdentity(identityId))
    );
  }

  async createManagementFlow(
    identityId = this.vault.getActiveIdentityId()
  ): Promise<ManagementFlowController> {
    this.#assertUsable();
    await this.ready();
    this.#assertUsable();
    if (!identityId) throw new GhostIdError("IDENTITY_NOT_ACTIVE");
    return this.#track(
      new ManagementFlowController(this.vault, await this.vault.getIdentity(identityId))
    );
  }

  createShareFlow(identityId = this.vault.getActiveIdentityId()): LiveShareIdentityFlowController {
    this.#assertUsable();
    const linking = this.#requireLinking();
    if (!identityId) throw new GhostIdError("IDENTITY_NOT_ACTIVE");
    if (this.vault.getUnlockedIdentityId() !== identityId) {
      throw new GhostIdError("IDENTITY_LOCKED", { context: { identityId } });
    }
    const coordinator = new AdminPairingCoordinator({
      appId: this.#appId,
      signalingUrl: linking.relayUrls[0]!,
      relay: this.#resolvePairingRelay(linking),
      rtc: this.#resolvePairingRtc(linking),
      ...(linking.iceServers ? { staticIceServers: linking.iceServers } : {}),
      ...(linking.sasWordCount !== undefined ? { sasWordCount: linking.sasWordCount } : {}),
      ...(linking.sessionTtlMs !== undefined ? { sessionTtlMs: linking.sessionTtlMs } : {}),
      ...(linking.appContext !== undefined ? { appContext: linking.appContext } : {}),
      ...(linking.random ? { random: linking.random } : {}),
      ...(linking.aead ? { aead: linking.aead } : {}),
      ...(this.#clock ? { clock: this.#clock } : {}),
      ...(this.#scheduler ? { scheduler: this.#scheduler } : {})
    });
    return this.#track(new LiveShareIdentityFlowController(identityId, this.vault, coordinator));
  }

  createJoinFlow(): LiveJoinIdentityFlowController {
    this.#assertUsable();
    const linking = this.#requireLinking();
    const relay = this.#resolvePairingRelay(linking);
    const rtc = this.#resolvePairingRtc(linking);
    return this.#track(
      new LiveJoinIdentityFlowController(
        this.vault,
        (pairingLink, importIdentity) =>
          new JoinerPairingCoordinator({
            appId: this.#appId,
            pairingLink,
            allowedSignalingUrls: linking.relayUrls,
            deviceName: linking.deviceName ?? "This device",
            relay,
            rtc,
            ...(linking.iceServers ? { staticIceServers: linking.iceServers } : {}),
            importIdentity,
            ...(linking.appName !== undefined ? { appName: linking.appName } : {}),
            ...(linking.appContext !== undefined ? { appContext: linking.appContext } : {}),
            ...(linking.random ? { random: linking.random } : {}),
            ...(linking.aead ? { aead: linking.aead } : {}),
            ...(this.#clock ? { clock: this.#clock } : {}),
            ...(this.#scheduler ? { scheduler: this.#scheduler } : {})
          })
      )
    );
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    void this.#experience?.dispose();
    this.#disposeActiveFlows();
    if (this.#lockOnHidden) {
      this.#lifecycleSource?.removeEventListener("visibilitychange", this.#visibilityListener);
    }
    if (this.#lockOnNavigateAway) {
      this.#lifecycleSource?.removeEventListener("pagehide", this.#navigationListener);
    }
    this.#unsubscribeVault();
    this.vault.dispose();
    this.#snapshot = deepFreeze({
      ...this.#snapshot,
      status: "disposed",
      identities: [],
      unlockedIdentityId: undefined,
      revision: this.#snapshot.revision + 1
    });
    for (const listener of [...this.#listeners]) {
      try {
        listener(this.snapshot());
      } catch {
        // Listener failures do not interrupt disposal.
      }
    }
    this.#listeners.clear();
  }

  async #refresh(event?: GhostIdEvent): Promise<void> {
    if (this.#disposed) return;
    try {
      const identities = await this.vault.listIdentities();
      this.#snapshot = deepFreeze({
        status: "ready",
        identities,
        activeIdentityId: this.vault.getActiveIdentityId(),
        unlockedIdentityId: this.vault.getUnlockedIdentityId(),
        ...(event?.type === "VAULT_ERROR" ? { lastError: event.error } : {}),
        revision: this.#snapshot.revision + 1
      });
    } catch (error) {
      this.#snapshot = deepFreeze({
        ...this.#snapshot,
        status: "error",
        lastError:
          error instanceof GhostIdError
            ? error
            : new GhostIdError("OPERATION_FAILED", { cause: error }),
        revision: this.#snapshot.revision + 1
      });
    }
    this.#notify(event);
  }

  #notify(event?: GhostIdEvent): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener(this.snapshot(), event);
      } catch {
        // Consumer listeners are isolated from client lifecycle.
      }
    }
  }

  #assertUsable(): void {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
  }

  #track<
    Snapshot extends { readonly flow: string; readonly state: string },
    Flow extends DisposableFlow & {
      subscribe(listener: (snapshot: Readonly<Snapshot>) => void): () => void;
    }
  >(flow: Flow): Flow {
    this.#activeFlows.add(flow);
    const originalDescriptor = Object.getOwnPropertyDescriptor(flow, "dispose");
    const originalDispose = flow.dispose;
    let disposeWrapped = false;
    try {
      Object.defineProperty(flow, "dispose", {
        configurable: true,
        writable: true,
        value: (): void => {
          try {
            originalDispose.call(flow);
          } finally {
            this.#untrack(flow);
          }
        }
      });
      disposeWrapped = true;
    } catch {
      // Non-extensible custom controllers still get terminal-state pruning.
    }

    const cleanup: FlowTrackingCleanup = {
      unsubscribe: () => undefined,
      restoreDispose: () => {
        if (!disposeWrapped) return;
        if (originalDescriptor) Object.defineProperty(flow, "dispose", originalDescriptor);
        else Reflect.deleteProperty(flow, "dispose");
      }
    };
    this.#flowTracking.set(flow, cleanup);
    const unsubscribe = flow.subscribe((snapshot) => {
      cleanup.snapshot = snapshot;
      if (isTerminalFlowSnapshot(snapshot)) this.#untrack(flow);
    });
    cleanup.unsubscribe = unsubscribe;
    if (!this.#activeFlows.has(flow)) unsubscribe();
    return flow;
  }

  #untrack(flow: DisposableFlow): void {
    this.#activeFlows.delete(flow);
    const cleanup = this.#flowTracking.get(flow);
    if (!cleanup) return;
    this.#flowTracking.delete(flow);
    cleanup.unsubscribe();
    cleanup.restoreDispose();
  }

  #disposeFlowsBoundToIdentity(identityId: string): void {
    for (const [flow, cleanup] of [...this.#flowTracking]) {
      const snapshot = cleanup.snapshot;
      if (!snapshot) continue;
      const boundIdentityId =
        snapshot.flow === "share"
          ? snapshot.identityId
          : snapshot.flow === "management"
            ? snapshot.identity?.id
            : undefined;
      if (boundIdentityId !== identityId) continue;
      try {
        flow.dispose();
      } catch {
        this.#untrack(flow);
      }
    }
  }

  #disposeActiveFlows(): void {
    for (const flow of [...this.#activeFlows]) {
      try {
        flow.dispose();
      } catch {
        // A flow cannot prevent other secret-owning controllers from being cleared.
      }
    }
    this.#activeFlows.clear();
    for (const flow of [...this.#flowTracking.keys()]) this.#untrack(flow);
  }

  #requireLinking(): LinkingConfig {
    if (!this.#linking?.relayUrls.length) throw new GhostIdError("LINKING_NOT_CONFIGURED");
    return this.#linking;
  }

  #resolvePairingRelay(linking: LinkingConfig): PairingRelayPort {
    this.#pairingRelay ??= linking.relay ?? new BrowserPairingRelay();
    return this.#pairingRelay;
  }

  #resolvePairingRtc(linking: LinkingConfig): PairingRtcPort {
    this.#pairingRtc ??= linking.rtc ?? new BrowserPairingRtc();
    return this.#pairingRtc;
  }
}

function defaultLifecycleSource(): LifecycleEventSource | undefined {
  return typeof document === "object" ? document : undefined;
}

export function createGhostId(config: GhostIdConfig): GhostIdClient {
  return new GhostIdClientImpl(config);
}
