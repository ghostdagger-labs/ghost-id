import { GhostIdError, operationError } from "./errors.js";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  deriveIdentityMaterialFromEntropy,
  entropyFromMnemonic,
  generateMnemonic,
  mnemonicFromEntropy
} from "./mnemonic.js";
import { DEFAULT_AUTO_LOCK_POLICY } from "./model.js";
import type {
  AutoLockPolicy,
  IdentitySummary,
  IdentityTransferDto,
  Scheduler,
  StoredIdentity
} from "./types.js";
import { deepClone, deepFreeze, normalizeLabel, zeroBytes } from "./utils.js";
import type { Vault } from "./vault.js";

export type FlowListener<Snapshot> = (snapshot: Readonly<Snapshot>) => void;

export interface FlowBaseSnapshot<Name extends string, State extends string> {
  readonly flow: Name;
  readonly state: State;
  readonly revision: number;
  readonly busy: boolean;
  readonly error?: GhostIdError;
}

abstract class FlowController<Snapshot extends FlowBaseSnapshot<string, string>> {
  readonly #listeners = new Set<FlowListener<Snapshot>>();
  readonly #operations = new Set<AbortController>();
  #snapshot: Snapshot;
  #disposed = false;

  protected constructor(initial: Snapshot) {
    this.#snapshot = deepFreeze(deepClone(initial));
  }

