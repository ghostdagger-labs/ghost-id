import { beforeEach, describe, expect, test } from "bun:test";

import { GhostIdError, IdentityVault, MemoryIdentityStore, createGhostId } from "../src/index.js";
import { validateMetadata } from "../src/utils.js";
import {
  NEXT_PASSWORD,
  SECOND_MNEMONIC,
  STRONG_PASSWORD,
  DeferredArgon2idDeriver,
  DeterministicRandomSource,
  TestLifecycleSource,
  VECTOR_MNEMONIC,
  baseConfig,
  expectGhostError,
  flushAsync,
  resetBroadcastChannels
} from "./helpers.js";

class FailNextAtomicCommitStore extends MemoryIdentityStore {
  #failure?: GhostIdError;
  #settingFailure?: GhostIdError;
  #deleteFailure?: GhostIdError;
  #readFailure?: GhostIdError;

  failNext(message = "The atomic setting write failed."): void {
    this.#failure = new GhostIdError("STORAGE_FAILED", { message });
  }

  failNextSetting(): void {
    this.#settingFailure = new GhostIdError("STORAGE_FAILED");
  }

  failNextDelete(): void {
    this.#deleteFailure = new GhostIdError("STORAGE_FAILED");
  }

  failNextRead(): void {
    this.#readFailure = new GhostIdError("STORAGE_FAILED", {
      message: "Untrusted storage detail which must not be reported."
    });
  }

  override commitIdentityAndSetting(
    identity: Parameters<MemoryIdentityStore["commitIdentityAndSetting"]>[0],
    setting: Parameters<MemoryIdentityStore["commitIdentityAndSetting"]>[1],
    mode: Parameters<MemoryIdentityStore["commitIdentityAndSetting"]>[2],
    signal?: AbortSignal
  ): Promise<void> {
    const failure = this.#failure;
    this.#failure = undefined;
    return failure
      ? Promise.reject(failure)
      : super.commitIdentityAndSetting(identity, setting, mode, signal);
  }

  override mergeIdentityAndSetting(
    fallback: Parameters<MemoryIdentityStore["mergeIdentityAndSetting"]>[0],
    merge: Parameters<MemoryIdentityStore["mergeIdentityAndSetting"]>[1],
    setting: Parameters<MemoryIdentityStore["mergeIdentityAndSetting"]>[2],
    signal?: AbortSignal
  ): ReturnType<MemoryIdentityStore["mergeIdentityAndSetting"]> {
    const failure = this.#failure;
    this.#failure = undefined;
    return failure
      ? Promise.reject(failure)
      : super.mergeIdentityAndSetting(fallback, merge, setting, signal);
  }

  override setSetting(key: string, value: Parameters<MemoryIdentityStore["setSetting"]>[1]) {
    const failure = this.#settingFailure;
    this.#settingFailure = undefined;
    return failure ? Promise.reject(failure) : super.setSetting(key, value);
  }

  override deleteIdentityAndMutateSetting(
    id: string,
    setting: Parameters<MemoryIdentityStore["deleteIdentityAndMutateSetting"]>[1],
    signal?: AbortSignal
  ): Promise<void> {
    const failure = this.#deleteFailure;
    this.#deleteFailure = undefined;
    return failure
      ? Promise.reject(failure)
      : super.deleteIdentityAndMutateSetting(id, setting, signal);
  }

  override getIdentity(id: string) {
    const failure = this.#readFailure;
    this.#readFailure = undefined;
    return failure ? Promise.reject(failure) : super.getIdentity(id);
  }
}

class RejectingInitializeStore extends MemoryIdentityStore {
  override initialize(): Promise<void> {
    return Promise.reject(
      new GhostIdError("STORAGE_FAILED", {
        message: "Untrusted lifecycle detail which must not be reported."
      })
    );
  }
}

class RejectingLockVault extends IdentityVault {
  override lock(): Promise<void> {
    return Promise.reject(new Error("Untrusted timer detail which must not be reported."));
  }
}

beforeEach(() => resetBroadcastChannels());

