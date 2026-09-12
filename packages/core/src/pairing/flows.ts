import { GhostIdError } from "../errors.js";
import type {
  FlowListener,
  JoinFlowSnapshot,
  JoinFlowState,
  ShareFlowSnapshot,
  ShareFlowState
} from "../flows.js";
import type { IdentityTransferDto } from "../types.js";
import type { Vault } from "../vault.js";
import type {
  AdminPairingCoordinator,
  AdminPairingSnapshot,
  JoinerPairingCoordinator,
  JoinerPairingSnapshot
} from "./session.js";

function terminalError(snapshot: { readonly error?: GhostIdError }): GhostIdError {
  return snapshot.error ?? new GhostIdError("OPERATION_FAILED");
}

function frozen<T extends object>(value: T): Readonly<T> {
  return Object.freeze(value);
}

function shareState(snapshot: AdminPairingSnapshot): ShareFlowState {
  switch (snapshot.state) {
    case "idle":
      return "share-start";
    case "creating-session":
      return "creating-session";
    case "waiting-for-joiner":
      return "share-code";
    case "negotiating":
      return "awaiting-device";
    case "compare-sas":
    case "ready-to-transfer":
      return "review-device";
    case "transferring":
      return "transferring";
    case "success":
      return "success";
    case "denied":
      return "denied";
    case "cancelled":
    case "disposed":
      return "cancelled";
    case "timeout":
      return "timeout";
    case "error":
      return "error";
  }
}

function joinState(snapshot: JoinerPairingSnapshot): JoinFlowState {
  switch (snapshot.state) {
    case "idle":
      return "enter-key";
    case "connecting":
    case "negotiating":
      return "connecting";
    case "compare-sas":
      return "compare-words";
    case "waiting-for-approval":
      return "compare-words";
    case "receiving":
    case "saved-locked":
      return "receiving";
    case "denied":
      return "denied";
    case "cancelled":
    case "disposed":
      return "cancelled";
    case "timeout":
      return "timeout";
    case "error":
      return "error";
  }
}

/**
 * Flow-compatible live sharing adapter. It exports the identity only after both
 * people confirm the SAS and reports success only after an authenticated import ACK.
 */
export class LiveShareIdentityFlowController {
  readonly #identityId: string;
  readonly #vault: Vault;
  readonly #coordinator: AdminPairingCoordinator;
  readonly #listeners = new Set<FlowListener<ShareFlowSnapshot>>();
  #unsubscribeCoordinator?: () => void;
  #snapshot: ShareFlowSnapshot;
  #disposed = false;
  #approvalInFlight?: Promise<void>;

