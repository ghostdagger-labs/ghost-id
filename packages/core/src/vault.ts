import { AppIdSchema } from "@ghostid/signaling-protocol";

import type { Argon2idDeriver, Argon2idParams } from "./crypto/argon2.js";
import { resolveArgon2idParams } from "./crypto/argon2.js";
import { GhostIdError, isGhostIdError, operationError } from "./errors.js";
import type { GhostIdEvent, LockReason, VaultEventListener } from "./events.js";
import { decryptKeystoreV1, encryptKeystoreV1 } from "./keystore.js";
import {
  DEFAULT_AUTO_LOCK_POLICY,
  sortIdentities,
  toIdentitySummary,
  toTransferDto,
  validateAutoLockPolicy,
  validatePublicProfile,
  validateStoredIdentity,
  validateTransferDto
} from "./model.js";
import {
  CryptoRandomSource,
  deriveIdentityMaterialFromEntropy,
  entropyFromMnemonic,
  mnemonicFromEntropy
} from "./mnemonic.js";
import { IndexedDbIdentityStore } from "./storage/indexeddb.js";
import type {
  AutoLockPolicy,
  BlockchainAdapter,
  BroadcastChannelLike,
  Clock,
  CreateIdentityInput,
  GhostIdConfig,
  IdentityRecordPatch,
  IdentityStore,
  IdentitySummary,
  IdentityTransferDto,
  JsonValue,
  LifecycleEventSource,
  ProfilePath,
  PublicProfile,
  RandomSource,
  RestoreIdentityInput,
  Scheduler,
  SecretInput,
  SignMessageInput,
  StoredIdentity,
  VerifyMessageInput
} from "./types.js";
import {
  copyBytes,
  deepClone,
  deepFreeze,
  messageBytes,
  normalizeLabel,
  validateMetadata,
  zeroBytes
} from "./utils.js";

const DEFAULT_POLICY_SETTING = "autoLock.default";
const ACTIVE_IDENTITY_SETTING = "selection.activeIdentityId";

interface InvalidationMessage {
  readonly v: 1;
  readonly appId: string;
  readonly source: string;
  readonly identityId: string;
  readonly action: "deleted" | "replaced" | "reencrypted" | "imported" | "updated";
}

interface ResolvedVaultConfig {
  readonly appId: string;
  readonly adapters: ReadonlyMap<string, BlockchainAdapter>;
  readonly defaultChainId: string;
  readonly profilePaths: readonly ProfilePath[];
  readonly wordCount: 12 | 24;
  readonly defaultAutoLock: AutoLockPolicy;
  readonly keystore: {
    readonly argon2: Argon2idParams;
    readonly deriver?: Argon2idDeriver;
    readonly random: RandomSource;
  };
  readonly store: IdentityStore;
  readonly clock: Clock;
  readonly scheduler: Scheduler;
  readonly lifecycle?: {
    readonly lockOnHidden: boolean;
    readonly lockOnNavigateAway: boolean;
    readonly source?: LifecycleEventSource;
  };
  readonly broadcastChannelFactory: (name: string) => BroadcastChannelLike | undefined;
}

interface VaultOperation {
  readonly signal: AbortSignal;
  assertActive(): void;
  close(): void;
}

class AsyncMutex {
  #tail: Promise<void> = Promise.resolve();

  async run<T>(operation: () => Promise<T> | T): Promise<T> {
    const previous = this.#tail;
    let release: (() => void) | undefined;
    this.#tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release?.();
    }
  }
}

class OwnedSecretInput implements SecretInput {
  readonly bytes: Uint8Array;
  #disposed = false;

  constructor(bytes: Uint8Array) {
    this.bytes = copyBytes(bytes);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    zeroBytes(this.bytes);
  }
}

const systemClock: Clock = { now: () => Date.now() };
const systemScheduler: Scheduler = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>)
};

function defaultBroadcastChannelFactory(name: string): BroadcastChannelLike | undefined {
  return typeof BroadcastChannel === "function" ? new BroadcastChannel(name) : undefined;
}

function defaultLifecycleSource(): LifecycleEventSource | undefined {
  return typeof document === "object" ? document : undefined;
}

