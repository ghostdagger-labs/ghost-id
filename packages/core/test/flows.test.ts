import { beforeEach, describe, expect, test } from "bun:test";

import {
  CreateIdentityFlowController,
  GhostIdError,
  IdentityVault,
  JoinIdentityFlowController,
  ManagementFlowController,
  MemoryIdentityStore,
  RestoreIdentityFlowController,
  ShareIdentityFlowController,
  UnlockFlowController,
  createGhostId,
  type PairingRelayPort,
  type PairingRtcPort,
  type Vault
} from "../src/index.js";
import {
  NEXT_PASSWORD,
  STRONG_PASSWORD,
  DeferredArgon2idDeriver,
  DeferredAddIdentityStore,
  DeterministicRandomSource,
  ManualTime,
  TestLifecycleSource,
  VECTOR_MNEMONIC,
  baseConfig,
  expectGhostError,
  flushAsync,
  resetBroadcastChannels
} from "./helpers.js";

class FailNextIdentityReadStore extends MemoryIdentityStore {
  #failNextRead = false;

  failNextRead(): void {
    this.#failNextRead = true;
  }

  override getIdentity(id: string): ReturnType<MemoryIdentityStore["getIdentity"]> {
    if (this.#failNextRead) {
      this.#failNextRead = false;
      return Promise.reject(
        new GhostIdError("STORAGE_FAILED", {
          message: "Untrusted replacement detail which must not be reported."
        })
      );
    }
    return super.getIdentity(id);
  }
}

beforeEach(() => resetBroadcastChannels());