describe("configuration", () => {
  test("uses the signaling protocol's DNS-style reverse-domain appId rule", () => {
    for (const appId of ["com.example.ghostid", "7com.a1-b2.app9", "a.b"]) {
      const vault = new IdentityVault(baseConfig({ appId }));
      vault.dispose();
    }
    for (const appId of [
      "localhost",
      "com..ghostid",
      "com.-ghostid.app",
      "com.ghostid-.app",
      "com.Example.app",
      `${"a".repeat(64)}.app`,
      `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(62)}`
    ]) {
      expect(() => new IdentityVault(baseConfig({ appId }))).toThrow(
        expect.objectContaining({ code: "CONFIG_INVALID" })
      );
    }
  });
});

describe("metadata and identity records", () => {
  test("accepts only JSON-safe metadata, caps bytes, and never invokes accessors", () => {
    let getterCalls = 0;
    const value = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(value, "secret", {
      enumerable: true,
      get: () => {
        getterCalls += 1;
        return "do not read";
      }
    });
    expect(() => validateMetadata(value)).toThrow(GhostIdError);
    expect(getterCalls).toBe(0);

    const symbolValue = { safe: true } as Record<PropertyKey, unknown>;
    symbolValue[Symbol("hidden")] = "no";
    expect(() => validateMetadata(symbolValue as Record<string, unknown>)).toThrow(GhostIdError);
    expect(() => validateMetadata({ huge: "x".repeat(17 * 1024) })).toThrow(GhostIdError);
    expect(() => validateMetadata({ text: "\ud800" })).toThrow(GhostIdError);

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => validateMetadata(cyclic)).toThrow(GhostIdError);
  });
});