  snapshot(): Readonly<Snapshot> {
    this.#assertUsable();
    return deepFreeze(deepClone(this.#snapshot));
  }

  subscribe(listener: FlowListener<Snapshot>): () => void {
    this.#assertUsable();
    this.#listeners.add(listener);
    listener(this.snapshot());
    return () => this.#listeners.delete(listener);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.cancelOperations();
    this.onDispose();
    this.#disposed = true;
    this.#listeners.clear();
  }

  protected transition(next: Omit<Snapshot, "revision">): void {
    this.#assertUsable();
    this.#snapshot = deepFreeze({
      ...deepClone(next),
      revision: this.#snapshot.revision + 1
    }) as Snapshot;
    for (const listener of [...this.#listeners]) {
      try {
        listener(this.snapshot());
      } catch {
        // A view listener cannot interrupt deterministic flow transitions.
      }
    }
  }

  protected current(): Readonly<Snapshot> {
    return this.#snapshot;
  }

  protected onDispose(): void {}

  protected beginOperation(): AbortController {
    this.#assertUsable();
    const controller = new AbortController();
    this.#operations.add(controller);
    return controller;
  }

  protected finishOperation(controller: AbortController): void {
    this.#operations.delete(controller);
  }

  protected cancelOperations(): void {
    for (const controller of this.#operations) controller.abort();
    this.#operations.clear();
  }

  protected assertOperationActive(controller: AbortController): void {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
    if (controller.signal.aborted || !this.#operations.has(controller)) {
      throw new GhostIdError("OPERATION_FAILED", {
        message: "The operation was cancelled."
      });
    }
  }

  protected shouldHandleOperationError(controller: AbortController): boolean {
    return !this.#disposed && !controller.signal.aborted && this.#operations.has(controller);
  }

  protected fail(error: unknown, state: Snapshot["state"]): void {
    this.transition({
      ...this.current(),
      state,
      busy: false,
      error: operationError(error)
    });
  }

  protected assertState(...expected: readonly Snapshot["state"][]): void {
    if (!expected.includes(this.#snapshot.state)) {
      throw new GhostIdError("OPERATION_FAILED", {
        message: "This action is not available in the current flow state."
      });
    }
  }

  #assertUsable(): void {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
  }
}

export type BootFlowState =
  "booting" | "welcome" | "select-identity" | "enter-password" | "complete" | "error";

export interface BootFlowSnapshot extends FlowBaseSnapshot<"boot", BootFlowState> {
  readonly identity?: IdentitySummary;
  readonly identityCount: number;
}

export class BootFlowController extends FlowController<BootFlowSnapshot> {
  readonly #vault: Vault;

  constructor(vault: Vault) {
    super({ flow: "boot", state: "booting", revision: 0, busy: true, identityCount: 0 });
    this.#vault = vault;
  }

  async start(): Promise<void> {
    this.assertState("booting");
    try {
      await this.#vault.initialize();
      const identities = await this.#vault.listIdentities();
      const active = this.#vault.getActiveIdentityId();
      const identity = active ? identities.find(({ id }) => id === active) : undefined;
      this.transition({
        flow: "boot",
        state:
          identities.length === 0 ? "welcome" : identity ? "enter-password" : "select-identity",
        busy: false,
        identityCount: identities.length,
        ...(identity ? { identity } : {})
      });
    } catch (error) {
      this.fail(error, "error");
    }
  }
}

export type CreateFlowState =
  | "generate-seed"
  | "backup-prompt"
  | "verify-seed"
  | "name-identity"
  | "create-password"
  | "persisting"
  | "complete"
  | "cancelled"
  | "error";

export interface CreateFlowSnapshot extends FlowBaseSnapshot<"create", CreateFlowState> {
  readonly wordCount: 12 | 24;
  readonly revealed: boolean;
  readonly backupAcknowledged: boolean;
  readonly verificationAttempts: number;
  readonly verified: boolean;
  readonly label?: string;
  readonly identity?: StoredIdentity;
}

export interface CreateFlowOptions {
  readonly wordCount?: 12 | 24;
  /** Deterministic fixture hook; production callers should omit it. */
  readonly mnemonic?: string;
}

export class CreateIdentityFlowController extends FlowController<CreateFlowSnapshot> {
  readonly #vault: Vault;
  #entropy?: Uint8Array;

  constructor(vault: Vault, options: CreateFlowOptions = {}) {
    const wordCount = options.wordCount ?? 12;
    if (wordCount !== 12 && wordCount !== 24) throw new GhostIdError("CONFIG_INVALID");
    super({
      flow: "create",
      state: "generate-seed",
      revision: 0,
      busy: false,
      wordCount,
      revealed: false,
      backupAcknowledged: false,
      verificationAttempts: 0,
      verified: false
    });
    this.#vault = vault;
    this.#entropy = entropyFromMnemonic(options.mnemonic ?? generateMnemonic(wordCount));
  }

  revealSeed(): string {
    this.assertState("generate-seed", "backup-prompt");
    if (!this.#entropy) throw new GhostIdError("OPERATION_FAILED");
    this.transition({ ...this.current(), revealed: true });
    return mnemonicFromEntropy(this.#entropy);
  }

  acknowledgeSeed(): void {
    this.assertState("generate-seed");
    if (!this.current().revealed) throw new GhostIdError("OPERATION_FAILED");
    this.transition({ ...this.current(), state: "backup-prompt", backupAcknowledged: true });
  }

  beginVerification(): void {
    this.assertState("backup-prompt");
    if (!this.current().backupAcknowledged) throw new GhostIdError("OPERATION_FAILED");
    this.transition({ ...this.current(), state: "verify-seed", revealed: false });
  }

  /**
   * Returns a transient, deterministically shuffled word bank for placement
   * verification. The phrase is never copied into a snapshot or event.
   */
  verificationWords(): readonly string[] {
    this.assertState("verify-seed");
    if (!this.#entropy) throw new GhostIdError("OPERATION_FAILED");
    const words = mnemonicFromEntropy(this.#entropy).split(" ");
    const domain = new TextEncoder().encode("GhostID/create-verification-words/v1");
    const input = new Uint8Array(domain.byteLength + this.#entropy.byteLength);
    input.set(domain);
    input.set(this.#entropy, domain.byteLength);
    const digest = sha256(input);
    zeroBytes(input);
    try {
      for (let index = words.length - 1, offset = 0; index > 0; index -= 1, offset += 2) {
        const left = digest[offset % digest.byteLength]!;
        const right = digest[(offset + 1) % digest.byteLength]!;
        const target = ((left << 8) | right) % (index + 1);
        [words[index], words[target]] = [words[target]!, words[index]!];
      }
      return Object.freeze(words);
    } finally {
      zeroBytes(digest);
    }
  }

  verifySeed(candidate: string): boolean {
    this.assertState("verify-seed");
    if (!this.#entropy) throw new GhostIdError("OPERATION_FAILED");
    let candidateEntropy: Uint8Array | undefined;
    let matches = false;
    try {
      candidateEntropy = entropyFromMnemonic(candidate);
      if (candidateEntropy.byteLength === this.#entropy.byteLength) {
        let difference = 0;
        for (let index = 0; index < candidateEntropy.byteLength; index += 1) {
          difference |= candidateEntropy[index]! ^ this.#entropy[index]!;
        }
        matches = difference === 0;
      }
    } catch (error) {
      if (!(error instanceof GhostIdError && error.code === "MNEMONIC_INVALID")) throw error;
    } finally {
      zeroBytes(candidateEntropy);
    }
    this.transition({
      ...this.current(),
      state: matches ? "name-identity" : "verify-seed",
      verificationAttempts: this.current().verificationAttempts + 1,
      verified: matches
    });
    return matches;
  }

  setLabel(label: string): void {
    this.assertState("name-identity");
    this.transition({ ...this.current(), state: "create-password", label: normalizeLabel(label) });
  }

  back(): string | void {
    const snapshot = this.current();
    switch (snapshot.state) {
      case "backup-prompt": {
        if (!this.#entropy) throw new GhostIdError("OPERATION_FAILED");
        const mnemonic = mnemonicFromEntropy(this.#entropy);
        this.transition({ ...snapshot, state: "generate-seed", revealed: true, busy: false });
        return mnemonic;
      }
      case "verify-seed":
        this.transition({ ...snapshot, state: "backup-prompt", revealed: false, verified: false });
        return;
      case "name-identity":
        this.transition({ ...snapshot, state: "verify-seed", revealed: false, verified: false });
        return;
      case "create-password":
        this.transition({ ...snapshot, state: "name-identity", busy: false });
        return;
      default:
        throw new GhostIdError("OPERATION_FAILED", {
          message: "This action is not available in the current flow state."
        });
    }
  }

  async submitPassword(password: string): Promise<StoredIdentity> {
    this.assertState("create-password");
    const label = this.current().label;
    if (!this.#entropy || !label) throw new GhostIdError("OPERATION_FAILED");
    const operation = this.beginOperation();
    this.transition({ ...this.current(), state: "persisting", busy: true, error: undefined });
    try {
      const identity = await this.#vault.createIdentity(
        {
          mnemonic: mnemonicFromEntropy(this.#entropy),
          label,
          password
        },
        operation.signal
      );
      this.assertOperationActive(operation);
      this.#clearSecret();
      this.transition({ ...this.current(), state: "complete", busy: false, identity });
      return identity;
    } catch (error) {
      this.#clearSecret();
      if (this.shouldHandleOperationError(operation)) this.fail(error, "error");
      throw error;
    } finally {
      this.finishOperation(operation);
    }
  }

  cancel(): void {
    this.cancelOperations();
    this.#clearSecret();
    this.transition({ ...this.current(), state: "cancelled", busy: false, revealed: false });
  }

  protected override onDispose(): void {
    this.#clearSecret();
  }

  #clearSecret(): void {
    zeroBytes(this.#entropy);
    this.#entropy = undefined;
  }
}

export type RestoreFlowState =
  | "restore-seed"
  | "name-identity"
  | "create-password"
  | "persisting"
  | "complete"
  | "cancelled"
  | "error";

export interface RestoreFlowSnapshot extends FlowBaseSnapshot<"restore", RestoreFlowState> {
  readonly knownIdentity: boolean;
  readonly label?: string;
  readonly identity?: StoredIdentity;
}

export class RestoreIdentityFlowController extends FlowController<RestoreFlowSnapshot> {
  readonly #vault: Vault;
  #entropy?: Uint8Array;

  constructor(vault: Vault) {
    super({
      flow: "restore",
      state: "restore-seed",
      revision: 0,
      busy: false,
      knownIdentity: false
    });
    this.#vault = vault;
  }

  async submitMnemonic(mnemonic: string): Promise<void> {
    this.assertState("restore-seed");
    if (this.current().busy) throw new GhostIdError("OPERATION_FAILED");
    const operation = this.beginOperation();
    this.#clearSecret();
    this.transition({ ...this.current(), busy: true, error: undefined });
    let entropy: Uint8Array | undefined;
    try {
      entropy = entropyFromMnemonic(mnemonic);
      const material = deriveIdentityMaterialFromEntropy(entropy);
      const identities = await this.#vault.listIdentities();
      this.assertOperationActive(operation);
      const existing = identities.find(({ id }) => id === material.id);
      this.#entropy = entropy;
      entropy = undefined;
      this.transition({
        ...this.current(),
        state: "name-identity",
        busy: false,
        knownIdentity: existing !== undefined,
        ...(existing ? { label: existing.label } : {})
      });
    } catch (error) {
      this.#clearSecret();
      if (this.shouldHandleOperationError(operation)) this.fail(error, "error");
      throw error;
    } finally {
      zeroBytes(entropy);
      this.finishOperation(operation);
    }
  }

  setLabel(label: string): void {
    this.assertState("name-identity");
    this.transition({ ...this.current(), state: "create-password", label: normalizeLabel(label) });
  }

  back(): string | void {
    const snapshot = this.current();
    if (snapshot.state === "create-password") {
      this.transition({ ...snapshot, state: "name-identity", busy: false });
      return;
    }
    if (snapshot.state === "name-identity") {
      if (!this.#entropy) throw new GhostIdError("OPERATION_FAILED");
      const mnemonic = mnemonicFromEntropy(this.#entropy);
      const next = {
        ...snapshot,
        state: "restore-seed" as const,
        busy: false,
        knownIdentity: false
      };
      Reflect.deleteProperty(next, "label");
      this.transition(next);
      return mnemonic;
    }
    throw new GhostIdError("OPERATION_FAILED", {
      message: "This action is not available in the current flow state."
    });
  }

  async submitPassword(password: string): Promise<StoredIdentity> {
    this.assertState("create-password");
    if (!this.#entropy) throw new GhostIdError("OPERATION_FAILED");
    const operation = this.beginOperation();
    this.transition({ ...this.current(), state: "persisting", busy: true, error: undefined });
    try {
      const identity = await this.#vault.restoreIdentity(
        {
          mnemonic: mnemonicFromEntropy(this.#entropy),
          ...(this.current().label ? { label: this.current().label } : {}),
          password
        },
        operation.signal
      );
      this.assertOperationActive(operation);
      this.#clearSecret();
      this.transition({ ...this.current(), state: "complete", busy: false, identity });
      return identity;
    } catch (error) {
      this.#clearSecret();
      if (this.shouldHandleOperationError(operation)) this.fail(error, "error");
      throw error;
    } finally {
      this.finishOperation(operation);
    }
  }

  cancel(): void {
    this.cancelOperations();
    this.#clearSecret();
    this.transition({ ...this.current(), state: "cancelled", busy: false });
  }

  protected override onDispose(): void {
    this.#clearSecret();
  }

  #clearSecret(): void {
    zeroBytes(this.#entropy);
    this.#entropy = undefined;
  }
}

export type UnlockFlowState = "enter-password" | "unlocking" | "complete" | "cancelled" | "error";

export interface UnlockFlowSnapshot extends FlowBaseSnapshot<"unlock", UnlockFlowState> {
  readonly identity: IdentitySummary;
}

export class UnlockFlowController extends FlowController<UnlockFlowSnapshot> {
  readonly #vault: Vault;

  constructor(vault: Vault, identity: IdentitySummary) {
    super({ flow: "unlock", state: "enter-password", revision: 0, busy: false, identity });
    this.#vault = vault;
  }

  async submit(password: string): Promise<void> {
    this.assertState("enter-password", "error");
    const operation = this.beginOperation();
    this.transition({ ...this.current(), state: "unlocking", busy: true, error: undefined });
    try {
      await this.#vault.selectIdentity(this.current().identity.id);
      this.assertOperationActive(operation);
      await this.#vault.unlock(this.current().identity.id, password, operation.signal);
      this.assertOperationActive(operation);
      this.transition({ ...this.current(), state: "complete", busy: false });
    } catch (error) {
      if (this.shouldHandleOperationError(operation)) this.fail(error, "error");
      throw error;
    } finally {
      this.finishOperation(operation);
    }
  }

  cancel(): void {
    this.cancelOperations();
    this.transition({ ...this.current(), state: "cancelled", busy: false, error: undefined });
  }
}

export type ManagementFlowState =
  | "identity-home"
  | "rename"
  | "change-password"
  | "reveal-seed"
  | "auto-lock"
  | "saving"
  | "complete"
  | "cancelled"
  | "error";

export interface ManagementFlowSnapshot extends FlowBaseSnapshot<
  "management",
  ManagementFlowState
> {
  readonly identity: IdentitySummary;
  /** Effective policy, including the app default when this identity has no override. */
  readonly effectivePolicy: AutoLockPolicy;
  /** The editor which remains visible while an asynchronous save is in flight. */
  readonly savingFrom?: "identity-home" | "rename" | "change-password" | "auto-lock";
}

function effectiveAutoLockFor(
  vault: Vault,
  identity: IdentitySummary,
  fallback: AutoLockPolicy = DEFAULT_AUTO_LOCK_POLICY
): AutoLockPolicy {
  const getter = (
    vault as unknown as {
      getEffectiveAutoLock?: (identityId: string) => AutoLockPolicy;
    }
  ).getEffectiveAutoLock;
  return getter ? getter.call(vault, identity.id) : (identity.autoLock ?? fallback);
}

export class ManagementFlowController extends FlowController<ManagementFlowSnapshot> {
  readonly #vault: Vault;

  constructor(vault: Vault, identity: IdentitySummary, effectivePolicy?: AutoLockPolicy) {
    super({
      flow: "management",
      state: "identity-home",
      revision: 0,
      busy: false,
      identity,
      effectivePolicy: effectivePolicy ?? effectiveAutoLockFor(vault, identity)
    });
    this.#vault = vault;
  }

  open(state: "rename" | "change-password" | "reveal-seed" | "auto-lock"): void {
    this.assertState("identity-home", "complete", "error");
    this.transition({ ...this.current(), state, busy: false, error: undefined });
  }

  async rename(label: string): Promise<void> {
    this.assertState("rename");
    await this.#runSave("rename", () =>
      this.#vault.renameIdentity(this.current().identity.id, label)
    );
  }

  async changePassword(current: string, next: string): Promise<void> {
    this.assertState("change-password");
    await this.#runSave("change-password", (signal) =>
      this.#vault.changePassword(this.current().identity.id, current, next, signal)
    );
  }

  async revealSeed(password: string): Promise<string> {
    this.assertState("reveal-seed");
    if (this.current().busy) throw new GhostIdError("OPERATION_FAILED");
    const operation = this.beginOperation();
    this.transition({ ...this.current(), busy: true, error: undefined });
    try {
      const mnemonic = await this.#vault.revealMnemonic(
        this.current().identity.id,
        password,
        operation.signal
      );
      this.assertOperationActive(operation);
      this.transition({ ...this.current(), busy: false, error: undefined });
      return mnemonic;
    } catch (error) {
      if (this.shouldHandleOperationError(operation)) {
        this.transition({
          ...this.current(),
          state: "reveal-seed",
          busy: false,
          error: operationError(error)
        });
      }
      throw error;
    } finally {
      this.finishOperation(operation);
    }
  }

  async setAutoLock(policy: AutoLockPolicy): Promise<void> {
    this.assertState("auto-lock");
    await this.#runSave("auto-lock", () =>
      this.#vault.setAutoLockPolicy(policy, this.current().identity.id)
    );
  }

  async clearAutoLock(): Promise<void> {
    this.assertState("auto-lock");
    await this.#runSave("auto-lock", () =>
      this.#vault.clearAutoLockOverride(this.current().identity.id)
    );
  }

  async deleteIdentity(): Promise<void> {
    this.assertState("identity-home");
    await this.#runSave(
      "identity-home",
      () => this.#vault.deleteIdentity(this.current().identity.id),
      false
    );
  }

  back(): void {
    if (this.current().state === "saving" || this.current().busy) {
      throw new GhostIdError("OPERATION_FAILED", {
        message: "A management operation is still in progress."
      });
    }
    this.transition({ ...this.current(), state: "identity-home", busy: false, error: undefined });
  }

  cancel(): void {
    this.cancelOperations();
    this.transition({ ...this.current(), state: "cancelled", busy: false, error: undefined });
  }

  async #runSave(
    origin: "identity-home" | "rename" | "change-password" | "auto-lock",
    operation: (signal: AbortSignal) => Promise<void>,
    refreshIdentity = true
  ): Promise<void> {
    const controller = this.beginOperation();
    this.transition({
      ...this.current(),
      state: "saving",
      savingFrom: origin,
      busy: true,
      error: undefined
    });
    try {
      await operation(controller.signal);
      this.assertOperationActive(controller);
      const identity = refreshIdentity
        ? await this.#vault.getIdentity(this.current().identity.id)
        : this.current().identity;
      if (refreshIdentity) this.assertOperationActive(controller);
      const snapshot = { ...this.current() };
      Reflect.deleteProperty(snapshot, "savingFrom");
      this.transition({
        ...snapshot,
        state: "complete",
        busy: false,
        identity,
        effectivePolicy: refreshIdentity
          ? effectiveAutoLockFor(this.#vault, identity, snapshot.effectivePolicy)
          : snapshot.effectivePolicy
      });
    } catch (error) {
      if (this.shouldHandleOperationError(controller)) {
        const snapshot = { ...this.current() };
        Reflect.deleteProperty(snapshot, "savingFrom");
        this.transition({
          ...snapshot,
          state: origin,
          busy: false,
          error: operationError(error)
        });
      }
      throw error;
    } finally {
      this.finishOperation(controller);
    }
  }
}

export interface TimedFlowOptions {
  readonly timeoutMs?: number;
  readonly onTeardown?: () => void;
  readonly scheduler?: Scheduler;
}

const systemFlowScheduler: Scheduler = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>)
};

export type ShareFlowState =
  | "share-start"
  | "creating-session"
  | "share-code"
  | "awaiting-device"
  | "review-device"
  | "transferring"
  | "success"
  | "denied"
  | "cancelled"
  | "timeout"
  | "error";

export interface ShareFlowSnapshot extends FlowBaseSnapshot<"share", ShareFlowState> {
  readonly identityId: string;
  readonly sessionId?: string;
  readonly shareKey?: string;
  readonly expiresAt?: number;
  readonly deviceName?: string;
  readonly appName?: string;
  readonly appContext?: string;
  readonly sasWords: readonly string[];
  readonly wordsMatch: boolean;
  readonly importAcknowledged: boolean;
}

export class ShareIdentityFlowController extends FlowController<ShareFlowSnapshot> {
  readonly #options: TimedFlowOptions;
  readonly #scheduler: Scheduler;
  #timer?: unknown;
  #tornDown = false;

  constructor(identityId: string, options: TimedFlowOptions = {}) {
    super({
      flow: "share",
      state: "share-start",
      revision: 0,
      busy: false,
      identityId,
      sasWords: [],
      wordsMatch: false,
      importAcknowledged: false
    });
    this.#options = options;
    this.#scheduler = options.scheduler ?? systemFlowScheduler;
  }

  begin(session: { readonly sessionId: string; readonly shareKey: string }): void {
    this.assertState("share-start");
    this.transition({ ...this.current(), state: "share-code", ...session });
    this.transition({ ...this.current(), state: "awaiting-device", busy: true });
    this.#armTimeout();
  }

  reviewDevice(device: {
    readonly name: string;
    readonly app: string;
    readonly appContext?: string;
    readonly sasWords: readonly string[];
  }): void {
    this.assertState("awaiting-device");
    if (device.sasWords.length < 4) throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
    this.transition({
      ...this.current(),
      state: "review-device",
      busy: false,
      deviceName: device.name,
      appName: device.app,
      ...(device.appContext ? { appContext: device.appContext } : {}),
      sasWords: [...device.sasWords],
      wordsMatch: false
    });
  }

  affirmWordsMatch(value: boolean): void {
    this.assertState("review-device");
    this.transition({ ...this.current(), wordsMatch: value });
  }

  approve(): void {
    this.assertState("review-device");
    if (!this.current().wordsMatch) throw new GhostIdError("PAIR_SAS_REJECTED");
    this.transition({ ...this.current(), state: "transferring", busy: true });
  }

  complete(authenticatedImportAcknowledgement: boolean): void {
    this.assertState("transferring");
    if (!authenticatedImportAcknowledgement) {
      this.#failAndTeardown(new GhostIdError("LINK_IMPORT_FAILED"), "error");
      return;
    }
    this.transition({
      ...this.current(),
      state: "success",
      busy: false,
      importAcknowledged: true,
      shareKey: undefined,
      sessionId: undefined,
      sasWords: [],
      wordsMatch: false
    });
    this.#teardown();
  }

  deny(): void {
    this.assertState("review-device");
    this.transition({
      ...this.current(),
      state: "denied",
      busy: false,
      shareKey: undefined,
      sessionId: undefined,
      sasWords: [],
      wordsMatch: false
    });
    this.#teardown();
  }

  cancel(): void {
    this.transition({
      ...this.current(),
      state: "cancelled",
      busy: false,
      shareKey: undefined,
      sessionId: undefined,
      sasWords: [],
      wordsMatch: false
    });
    this.#teardown();
  }

  protected override onDispose(): void {
    this.transition({
      ...this.current(),
      state: "cancelled",
      busy: false,
      shareKey: undefined,
      sessionId: undefined,
      sasWords: [],
      wordsMatch: false
    });
    this.#teardown();
  }

  #armTimeout(): void {
    this.#clearTimer();
    this.#timer = this.#scheduler.setTimeout(
      () => {
        this.#failAndTeardown(new GhostIdError("TIMEOUT"), "timeout");
      },
      this.#options.timeoutMs ?? 5 * 60 * 1000
    );
  }

  #clearTimer(): void {
    if (this.#timer !== undefined) this.#scheduler.clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  #teardown(): void {
    if (this.#tornDown) return;
    this.#tornDown = true;
    this.#clearTimer();
    this.#options.onTeardown?.();
  }

  #failAndTeardown(error: GhostIdError, state: "error" | "timeout"): void {
    this.transition({
      ...this.current(),
      state,
      busy: false,
      error,
      shareKey: undefined,
      sessionId: undefined,
      sasWords: [],
      wordsMatch: false
    });
    this.#teardown();
  }
}

export type JoinFlowState =
  | "enter-key"
  | "connecting"
  | "compare-words"
  | "receiving"
  | "join-unlock"
  | "success"
  | "denied"
  | "cancelled"
  | "timeout"
  | "error";

export interface JoinFlowSnapshot extends FlowBaseSnapshot<"join", JoinFlowState> {
  readonly sessionId?: string;
  readonly expiresAt?: number;
  readonly sasWords: readonly string[];
  readonly wordsMatch: boolean;
  /** True after this device confirms the SAS but before the sharing device approves. */
  readonly awaitingApproval?: boolean;
  readonly identity?: IdentitySummary;
}

export class JoinIdentityFlowController extends FlowController<JoinFlowSnapshot> {
  readonly #vault: Vault;
  readonly #options: TimedFlowOptions;
  readonly #scheduler: Scheduler;
  #timer?: unknown;
  #tornDown = false;

  constructor(vault: Vault, options: TimedFlowOptions = {}) {
    super({
      flow: "join",
      state: "enter-key",
      revision: 0,
      busy: false,
      sasWords: [],
      wordsMatch: false
    });
    this.#vault = vault;
    this.#options = options;
    this.#scheduler = options.scheduler ?? systemFlowScheduler;
  }

  connect(sessionId: string): void {
    this.assertState("enter-key");
    this.transition({ ...this.current(), state: "connecting", sessionId, busy: true });
    this.#armTimeout();
  }

  compareWords(words: readonly string[]): void {
    this.assertState("connecting");
    if (words.length < 4) throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
    this.transition({
      ...this.current(),
      state: "compare-words",
      busy: false,
      sasWords: [...words]
    });
  }

  affirmWordsMatch(value: boolean): void {
    this.assertState("compare-words");
    this.transition({ ...this.current(), wordsMatch: value });
  }

  beginReceiving(): void {
    this.assertState("compare-words");
    if (!this.current().wordsMatch) throw new GhostIdError("PAIR_SAS_REJECTED");
    this.transition({ ...this.current(), state: "receiving", busy: true });
  }

  async importIdentity(dto: IdentityTransferDto): Promise<void> {
    this.assertState("receiving");
    const operation = this.beginOperation();
    try {
      const stored = await this.#vault.importLinkedIdentity(dto, operation.signal);
      this.assertOperationActive(operation);
      const identity = await this.#vault.getIdentity(stored.id);
      this.assertOperationActive(operation);
      this.transition({
        ...this.current(),
        state: "join-unlock",
        busy: false,
        identity,
        sasWords: []
      });
    } catch (error) {
      if (this.shouldHandleOperationError(operation)) this.#failAndTeardown(error, "error");
      throw error;
    } finally {
      this.finishOperation(operation);
    }
  }

  async unlock(password: string): Promise<void> {
    this.assertState("join-unlock");
    const identity = this.current().identity;
    if (!identity) throw new GhostIdError("OPERATION_FAILED");
    const operation = this.beginOperation();
    try {
      await this.#vault.unlock(identity.id, password, operation.signal);
      this.assertOperationActive(operation);
      this.transition({
        ...this.current(),
        state: "success",
        busy: false,
        sessionId: undefined,
        sasWords: [],
        wordsMatch: false
      });
      this.#teardown();
    } catch (error) {
      if (this.shouldHandleOperationError(operation)) this.fail(error, "join-unlock");
      throw error;
    } finally {
      this.finishOperation(operation);
    }
  }

  denied(): void {
    this.transition({
      ...this.current(),
      state: "denied",
      busy: false,
      sessionId: undefined,
      sasWords: [],
      wordsMatch: false
    });
    this.#teardown();
  }

  cancel(): void {
    this.cancelOperations();
    this.transition({
      ...this.current(),
      state: "cancelled",
      busy: false,
      sessionId: undefined,
      sasWords: [],
      wordsMatch: false
    });
    this.#teardown();
  }

  protected override onDispose(): void {
    this.transition({
      ...this.current(),
      state: "cancelled",
      busy: false,
      sasWords: [],
      wordsMatch: false,
      sessionId: undefined
    });
    this.#teardown();
  }

  #armTimeout(): void {
    this.#clearTimer();
    this.#timer = this.#scheduler.setTimeout(
      () => {
        this.#failAndTeardown(new GhostIdError("TIMEOUT"), "timeout");
      },
      this.#options.timeoutMs ?? 5 * 60 * 1000
    );
  }

  #clearTimer(): void {
    if (this.#timer !== undefined) this.#scheduler.clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  #teardown(): void {
    if (this.#tornDown) return;
    this.#tornDown = true;
    this.#clearTimer();
    this.#options.onTeardown?.();
  }

  #failAndTeardown(error: unknown, state: "error" | "timeout"): void {
    this.transition({
      ...this.current(),
      state,
      busy: false,
      error: operationError(error),
      sasWords: [],
      wordsMatch: false,
      sessionId: undefined
    });
    this.#teardown();
  }
}
