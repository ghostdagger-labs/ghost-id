import { GhostIdError } from "../errors.js";
import type {
  IdentityRecordPatch,
  IdentityRecordMerger,
  IdentityStore,
  JsonValue,
  PatchIdentityOptions,
  SettingMutation,
  StoredIdentity
} from "../types.js";
import { deepClone } from "../utils.js";

const IDENTITIES = "identities";
const SETTINGS = "settings";

interface SettingRecord {
  readonly key: string;
  readonly value: JsonValue;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = (): void => resolve(request.result);
    request.onerror = (): void =>
      reject(new GhostIdError("STORAGE_FAILED", { cause: request.error }));
  });
}

function cancelled(): GhostIdError {
  return new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw cancelled();
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = (): void => resolve();
    transaction.onabort = (): void =>
      reject(new GhostIdError("STORAGE_FAILED", { cause: transaction.error }));
    transaction.onerror = (): void =>
      reject(new GhostIdError("STORAGE_FAILED", { cause: transaction.error }));
  });
}

function abortTransactionOnSignal(transaction: IDBTransaction, signal?: AbortSignal): () => void {
  if (!signal) return () => {};
  const onAbort = (): void => {
    try {
      transaction.abort();
    } catch {
      // A transaction which has already completed cannot be retroactively cancelled.
    }
  };
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();
  return () => signal.removeEventListener("abort", onAbort);
}

export interface IndexedDbIdentityStoreOptions {
  readonly databaseName?: string;
  readonly indexedDB?: IDBFactory;
}

interface PendingOpen {
  readonly promise: Promise<void>;
  cancel(): void;
}

export class IndexedDbIdentityStore implements IdentityStore {
  readonly #databaseName: string;
  readonly #factory: IDBFactory;
  #database?: IDBDatabase;
  #opening?: PendingOpen;

  constructor(options: IndexedDbIdentityStoreOptions = {}) {
    const factory = options.indexedDB ?? globalThis.indexedDB;
    if (!factory)
      throw new GhostIdError("CONFIG_INVALID", { message: "IndexedDB is unavailable." });
    this.#factory = factory;
    this.#databaseName = options.databaseName ?? "GhostIDDB";
  }