function resolveConfig(config: GhostIdConfig): ResolvedVaultConfig {
  if (!AppIdSchema.safeParse(config.appId).success) {
    throw new GhostIdError("CONFIG_INVALID", {
      message: "appId must be a reverse-domain identifier."
    });
  }
  const adapters = new Map<string, BlockchainAdapter>();
  for (const adapter of config.adapters) {
    if (!adapter.chainId || adapters.has(adapter.chainId)) {
      throw new GhostIdError("CONFIG_INVALID", {
        message: "Blockchain adapter IDs must be unique."
      });
    }
    adapters.set(adapter.chainId, adapter);
  }
  if (!adapters.has(config.defaultChainId)) throw new GhostIdError("ADAPTER_MISSING");
  if (config.wordCount !== undefined && config.wordCount !== 12 && config.wordCount !== 24) {
    throw new GhostIdError("CONFIG_INVALID");
  }
  const profilePaths = config.profilePaths ?? [
    { chainId: config.defaultChainId, account: 0, index: 0 }
  ];
  for (const path of profilePaths) {
    if (!adapters.has(path.chainId)) throw new GhostIdError("ADAPTER_MISSING");
    for (const value of [path.account ?? 0, path.index ?? 0]) {
      if (!Number.isSafeInteger(value) || value < 0 || value > 0x7fffffff) {
        throw new GhostIdError("CONFIG_INVALID");
      }
    }
  }
  const pathKeys = new Set(
    profilePaths.map((path) => `${path.chainId}:${path.account ?? 0}:${path.index ?? 0}`)
  );
  if (pathKeys.size !== profilePaths.length) {
    throw new GhostIdError("CONFIG_INVALID", { message: "Public profile paths must be unique." });
  }
  const store =
    config.store ??
    (typeof indexedDB === "object"
      ? new IndexedDbIdentityStore({ databaseName: `GhostIDDB:${config.appId}` })
      : (() => {
          throw new GhostIdError("CONFIG_INVALID", {
            message: "A persistent identity store is required."
          });
        })());
  const lifecycle = config.lifecycle
    ? {
        lockOnHidden: config.lifecycle.lockOnHidden ?? false,
        lockOnNavigateAway: config.lifecycle.lockOnNavigateAway ?? false,
        source: config.lifecycle.source ?? defaultLifecycleSource()
      }
    : undefined;
  return {
    appId: config.appId,
    adapters,
    defaultChainId: config.defaultChainId,
    profilePaths: deepFreeze(profilePaths.map((path) => ({ ...path }))),
    wordCount: config.wordCount ?? 12,
    defaultAutoLock: validateAutoLockPolicy(config.defaultAutoLock ?? DEFAULT_AUTO_LOCK_POLICY),
    keystore: {
      argon2: resolveArgon2idParams(config.keystore?.argon2),
      ...(config.keystore?.deriver ? { deriver: config.keystore.deriver } : {}),
      random: config.keystore?.random ?? new CryptoRandomSource()
    },
    store,
    clock: config.clock ?? systemClock,
    scheduler: config.scheduler ?? systemScheduler,
    ...(lifecycle ? { lifecycle } : {}),
    broadcastChannelFactory: config.broadcastChannelFactory ?? defaultBroadcastChannelFactory
  };
}

export interface Vault {
  initialize(): Promise<void>;
  listIdentities(): Promise<readonly IdentitySummary[]>;
  getIdentity(id: string): Promise<IdentitySummary>;
  getActiveIdentityId(): string | undefined;
  getUnlockedIdentityId(): string | undefined;
  createIdentity(input: CreateIdentityInput, signal?: AbortSignal): Promise<StoredIdentity>;
  restoreIdentity(input: RestoreIdentityInput, signal?: AbortSignal): Promise<StoredIdentity>;
  importLinkedIdentity(input: IdentityTransferDto, signal?: AbortSignal): Promise<StoredIdentity>;
  exportIdentityTransfer(id?: string): Promise<IdentityTransferDto>;
  selectIdentity(id: string): Promise<void>;
  unlock(id: string, password: string, signal?: AbortSignal): Promise<void>;
  lock(id?: string, reason?: LockReason): Promise<void>;
  renameIdentity(id: string, label: string): Promise<void>;
  changePassword(id: string, current: string, next: string, signal?: AbortSignal): Promise<void>;
  revealMnemonic(id: string, password: string, signal?: AbortSignal): Promise<string>;
  deleteIdentity(id: string): Promise<void>;
  setAutoLockPolicy(policy: AutoLockPolicy, id?: string): Promise<void>;
  clearAutoLockOverride(id: string): Promise<void>;
  getEffectiveAutoLock(id: string): AutoLockPolicy;
  recordActivity(): void;
  signMessage(input: SignMessageInput): Promise<string>;
  verifyMessage(input: VerifyMessageInput): Promise<boolean>;
  subscribe(listener: VaultEventListener): () => void;
  dispose(): void;
}

export class IdentityVault implements Vault {
  readonly #config: ResolvedVaultConfig;
  readonly #records = new Map<string, StoredIdentity>();
  readonly #listeners = new Set<VaultEventListener>();
  readonly #identityOperations = new Map<string, Set<AbortController>>();
  readonly #mutex = new AsyncMutex();
  readonly #sourceId: string;
  readonly #channel?: BroadcastChannelLike;
  readonly #channelListener: EventListener;
  readonly #visibilityListener: EventListener;
  readonly #navigationListener: EventListener;
  readonly #disposeController = new AbortController();
  #initialized?: Promise<void>;
  #defaultAutoLock: AutoLockPolicy;
  #activeIdentityId?: string;
  #unlockedIdentityId?: string;
  #entropy?: Uint8Array;
  #autoLockTimer?: unknown;
  #disposed = false;