describe("vault lifecycle and management", () => {
  test("create saves, selects, unlocks, exposes only a specific public address, and scrubs adapter secrets", async () => {
    const config = baseConfig();
    const vault = new IdentityVault(config);
    const events: unknown[] = [];
    vault.subscribe((event) => events.push(event));
    const stored = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Main identity",
      password: STRONG_PASSWORD,
      metadata: { purpose: "personal" }
    });

    expect(vault.getActiveIdentityId()).toBe(stored.id);
    expect(vault.getUnlockedIdentityId()).toBe(stored.id);
    expect(stored.id).toMatch(/^identity_[A-F0-9]{64}$/u);
    expect(stored.publicProfile?.addresses[0]?.address).toStartWith("test:");
    expect(JSON.stringify(stored.publicProfile)).not.toMatch(/xpub/iu);
    expect(config.adapter.lastSecretView?.every((byte) => byte === 0)).toBe(true);
    expect(JSON.stringify(events)).not.toContain(VECTOR_MNEMONIC);
    expect(JSON.stringify(events)).not.toContain(STRONG_PASSWORD);
    vault.dispose();
  });

  test("rename never touches the keystore; reveal always verifies a fresh password", async () => {
    const config = baseConfig();
    const vault = new IdentityVault(config);
    const stored = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Before",
      password: STRONG_PASSWORD
    });
    const kdfCalls = config.deriver.calls;
    await vault.renameIdentity(stored.id, "After");
    expect(config.deriver.calls).toBe(kdfCalls);
    const persisted = await config.store.getIdentity(stored.id);
    expect(persisted?.label).toBe("After");
    expect(persisted?.keystore).toBe(stored.keystore);

    await expectGhostError(
      vault.revealMnemonic(stored.id, "wrong but sufficiently long password"),
      "UNLOCK_FAILED"
    );
    expect(await vault.revealMnemonic(stored.id, STRONG_PASSWORD)).toBe(VECTOR_MNEMONIC);
    vault.dispose();
  });

  test("change password preserves public identity and invalidates the old password", async () => {
    const config = baseConfig();
    const vault = new IdentityVault(config);
    const original = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Primary",
      password: STRONG_PASSWORD,
      metadata: { color: "green" }
    });
    await vault.changePassword(original.id, STRONG_PASSWORD, NEXT_PASSWORD);
    await vault.lock();
    await expectGhostError(vault.unlock(original.id, STRONG_PASSWORD), "UNLOCK_FAILED");
    await vault.unlock(original.id, NEXT_PASSWORD);
    const updated = await vault.getIdentity(original.id);
    expect(updated).toMatchObject({
      id: original.id,
      label: original.label,
      publicKey: original.publicKey,
      metadata: original.metadata,
      publicProfile: original.publicProfile
    });
    vault.dispose();
  });

  test("a stale same-origin management patch cannot restore an older keystore", async () => {
    const store = new MemoryIdentityStore();
    const appId = "com.example.stale-management";
    const first = new IdentityVault(
      baseConfig({ appId, store, broadcastChannelFactory: () => undefined })
    );
    const original = await first.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Before",
      password: STRONG_PASSWORD
    });
    await first.lock();

    const stale = new IdentityVault(
      baseConfig({ appId, store, broadcastChannelFactory: () => undefined })
    );
    await stale.initialize();
    await first.changePassword(original.id, STRONG_PASSWORD, NEXT_PASSWORD);
    const changedKeystore = (await store.getIdentity(original.id))?.keystore;

    // The stale client can decrypt its cached old record, but the atomic
    // keystore comparison prevents that unlock from writing the old record back.
    await expectGhostError(stale.unlock(original.id, STRONG_PASSWORD), "OPERATION_FAILED");
    expect(stale.getUnlockedIdentityId()).toBeUndefined();

    await stale.renameIdentity(original.id, "Renamed from stale client");
    await stale.setAutoLockPolicy({ mode: "never" }, original.id);
    const persisted = await store.getIdentity(original.id);
    expect(persisted?.label).toBe("Renamed from stale client");
    expect(persisted?.autoLock).toEqual({ mode: "never" });
    expect(persisted?.keystore).toBe(changedKeystore);
    expect(persisted?.keystore).not.toBe(original.keystore);

    first.dispose();
    stale.dispose();

    const relaunched = new IdentityVault(
      baseConfig({ appId, store, broadcastChannelFactory: () => undefined })
    );
    await expectGhostError(relaunched.unlock(original.id, STRONG_PASSWORD), "UNLOCK_FAILED");
    await relaunched.unlock(original.id, NEXT_PASSWORD);
    expect((await relaunched.getIdentity(original.id)).label).toBe("Renamed from stale client");
    relaunched.dispose();
  });

  test("same-seed restore resets password while preserving identity-owned and device-local fields", async () => {
    const config = baseConfig();
    const vault = new IdentityVault(config);
    const original = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Keep this",
      password: STRONG_PASSWORD,
      metadata: { note: "preserved" }
    });
    await vault.setAutoLockPolicy({ mode: "never" }, original.id);
    const restored = await vault.restoreIdentity({
      mnemonic: VECTOR_MNEMONIC,
      password: NEXT_PASSWORD
    });
    expect(restored.id).toBe(original.id);
    expect(restored.createdAt).toBe(original.createdAt);
    expect(restored.label).toBe("Keep this");
    expect(restored.metadata).toEqual({ note: "preserved" });
    expect(restored.publicProfile).toEqual(original.publicProfile);
    expect(restored.autoLock).toEqual({ mode: "never" });
    await vault.lock();
    await expectGhostError(vault.unlock(restored.id, STRONG_PASSWORD), "UNLOCK_FAILED");
    await vault.unlock(restored.id, NEXT_PASSWORD);
    vault.dispose();
  });

  test("a slow same-seed restore merges against the latest durable management fields", async () => {
    const store = new MemoryIdentityStore();
    const appId = "com.example.restore-merge";
    const seed = new IdentityVault(
      baseConfig({ appId, store, broadcastChannelFactory: () => undefined })
    );
    const original = await seed.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Before restore",
      password: STRONG_PASSWORD,
      metadata: { note: "keep" }
    });
    seed.dispose();

    const restoreDeriver = new DeferredArgon2idDeriver();
    const restoring = new IdentityVault(
      baseConfig({
        appId,
        store,
        broadcastChannelFactory: () => undefined,
        keystore: { deriver: restoreDeriver, random: new DeterministicRandomSource() }
      })
    );
    const managing = new IdentityVault(
      baseConfig({ appId, store, broadcastChannelFactory: () => undefined })
    );
    await Promise.all([restoring.initialize(), managing.initialize()]);

    const pendingRestore = restoring.restoreIdentity({
      mnemonic: VECTOR_MNEMONIC,
      password: NEXT_PASSWORD
    });
    await restoreDeriver.waitForPending();
    await managing.renameIdentity(original.id, "Concurrent rename");
    await managing.setAutoLockPolicy({ mode: "never" }, original.id);
    restoreDeriver.resolveNext();

    const restored = await pendingRestore;
    expect(restored).toMatchObject({
      id: original.id,
      label: "Concurrent rename",
      metadata: { note: "keep" },
      autoLock: { mode: "never" },
      createdAt: original.createdAt
    });
    expect((await store.getIdentity(original.id))?.label).toBe("Concurrent rename");
    managing.dispose();
    restoring.dispose();

    const relaunched = new IdentityVault(
      baseConfig({ appId, store, broadcastChannelFactory: () => undefined })
    );
    await relaunched.unlock(original.id, NEXT_PASSWORD);
    relaunched.dispose();
  });

  test("linked DTO excludes device state, imports locked, and atomically refuses replacement", async () => {
    const sourceConfig = baseConfig();
    const source = new IdentityVault(sourceConfig);
    const stored = await source.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Linked",
      password: STRONG_PASSWORD
    });
    await source.setAutoLockPolicy({ mode: "never" }, stored.id);
    const dto = await source.exportIdentityTransfer();
    expect(dto).not.toHaveProperty("lastAccess");
    expect(dto).not.toHaveProperty("autoLock");
    const targetConfig = baseConfig({ appId: "com.example.target" });
    const target = new IdentityVault(targetConfig);
    await expectGhostError(
      target.importLinkedIdentity({ ...dto, unexpected: true } as unknown as typeof dto),
      "TRANSFER_INVALID"
    );
    const imported = await target.importLinkedIdentity(dto);
    expect(imported.lastAccess).toBeUndefined();
    expect(imported.autoLock).toBeUndefined();
    expect(target.getActiveIdentityId()).toBe(stored.id);
    expect(target.getUnlockedIdentityId()).toBeUndefined();
    await expectGhostError(target.importLinkedIdentity(dto), "IDENTITY_EXISTS");
    expect((await target.getIdentity(stored.id)).label).toBe("Linked");
    source.dispose();
    target.dispose();
  });

  test("create, restore, and authenticated import commit identity plus selection atomically", async () => {
    const store = new FailNextAtomicCommitStore();
    const config = baseConfig({ appId: "com.example.atomic-acquisition", store });
    const vault = new IdentityVault(config);

    store.failNext();
    await expectGhostError(
      vault.createIdentity({
        mnemonic: VECTOR_MNEMONIC,
        label: "Atomic create",
        password: STRONG_PASSWORD
      }),
      "STORAGE_FAILED"
    );
    expect(await store.listIdentities()).toEqual([]);
    expect(await store.getSetting("selection.activeIdentityId")).toBeUndefined();
    expect(vault.getActiveIdentityId()).toBeUndefined();
    expect(vault.getUnlockedIdentityId()).toBeUndefined();

    const first = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Atomic create",
      password: STRONG_PASSWORD
    });
    const second = await vault.createIdentity({
      mnemonic: SECOND_MNEMONIC,
      label: "Keep selected",
      password: STRONG_PASSWORD
    });
    const originalFirst = await store.getIdentity(first.id);
    store.failNext();
    await expectGhostError(
      vault.restoreIdentity({ mnemonic: VECTOR_MNEMONIC, password: NEXT_PASSWORD }),
      "STORAGE_FAILED"
    );
    expect(await store.getIdentity(first.id)).toEqual(originalFirst);
    expect(await store.getSetting("selection.activeIdentityId")).toBe(second.id);
    expect(vault.getActiveIdentityId()).toBe(second.id);

    const source = new IdentityVault(baseConfig({ appId: "com.example.atomic-source" }));
    await source.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Linked",
      password: STRONG_PASSWORD
    });
    const dto = await source.exportIdentityTransfer();
    const importStore = new FailNextAtomicCommitStore();
    const target = new IdentityVault(
      baseConfig({ appId: "com.example.atomic-import", store: importStore })
    );
    importStore.failNext("The selection write failed before transaction commit.");
    await expectGhostError(target.importLinkedIdentity(dto), "LINK_IMPORT_FAILED");
    expect(await importStore.getIdentity(dto.id)).toBeUndefined();
    expect(await importStore.getSetting("selection.activeIdentityId")).toBeUndefined();

    const imported = await target.importLinkedIdentity(dto);
    expect(imported.id).toBe(dto.id);
    expect(target.getActiveIdentityId()).toBe(dto.id);
    expect(target.getUnlockedIdentityId()).toBeUndefined();
    expect(await importStore.getSetting("selection.activeIdentityId")).toBe(dto.id);

    source.dispose();
    target.dispose();
    vault.dispose();
  });

  test("selection and active deletion leave memory and persistence unchanged on failure", async () => {
    const store = new FailNextAtomicCommitStore();
    const vault = new IdentityVault(baseConfig({ appId: "com.example.atomic-selection", store }));
    const first = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "First",
      password: STRONG_PASSWORD
    });
    const second = await vault.createIdentity({
      mnemonic: SECOND_MNEMONIC,
      label: "Second",
      password: STRONG_PASSWORD
    });
    expect(vault.getActiveIdentityId()).toBe(second.id);
    expect(vault.getUnlockedIdentityId()).toBe(second.id);

    store.failNextSetting();
    await expectGhostError(vault.selectIdentity(first.id), "STORAGE_FAILED");
    expect(vault.getActiveIdentityId()).toBe(second.id);
    expect(vault.getUnlockedIdentityId()).toBe(second.id);
    expect(await store.getSetting("selection.activeIdentityId")).toBe(second.id);

    const events: string[] = [];
    vault.subscribe((event) => events.push(event.type));
    store.failNextDelete();
    await expectGhostError(vault.deleteIdentity(second.id), "STORAGE_FAILED");
    expect(await store.getIdentity(second.id)).toBeDefined();
    expect(vault.getActiveIdentityId()).toBe(second.id);
    expect(vault.getUnlockedIdentityId()).toBe(second.id);
    expect(await store.getSetting("selection.activeIdentityId")).toBe(second.id);
    expect(events).not.toContain("IDENTITY_DELETED");

    await vault.deleteIdentity(second.id);
    expect(await store.getIdentity(second.id)).toBeUndefined();
    expect(vault.getActiveIdentityId()).toBe(first.id);
    expect(vault.getUnlockedIdentityId()).toBeUndefined();
    expect(await store.getSetting("selection.activeIdentityId")).toBe(first.id);
    vault.dispose();
  });

  test("selection is durable and stale selection is removed", async () => {
    const store = new MemoryIdentityStore();
    const firstConfig = baseConfig({ store, appId: "com.example.selection" });
    const first = new IdentityVault(firstConfig);
    const one = await first.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "One",
      password: STRONG_PASSWORD
    });
    const two = await first.createIdentity({
      mnemonic: SECOND_MNEMONIC,
      label: "Two",
      password: STRONG_PASSWORD
    });
    await first.selectIdentity(one.id);
    first.dispose();

    const second = new IdentityVault(baseConfig({ store, appId: "com.example.selection" }));
    await second.initialize();
    expect(second.getActiveIdentityId()).toBe(one.id);
    await second.deleteIdentity(one.id);
    expect(second.getActiveIdentityId()).toBe(two.id);
    second.dispose();
  });

  test("auto-lock fires, resetOnActivity rearms, override wins, and never has no timer", async () => {
    const config = baseConfig({
      defaultAutoLock: { mode: "duration", durationMs: 1_000, resetOnActivity: true }
    });
    const vault = new IdentityVault(config);
    const identity = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Timed",
      password: STRONG_PASSWORD
    });
    expect(config.time.pending).toBe(1);
    config.time.advance(900);
    vault.recordActivity();
    config.time.advance(200);
    await flushAsync();
    expect(vault.getUnlockedIdentityId()).toBe(identity.id);
    config.time.advance(800);
    await flushAsync();
    expect(vault.getUnlockedIdentityId()).toBeUndefined();

    await vault.unlock(identity.id, STRONG_PASSWORD);
    await vault.setAutoLockPolicy({ mode: "never" }, identity.id);
    expect(vault.getEffectiveAutoLock(identity.id)).toEqual({ mode: "never" });
    expect(config.time.pending).toBe(0);
    vault.dispose();
  });

  test("optional hidden/navigation lifecycle triggers lock and listeners are owned", async () => {
    const lifecycle = new TestLifecycleSource();
    const config = baseConfig({
      lifecycle: { lockOnHidden: true, lockOnNavigateAway: true, source: lifecycle },
      defaultAutoLock: { mode: "never" }
    });
    const vault = new IdentityVault(config);
    const identity = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Lifecycle",
      password: STRONG_PASSWORD
    });
    expect(lifecycle.listenerCount("visibilitychange")).toBe(1);
    expect(lifecycle.listenerCount("pagehide")).toBe(1);
    lifecycle.visibilityState = "hidden";
    lifecycle.dispatch("visibilitychange");
    await flushAsync();
    expect(vault.getUnlockedIdentityId()).toBeUndefined();
    await vault.unlock(identity.id, STRONG_PASSWORD);
    lifecycle.dispatch("pagehide");
    await flushAsync();
    expect(vault.getUnlockedIdentityId()).toBeUndefined();
    vault.dispose();
    expect(lifecycle.listenerCount("visibilitychange")).toBe(0);
    expect(lifecycle.listenerCount("pagehide")).toBe(0);
  });

  test("contains and reports lifecycle-triggered lock failures without leaking causes", async () => {
    const lifecycle = new TestLifecycleSource();
    const vault = new IdentityVault(
      baseConfig({
        appId: "com.example.lifecycle-lock-failure",
        store: new RejectingInitializeStore(),
        lifecycle: { lockOnHidden: true, lockOnNavigateAway: true, source: lifecycle }
      })
    );
    const events: unknown[] = [];
    vault.subscribe((event) => events.push(event));

    lifecycle.visibilityState = "hidden";
    lifecycle.dispatch("visibilitychange");
    lifecycle.dispatch("pagehide");
    await flushAsync();

    expect(events).toContainEqual(
      expect.objectContaining({
        type: "VAULT_ERROR",
        operation: "lock",
        reason: "hidden",
        error: expect.objectContaining({ code: "STORAGE_FAILED", retryable: true })
      })
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "VAULT_ERROR",
        operation: "lock",
        reason: "navigate-away",
        error: expect.objectContaining({ code: "STORAGE_FAILED", retryable: true })
      })
    );
    expect(JSON.stringify(events)).not.toContain("Untrusted lifecycle detail");
    vault.dispose();
  });

  test("contains and reports auto-lock callback rejections", async () => {
    const config = baseConfig({
      appId: "com.example.auto-lock-failure",
      defaultAutoLock: { mode: "duration", durationMs: 1_000, resetOnActivity: false }
    });
    const vault = new RejectingLockVault(config);
    const events: unknown[] = [];
    vault.subscribe((event) => events.push(event));
    await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Timer failure",
      password: STRONG_PASSWORD
    });

    config.time.advance(1_000);
    await flushAsync();

    expect(events).toContainEqual(
      expect.objectContaining({
        type: "VAULT_ERROR",
        operation: "lock",
        reason: "auto-lock",
        error: expect.objectContaining({ code: "STORAGE_FAILED", retryable: true })
      })
    );
    expect(JSON.stringify(events)).not.toContain("Untrusted timer detail");
    vault.dispose();
  });

  test("signing requires active unlocked identity and never exposes an adapter private key", async () => {
    const config = baseConfig();
    const client = createGhostId(config);
    await client.ready();
    const identity = await client.vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Signer",
      password: STRONG_PASSWORD
    });
    const signature = await client.signMessage({ message: "hello" });
    expect(config.adapter.signCalls).toBe(1);
    expect(config.adapter.lastSecretView?.every((byte) => byte === 0)).toBe(true);
    expect(config.adapter.lastPublicKey).toBeDefined();
    expect(
      await client.verifyMessage({
        publicKey: config.adapter.lastPublicKey!,
        message: "hello",
        signature
      })
    ).toBe(true);
    await client.vault.lock();
    await expectGhostError(
      client.signMessage({ identityId: identity.id, message: "no" }),
      "IDENTITY_LOCKED"
    );
    client.dispose();
  });

  test("replacement in another same-origin client locks stale in-memory secrets", async () => {
    const store = new MemoryIdentityStore();
    const first = new IdentityVault(baseConfig({ store, appId: "com.example.broadcast" }));
    await first.initialize();
    const identity = await first.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Shared DB",
      password: STRONG_PASSWORD
    });
    const second = new IdentityVault(baseConfig({ store, appId: "com.example.broadcast" }));
    await second.initialize();
    await second.unlock(identity.id, STRONG_PASSWORD);
    expect(second.getUnlockedIdentityId()).toBe(identity.id);
    await first.changePassword(identity.id, STRONG_PASSWORD, NEXT_PASSWORD);
    await flushAsync();
    expect(second.getUnlockedIdentityId()).toBeUndefined();
    first.dispose();
    second.dispose();
  });

  test("reports asynchronous invalidation read failures without leaking their cause", async () => {
    const store = new FailNextAtomicCommitStore();
    const first = new IdentityVault(
      baseConfig({ appId: "com.example.invalidation-failure", store })
    );
    const identity = await first.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Before",
      password: STRONG_PASSWORD
    });
    const second = new IdentityVault(
      baseConfig({ appId: "com.example.invalidation-failure", store })
    );
    await second.initialize();
    const events: unknown[] = [];
    second.subscribe((event) => events.push(event));

    store.failNextRead();
    await first.renameIdentity(identity.id, "After");
    await flushAsync();
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "VAULT_ERROR",
        operation: "invalidation",
        error: expect.objectContaining({ code: "STORAGE_FAILED", retryable: true })
      })
    );
    expect(JSON.stringify(events)).not.toContain("Untrusted storage detail");
    first.dispose();
    second.dispose();
  });

  test("a cross-tab delete cannot be resurrected by an in-flight unlock", async () => {
    const seedConfig = baseConfig({ appId: "com.example.delete-unlock-race" });
    const seedVault = new IdentityVault(seedConfig);
    const identity = await seedVault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Delete me",
      password: STRONG_PASSWORD
    });
    await seedVault.lock();
    seedVault.dispose();

    const deriver = new DeferredArgon2idDeriver();
    const unlocking = new IdentityVault(
      baseConfig({
        appId: "com.example.delete-unlock-race",
        store: seedConfig.store,
        keystore: { deriver, random: new DeterministicRandomSource() }
      })
    );
    const deleting = new IdentityVault(
      baseConfig({ appId: "com.example.delete-unlock-race", store: seedConfig.store })
    );
    await Promise.all([unlocking.initialize(), deleting.initialize()]);
    const pendingUnlock = unlocking.unlock(identity.id, STRONG_PASSWORD);
    await deriver.waitForPending();
    await deleting.deleteIdentity(identity.id);
    await flushAsync();
    expect(deriver.signals[0]?.aborted).toBe(true);
    deriver.resolveNext();
    await expectGhostError(pendingUnlock, "OPERATION_FAILED");
    await flushAsync();
    expect(await seedConfig.store.getIdentity(identity.id)).toBeUndefined();
    unlocking.dispose();
    deleting.dispose();

    const relaunched = new IdentityVault(
      baseConfig({ appId: "com.example.delete-unlock-race", store: seedConfig.store })
    );
    expect(await relaunched.listIdentities()).toEqual([]);
    relaunched.dispose();
  });

  test("aborted restore and password change cannot replace a persisted keystore", async () => {
    const seedConfig = baseConfig({ appId: "com.example.abort-replacement" });
    const seedVault = new IdentityVault(seedConfig);
    const stored = await seedVault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Original",
      password: STRONG_PASSWORD
    });
    seedVault.dispose();

    const restoreDeriver = new DeferredArgon2idDeriver();
    const restoreVault = new IdentityVault(
      baseConfig({
        appId: "com.example.abort-replacement",
        store: seedConfig.store,
        keystore: { deriver: restoreDeriver, random: new DeterministicRandomSource() }
      })
    );
    const restoreAbort = new AbortController();
    const pendingRestore = restoreVault.restoreIdentity(
      { mnemonic: VECTOR_MNEMONIC, password: NEXT_PASSWORD },
      restoreAbort.signal
    );
    await restoreDeriver.waitForPending();
    restoreAbort.abort();
    restoreDeriver.resolveNext();
    await expectGhostError(pendingRestore, "OPERATION_FAILED");
    expect((await seedConfig.store.getIdentity(stored.id))?.keystore).toBe(stored.keystore);
    restoreVault.dispose();

    const changeDeriver = new DeferredArgon2idDeriver();
    const changeVault = new IdentityVault(
      baseConfig({
        appId: "com.example.abort-replacement",
        store: seedConfig.store,
        keystore: { deriver: changeDeriver, random: new DeterministicRandomSource() }
      })
    );
    const changeAbort = new AbortController();
    const pendingChange = changeVault.changePassword(
      stored.id,
      STRONG_PASSWORD,
      NEXT_PASSWORD,
      changeAbort.signal
    );
    await changeDeriver.waitForPending();
    changeAbort.abort();
    changeDeriver.resolveNext();
    await expectGhostError(pendingChange, "OPERATION_FAILED");
    expect(changeDeriver.pending).toBe(0);
    expect((await seedConfig.store.getIdentity(stored.id))?.keystore).toBe(stored.keystore);
    changeVault.dispose();
  });
});