  initialize(): Promise<void> {
    if (this.#database) return Promise.resolve();
    if (this.#opening) return this.#opening.promise;
    let cancelled = false;
    let settled = false;
    let rejectOpen!: (error: GhostIdError) => void;
    const cancel = (): void => {
      if (settled) return;
      cancelled = true;
      settled = true;
      rejectOpen(new GhostIdError("STORAGE_FAILED"));
    };
    const requestPromise = new Promise<void>((resolve, reject) => {
      rejectOpen = reject;
      const request = this.#factory.open(this.#databaseName, 1);
      request.onupgradeneeded = (): void => {
        const database = request.result;
        if (!database.objectStoreNames.contains(IDENTITIES)) {
          database.createObjectStore(IDENTITIES, { keyPath: "id" });
        }
        if (!database.objectStoreNames.contains(SETTINGS)) {
          database.createObjectStore(SETTINGS, { keyPath: "key" });
        }
      };
      request.onsuccess = (): void => {
        const database = request.result;
        if (cancelled) {
          database.close();
          return;
        }
        settled = true;
        this.#database = database;
        database.onversionchange = (): void => this.close();
        resolve();
      };
      request.onerror = (): void => {
        if (settled) return;
        settled = true;
        reject(new GhostIdError("STORAGE_FAILED", { cause: request.error }));
      };
      request.onblocked = cancel;
    });
    const pending: PendingOpen = {
      promise: requestPromise.finally(() => {
        if (this.#opening === pending) this.#opening = undefined;
      }),
      cancel
    };
    this.#opening = pending;
    return pending.promise;
  }

  async listIdentities(): Promise<readonly StoredIdentity[]> {
    const store = await this.#objectStore(IDENTITIES, "readonly");
    return deepClone(await requestResult(store.getAll() as IDBRequest<StoredIdentity[]>));
  }

  async getIdentity(id: string): Promise<StoredIdentity | undefined> {
    const store = await this.#objectStore(IDENTITIES, "readonly");
    const result = await requestResult(store.get(id) as IDBRequest<StoredIdentity | undefined>);
    return result ? deepClone(result) : undefined;
  }

  async putIdentity(identity: StoredIdentity): Promise<void> {
    const store = await this.#objectStore(IDENTITIES, "readwrite");
    const transaction = store.transaction;
    store.put(deepClone(identity));
    await transactionDone(transaction);
  }

  async updateIdentity(identity: StoredIdentity, signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    const store = await this.#objectStore(IDENTITIES, "readwrite");
    throwIfAborted(signal);
    const transaction = store.transaction;
    const stopWatchingAbort = abortTransactionOnSignal(transaction, signal);
    try {
      const existing = await requestResult(
        store.get(identity.id) as IDBRequest<StoredIdentity | undefined>
      );
      throwIfAborted(signal);
      if (!existing) {
        transaction.abort();
        throw new GhostIdError("IDENTITY_NOT_FOUND", {
          context: { identityId: identity.id }
        });
      }
      store.put(deepClone(identity));
      await transactionDone(transaction);
    } catch (error) {
      if (signal?.aborted) throw cancelled();
      throw error;
    } finally {
      stopWatchingAbort();
    }
  }

  async patchIdentity(
    id: string,
    patch: IdentityRecordPatch,
    options: PatchIdentityOptions = {}
  ): Promise<StoredIdentity> {
    throwIfAborted(options.signal);
    await this.initialize();
    throwIfAborted(options.signal);
    if (!this.#database) throw new GhostIdError("STORAGE_FAILED");

    const storeNames = options.setting ? [IDENTITIES, SETTINGS] : [IDENTITIES];
    const transaction = this.#database.transaction(storeNames, "readwrite");
    const completion = transactionDone(transaction);
    void completion.catch(() => undefined);
    const stopWatchingAbort = abortTransactionOnSignal(transaction, options.signal);
    try {
      const identities = transaction.objectStore(IDENTITIES);
      const current = await requestResult(
        identities.get(id) as IDBRequest<StoredIdentity | undefined>
      );
      throwIfAborted(options.signal);
      if (!current) {
        transaction.abort();
        await completion.catch(() => undefined);
        throw new GhostIdError("IDENTITY_NOT_FOUND", { context: { identityId: id } });
      }
      if (patch.expectedKeystore !== undefined && current.keystore !== patch.expectedKeystore) {
        transaction.abort();
        await completion.catch(() => undefined);
        throw new GhostIdError("OPERATION_FAILED", {
          retryable: true,
          context: { identityId: id, operation: "identity.compare-and-swap" }
        });
      }

      const updated = this.#applyPatch(current, patch);
      const requests: Promise<unknown>[] = [requestResult(identities.put(updated))];
      if (options.setting) {
        requests.push(
          requestResult(
            transaction.objectStore(SETTINGS).put({
              key: options.setting.key,
              value: deepClone(options.setting.value)
            } satisfies SettingRecord)
          )
        );
      }
      await Promise.all([...requests, completion]);
      return deepClone(updated);
    } catch (error) {
      try {
        transaction.abort();
      } catch {
        // It may already have completed or been aborted by the signal listener.
      }
      await completion.catch(() => undefined);
      if (options.signal?.aborted) throw cancelled();
      throw error;
    } finally {
      stopWatchingAbort();
    }
  }

  async mergeIdentityAndSetting(
    fallback: StoredIdentity,
    merge: IdentityRecordMerger,
    setting: { readonly key: string; readonly value: JsonValue },
    signal?: AbortSignal
  ): Promise<StoredIdentity> {
    throwIfAborted(signal);
    await this.initialize();
    throwIfAborted(signal);
    if (!this.#database) throw new GhostIdError("STORAGE_FAILED");

    const transaction = this.#database.transaction([IDENTITIES, SETTINGS], "readwrite");
    const completion = transactionDone(transaction);
    void completion.catch(() => undefined);
    const stopWatchingAbort = abortTransactionOnSignal(transaction, signal);
    try {
      const identities = transaction.objectStore(IDENTITIES);
      const current = await requestResult(
        identities.get(fallback.id) as IDBRequest<StoredIdentity | undefined>
      );
      throwIfAborted(signal);
      const updated = deepClone(current ? merge(deepClone(current)) : fallback);
      if (updated.id !== fallback.id) {
        transaction.abort();
        await completion.catch(() => undefined);
        throw new GhostIdError("STORAGE_FAILED");
      }
      const identityRequest = identities.put(updated);
      const settingRequest = transaction.objectStore(SETTINGS).put({
        key: setting.key,
        value: deepClone(setting.value)
      } satisfies SettingRecord);
      await Promise.all([
        requestResult(identityRequest),
        requestResult(settingRequest),
        completion
      ]);
      return deepClone(updated);
    } catch (error) {
      try {
        transaction.abort();
      } catch {
        // It may already have completed or been aborted by the signal listener.
      }
      await completion.catch(() => undefined);
      if (signal?.aborted) throw cancelled();
      throw error;
    } finally {
      stopWatchingAbort();
    }
  }

  async addIdentity(identity: StoredIdentity, signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    const store = await this.#objectStore(IDENTITIES, "readwrite");
    throwIfAborted(signal);
    const transaction = store.transaction;
    const stopWatchingAbort = abortTransactionOnSignal(transaction, signal);
    const request = store.add(deepClone(identity));
    try {
      try {
        await requestResult(request);
      } catch (error) {
        if (signal?.aborted) throw cancelled();
        if (request.error?.name === "ConstraintError") {
          throw new GhostIdError("IDENTITY_EXISTS", {
            context: { identityId: identity.id },
            cause: error
          });
        }
        throw error;
      }
      try {
        await transactionDone(transaction);
      } catch (error) {
        if (signal?.aborted) throw cancelled();
        throw error;
      }
    } finally {
      stopWatchingAbort();
    }
  }

  async commitIdentityAndSetting(
    identity: StoredIdentity,
    setting: { readonly key: string; readonly value: JsonValue },
    mode: "insert" | "update" | "upsert",
    signal?: AbortSignal
  ): Promise<void> {
    throwIfAborted(signal);
    await this.initialize();
    throwIfAborted(signal);
    if (!this.#database) throw new GhostIdError("STORAGE_FAILED");

    const transaction = this.#database.transaction([IDENTITIES, SETTINGS], "readwrite");
    const identities = transaction.objectStore(IDENTITIES);
    const settings = transaction.objectStore(SETTINGS);
    const completion = transactionDone(transaction);
    // Some validation branches abort before the common completion await. Attach
    // a rejection observer immediately so that abort can never leak an unhandled
    // promise rejection in browsers.
    void completion.catch(() => undefined);
    const stopWatchingAbort = abortTransactionOnSignal(transaction, signal);
    let identityRequest: IDBRequest<IDBValidKey> | undefined;
    try {
      if (mode === "update") {
        const existing = await requestResult(
          identities.get(identity.id) as IDBRequest<StoredIdentity | undefined>
        );
        throwIfAborted(signal);
        if (!existing) {
          transaction.abort();
          await completion.catch(() => undefined);
          throw new GhostIdError("IDENTITY_NOT_FOUND", {
            context: { identityId: identity.id }
          });
        }
        identityRequest = identities.put(deepClone(identity));
      } else {
        identityRequest =
          mode === "insert"
            ? identities.add(deepClone(identity))
            : identities.put(deepClone(identity));
      }
      const settingRequest = settings.put({
        key: setting.key,
        value: deepClone(setting.value)
      } satisfies SettingRecord);
      await Promise.all([
        requestResult(identityRequest),
        requestResult(settingRequest),
        completion
      ]);
    } catch (error) {
      const identityErrorName = (() => {
        try {
          return identityRequest?.error?.name;
        } catch {
          return undefined;
        }
      })();
      try {
        transaction.abort();
      } catch {
        // It may already have been aborted by IndexedDB or the cancellation listener.
      }
      await completion.catch(() => undefined);
      if (signal?.aborted) throw cancelled();
      if (mode === "insert" && identityErrorName === "ConstraintError") {
        throw new GhostIdError("IDENTITY_EXISTS", {
          context: { identityId: identity.id },
          cause: error
        });
      }
      throw error;
    } finally {
      stopWatchingAbort();
    }
  }

  async deleteIdentity(id: string): Promise<void> {
    const store = await this.#objectStore(IDENTITIES, "readwrite");
    const transaction = store.transaction;
    store.delete(id);
    await transactionDone(transaction);
  }

  async deleteIdentityAndMutateSetting(
    id: string,
    setting: SettingMutation,
    signal?: AbortSignal
  ): Promise<void> {
    throwIfAborted(signal);
    const settingRecord =
      "value" in setting
        ? ({ key: setting.key, value: deepClone(setting.value) } satisfies SettingRecord)
        : undefined;
    await this.initialize();
    throwIfAborted(signal);
    if (!this.#database) throw new GhostIdError("STORAGE_FAILED");

    const transaction = this.#database.transaction([IDENTITIES, SETTINGS], "readwrite");
    const completion = transactionDone(transaction);
    void completion.catch(() => undefined);
    const stopWatchingAbort = abortTransactionOnSignal(transaction, signal);
    try {
      const identityRequest = transaction.objectStore(IDENTITIES).delete(id);
      const settings = transaction.objectStore(SETTINGS);
      const settingCompletion: Promise<unknown> = settingRecord
        ? requestResult(settings.put(settingRecord))
        : requestResult(settings.delete(setting.key));
      await Promise.all([requestResult(identityRequest), settingCompletion, completion]);
    } catch (error) {
      try {
        transaction.abort();
      } catch {
        // It may already have been aborted by IndexedDB or cancellation.
      }
      await completion.catch(() => undefined);
      if (signal?.aborted) throw cancelled();
      throw error;
    } finally {
      stopWatchingAbort();
    }
  }

  async getSetting<T extends JsonValue>(key: string): Promise<T | undefined> {
    const store = await this.#objectStore(SETTINGS, "readonly");
    const result = await requestResult(store.get(key) as IDBRequest<SettingRecord | undefined>);
    return result ? (deepClone(result.value) as T) : undefined;
  }

  async setSetting(key: string, value: JsonValue): Promise<void> {
    const store = await this.#objectStore(SETTINGS, "readwrite");
    const transaction = store.transaction;
    store.put({ key, value: deepClone(value) } satisfies SettingRecord);
    await transactionDone(transaction);
  }

  async deleteSetting(key: string): Promise<void> {
    const store = await this.#objectStore(SETTINGS, "readwrite");
    const transaction = store.transaction;
    store.delete(key);
    await transactionDone(transaction);
  }

  close(): void {
    const opening = this.#opening;
    this.#opening = undefined;
    opening?.cancel();
    this.#database?.close();
    this.#database = undefined;
  }

  async #objectStore(
    name: typeof IDENTITIES | typeof SETTINGS,
    mode: IDBTransactionMode
  ): Promise<IDBObjectStore> {
    await this.initialize();
    if (!this.#database) throw new GhostIdError("STORAGE_FAILED");
    return this.#database.transaction(name, mode).objectStore(name);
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
