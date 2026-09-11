import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";

import { IdentityVault, IndexedDbIdentityStore } from "../src/index.js";
import { STRONG_PASSWORD, VECTOR_MNEMONIC, baseConfig, expectGhostError } from "./helpers.js";

function deleteDatabase(factory: IDBFactory, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.deleteDatabase(name);
    request.onsuccess = (): void => resolve();
    request.onerror = (): void => reject(request.error);
    request.onblocked = (): void => reject(new Error(`Deleting ${name} was blocked.`));
  });
}

describe("IndexedDB v1", () => {
  test("creates identities/settings stores and addIdentity is atomic no-overwrite", async () => {
    const factory = new IDBFactory();
    const store = new IndexedDbIdentityStore({
      databaseName: "GhostIDDB:com.example.indexed",
      indexedDB: factory
    });
    const config = baseConfig({
      appId: "com.example.indexed",
      store,
      broadcastChannelFactory: () => undefined
    });
    const vault = new IdentityVault(config);
    const identity = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Indexed",
      password: STRONG_PASSWORD
    });

    const contender = new IdentityVault(
      baseConfig({
        appId: "com.example.indexed",
        store: new IndexedDbIdentityStore({
          databaseName: "GhostIDDB:com.example.indexed",
          indexedDB: factory
        }),
        broadcastChannelFactory: () => undefined
      })
    );
    await contender.initialize();
    await expectGhostError(
      contender.createIdentity({
        mnemonic: VECTOR_MNEMONIC,
        label: "Must not overwrite",
        password: STRONG_PASSWORD
      }),
      "IDENTITY_EXISTS"
    );
    expect((await contender.getIdentity(identity.id)).label).toBe("Indexed");

    await store.setSetting("atomic.marker", "before");
    await expectGhostError(
      store.commitIdentityAndSetting(
        { ...identity, label: "Must not replace" },
        { key: "atomic.marker", value: "after" },
        "insert"
      ),
      "IDENTITY_EXISTS"
    );
    expect(await store.getSetting("atomic.marker")).toBe("before");
    expect((await store.getIdentity(identity.id))?.label).toBe("Indexed");

    await store.commitIdentityAndSetting(
      { ...identity, label: "Atomic update" },
      { key: "atomic.marker", value: "after" },
      "update"
    );
    expect((await store.getIdentity(identity.id))?.label).toBe("Atomic update");
    expect(await store.getSetting("atomic.marker")).toBe("after");
    const patched = await store.patchIdentity(
      identity.id,
      { expectedKeystore: identity.keystore, label: "Atomic field patch" },
      { setting: { key: "atomic.marker", value: "patched" } }
    );
    expect(patched.label).toBe("Atomic field patch");
    expect(patched.keystore).toBe(identity.keystore);
    expect(await store.getSetting("atomic.marker")).toBe("patched");
    await expectGhostError(
      store.patchIdentity(identity.id, {
        expectedKeystore: `${identity.keystore}stale`,
        label: "Must not apply"
      }),
      "OPERATION_FAILED"
    );
    expect((await store.getIdentity(identity.id))?.label).toBe("Atomic field patch");
    const merged = await store.mergeIdentityAndSetting(
      { ...identity, label: "Fallback must not replace" },
      (current) => ({ ...current, label: "Merged latest" }),
      { key: "atomic.marker", value: "merged" }
    );
    expect(merged.label).toBe("Merged latest");
    expect(await store.getSetting("atomic.marker")).toBe("merged");
    await store.deleteIdentityAndMutateSetting(identity.id, {
      key: "atomic.marker",
      delete: true
    });
    expect(await store.getIdentity(identity.id)).toBeUndefined();
    expect(await store.getSetting("atomic.marker")).toBeUndefined();
    vault.dispose();
    contender.dispose();
  });

  test("different app IDs use isolated default database namespaces", async () => {
    const factory = new IDBFactory();
    const firstStore = new IndexedDbIdentityStore({
      databaseName: "GhostIDDB:com.example.one",
      indexedDB: factory
    });
    const secondStore = new IndexedDbIdentityStore({
      databaseName: "GhostIDDB:com.example.two",
      indexedDB: factory
    });
    await Promise.all([firstStore.initialize(), secondStore.initialize()]);
    await firstStore.setSetting("marker", "one");
    expect(await firstStore.getSetting("marker")).toBe("one");
    expect(await secondStore.getSetting("marker")).toBeUndefined();
    firstStore.close();
    secondStore.close();
  });

  test("close during initialize retires the pending connection and permits reopening", async () => {
    const factory = new IDBFactory();
    const databaseName = "GhostIDDB:com.example.close-during-open";
    const store = new IndexedDbIdentityStore({ databaseName, indexedDB: factory });

    const opening = store.initialize();
    store.close();
    await expectGhostError(opening, "STORAGE_FAILED");
    await deleteDatabase(factory, databaseName);

    await store.initialize();
    await store.setSetting("marker", "reopened");
    expect(await store.getSetting("marker")).toBe("reopened");
    store.close();
  });

  test("conditional updates never upsert deleted rows and pre-aborted inserts never start", async () => {
    const factory = new IDBFactory();
    const store = new IndexedDbIdentityStore({
      databaseName: "GhostIDDB:com.example.conditional",
      indexedDB: factory
    });
    const vault = new IdentityVault(
      baseConfig({
        appId: "com.example.conditional",
        store,
        broadcastChannelFactory: () => undefined
      })
    );
    const identity = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Conditional",
      password: STRONG_PASSWORD
    });
    await vault.deleteIdentity(identity.id);
    await expectGhostError(store.updateIdentity(identity), "IDENTITY_NOT_FOUND");
    const controller = new AbortController();
    controller.abort();
    await expectGhostError(store.addIdentity(identity, controller.signal), "OPERATION_FAILED");
    expect(await store.listIdentities()).toEqual([]);
    vault.dispose();
  });
});