describe("deterministic flow controllers", () => {
  test("create flow gates reveal/backup/verification and never publishes its phrase or password", async () => {
    const vault = new IdentityVault(baseConfig());
    const flow = new CreateIdentityFlowController(vault, { mnemonic: VECTOR_MNEMONIC });
    expect(flow.snapshot().state).toBe("generate-seed");
    expect(() => flow.verificationWords()).toThrow(GhostIdError);
    expect(JSON.stringify(flow.snapshot())).not.toContain(VECTOR_MNEMONIC);
    const phrase = flow.revealSeed();
    expect(phrase).toBe(VECTOR_MNEMONIC);
    flow.acknowledgeSeed();
    expect(flow.back()).toBe(VECTOR_MNEMONIC);
    expect(flow.snapshot()).toMatchObject({ state: "generate-seed", revealed: true });
    expect(JSON.stringify(flow.snapshot())).not.toContain(VECTOR_MNEMONIC);
    flow.acknowledgeSeed();
    flow.beginVerification();
    flow.back();
    expect(flow.snapshot().state).toBe("backup-prompt");
    flow.beginVerification();
    const verificationWords = flow.verificationWords();
    expect(flow.verificationWords()).toEqual(verificationWords);
    expect([...verificationWords].sort()).toEqual(VECTOR_MNEMONIC.split(" ").sort());
    expect(JSON.stringify(flow.snapshot())).not.toContain(verificationWords.join(" "));
    expect(flow.verifySeed(VECTOR_MNEMONIC.replace(/about$/u, "abandon"))).toBe(false);
    expect(flow.verifySeed(VECTOR_MNEMONIC)).toBe(true);
    flow.setLabel("Flow identity");
    flow.back();
    expect(flow.snapshot()).toMatchObject({ state: "name-identity", label: "Flow identity" });
    flow.setLabel("Flow identity");
    await flow.submitPassword(STRONG_PASSWORD);
    expect(flow.snapshot().state).toBe("complete");
    expect(JSON.stringify(flow.snapshot())).not.toContain(VECTOR_MNEMONIC);
    expect(JSON.stringify(flow.snapshot())).not.toContain(STRONG_PASSWORD);
    flow.dispose();
    expect(() => flow.snapshot()).toThrow(GhostIdError);
    vault.dispose();
  });

  test("restore flow supports editing the phrase and label without publishing either", async () => {
    const vault = new IdentityVault(baseConfig());
    const flow = new RestoreIdentityFlowController(vault);
    await flow.submitMnemonic(VECTOR_MNEMONIC);
    expect(flow.snapshot().state).toBe("name-identity");
    expect(flow.back()).toBe(VECTOR_MNEMONIC);
    expect(flow.snapshot()).toMatchObject({ state: "restore-seed", knownIdentity: false });
    expect(JSON.stringify(flow.snapshot())).not.toContain(VECTOR_MNEMONIC);

    await flow.submitMnemonic(VECTOR_MNEMONIC);
    flow.setLabel("Restored identity");
    flow.back();
    expect(flow.snapshot()).toMatchObject({ state: "name-identity", label: "Restored identity" });
    expect(JSON.stringify(flow.snapshot())).not.toContain(VECTOR_MNEMONIC);

    flow.cancel();
    flow.dispose();
    vault.dispose();
  });

  test("share flow cannot approve before explicit SAS affirmation or finish before import ACK", () => {
    let teardownCalls = 0;
    const flow = new ShareIdentityFlowController(`identity_${"A".repeat(64)}`, {
      timeoutMs: 10_000,
      onTeardown: () => {
        teardownCalls += 1;
      }
    });
    flow.begin({ sessionId: "session", shareKey: "ghostid://example" });
    flow.reviewDevice({
      name: "Laptop",
      app: "Example",
      sasWords: ["able", "bacon", "cable", "dance"]
    });
    expect(() => flow.approve()).toThrow(GhostIdError);
    flow.affirmWordsMatch(true);
    flow.approve();
    flow.complete(false);
    expect(flow.snapshot().state).toBe("error");
    expect(flow.snapshot().error?.code).toBe("LINK_IMPORT_FAILED");
    expect(flow.snapshot().importAcknowledged).toBe(false);
    expect(flow.snapshot().shareKey).toBeUndefined();
    expect(flow.snapshot().sasWords).toEqual([]);
    flow.dispose();
    expect(teardownCalls).toBe(1);
  });

  test("join flow imports locked and keeps password retry separate from admin completion", async () => {
    const source = new IdentityVault(baseConfig({ appId: "com.example.flow.source" }));
    await source.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Join flow",
      password: STRONG_PASSWORD
    });
    const dto = await source.exportIdentityTransfer();
    const target = new IdentityVault(baseConfig({ appId: "com.example.flow.target" }));
    const flow = new JoinIdentityFlowController(target, { timeoutMs: 10_000 });
    flow.connect("session");
    flow.compareWords(["able", "bacon", "cable", "dance"]);
    flow.affirmWordsMatch(true);
    flow.beginReceiving();
    await flow.importIdentity(dto);
    expect(flow.snapshot().state).toBe("join-unlock");
    expect(target.getUnlockedIdentityId()).toBeUndefined();
    await expectGhostError(flow.unlock("a very wrong local password"), "UNLOCK_FAILED");
    expect(flow.snapshot().state).toBe("join-unlock");
    expect(flow.snapshot().error?.code).toBe("UNLOCK_FAILED");
    await flow.unlock(STRONG_PASSWORD);
    expect(flow.snapshot().state).toBe("success");
    flow.dispose();
    source.dispose();
    target.dispose();
  });

  test("join cancellation aborts an identity import before it becomes durable", async () => {
    const source = new IdentityVault(baseConfig({ appId: "com.example.import-race.source" }));
    await source.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Racing import",
      password: STRONG_PASSWORD
    });
    const dto = await source.exportIdentityTransfer();
    const store = new DeferredAddIdentityStore();
    const target = new IdentityVault(
      baseConfig({ appId: "com.example.import-race.target", store })
    );
    const flow = new JoinIdentityFlowController(target);
    flow.connect("session");
    flow.compareWords(["able", "bacon", "cable", "dance"]);
    flow.affirmWordsMatch(true);
    flow.beginReceiving();
    const pending = flow.importIdentity(dto);
    await store.waitForPendingAdd();
    flow.cancel();
    await expectGhostError(pending, "OPERATION_FAILED");
    expect(flow.snapshot().state).toBe("cancelled");
    expect(await store.listIdentities()).toEqual([]);
    source.dispose();
    flow.dispose();
    target.dispose();
  });

  test("uses the injected scheduler for deterministic pairing timeouts", () => {
    const scheduler = new ManualTime();
    const flow = new ShareIdentityFlowController(`identity_${"A".repeat(64)}`, {
      timeoutMs: 1_000,
      scheduler
    });
    flow.begin({ sessionId: "session", shareKey: "ghostid://example" });
    expect(scheduler.pending).toBe(1);
    scheduler.advance(1_000);
    expect(flow.snapshot().state).toBe("timeout");
    expect(scheduler.pending).toBe(0);
    flow.dispose();
  });

  test("client lifecycle clears setup secrets and disposes active pairing flows", async () => {
    const lifecycle = new TestLifecycleSource();
    const config = baseConfig({
      lifecycle: { lockOnHidden: true, lockOnNavigateAway: true, source: lifecycle },
      linking: {
        relayUrls: ["wss://relay.example/v1/ws"],
        relay: {} as PairingRelayPort,
        rtc: {} as PairingRtcPort
      }
    });
    const client = createGhostId(config);

    const create = client.createIdentityFlow({ mnemonic: VECTOR_MNEMONIC });
    expect(create.revealSeed()).toBe(VECTOR_MNEMONIC);
    lifecycle.visibilityState = "hidden";
    lifecycle.dispatch("visibilitychange");
    expect(() => create.snapshot()).toThrow(GhostIdError);

    const restore = client.createRestoreFlow();
    await restore.submitMnemonic(VECTOR_MNEMONIC);
    const join = client.createJoinFlow();
    lifecycle.dispatch("pagehide");
    expect(() => restore.snapshot()).toThrow(GhostIdError);
    expect(() => join.snapshot()).toThrow(GhostIdError);

    client.dispose();
    expect(lifecycle.listenerCount("visibilitychange")).toBe(0);
    expect(lifecycle.listenerCount("pagehide")).toBe(0);
  });

  test("client prunes terminal and directly disposed flows while retaining active cleanup", async () => {
    const lifecycle = new TestLifecycleSource();
    const config = baseConfig({
      appId: "com.example.flow-pruning",
      lifecycle: { lockOnHidden: true, lockOnNavigateAway: true, source: lifecycle }
    });
    const client = createGhostId(config);
    const completed = client.createIdentityFlow({ mnemonic: VECTOR_MNEMONIC });
    completed.revealSeed();
    completed.acknowledgeSeed();
    completed.beginVerification();
    completed.verifySeed(VECTOR_MNEMONIC);
    completed.setLabel("Completed flow");
    await completed.submitPassword(STRONG_PASSWORD);

    lifecycle.visibilityState = "hidden";
    lifecycle.dispatch("visibilitychange");
    expect(completed.snapshot().state).toBe("complete");

    const directlyDisposed = client.createRestoreFlow();
    const trackedDispose = directlyDisposed.dispose;
    directlyDisposed.dispose();
    expect(directlyDisposed.dispose).not.toBe(trackedDispose);

    const stillActive = client.createIdentityFlow({ mnemonic: VECTOR_MNEMONIC });
    client.dispose();
    expect(() => stillActive.snapshot()).toThrow(GhostIdError);
    // Terminal flows no longer retain the client and remain independently disposable.
    expect(completed.snapshot().state).toBe("complete");
    completed.dispose();
  });

  test("client auto-lock disposes identity-bound management and share flows", async () => {
    const config = baseConfig({
      appId: "com.example.flow-auto-lock",
      defaultAutoLock: { mode: "duration", durationMs: 1_000, resetOnActivity: false },
      linking: {
        relayUrls: ["wss://relay.example/v1/ws"],
        relay: {} as PairingRelayPort,
        rtc: {} as PairingRtcPort
      }
    });
    const client = createGhostId(config);
    await client.ready();
    await client.vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Auto lock",
      password: STRONG_PASSWORD
    });
    const management = await client.createManagementFlow();
    const share = client.createShareFlow();

    config.time.advance(1_000);
    await flushAsync();
    expect(client.vault.getUnlockedIdentityId()).toBeUndefined();
    expect(() => management.snapshot()).toThrow(GhostIdError);
    expect(() => share.snapshot()).toThrow(GhostIdError);
    client.dispose();
  });

  test("client disposes locked management flows on critical same-origin invalidation", async () => {
    const appId = "com.example.flow-critical-invalidation";
    const writerConfig = baseConfig({ appId });
    const writer = createGhostId(writerConfig);
    await writer.ready();
    const identity = await writer.vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Cross-context management",
      password: STRONG_PASSWORD
    });
    await writer.vault.lock();

    const reader = createGhostId(baseConfig({ appId, store: writerConfig.store }));
    await reader.ready();
    const management = await reader.createManagementFlow(identity.id);

    await writer.vault.renameIdentity(identity.id, "Updated elsewhere");
    await flushAsync();
    expect(management.snapshot().state).toBe("identity-home");

    await writer.vault.deleteIdentity(identity.id);
    await flushAsync();
    expect(() => management.snapshot()).toThrow(GhostIdError);

    reader.dispose();
    writer.dispose();
  });

  test("critical invalidation fails closed when the replacement record cannot be read", async () => {
    const appId = "com.example.flow-failed-critical-invalidation";
    const store = new FailNextIdentityReadStore();
    const writer = createGhostId(baseConfig({ appId, store }));
    await writer.ready();
    const identity = await writer.vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Cross-context failure",
      password: STRONG_PASSWORD
    });

    const reader = createGhostId(baseConfig({ appId, store }));
    await reader.ready();
    await reader.vault.unlock(identity.id, STRONG_PASSWORD);
    await flushAsync();
    const management = await reader.createManagementFlow(identity.id);
    const events: unknown[] = [];
    reader.subscribe((_snapshot, event) => {
      if (event) events.push(event);
    });

    store.failNextRead();
    await writer.vault.changePassword(identity.id, STRONG_PASSWORD, NEXT_PASSWORD);
    await flushAsync();

    expect(reader.vault.getUnlockedIdentityId()).toBeUndefined();
    expect(() => management.snapshot()).toThrow(GhostIdError);
    await expectGhostError(reader.vault.getIdentity(identity.id), "IDENTITY_NOT_FOUND");
    await expectGhostError(
      reader.vault.revealMnemonic(identity.id, STRONG_PASSWORD),
      "IDENTITY_NOT_FOUND"
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "VAULT_INVALIDATED",
        identityId: identity.id,
        action: "reencrypted"
      })
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "VAULT_ERROR",
        operation: "invalidation",
        error: expect.objectContaining({ code: "STORAGE_FAILED", retryable: true })
      })
    );
    expect(JSON.stringify(events)).not.toContain("Untrusted replacement detail");

    reader.dispose();
    writer.dispose();
  });

  test("management renders save origin and keeps password failures inline", async () => {
    const seedConfig = baseConfig({ appId: "com.example.management-inline" });
    const seedVault = new IdentityVault(seedConfig);
    const identity = await seedVault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Managed",
      password: STRONG_PASSWORD
    });
    await seedVault.lock();
    seedVault.dispose();

    const deriver = new DeferredArgon2idDeriver();
    const deferredVault = new IdentityVault(
      baseConfig({
        appId: "com.example.management-inline",
        store: seedConfig.store,
        keystore: { deriver, random: new DeterministicRandomSource() }
      })
    );
    await deferredVault.initialize();
    const saving = new ManagementFlowController(
      deferredVault,
      await deferredVault.getIdentity(identity.id)
    );
    saving.open("change-password");
    const pending = saving.changePassword(STRONG_PASSWORD, "violet nebula river! 9071");
    await deriver.waitForPending();
    expect(saving.snapshot()).toMatchObject({
      state: "saving",
      savingFrom: "change-password",
      busy: true
    });
    saving.cancel();
    deriver.resolveNext();
    await expectGhostError(pending, "OPERATION_FAILED");
    saving.dispose();
    deferredVault.dispose();

    const vault = new IdentityVault(
      baseConfig({ appId: "com.example.management-inline", store: seedConfig.store })
    );
    await vault.initialize();
    const management = new ManagementFlowController(vault, await vault.getIdentity(identity.id));
    management.open("change-password");
    await expectGhostError(
      management.changePassword(
        "wrong but sufficiently long password",
        "violet nebula river! 9071"
      ),
      "UNLOCK_FAILED"
    );
    expect(management.snapshot()).toMatchObject({
      state: "change-password",
      busy: false,
      error: { code: "UNLOCK_FAILED" }
    });
    management.back();
    management.open("reveal-seed");
    await expectGhostError(
      management.revealSeed("wrong but sufficiently long password"),
      "UNLOCK_FAILED"
    );
    expect(management.snapshot()).toMatchObject({
      state: "reveal-seed",
      busy: false,
      error: { code: "UNLOCK_FAILED" }
    });
    management.dispose();

    const directFailure = new GhostIdError("STORAGE_FAILED");
    const direct = new ManagementFlowController(
      {
        deleteIdentity: () => Promise.reject(directFailure),
        clearAutoLockOverride: () => Promise.reject(directFailure),
        getIdentity: async () => vault.getIdentity(identity.id)
      } as unknown as Vault,
      await vault.getIdentity(identity.id)
    );
    await expectGhostError(direct.deleteIdentity(), "STORAGE_FAILED");
    expect(direct.snapshot()).toMatchObject({
      state: "identity-home",
      error: { code: "STORAGE_FAILED" }
    });
    direct.open("auto-lock");
    await expectGhostError(direct.clearAutoLock(), "STORAGE_FAILED");
    expect(direct.snapshot()).toMatchObject({
      state: "auto-lock",
      error: { code: "STORAGE_FAILED" }
    });
    direct.dispose();
    vault.dispose();
  });

  test("management exposes the effective auto-lock policy without inventing an override", async () => {
    const vault = new IdentityVault(
      baseConfig({
        appId: "com.example.management-effective-auto-lock",
        defaultAutoLock: { mode: "duration", durationMs: 900_000, resetOnActivity: true }
      })
    );
    const identity = await vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Managed",
      password: STRONG_PASSWORD
    });
    const management = new ManagementFlowController(vault, await vault.getIdentity(identity.id));

    expect(management.snapshot().effectivePolicy).toEqual({
      mode: "duration",
      durationMs: 900_000,
      resetOnActivity: true
    });
    expect(management.snapshot().identity.autoLock).toBeUndefined();

    management.open("auto-lock");
    await management.setAutoLock({
      mode: "duration",
      durationMs: 300_000,
      resetOnActivity: true
    });
    expect(management.snapshot()).toMatchObject({
      state: "complete",
      effectivePolicy: { mode: "duration", durationMs: 300_000, resetOnActivity: true },
      identity: {
        autoLock: { mode: "duration", durationMs: 300_000, resetOnActivity: true }
      }
    });

    management.open("auto-lock");
    await management.clearAutoLock();
    expect(management.snapshot()).toMatchObject({
      state: "complete",
      effectivePolicy: { mode: "duration", durationMs: 900_000, resetOnActivity: true }
    });
    expect(management.snapshot().identity.autoLock).toBeUndefined();

    management.dispose();
    vault.dispose();
  });

  test("vault disposal aborts deferred creation before persistence or result emission", async () => {
    const deriver = new DeferredArgon2idDeriver();
    const config = baseConfig({
      appId: "com.example.cancelled-vault-create",
      keystore: { deriver, random: new DeterministicRandomSource() }
    });
    const vault = new IdentityVault(config);
    const events: string[] = [];
    vault.subscribe((event) => events.push(event.type));
    const pending = vault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Never saved",
      password: STRONG_PASSWORD
    });
    await deriver.waitForPending();
    vault.dispose();
    expect(deriver.signals[0]?.aborted).toBe(true);
    deriver.resolveNext();
    await expectGhostError(pending, "DISPOSED");
    expect(await config.store.listIdentities()).toEqual([]);
    expect(events).not.toContain("IDENTITY_CREATED");
    expect(events).not.toContain("UNLOCKED");
  });

  test("create-flow cancellation aborts deferred persistence and preserves cancelled state", async () => {
    const deriver = new DeferredArgon2idDeriver();
    const config = baseConfig({
      appId: "com.example.cancelled-create-flow",
      keystore: { deriver, random: new DeterministicRandomSource() }
    });
    const vault = new IdentityVault(config);
    const flow = new CreateIdentityFlowController(vault, { mnemonic: VECTOR_MNEMONIC });
    flow.revealSeed();
    flow.acknowledgeSeed();
    flow.beginVerification();
    flow.verifySeed(VECTOR_MNEMONIC);
    flow.setLabel("Never saved");
    const pending = flow.submitPassword(STRONG_PASSWORD);
    await deriver.waitForPending();
    flow.cancel();
    expect(deriver.signals[0]?.aborted).toBe(true);
    deriver.resolveNext();
    await expectGhostError(pending, "OPERATION_FAILED");
    expect(flow.snapshot().state).toBe("cancelled");
    expect(await config.store.listIdentities()).toEqual([]);
    flow.dispose();
    vault.dispose();
  });

  test("unlock and reveal cancellation cannot install secrets or return a mnemonic", async () => {
    const seedConfig = baseConfig({ appId: "com.example.cancelled-sensitive-result" });
    const seedVault = new IdentityVault(seedConfig);
    const stored = await seedVault.createIdentity({
      mnemonic: VECTOR_MNEMONIC,
      label: "Existing",
      password: STRONG_PASSWORD
    });
    await seedVault.lock();
    seedVault.dispose();

    const deriver = new DeferredArgon2idDeriver();
    const config = baseConfig({
      appId: "com.example.cancelled-sensitive-result",
      store: seedConfig.store,
      keystore: { deriver, random: new DeterministicRandomSource() }
    });
    const vault = new IdentityVault(config);
    await vault.initialize();
    const events: string[] = [];
    vault.subscribe((event) => events.push(event.type));
    const unlock = new UnlockFlowController(vault, await vault.getIdentity(stored.id));
    const pendingUnlock = unlock.submit(STRONG_PASSWORD);
    await deriver.waitForPending();
    unlock.cancel();
    deriver.resolveNext();
    await expectGhostError(pendingUnlock, "OPERATION_FAILED");
    expect(unlock.snapshot().state).toBe("cancelled");
    expect(vault.getUnlockedIdentityId()).toBeUndefined();
    expect(events).not.toContain("UNLOCKED");

    const management = new ManagementFlowController(vault, await vault.getIdentity(stored.id));
    management.open("reveal-seed");
    const pendingReveal = management.revealSeed(STRONG_PASSWORD);
    await deriver.waitForPending();
    management.cancel();
    deriver.resolveNext();
    await expectGhostError(pendingReveal, "OPERATION_FAILED");
    expect(management.snapshot().state).toBe("cancelled");
    expect(events).not.toContain("SEED_REVEALED");

    unlock.dispose();
    management.dispose();
    vault.dispose();
  });
});