  constructor(identityId: string, vault: Vault, coordinator: AdminPairingCoordinator) {
    this.#identityId = identityId;
    this.#vault = vault;
    this.#coordinator = coordinator;
    this.#snapshot = frozen({
      flow: "share",
      state: "share-start",
      revision: 0,
      busy: false,
      identityId,
      sasWords: Object.freeze([]),
      wordsMatch: false,
      importAcknowledged: false
    });
    this.#unsubscribeCoordinator = coordinator.subscribe((snapshot) =>
      this.#mapCoordinator(snapshot)
    );
  }

  snapshot(): Readonly<ShareFlowSnapshot> {
    this.#assertUsable();
    return this.#snapshot;
  }

  subscribe(listener: FlowListener<ShareFlowSnapshot>): () => void {
    this.#assertUsable();
    this.#listeners.add(listener);
    listener(this.#snapshot);
    return () => this.#listeners.delete(listener);
  }

  async begin(): Promise<void> {
    this.#assertState("share-start");
    await this.#coordinator.start();
  }

  affirmWordsMatch(value: boolean): void {
    this.#assertState("review-device");
    this.#transition({ wordsMatch: value });
  }

  approve(): Promise<void> {
    this.#assertState("review-device");
    if (!this.#snapshot.wordsMatch) throw new GhostIdError("PAIR_SAS_REJECTED");
    if (this.#approvalInFlight) return this.#approvalInFlight;
    this.#approvalInFlight = (async () => {
      this.#coordinator.confirmSas(true);
      await this.#waitForReadyToTransfer();
      const dto = await this.#vault.exportIdentityTransfer(this.#identityId);
      await this.#coordinator.transferIdentity(dto);
    })();
    return this.#approvalInFlight;
  }

  deny(): void {
    this.#assertState("review-device");
    this.#coordinator.confirmSas(false);
  }

  cancel(): void {
    if (this.#disposed) return;
    this.#coordinator.cancel();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#unsubscribeCoordinator?.();
    this.#unsubscribeCoordinator = undefined;
    this.#coordinator.dispose();
    this.#listeners.clear();
  }

  async #waitForReadyToTransfer(): Promise<void> {
    const current = this.#coordinator.snapshot();
    if (current.state === "ready-to-transfer") return;
    if (["error", "timeout", "cancelled", "denied", "disposed"].includes(current.state)) {
      throw terminalError(current);
    }
    await new Promise<void>((resolve, reject) => {
      const unsubscribe = this.#coordinator.subscribe((snapshot) => {
        if (snapshot.state === "ready-to-transfer") {
          unsubscribe();
          resolve();
        } else if (
          ["error", "timeout", "cancelled", "denied", "disposed"].includes(snapshot.state)
        ) {
          unsubscribe();
          reject(terminalError(snapshot));
        }
      });
    });
  }

  #mapCoordinator(snapshot: AdminPairingSnapshot): void {
    const state = shareState(snapshot);
    const terminal = ["success", "denied", "cancelled", "timeout", "error"].includes(state);
    this.#transition({
      state,
      busy: ["creating-session", "share-code", "awaiting-device", "transferring"].includes(state),
      ...(terminal
        ? { sessionId: undefined, shareKey: undefined, expiresAt: undefined }
        : {
            ...(snapshot.sessionId ? { sessionId: snapshot.sessionId } : {}),
            ...(snapshot.pairingLink ? { shareKey: snapshot.pairingLink } : {}),
            ...(snapshot.expiresAt ? { expiresAt: snapshot.expiresAt } : {})
          }),
      ...(snapshot.joiner
        ? {
            deviceName: snapshot.joiner.deviceName,
            ...(snapshot.joiner.appName ? { appName: snapshot.joiner.appName } : {}),
            ...(snapshot.joiner.appContext ? { appContext: snapshot.joiner.appContext } : {})
          }
        : {}),
      sasWords: Object.freeze([...snapshot.sasWords]),
      wordsMatch: snapshot.localSasConfirmed || this.#snapshot.wordsMatch,
      importAcknowledged: snapshot.state === "success",
      ...(snapshot.error ? { error: snapshot.error } : terminal ? { error: undefined } : {})
    });
  }

  #transition(patch: Partial<Omit<ShareFlowSnapshot, "flow" | "revision" | "identityId">>): void {
    this.#snapshot = frozen({
      ...this.#snapshot,
      ...patch,
      revision: this.#snapshot.revision + 1
    });
    for (const listener of [...this.#listeners]) {
      try {
        listener(this.#snapshot);
      } catch {
        // View listeners cannot interrupt the flow.
      }
    }
  }

  #assertUsable(): void {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
  }

  #assertState(...states: readonly ShareFlowState[]): void {
    this.#assertUsable();
    if (!states.includes(this.#snapshot.state)) throw new GhostIdError("OPERATION_FAILED");
  }
}

export type JoinerPairingCoordinatorFactory = (
  pairingLink: string,
  importIdentity: (dto: IdentityTransferDto, signal: AbortSignal) => Promise<void>
) => JoinerPairingCoordinator;

/**
 * Flow-compatible live joining adapter. The coordinator remains alive only long
 * enough to observe authenticated relay session consumption after durable import/ACK;
 * the password unlock below is a separate local-only step.
 */
export class LiveJoinIdentityFlowController {
  readonly #vault: Vault;
  readonly #createCoordinator: JoinerPairingCoordinatorFactory;
  readonly #listeners = new Set<FlowListener<JoinFlowSnapshot>>();
  readonly #lifetimeAbortController = new AbortController();
  #coordinator?: JoinerPairingCoordinator;
  #unsubscribeCoordinator?: () => void;
  #importedIdentityId?: string;
  #snapshot: JoinFlowSnapshot;
  #disposed = false;