  constructor(config: GhostIdConfig) {
    this.#config = resolveConfig(config);
    this.#defaultAutoLock = this.#config.defaultAutoLock;
    const sourceBytes = new CryptoRandomSource().bytes(16);
    this.#sourceId = sourceBytes.reduce(
      (result, byte) => `${result}${byte.toString(16).padStart(2, "0")}`,
      ""
    );
    zeroBytes(sourceBytes);
    this.#channel = this.#config.broadcastChannelFactory(`ghostid:${this.#config.appId}:vault:v1`);
    this.#channelListener = ((event: MessageEvent<unknown>) => {
      void this.#handleInvalidation(event.data).catch(() => {
        if (this.#disposed) return;
        this.#emit({
          type: "VAULT_ERROR",
          operation: "invalidation",
          error: new GhostIdError("STORAGE_FAILED", {
            retryable: true,
            context: { operation: "invalidation" }
          }),
          at: this.#nowIso()
        });
      });
    }) as EventListener;
    this.#channel?.addEventListener("message", this.#channelListener);
    this.#visibilityListener = () => {
      if (this.#config.lifecycle?.source?.visibilityState === "hidden") {
        this.#triggerLock(undefined, "hidden");
      }
    };
    this.#navigationListener = () => {
      this.#triggerLock(undefined, "navigate-away");
    };
    if (this.#config.lifecycle?.lockOnHidden) {
      this.#config.lifecycle.source?.addEventListener("visibilitychange", this.#visibilityListener);
    }
    if (this.#config.lifecycle?.lockOnNavigateAway) {
      this.#config.lifecycle.source?.addEventListener("pagehide", this.#navigationListener);
    }
  }

  initialize(): Promise<void> {
    this.#assertUsable();
    if (!this.#initialized) {
      this.#initialized = this.#initialize().catch((error: unknown) => {
        this.#initialized = undefined;
        throw operationError(error, { operation: "initialize" });
      });
    }
    return this.#initialized;
  }

  async #initialize(): Promise<void> {
    await this.#config.store.initialize();
    this.#assertUsable();
    const records = await this.#config.store.listIdentities();
    this.#assertUsable();
    this.#records.clear();
    for (const candidate of records) {
      const record = validateStoredIdentity(candidate);
      this.#records.set(record.id, record);
    }
    const persistedPolicy = await this.#config.store.getSetting<JsonValue>(DEFAULT_POLICY_SETTING);
    this.#assertUsable();
    if (persistedPolicy !== undefined) {
      this.#defaultAutoLock = validateAutoLockPolicy(persistedPolicy as AutoLockPolicy);
    }
    const persistedSelection = await this.#config.store.getSetting<string>(ACTIVE_IDENTITY_SETTING);
    this.#assertUsable();
    if (persistedSelection !== undefined && this.#records.has(persistedSelection)) {
      this.#activeIdentityId = persistedSelection;
    } else {
      if (persistedSelection !== undefined) {
        await this.#config.store.deleteSetting(ACTIVE_IDENTITY_SETTING);
        this.#assertUsable();
      }
      this.#activeIdentityId = sortIdentities([...this.#records.values()]).find(
        (identity) => identity.lastAccess !== undefined
      )?.id;
    }
  }

  async listIdentities(): Promise<readonly IdentitySummary[]> {
    await this.initialize();
    return deepFreeze(
      sortIdentities([...this.#records.values()]).map((identity) =>
        toIdentitySummary(identity, this.#unlockedIdentityId)
      )
    );
  }

  async getIdentity(id: string): Promise<IdentitySummary> {
    await this.initialize();
    return toIdentitySummary(this.#requireRecord(id), this.#unlockedIdentityId);
  }

  getActiveIdentityId(): string | undefined {
    this.#assertUsable();
    return this.#activeIdentityId;
  }

  getUnlockedIdentityId(): string | undefined {
    this.#assertUsable();
    return this.#unlockedIdentityId;
  }

  async createIdentity(input: CreateIdentityInput, signal?: AbortSignal): Promise<StoredIdentity> {
    const operation = this.#openOperation(signal);
    try {
      operation.assertActive();
      await this.initialize();
      operation.assertActive();
      return await this.#mutex.run(async () => {
        operation.assertActive();
        const label = normalizeLabel(input.label);
        const metadata = validateMetadata(input.metadata ?? {});
        const wordCount = input.wordCount ?? this.#config.wordCount;
        if (wordCount !== 12 && wordCount !== 24) throw new GhostIdError("CONFIG_INVALID");
        const entropy = input.mnemonic
          ? entropyFromMnemonic(input.mnemonic)
          : this.#config.keystore.random.bytes(wordCount === 12 ? 16 : 32);
        try {
          const material = deriveIdentityMaterialFromEntropy(entropy);
          if (this.#records.has(material.id)) {
            throw new GhostIdError("IDENTITY_EXISTS", { context: { identityId: material.id } });
          }
          const publicProfile = await this.#derivePublicProfile(entropy, operation);
          const keystore = await this.#awaitOperation(
            this.#encrypt(entropy, input.password, material, operation.signal),
            operation
          );
          const record = validateStoredIdentity({
            ...material,
            label,
            metadata,
            createdAt: this.#nowIso(),
            lastAccess: this.#nowIso(),
            keystore,
            publicProfile
          });
          await this.#commitAndSelect(record, "replaced", "insert", operation);
          operation.assertActive();
          this.#replaceUnlocked(record.id, entropy, "switch");
          this.#emit({ type: "IDENTITY_CREATED", identityId: record.id, at: this.#nowIso() });
          this.#emit({ type: "IDENTITY_SWITCHED", identityId: record.id, at: this.#nowIso() });
          this.#emit({ type: "UNLOCKED", identityId: record.id, at: this.#nowIso() });
          return deepClone(record);
        } finally {
          zeroBytes(entropy);
        }
      });
    } finally {
      operation.close();
    }
  }

  async restoreIdentity(
    input: RestoreIdentityInput,
    signal?: AbortSignal
  ): Promise<StoredIdentity> {
    const operation = this.#openOperation(signal);
    try {
      operation.assertActive();
      await this.initialize();
      operation.assertActive();
      return await this.#mutex.run(async () => {
        operation.assertActive();
        const entropy = entropyFromMnemonic(input.mnemonic);
        try {
          const material = deriveIdentityMaterialFromEntropy(entropy);
          const existing = this.#records.get(material.id);
          const editedLabel = input.label === undefined ? undefined : normalizeLabel(input.label);
          const editedMetadata =
            input.metadata === undefined ? undefined : validateMetadata(input.metadata);
          const label = editedLabel ?? existing?.label ?? "Restored identity";
          const metadata = editedMetadata ?? existing?.metadata ?? validateMetadata();
          const keystore = await this.#awaitOperation(
            this.#encrypt(entropy, input.password, material, operation.signal),
            operation
          );
          const publicProfile =
            existing?.publicProfile ?? (await this.#derivePublicProfile(entropy, operation));
          const fallback = validateStoredIdentity({
            ...material,
            label,
            metadata,
            createdAt: existing?.createdAt ?? this.#nowIso(),
            lastAccess: this.#nowIso(),
            keystore,
            publicProfile,
            ...(existing?.autoLock ? { autoLock: existing.autoLock } : {})
          });
          operation.assertActive();
          const stored = await this.#config.store.mergeIdentityAndSetting(
            fallback,
            (current) => {
              const latest = validateStoredIdentity(current);
              return validateStoredIdentity({
                ...latest,
                ...(editedLabel === undefined ? {} : { label: editedLabel }),
                ...(editedMetadata === undefined ? {} : { metadata: editedMetadata }),
                keystore,
                publicProfile: latest.publicProfile ?? publicProfile,
                lastAccess: fallback.lastAccess
              });
            },
            { key: ACTIVE_IDENTITY_SETTING, value: fallback.id },
            operation.signal
          );
          operation.assertActive();
          const record = validateStoredIdentity(stored);
          if (record.id !== fallback.id) throw new GhostIdError("STORAGE_FAILED");
          this.#records.set(record.id, record);
          this.#activeIdentityId = record.id;
          this.#broadcast(record.id, "replaced");
          this.#replaceUnlocked(record.id, entropy, "switch");
          this.#emit({ type: "IDENTITY_RESTORED", identityId: record.id, at: this.#nowIso() });
          this.#emit({ type: "IDENTITY_SWITCHED", identityId: record.id, at: this.#nowIso() });
          this.#emit({ type: "UNLOCKED", identityId: record.id, at: this.#nowIso() });
          return deepClone(record);
        } finally {
          zeroBytes(entropy);
        }
      });
    } finally {
      operation.close();
    }
  }

  async importLinkedIdentity(
    input: IdentityTransferDto,
    signal?: AbortSignal
  ): Promise<StoredIdentity> {
    this.#assertUsable();
    const dto = validateTransferDto(input);
    const operation = this.#openOperation(signal, dto.id);
    try {
      operation.assertActive();
      await this.initialize();
      operation.assertActive();
      return await this.#mutex.run(async () => {
        operation.assertActive();
        if (this.#records.has(dto.id)) {
          throw new GhostIdError("IDENTITY_EXISTS", { context: { identityId: dto.id } });
        }
        const record = validateStoredIdentity({
          id: dto.id,
          fingerprint: dto.fingerprint,
          publicKey: dto.publicKey,
          label: dto.label,
          metadata: dto.metadata,
          createdAt: dto.createdAt,
          keystore: dto.keystore,
          ...(dto.publicProfile ? { publicProfile: dto.publicProfile } : {})
        });
        try {
          await this.#commitAndSelect(record, "imported", "insert", operation);
        } catch (error) {
          operation.assertActive();
          if (
            isGhostIdError(error, "IDENTITY_EXISTS") ||
            isGhostIdError(error, "TRANSFER_INVALID")
          ) {
            throw error;
          }
          throw new GhostIdError("LINK_IMPORT_FAILED", { cause: error });
        }
        operation.assertActive();
        if (this.#unlockedIdentityId && this.#unlockedIdentityId !== record.id) {
          this.#clearUnlocked("switch");
        }
        operation.assertActive();
        this.#emit({ type: "IDENTITY_IMPORTED", identityId: record.id, at: this.#nowIso() });
        this.#emit({ type: "IDENTITY_SWITCHED", identityId: record.id, at: this.#nowIso() });
        return deepClone(record);
      });
    } finally {
      operation.close();
    }
  }

  async exportIdentityTransfer(id = this.#activeIdentityId): Promise<IdentityTransferDto> {
    await this.initialize();
    if (!id) throw new GhostIdError("IDENTITY_NOT_ACTIVE");
    if (this.#activeIdentityId !== id) {
      throw new GhostIdError("IDENTITY_NOT_ACTIVE", { context: { identityId: id } });
    }
    if (this.#unlockedIdentityId !== id || !this.#entropy) {
      throw new GhostIdError("IDENTITY_LOCKED", { context: { identityId: id } });
    }
    return toTransferDto(this.#requireRecord(id));
  }

  async selectIdentity(id: string): Promise<void> {
    await this.initialize();
    await this.#mutex.run(async () => {
      this.#requireRecord(id);
      if (this.#activeIdentityId === id) return;
      await this.#persistSelection(id);
      if (this.#unlockedIdentityId && this.#unlockedIdentityId !== id)
        this.#clearUnlocked("switch");
      this.#emit({ type: "IDENTITY_SWITCHED", identityId: id, at: this.#nowIso() });
    });
  }

  async unlock(id: string, password: string, signal?: AbortSignal): Promise<void> {
    const operation = this.#openOperation(signal, id);
    try {
      operation.assertActive();
      await this.initialize();
      operation.assertActive();
      await this.#mutex.run(async () => {
        operation.assertActive();
        const record = this.#requireRecord(id);
        const entropy = await this.#awaitOperation(
          decryptKeystoreV1(
            record.keystore,
            password,
            { id: record.id, publicKey: record.publicKey },
            this.#keystoreOptions(operation.signal)
          ),
          operation,
          zeroBytes
        );
        try {
          operation.assertActive();
          const profile = await this.#derivePublicProfile(entropy, operation);
          const switched = this.#activeIdentityId !== id;
          await this.#patch(
            id,
            {
              expectedKeystore: record.keystore,
              publicProfile: profile,
              lastAccess: this.#nowIso()
            },
            "updated",
            false,
            operation,
            true
          );
          operation.assertActive();
          this.#replaceUnlocked(id, entropy, "switch");
          if (switched)
            this.#emit({ type: "IDENTITY_SWITCHED", identityId: id, at: this.#nowIso() });
          this.#emit({ type: "UNLOCKED", identityId: id, at: this.#nowIso() });
        } finally {
          zeroBytes(entropy);
        }
      });
    } finally {
      operation.close();
    }
  }

  async lock(id?: string, reason: LockReason = "manual"): Promise<void> {
    await this.initialize();
    await this.#mutex.run(() => {
      if (id && id !== this.#unlockedIdentityId) return;
      this.#clearUnlocked(reason);
    });
  }

  async renameIdentity(id: string, label: string): Promise<void> {
    await this.initialize();
    await this.#mutex.run(async () => {
      this.#requireRecord(id);
      await this.#patch(id, { label: normalizeLabel(label) }, "updated");
      this.#emit({ type: "IDENTITY_RENAMED", identityId: id, at: this.#nowIso() });
    });
  }

  async changePassword(
    id: string,
    current: string,
    next: string,
    signal?: AbortSignal
  ): Promise<void> {
    const operation = this.#openOperation(signal, id);
    try {
      operation.assertActive();
      await this.initialize();
      operation.assertActive();
      await this.#mutex.run(async () => {
        operation.assertActive();
        const record = this.#requireRecord(id);
        const entropy = await this.#awaitOperation(
          decryptKeystoreV1(
            record.keystore,
            current,
            { id: record.id, publicKey: record.publicKey },
            this.#keystoreOptions(operation.signal)
          ),
          operation,
          zeroBytes
        );
        try {
          operation.assertActive();
          const keystore = await this.#awaitOperation(
            this.#encrypt(entropy, next, record, operation.signal),
            operation
          );
          await this.#patch(
            id,
            { expectedKeystore: record.keystore, keystore },
            "reencrypted",
            true,
            operation
          );
          operation.assertActive();
          if (this.#unlockedIdentityId === id) this.#replaceUnlocked(id, entropy, "switch");
          this.#emit({ type: "PASSWORD_CHANGED", identityId: id, at: this.#nowIso() });
        } finally {
          zeroBytes(entropy);
        }
      });
    } finally {
      operation.close();
    }
  }

  async revealMnemonic(id: string, password: string, signal?: AbortSignal): Promise<string> {
    const operation = this.#openOperation(signal, id);
    try {
      operation.assertActive();
      await this.initialize();
      operation.assertActive();
      return await this.#mutex.run(async () => {
        operation.assertActive();
        const record = this.#requireRecord(id);
        const entropy = await this.#awaitOperation(
          decryptKeystoreV1(
            record.keystore,
            password,
            { id: record.id, publicKey: record.publicKey },
            this.#keystoreOptions(operation.signal)
          ),
          operation,
          zeroBytes
        );
        try {
          operation.assertActive();
          const mnemonic = mnemonicFromEntropy(entropy);
          operation.assertActive();
          this.#emit({ type: "SEED_REVEALED", identityId: id, at: this.#nowIso() });
          return mnemonic;
        } finally {
          zeroBytes(entropy);
        }
      });
    } finally {
      operation.close();
    }
  }

  async deleteIdentity(id: string): Promise<void> {
    await this.initialize();
    await this.#mutex.run(async () => {
      this.#requireRecord(id);
      const deletingActive = this.#activeIdentityId === id;
      const nextActive = deletingActive
        ? sortIdentities([...this.#records.values()].filter((identity) => identity.id !== id)).find(
            (identity) => identity.lastAccess !== undefined
          )?.id
        : this.#activeIdentityId;
      if (deletingActive) {
        await this.#config.store.deleteIdentityAndMutateSetting(
          id,
          nextActive
            ? { key: ACTIVE_IDENTITY_SETTING, value: nextActive }
            : { key: ACTIVE_IDENTITY_SETTING, delete: true }
        );
      } else {
        await this.#config.store.deleteIdentity(id);
      }
      if (this.#unlockedIdentityId === id) this.#clearUnlocked("manual");
      this.#records.delete(id);
      if (deletingActive) this.#activeIdentityId = nextActive;
      this.#broadcast(id, "deleted");
      this.#emit({ type: "IDENTITY_DELETED", identityId: id, at: this.#nowIso() });
    });
  }

  async setAutoLockPolicy(policy: AutoLockPolicy, id?: string): Promise<void> {
    await this.initialize();
    const validated = validateAutoLockPolicy(policy);
    await this.#mutex.run(async () => {
      if (!id) {
        await this.#config.store.setSetting(DEFAULT_POLICY_SETTING, validated);
        this.#defaultAutoLock = validated;
        if (this.#unlockedIdentityId && !this.#requireRecord(this.#unlockedIdentityId).autoLock) {
          this.#armAutoLock();
        }
        this.#emit({ type: "DEFAULT_AUTO_LOCK_CHANGED", policy: validated, at: this.#nowIso() });
        return;
      }
      this.#requireRecord(id);
      await this.#patch(id, { autoLock: validated }, "updated");
      if (this.#unlockedIdentityId === id) this.#armAutoLock();
      this.#emit({
        type: "AUTO_LOCK_CHANGED",
        identityId: id,
        policy: validated,
        at: this.#nowIso()
      });
    });
  }

  async clearAutoLockOverride(id: string): Promise<void> {
    await this.initialize();
    await this.#mutex.run(async () => {
      this.#requireRecord(id);
      await this.#patch(id, { autoLock: null }, "updated");
      if (this.#unlockedIdentityId === id) this.#armAutoLock();
      this.#emit({ type: "AUTO_LOCK_CHANGED", identityId: id, policy: null, at: this.#nowIso() });
    });
  }

  getEffectiveAutoLock(id: string): AutoLockPolicy {
    this.#assertUsable();
    return deepClone(this.#requireRecord(id).autoLock ?? this.#defaultAutoLock);
  }

  recordActivity(): void {
    this.#assertUsable();
    if (!this.#unlockedIdentityId) return;
    const policy = this.getEffectiveAutoLock(this.#unlockedIdentityId);
    if (policy.mode === "duration" && policy.resetOnActivity) this.#armAutoLock();
  }

  async signMessage(input: SignMessageInput): Promise<string> {
    await this.initialize();
    return this.#mutex.run(async () => {
      const id = input.identityId ?? this.#activeIdentityId;
      if (!id || this.#activeIdentityId !== id) {
        throw new GhostIdError("IDENTITY_NOT_ACTIVE", {
          context: id ? { identityId: id } : undefined
        });
      }
      if (this.#unlockedIdentityId !== id || !this.#entropy) {
        throw new GhostIdError("IDENTITY_LOCKED", { context: { identityId: id } });
      }
      const adapter = this.#adapter(input.chainId ?? this.#config.defaultChainId);
      const secret = new OwnedSecretInput(this.#entropy);
      const message = messageBytes(input.message);
      try {
        const signature = await adapter.signMessage(secret, message, {
          account: input.account,
          index: input.index
        });
        this.recordActivity();
        return signature;
      } catch (error) {
        if (error instanceof GhostIdError) throw error;
        throw new GhostIdError("DERIVATION_FAILED", { cause: error });
      } finally {
        secret.dispose();
        zeroBytes(message);
      }
    });
  }

  async verifyMessage(input: VerifyMessageInput): Promise<boolean> {
    await this.initialize();
    const adapter = this.#adapter(input.chainId ?? this.#config.defaultChainId);
    const publicKey = copyBytes(input.publicKey);
    const message = messageBytes(input.message);
    try {
      return await adapter.verifyMessage(publicKey, message, input.signature);
    } finally {
      zeroBytes(publicKey);
      zeroBytes(message);
    }
  }

  subscribe(listener: VaultEventListener): () => void {
    this.#assertUsable();
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#disposeController.abort();
    this.#identityOperations.clear();
    this.#clearUnlocked("disposed");
    this.#listeners.clear();
    this.#channel?.removeEventListener("message", this.#channelListener);
    this.#channel?.close();
    this.#config.lifecycle?.source?.removeEventListener(
      "visibilitychange",
      this.#visibilityListener
    );
    this.#config.lifecycle?.source?.removeEventListener("pagehide", this.#navigationListener);
    this.#records.clear();
    this.#config.store.close();
  }

  async #derivePublicProfile(
    entropy: Uint8Array,
    operation?: VaultOperation
  ): Promise<PublicProfile> {
    const addresses = [];
    for (const path of this.#config.profilePaths) {
      operation?.assertActive();
      const adapter = this.#adapter(path.chainId);
      const secret = new OwnedSecretInput(entropy);
      try {
        const derived = await adapter.derivePublic(secret, {
          account: path.account ?? 0,
          index: path.index ?? 0
        });
        operation?.assertActive();
        addresses.push({
          chainId: path.chainId,
          address: derived.address,
          account: path.account ?? 0,
          index: path.index ?? 0
        });
      } catch (error) {
        operation?.assertActive();
        throw new GhostIdError("DERIVATION_FAILED", { cause: error });
      } finally {
        secret.dispose();
      }
    }
    return validatePublicProfile({ addresses })!;
  }

  #encrypt(
    entropy: Uint8Array,
    password: string,
    binding: { readonly id: string; readonly publicKey: string },
    signal?: AbortSignal
  ): Promise<string> {
    return encryptKeystoreV1(entropy, password, binding, this.#keystoreOptions(signal));
  }

  #keystoreOptions(signal?: AbortSignal): {
    readonly argon2: Argon2idParams;
    readonly deriver?: Argon2idDeriver;
    readonly random: RandomSource;
    readonly signal?: AbortSignal;
  } {
    return {
      argon2: this.#config.keystore.argon2,
      ...(this.#config.keystore.deriver ? { deriver: this.#config.keystore.deriver } : {}),
      random: this.#config.keystore.random,
      ...(signal ? { signal } : {})
    };
  }

  async #patch(
    identityId: string,
    patch: IdentityRecordPatch,
    action: InvalidationMessage["action"],
    broadcast = true,
    operation?: VaultOperation,
    select = false
  ): Promise<void> {
    operation?.assertActive();
    const stored = await this.#config.store.patchIdentity(identityId, patch, {
      ...(select ? { setting: { key: ACTIVE_IDENTITY_SETTING, value: identityId } } : {}),
      ...(operation ? { signal: operation.signal } : {})
    });
    operation?.assertActive();
    const validated = validateStoredIdentity(stored);
    if (validated.id !== identityId) throw new GhostIdError("STORAGE_FAILED");
    this.#records.set(validated.id, validated);
    if (select) this.#activeIdentityId = identityId;
    if (broadcast) this.#broadcast(validated.id, action);
  }

  async #commitAndSelect(
    record: StoredIdentity,
    action: InvalidationMessage["action"],
    mode: "insert" | "update" | "upsert",
    operation?: VaultOperation,
    broadcast = true
  ): Promise<void> {
    operation?.assertActive();
    const validated = validateStoredIdentity(record);
    await this.#config.store.commitIdentityAndSetting(
      validated,
      { key: ACTIVE_IDENTITY_SETTING, value: validated.id },
      mode,
      operation?.signal
    );
    operation?.assertActive();
    this.#records.set(validated.id, validated);
    this.#activeIdentityId = validated.id;
    if (broadcast) this.#broadcast(validated.id, action);
  }

  async #persistSelection(identityId: string, operation?: VaultOperation): Promise<void> {
    operation?.assertActive();
    await this.#config.store.setSetting(ACTIVE_IDENTITY_SETTING, identityId);
    operation?.assertActive();
    this.#activeIdentityId = identityId;
  }

  #replaceUnlocked(id: string, entropy: Uint8Array, previousReason: LockReason): void {
    if (this.#unlockedIdentityId && this.#unlockedIdentityId !== id)
      this.#clearUnlocked(previousReason);
    zeroBytes(this.#entropy);
    this.#entropy = copyBytes(entropy);
    this.#unlockedIdentityId = id;
    this.#activeIdentityId = id;
    this.#armAutoLock();
  }

  #clearUnlocked(reason: LockReason): void {
    this.#clearTimer();
    const id = this.#unlockedIdentityId;
    zeroBytes(this.#entropy);
    this.#entropy = undefined;
    this.#unlockedIdentityId = undefined;
    if (id) this.#emit({ type: "LOCKED", identityId: id, reason, at: this.#nowIso() });
  }

  #armAutoLock(): void {
    this.#clearTimer();
    const id = this.#unlockedIdentityId;
    if (!id) return;
    const policy = this.getEffectiveAutoLock(id);
    if (policy.mode === "never") return;
    this.#autoLockTimer = this.#config.scheduler.setTimeout(() => {
      this.#triggerLock(id, "auto-lock");
    }, policy.durationMs);
  }

  #triggerLock(
    identityId: string | undefined,
    reason: "auto-lock" | "hidden" | "navigate-away"
  ): void {
    void this.lock(identityId, reason).catch(() => {
      // Lifecycle callbacks have no promise consumer. Contain failures here and
      // publish only a stable, secret-safe diagnostic while the vault is alive.
      if (this.#disposed) return;
      this.#emit({
        type: "VAULT_ERROR",
        operation: "lock",
        reason,
        error: new GhostIdError("STORAGE_FAILED", {
          retryable: true,
          context: { operation: `lock.${reason}` }
        }),
        at: this.#nowIso()
      });
    });
  }

  #clearTimer(): void {
    if (this.#autoLockTimer !== undefined) {
      this.#config.scheduler.clearTimeout(this.#autoLockTimer);
      this.#autoLockTimer = undefined;
    }
  }

  #adapter(chainId: string): BlockchainAdapter {
    const adapter = this.#config.adapters.get(chainId);
    if (!adapter) throw new GhostIdError("ADAPTER_MISSING");
    return adapter;
  }

  #requireRecord(id: string): StoredIdentity {
    const record = this.#records.get(id);
    if (!record) throw new GhostIdError("IDENTITY_NOT_FOUND", { context: { identityId: id } });
    return record;
  }

  #emit(event: GhostIdEvent): void {
    const frozen = deepFreeze({ ...event }) as Readonly<GhostIdEvent>;
    for (const listener of [...this.#listeners]) {
      try {
        listener(frozen);
      } catch {
        // Consumer listeners are isolated from vault authorization and mutation paths.
      }
    }
  }

  #broadcast(identityId: string, action: InvalidationMessage["action"]): void {
    this.#channel?.postMessage({
      v: 1,
      appId: this.#config.appId,
      source: this.#sourceId,
      identityId,
      action
    } satisfies InvalidationMessage);
  }

  async #handleInvalidation(value: unknown): Promise<void> {
    if (this.#disposed || !this.#isInvalidation(value) || value.source === this.#sourceId) return;
    const critical = ["deleted", "replaced", "reencrypted", "imported"].includes(value.action);
    if (critical) {
      this.#abortIdentityOperations(value.identityId);
    }
    await this.initialize();
    await this.#mutex.run(async () => {
      // A critical invalidation is an authorization boundary, not merely a cache
      // refresh. Revoke the stale secret before touching storage so a failed or
      // malformed replacement read can never preserve an unlocked session.
      if (critical && this.#unlockedIdentityId === value.identityId) {
        this.#clearUnlocked("invalidated");
      }
      if (critical) this.#records.delete(value.identityId);

      try {
        if (value.action !== "deleted") {
          const current = await this.#config.store.getIdentity(value.identityId);
          if (current) this.#records.set(value.identityId, validateStoredIdentity(current));
        }
        if (
          this.#activeIdentityId === value.identityId &&
          (value.action === "deleted" || !this.#records.has(value.identityId))
        ) {
          this.#activeIdentityId = undefined;
        }
      } catch (error) {
        // Locked management flows are identity-bound too. Publish the critical
        // invalidation even when its cache refresh fails so clients dispose those
        // controllers; the channel listener also reports the typed storage error.
        if (critical) {
          if (this.#activeIdentityId === value.identityId) this.#activeIdentityId = undefined;
          this.#emitInvalidation(value);
        }
        throw error;
      }
      this.#emitInvalidation(value);
    });
  }

  #emitInvalidation(value: InvalidationMessage): void {
    this.#emit({
      type: "VAULT_INVALIDATED",
      identityId: value.identityId,
      action: value.action,
      at: this.#nowIso()
    });
  }

  #isInvalidation(value: unknown): value is InvalidationMessage {
    if (!value || typeof value !== "object") return false;
    const message = value as Partial<InvalidationMessage>;
    return (
      message.v === 1 &&
      message.appId === this.#config.appId &&
      typeof message.source === "string" &&
      typeof message.identityId === "string" &&
      typeof message.action === "string" &&
      ["deleted", "replaced", "reencrypted", "imported", "updated"].includes(message.action)
    );
  }

  #abortIdentityOperations(identityId: string): void {
    for (const operation of this.#identityOperations.get(identityId) ?? []) operation.abort();
  }

  #nowIso(): string {
    return new Date(this.#config.clock.now()).toISOString();
  }

  async #awaitOperation<T>(
    promise: Promise<T>,
    operation: VaultOperation,
    discard?: (value: T) => void
  ): Promise<T> {
    try {
      const result = await promise;
      try {
        operation.assertActive();
      } catch (error) {
        discard?.(result);
        throw error;
      }
      return result;
    } catch (error) {
      operation.assertActive();
      throw error;
    }
  }

  #openOperation(externalSignal?: AbortSignal, identityId?: string): VaultOperation {
    this.#assertUsable();
    const controller = new AbortController();
    if (identityId) {
      const operations = this.#identityOperations.get(identityId) ?? new Set<AbortController>();
      operations.add(controller);
      this.#identityOperations.set(identityId, operations);
    }
    const sources = externalSignal
      ? [this.#disposeController.signal, externalSignal]
      : [this.#disposeController.signal];
    const abort = (): void => controller.abort();
    for (const source of sources) {
      if (source.aborted) controller.abort();
      else source.addEventListener("abort", abort, { once: true });
    }
    let closed = false;
    return {
      signal: controller.signal,
      assertActive: () => {
        if (this.#disposed || this.#disposeController.signal.aborted) {
          throw new GhostIdError("DISPOSED");
        }
        if (controller.signal.aborted) {
          throw new GhostIdError("OPERATION_FAILED", {
            message: "The operation was cancelled."
          });
        }
      },
      close: () => {
        if (closed) return;
        closed = true;
        for (const source of sources) source.removeEventListener("abort", abort);
        if (identityId) {
          const operations = this.#identityOperations.get(identityId);
          operations?.delete(controller);
          if (operations?.size === 0) this.#identityOperations.delete(identityId);
        }
      }
    };
  }

  #assertUsable(): void {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
  }
}
