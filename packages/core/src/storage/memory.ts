import type {
  IdentityRecordPatch,
  IdentityRecordMerger,
  IdentityStore,
  JsonValue,
  PatchIdentityOptions,
  SettingMutation,
  StoredIdentity
} from "../types.js";
import { GhostIdError } from "../errors.js";
import { deepClone } from "../utils.js";

export class MemoryIdentityStore implements IdentityStore {
  readonly #identities = new Map<string, StoredIdentity>();
  readonly #settings = new Map<string, JsonValue>();
  #closed = false;

  initialize(): Promise<void> {
    this.#assertOpen();
    return Promise.resolve();
  }

  listIdentities(): Promise<readonly StoredIdentity[]> {
    this.#assertOpen();
    return Promise.resolve([...this.#identities.values()].map(deepClone));
  }

  getIdentity(id: string): Promise<StoredIdentity | undefined> {
    this.#assertOpen();
    const value = this.#identities.get(id);
    return Promise.resolve(value ? deepClone(value) : undefined);
  }

  putIdentity(identity: StoredIdentity): Promise<void> {
    this.#assertOpen();
    this.#identities.set(identity.id, deepClone(identity));
    return Promise.resolve();
  }

  updateIdentity(identity: StoredIdentity, signal?: AbortSignal): Promise<void> {
    this.#assertOpen();
    if (signal?.aborted) {
      return Promise.reject(
        new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." })
      );
    }
    if (!this.#identities.has(identity.id)) {
      return Promise.reject(
        new GhostIdError("IDENTITY_NOT_FOUND", { context: { identityId: identity.id } })
      );
    }
    this.#identities.set(identity.id, deepClone(identity));
    return Promise.resolve();
  }

  patchIdentity(
    id: string,
    patch: IdentityRecordPatch,
    options: PatchIdentityOptions = {}
  ): Promise<StoredIdentity> {
    this.#assertOpen();
    if (options.signal?.aborted) {
      return Promise.reject(
        new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." })
      );
    }
    const current = this.#identities.get(id);
    if (!current) {
      return Promise.reject(
        new GhostIdError("IDENTITY_NOT_FOUND", { context: { identityId: id } })
      );
    }
    if (patch.expectedKeystore !== undefined && current.keystore !== patch.expectedKeystore) {
      return Promise.reject(
        new GhostIdError("OPERATION_FAILED", {
          retryable: true,
          context: { identityId: id, operation: "identity.compare-and-swap" }
        })
      );
    }

    const updated = this.#applyPatch(current, patch);
    const settingValue = options.setting ? deepClone(options.setting.value) : undefined;
    this.#identities.set(id, updated);
    if (options.setting) this.#settings.set(options.setting.key, settingValue!);
    return Promise.resolve(deepClone(updated));
  }

  mergeIdentityAndSetting(
    fallback: StoredIdentity,
    merge: IdentityRecordMerger,
    setting: { readonly key: string; readonly value: JsonValue },
    signal?: AbortSignal
  ): Promise<StoredIdentity> {
    this.#assertOpen();
    if (signal?.aborted) {
      return Promise.reject(
        new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." })
      );
    }
    const current = this.#identities.get(fallback.id);
    const updated = deepClone(current ? merge(deepClone(current)) : fallback);
    if (updated.id !== fallback.id) {
      return Promise.reject(new GhostIdError("STORAGE_FAILED"));
    }
    const settingValue = deepClone(setting.value);
    this.#identities.set(updated.id, updated);
    this.#settings.set(setting.key, settingValue);
    return Promise.resolve(deepClone(updated));
  }

  addIdentity(identity: StoredIdentity, signal?: AbortSignal): Promise<void> {
    this.#assertOpen();
    if (signal?.aborted) {
      return Promise.reject(
        new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." })
      );
    }
    if (this.#identities.has(identity.id)) {
      return Promise.reject(
        new GhostIdError("IDENTITY_EXISTS", { context: { identityId: identity.id } })
      );
    }
    this.#identities.set(identity.id, deepClone(identity));
    return Promise.resolve();
  }

  commitIdentityAndSetting(
    identity: StoredIdentity,
    setting: { readonly key: string; readonly value: JsonValue },
    mode: "insert" | "update" | "upsert",
    signal?: AbortSignal
  ): Promise<void> {
    this.#assertOpen();
    if (signal?.aborted) {
      return Promise.reject(
        new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." })
      );
    }
    const exists = this.#identities.has(identity.id);
    if (mode === "insert" && exists) {
      return Promise.reject(
        new GhostIdError("IDENTITY_EXISTS", { context: { identityId: identity.id } })
      );
    }
    if (mode === "update" && !exists) {
      return Promise.reject(
        new GhostIdError("IDENTITY_NOT_FOUND", { context: { identityId: identity.id } })
      );
    }

    // Clone both values before mutating either map so an unsupported value can
    // never leave this in-memory transaction half-applied.
    const storedIdentity = deepClone(identity);
    const storedSetting = deepClone(setting.value);
    this.#identities.set(identity.id, storedIdentity);
    this.#settings.set(setting.key, storedSetting);
    return Promise.resolve();
  }

  deleteIdentity(id: string): Promise<void> {
    this.#assertOpen();
    this.#identities.delete(id);
    return Promise.resolve();
  }

  deleteIdentityAndMutateSetting(
    id: string,
    setting: SettingMutation,
    signal?: AbortSignal
  ): Promise<void> {
    this.#assertOpen();
    if (signal?.aborted) {
      return Promise.reject(
        new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." })
      );
    }
    const settingValue = "value" in setting ? deepClone(setting.value) : undefined;
    this.#identities.delete(id);
    if ("value" in setting) this.#settings.set(setting.key, settingValue!);
    else this.#settings.delete(setting.key);
    return Promise.resolve();
  }

  getSetting<T extends JsonValue>(key: string): Promise<T | undefined> {
    this.#assertOpen();
    const value = this.#settings.get(key);
    return Promise.resolve(value === undefined ? undefined : (deepClone(value) as T));
  }

  setSetting(key: string, value: JsonValue): Promise<void> {
    this.#assertOpen();
    this.#settings.set(key, deepClone(value));
    return Promise.resolve();
  }

  deleteSetting(key: string): Promise<void> {
    this.#assertOpen();
    this.#settings.delete(key);
    return Promise.resolve();
  }

  close(): void {
    // No external resource is held; encrypted records remain reusable by tests/hosts.
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error("MemoryIdentityStore is closed");
  }

  #applyPatch(current: StoredIdentity, patch: IdentityRecordPatch): StoredIdentity {
    const updated: StoredIdentity = {
      ...current,
      ...(patch.label === undefined ? {} : { label: patch.label }),
      ...(patch.metadata === undefined ? {} : { metadata: deepClone(patch.metadata) }),
      ...(patch.keystore === undefined ? {} : { keystore: patch.keystore }),
      ...(patch.publicProfile === undefined
        ? {}
        : { publicProfile: deepClone(patch.publicProfile) }),
      ...(patch.lastAccess === undefined ? {} : { lastAccess: patch.lastAccess }),
      ...(patch.autoLock === undefined || patch.autoLock === null
        ? {}
        : { autoLock: deepClone(patch.autoLock) })
    };
    if (patch.autoLock === null) delete (updated as { autoLock?: unknown }).autoLock;
    return deepClone(updated);
  }
}