  constructor(vault: Vault, createCoordinator: JoinerPairingCoordinatorFactory) {
    this.#vault = vault;
    this.#createCoordinator = createCoordinator;
    this.#snapshot = frozen({
      flow: "join",
      state: "enter-key",
      revision: 0,
      busy: false,
      sasWords: Object.freeze([]),
      wordsMatch: false
    });
  }

  snapshot(): Readonly<JoinFlowSnapshot> {
    this.#assertUsable();
    return this.#snapshot;
  }

  subscribe(listener: FlowListener<JoinFlowSnapshot>): () => void {
    this.#assertUsable();
    this.#listeners.add(listener);
    listener(this.#snapshot);
    return () => this.#listeners.delete(listener);
  }

  async connect(pairingLink: string): Promise<void> {
    this.#assertState("enter-key");
    if (typeof pairingLink !== "string" || pairingLink.length === 0) {
      throw new GhostIdError("SIGNALING_FAILED");
    }
    this.#transition({ state: "connecting", busy: true, error: undefined });
    this.#coordinator = this.#createCoordinator(pairingLink, async (dto, coordinatorSignal) => {
      const abortLifetime = (): void => this.#lifetimeAbortController.abort();
      if (coordinatorSignal.aborted) abortLifetime();
      else coordinatorSignal.addEventListener("abort", abortLifetime, { once: true });
      try {
        const imported = await this.#vault.importLinkedIdentity(
          dto,
          this.#lifetimeAbortController.signal
        );
        if (!this.#lifetimeAbortController.signal.aborted && !this.#disposed) {
          this.#importedIdentityId = imported.id;
        }
      } finally {
        coordinatorSignal.removeEventListener("abort", abortLifetime);
      }
    });
    this.#unsubscribeCoordinator = this.#coordinator.subscribe((snapshot) =>
      this.#mapCoordinator(snapshot)
    );
    await this.#coordinator.start();
  }

  affirmWordsMatch(value: boolean): void {
    this.#assertState("compare-words");
    this.#transition({ wordsMatch: value });
  }

  beginReceiving(): void {
    this.#assertState("compare-words");
    if (!this.#snapshot.wordsMatch) throw new GhostIdError("PAIR_SAS_REJECTED");
    this.#coordinator!.confirmSas(true);
  }

  async unlock(password: string): Promise<void> {
    this.#assertState("join-unlock");
    const identity = this.#snapshot.identity;
    if (!identity) throw new GhostIdError("OPERATION_FAILED");
    try {
      await this.#vault.unlock(identity.id, password, this.#lifetimeAbortController.signal);
      if (
        this.#lifetimeAbortController.signal.aborted ||
        this.#disposed ||
        this.#snapshot.state !== "join-unlock"
      ) {
        return;
      }
      this.#transition({ state: "success", busy: false, sessionId: undefined, error: undefined });
    } catch (error) {
      if (this.#lifetimeAbortController.signal.aborted || this.#disposed) return;
      const safe = error instanceof GhostIdError ? error : new GhostIdError("UNLOCK_FAILED");
      this.#transition({ state: "join-unlock", busy: false, error: safe });
      throw safe;
    }
  }

  denied(): void {
    this.#assertState("compare-words");
    this.#coordinator!.confirmSas(false);
  }

  cancel(): void {
    if (this.#disposed) return;
    if (["success", "cancelled", "denied", "timeout", "error"].includes(this.#snapshot.state)) {
      return;
    }
    this.#lifetimeAbortController.abort();
    this.#coordinator?.cancel();
    if (this.#snapshot.state !== "cancelled") {
      this.#transition({ state: "cancelled", busy: false, sessionId: undefined });
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#lifetimeAbortController.abort();
    this.#unsubscribeCoordinator?.();
    this.#unsubscribeCoordinator = undefined;
    this.#coordinator?.dispose();
    this.#listeners.clear();
  }

  #mapCoordinator(snapshot: JoinerPairingSnapshot): void {
    if (snapshot.state === "idle") return;
    if (snapshot.state === "saved-locked") {
      void this.#finishImport(snapshot.importedIdentityId);
      return;
    }
    if (["denied", "cancelled", "timeout", "error", "disposed"].includes(snapshot.state)) {
      this.#lifetimeAbortController.abort();
    }
    const state = joinState(snapshot);
    const awaitingApproval =
      state === "compare-words" &&
      (snapshot.localSasConfirmed || snapshot.state === "waiting-for-approval");
    this.#transition({
      state,
      busy: ["connecting", "receiving"].includes(state) || awaitingApproval,
      awaitingApproval,
      ...(snapshot.sessionId ? { sessionId: snapshot.sessionId } : {}),
      ...(snapshot.expiresAt ? { expiresAt: snapshot.expiresAt } : {}),
      sasWords: Object.freeze([...snapshot.sasWords]),
      wordsMatch: snapshot.localSasConfirmed || this.#snapshot.wordsMatch,
      ...(snapshot.error ? { error: snapshot.error } : {})
    });
  }

  async #finishImport(identityId = this.#importedIdentityId): Promise<void> {
    if (!identityId || this.#disposed) return;
    try {
      const identity = await this.#vault.getIdentity(identityId);
      if (this.#lifetimeAbortController.signal.aborted || this.#disposed) return;
      this.#transition({
        state: "join-unlock",
        busy: false,
        awaitingApproval: false,
        identity,
        sessionId: undefined,
        expiresAt: undefined,
        sasWords: Object.freeze([]),
        wordsMatch: false,
        error: undefined
      });
    } catch (error) {
      if (this.#lifetimeAbortController.signal.aborted || this.#disposed) return;
      const safe = error instanceof GhostIdError ? error : new GhostIdError("LINK_IMPORT_FAILED");
      this.#transition({ state: "error", busy: false, error: safe });
    }
  }

  #transition(patch: Partial<Omit<JoinFlowSnapshot, "flow" | "revision">>): void {
    this.#snapshot = frozen({
      ...this.#snapshot,
      ...patch,
      revision: this.#snapshot.revision + 1
    });
    for (const listener of [...this.#listeners]) {
      try {
        listener(this.#snapshot);
      } catch {
        // View listeners cannot interrupt the flow.
      }
    }
  }

  #assertUsable(): void {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
  }

  #assertState(...states: readonly JoinFlowState[]): void {
    this.#assertUsable();
    if (!states.includes(this.#snapshot.state)) throw new GhostIdError("OPERATION_FAILED");
  }
}
