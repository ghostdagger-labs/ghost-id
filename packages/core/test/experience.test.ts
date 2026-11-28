import { describe, expect, test } from "bun:test";
import {
  createGhostId,
  GhostIdError,
  MemoryIdentityStore,
  type GhostIdClient,
  type GhostIdExperienceCoordinator,
  type ExperienceFlowController,
  type ShareFlowSnapshot,
  type JoinFlowSnapshot,
  type CreateIdentityFlowController
} from "../src/index.js";
import {
  baseConfig,
  STRONG_PASSWORD,
  VECTOR_MNEMONIC,
  SECOND_MNEMONIC,
  TestLifecycleSource,
  flushAsync
} from "./helpers.js";

async function identity(client: GhostIdClient, mnemonic = VECTOR_MNEMONIC) {
  return client.vault.createIdentity({
    mnemonic,
    password: STRONG_PASSWORD,
    label: "Test identity"
  });
}

async function acknowledge(experience: GhostIdExperienceCoordinator) {
  await experience.send({
    type: "flow-exit",
    flowId: experience.getActiveFlow()!.id,
    outcome: { type: "complete" }
  });
}

class PresentedFlow<S> implements ExperienceFlowController<S> {
  readonly listeners = new Set<(snapshot: Readonly<S>) => void>();
  disposed = 0;
  constructor(public state: S) {}
  snapshot() {
    return this.state;
  }
  subscribe(listener: (snapshot: Readonly<S>) => void) {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }
  publish(state: S) {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }
  dispose() {
    this.disposed++;
    this.listeners.clear();
  }
}

function share(id: string) {
  return new PresentedFlow<ShareFlowSnapshot>({
    flow: "share",
    state: "share-start",
    identityId: id,
    busy: false,
    revision: 0,
    sasWords: [],
    wordsMatch: false,
    importAcknowledged: false
  });
}

describe("identity experience", () => {
  test("empty access owns welcome, acquisition, back and outer cancellation", async () => {
    const client = createGhostId(baseConfig());
    const experience = client.createExperience();
    await experience.start();
    expect(experience.snapshot().route).toBe("welcome");
    await experience.send({ type: "continue" });
    expect(experience.snapshot().route).toBe("choose");
    await experience.send({ type: "choose", intent: "create" });
    expect(experience.getActiveFlow()?.kind).toBe("create");
    await experience.send({ type: "back" });
    expect(experience.snapshot().route).toBe("choose");
    await experience.send({ type: "back" });
    expect(experience.snapshot().route).toBe("welcome");
    await experience.send({ type: "back" });
    expect(experience.snapshot().cancellation).toEqual({ intent: "access", reason: "user" });
    client.dispose();
  });

  test("existing unlocked access completes once and releases its lease", async () => {
    const client = createGhostId(baseConfig());
    const record = await identity(client);
    const experience = client.createExperience();
    let completed = 0;
    experience.subscribe((snapshot) => {
      if (snapshot.status === "complete") completed++;
    });
    await experience.start();
    await experience.send({ type: "cancel" });
    await experience.start();
    expect(completed).toBe(1);
    expect(experience.snapshot().result).toEqual({
      intent: "access",
      identityId: record.id,
      reason: "unlocked"
    });
    const next = client.createExperience({ intent: "manage" });
    await next.start();
    expect(next.snapshot().route).toBe("identity");
    client.dispose();
  });

  test("switch cancellation preserves the unlocked identity; selection locks and unlock resumes", async () => {
    const client = createGhostId(baseConfig());
    const first = await identity(client);
    const second = await identity(client, SECOND_MNEMONIC);
    const cancelled = client.createExperience({ intent: "switch" });
    await cancelled.start();
    expect(client.vault.getUnlockedIdentityId()).toBe(second.id);
    await cancelled.send({ type: "cancel" });
    expect(client.vault.getUnlockedIdentityId()).toBe(second.id);
    let unlock: Awaited<ReturnType<GhostIdClient["createUnlockFlow"]>> | undefined;
    const experience = client.createExperience(
      { intent: "switch" },
      {
        flowFactories: { unlock: async (id) => (unlock = await client.createUnlockFlow(id)) }
      }
    );
    await experience.start();
    await experience.send({ type: "select", identityId: first.id });
    expect(client.vault.getUnlockedIdentityId()).toBeUndefined();
    await unlock!.submit(STRONG_PASSWORD);
    await flushAsync();
    expect(experience.snapshot().result).toEqual({
      intent: "switch",
      identityId: first.id,
      reason: "switched"
    });
    client.dispose();
  });

  test("create preserves its result screen and public snapshots contain no keystore or phrase", async () => {
    const client = createGhostId(baseConfig());
    let flow: CreateIdentityFlowController | undefined;
    const experience = client.createExperience(
      { intent: "create" },
      {
        flowFactories: {
          create: () => (flow = client.createIdentityFlow({ mnemonic: VECTOR_MNEMONIC }))
        }
      }
    );
    await experience.start();
    flow!.revealSeed();
    flow!.acknowledgeSeed();
    flow!.beginVerification();
    flow!.verifySeed(VECTOR_MNEMONIC);
    flow!.setLabel("Created");
    const created = await flow!.submitPassword(STRONG_PASSWORD);
    expect(experience.snapshot().status).toBe("active");
    const snapshot = JSON.stringify(experience.snapshot());
    for (const secret of [VECTOR_MNEMONIC, STRONG_PASSWORD, created.keystore, "ciphertext"])
      expect(snapshot).not.toContain(secret);
    await acknowledge(experience);
    expect(experience.snapshot().result?.reason).toBe("created");
    expect(() => flow!.snapshot()).toThrow();
    client.dispose();
  });

  test("restore finishes only after acknowledgement, and a different restored target is rejected", async () => {
    const client = createGhostId(baseConfig());
    const expected = await identity(client);
    await client.vault.lock();
    let flow: ReturnType<GhostIdClient["createRestoreFlow"]> | undefined;
    const experience = client.createExperience(
      { intent: "access", identityId: expected.id },
      {
        flowFactories: { restore: () => (flow = client.createRestoreFlow()) }
      }
    );
    await experience.start();
    await experience.send({ type: "choose", intent: "restore" });
    await flow!.submitMnemonic(SECOND_MNEMONIC);
    flow!.setLabel("Another identity");
    await flow!.submitPassword(STRONG_PASSWORD);
    await acknowledge(experience);
    expect(experience.snapshot().error?.code).toBe("IDENTITY_NOT_ACTIVE");
    expect(experience.snapshot().result).toBeUndefined();
    await experience.dispose();
    const restored = client.createExperience(
      { intent: "restore" },
      {
        flowFactories: { restore: () => (flow = client.createRestoreFlow()) }
      }
    );
    await restored.start();
    await flow!.submitMnemonic(VECTOR_MNEMONIC);
    if (flow!.snapshot().state === "name-identity") flow!.setLabel("Restored");
    await flow!.submitPassword(STRONG_PASSWORD);
    expect(restored.snapshot().status).toBe("active");
    await acknowledge(restored);
    expect(restored.snapshot().result?.reason).toBe("restored");
    client.dispose();
  });

  test("manage works while locked and returns from nested sharing", async () => {
    const client = createGhostId(
      baseConfig({ linking: { relayUrls: ["ws://localhost:8787/v1/ws"] } })
    );
    const record = await identity(client);
    await client.vault.lock();
    let unlock: Awaited<ReturnType<GhostIdClient["createUnlockFlow"]>> | undefined;
    const sharing = share(record.id);
    const experience = client.createExperience(
      { intent: "manage" },
      {
        flowFactories: {
          unlock: async (id) => (unlock = await client.createUnlockFlow(id)),
          share: () => sharing
        }
      }
    );
    await experience.start();
    expect(experience.snapshot().route).toBe("identity");
    expect(client.vault.getUnlockedIdentityId()).toBeUndefined();
    await experience.send({ type: "choose", intent: "share" });
    expect(experience.snapshot().route).toBe("unlock");
    await unlock!.submit(STRONG_PASSWORD);
    await flushAsync();
    expect(experience.snapshot().route).toBe("share");
    sharing.publish({ ...sharing.state, state: "success", importAcknowledged: true });
    await acknowledge(experience);
    expect(experience.snapshot().route).toBe("identity");
    expect(experience.snapshot().result).toBeUndefined();
    await experience.send({
      type: "flow-exit",
      flowId: experience.getActiveFlow()!.id,
      outcome: { type: "back" }
    });
    expect(experience.snapshot().result?.reason).toBe("done");
    client.dispose();
  });

  test("sharing requires an import ACK and denied/timeout exits cannot become success", async () => {
    const client = createGhostId(
      baseConfig({ linking: { relayUrls: ["ws://localhost:8787/v1/ws"] } })
    );
    const record = await identity(client);
    for (const state of ["success", "denied", "timeout", "error"] as const) {
      const sharing = share(record.id);
      const experience = client.createExperience(
        { intent: "share" },
        { flowFactories: { share: () => sharing } }
      );
      await experience.start();
      sharing.publish({ ...sharing.state, state });
      await acknowledge(experience);
      expect(experience.snapshot().status).toBe("error");
      expect(experience.snapshot().result).toBeUndefined();
      await experience.dispose();
    }
    client.dispose();
  });

  test("join import alone does not complete, local unlock and result acknowledgement do", async () => {
    const client = createGhostId(
      baseConfig({ linking: { relayUrls: ["ws://localhost:8787/v1/ws"] } })
    );
    const record = await identity(client);
    await client.vault.lock();
    const joining = new PresentedFlow<JoinFlowSnapshot>({
      flow: "join",
      state: "join-unlock",
      busy: false,
      revision: 0,
      sasWords: [],
      wordsMatch: true,
      identity: await client.vault.getIdentity(record.id)
    });
    const experience = client.createExperience(
      { intent: "join", pairingLink: "ghostid://public-link" },
      { flowFactories: { join: () => joining } }
    );
    await experience.start();
    expect(experience.snapshot().status).toBe("active");
    expect(JSON.stringify(experience.snapshot())).not.toContain("ghostid://public-link");
    await client.vault.unlock(record.id, STRONG_PASSWORD);
    joining.publish({ ...joining.state, state: "success" });
    expect(experience.snapshot().result).toBeUndefined();
    await acknowledge(experience);
    expect(experience.snapshot().result?.reason).toBe("joined");
    client.dispose();
  });

  test("leases reject another journey, release on disposal, and isolate clients", async () => {
    const client = createGhostId(baseConfig());
    const otherClient = createGhostId(baseConfig());
    const first = client.createExperience();
    await first.start();
    const second = client.createExperience();
    await expect(second.start()).rejects.toMatchObject({ code: "EXPERIENCE_BUSY" });
    expect(first.snapshot().route).toBe("welcome");
    const other = otherClient.createExperience();
    await other.start();
    expect(other.snapshot().route).toBe("welcome");
    await first.dispose();
    await second.send({ type: "retry" });
    expect(second.snapshot().status).toBe("active");
    client.dispose();
    otherClient.dispose();
  });

  test("late async factories are disposed without publishing after unmount", async () => {
    const client = createGhostId(baseConfig());
    const flow = client.createIdentityFlow();
    let release!: (value: typeof flow) => void;
    const experience = client.createExperience(
      { intent: "create" },
      {
        flowFactories: {
          create: () =>
            new Promise((resolve) => {
              release = resolve;
            })
        }
      }
    );
    const started = experience.start();
    await flushAsync();
    await experience.dispose();
    release(flow);
    await started;
    expect(experience.snapshot().status).toBe("disposed");
    expect(experience.getActiveFlow()).toBeUndefined();
    expect(() => flow.snapshot()).toThrow();
    await client.ready();
    expect(client.snapshot().status).toBe("ready");
    client.dispose();
  });

  test("initialization failure is observable and retry initializes again", async () => {
    class RetryStore extends MemoryIdentityStore {
      attempts = 0;
      override initialize() {
        if (++this.attempts === 1) return Promise.reject(new Error("untrusted storage detail"));
        return super.initialize();
      }
    }
    const store = new RetryStore();
    const client = createGhostId(baseConfig({ store }));
    const experience = client.createExperience();
    await experience.start();
    expect(client.snapshot().status).toBe("error");
    expect(experience.snapshot().error).toBeInstanceOf(GhostIdError);
    expect(JSON.stringify(experience.snapshot())).not.toContain("untrusted storage detail");
    await experience.send({ type: "retry" });
    expect(store.attempts).toBe(2);
    expect(client.snapshot().status).toBe("ready");
    expect(experience.snapshot().route).toBe("welcome");
    client.dispose();
  });

  test("configuration forwards word count and rejects unavailable linking and missing targets", async () => {
    const client = createGhostId(baseConfig({ wordCount: 24 }));
    expect(client.capabilities.linking).toBe(false);
    const create = client.createExperience({ intent: "create" });
    await create.start();
    expect(create.getActiveFlow()?.controller.snapshot()).toMatchObject({ wordCount: 24 });
    await create.dispose();
    for (const intent of ["join", "share"] as const) {
      const experience = client.createExperience({ intent });
      await experience.start();
      expect(experience.snapshot().error?.code).toBe("LINKING_NOT_CONFIGURED");
      await experience.dispose();
    }
    const missing = client.createExperience({ intent: "manage", identityId: "missing" });
    await missing.start();
    expect(missing.snapshot().error?.code).toBe("IDENTITY_NOT_FOUND");
    client.dispose();
  });

  test("auto-lock replaces sharing with unlock and creates a fresh share controller", async () => {
    const client = createGhostId(
      baseConfig({ linking: { relayUrls: ["ws://localhost:8787/v1/ws"] } })
    );
    const record = await identity(client);
    const sharing: ReturnType<typeof share>[] = [];
    let unlock: Awaited<ReturnType<GhostIdClient["createUnlockFlow"]>> | undefined;
    const experience = client.createExperience(
      { intent: "share" },
      {
        flowFactories: {
          share: () => {
            const next = share(record.id);
            sharing.push(next);
            return next;
          },
          unlock: async (id) => (unlock = await client.createUnlockFlow(id))
        }
      }
    );
    await experience.start();
    await client.vault.lock(record.id, "auto-lock");
    await flushAsync();
    expect(sharing[0]?.disposed).toBe(1);
    expect(experience.snapshot().route).toBe("unlock");
    await unlock!.submit(STRONG_PASSWORD);
    await flushAsync();
    expect(sharing).toHaveLength(2);
    expect(experience.snapshot().route).toBe("share");
    client.dispose();
  });

  test("visibility interruption clears setup and disposal closes the experience", async () => {
    const lifecycle = new TestLifecycleSource();
    const client = createGhostId(
      baseConfig({ lifecycle: { source: lifecycle, lockOnHidden: true } })
    );
    const experience = client.createExperience({ intent: "create" });
    await experience.start();
    const flow = experience.getActiveFlow()!;
    lifecycle.visibilityState = "hidden";
    lifecycle.dispatch("visibilitychange");
    expect(experience.snapshot().status).toBe("error");
    expect(() => flow.controller.snapshot()).toThrow();
    await experience.send({ type: "retry" });
    expect(experience.getActiveFlow()?.id).not.toBe(flow.id);
    client.dispose();
    expect(experience.snapshot().status).toBe("disposed");
  });
  test("external switching disposes a bound flow and explicit targets cannot follow it", async () => {
    const client = createGhostId(
      baseConfig({ linking: { relayUrls: ["ws://localhost:8787/v1/ws"] } })
    );
    const first = await identity(client);
    const second = await identity(client, SECOND_MNEMONIC);
    for (const targeted of [false, true]) {
      await client.vault.selectIdentity(first.id);
      await client.vault.unlock(first.id, STRONG_PASSWORD);
      const sharing = share(first.id);
      const experience = client.createExperience(
        { intent: "share", ...(targeted ? { identityId: first.id } : {}) },
        { flowFactories: { share: () => sharing } }
      );
      await experience.start();
      await client.vault.selectIdentity(second.id);
      await flushAsync();
      expect(sharing.disposed).toBe(1);
      expect(experience.snapshot().result).toBeUndefined();
      if (targeted) expect(experience.snapshot().error?.code).toBe("IDENTITY_NOT_ACTIVE");
      else expect(experience.snapshot().route).toBe("select");
      await experience.dispose();
    }
    client.dispose();
  });

  test("deletion completes local management once and invalidates a remote target", async () => {
    const config = baseConfig();
    const client = createGhostId(config);
    const record = await identity(client);
    const peer = createGhostId({ ...config, store: config.store });
    await peer.ready();
    const local = client.createExperience({ intent: "manage", identityId: record.id });
    const remote = peer.createExperience({ intent: "access", identityId: record.id });
    await local.start();
    await remote.start();
    let completions = 0;
    local.subscribe((state) => {
      if (state.status === "complete") completions++;
    });
    await client.vault.deleteIdentity(record.id);
    await flushAsync();
    expect(local.snapshot().result?.reason).toBe("deleted");
    expect(completions).toBe(1);
    expect(remote.snapshot().error?.code).toBe("IDENTITY_NOT_FOUND");
    await remote.send({ type: "retry" });
    expect(remote.snapshot().error?.code).toBe("IDENTITY_NOT_FOUND");
    client.dispose();
    peer.dispose();
  });

  test("nested cancellation returns to management, and outer cancellation retains committed changes", async () => {
    const client = createGhostId(
      baseConfig({ linking: { relayUrls: ["ws://localhost:8787/v1/ws"] } })
    );
    const record = await identity(client);
    const experience = client.createExperience(
      { intent: "manage" },
      { flowFactories: { share: () => share(record.id) } }
    );
    await experience.start();
    await client.vault.renameIdentity(record.id, "Saved name");
    await experience.send({ type: "choose", intent: "share" });
    await experience.send({
      type: "flow-exit",
      flowId: experience.getActiveFlow()!.id,
      outcome: { type: "cancel", reason: "denied" }
    });
    expect(experience.snapshot().route).toBe("identity");
    expect(experience.snapshot().cancellation).toBeUndefined();
    await experience.send({ type: "cancel" });
    expect((await client.vault.getIdentity(record.id)).label).toBe("Saved name");
    const next = client.createExperience();
    await next.start();
    expect(next.snapshot().status).toBe("complete");
    client.dispose();
  });

  test("async factory replacement suppresses stale outcomes and releases the failed lease on cancel", async () => {
    const client = createGhostId(baseConfig());
    const flow = client.createIdentityFlow();
    let resolve!: (controller: typeof flow) => void;
    const experience = client.createExperience(
      { intent: "create" },
      {
        flowFactories: {
          create: () =>
            new Promise((done) => {
              resolve = done;
            })
        }
      }
    );
    const pending = experience.start();
    await flushAsync();
    await experience.send({ type: "cancel" });
    resolve(flow);
    await pending;
    expect(() => flow.snapshot()).toThrow();
    expect(experience.snapshot().cancellation?.reason).toBe("user");
    const first = client.createExperience();
    await first.start();
    const blocked = client.createExperience();
    await expect(blocked.start()).rejects.toMatchObject({ code: "EXPERIENCE_BUSY" });
    await blocked.send({ type: "cancel" });
    expect(blocked.snapshot().status).toBe("cancelled");
    expect(first.snapshot().status).toBe("active");
    client.dispose();
  });
  test("coordinator snapshots exclude pairing credentials and untrusted factory error details", async () => {
    const client = createGhostId(
      baseConfig({ linking: { relayUrls: ["ws://localhost:8787/v1/ws"] } })
    );
    const record = await identity(client);
    const sharing = share(record.id);
    sharing.state = {
      ...sharing.state,
      sessionId: "session-canary",
      shareKey: "credential-canary",
      sasWords: ["sas-canary"]
    };
    const experience = client.createExperience(
      { intent: "share" },
      { flowFactories: { share: () => sharing } }
    );
    await experience.start();
    for (const canary of ["session-canary", "credential-canary", "sas-canary"])
      expect(JSON.stringify(experience.snapshot())).not.toContain(canary);
    await experience.dispose();
    const failed = client.createExperience(
      { intent: "create" },
      {
        flowFactories: {
          create: () => {
            throw new GhostIdError("OPERATION_FAILED", {
              message: "password-canary",
              context: { sessionId: "credential-canary" }
            });
          }
        }
      }
    );
    await failed.start();
    expect(JSON.stringify(failed.snapshot())).not.toContain("canary");
    expect(failed.snapshot().error?.code).toBe("OPERATION_FAILED");
    client.dispose();
  });
  test("retrying a nested factory failure recreates that flow and preserves its parent", async () => {
    const client = createGhostId(baseConfig());
    let attempts = 0;
    const experience = client.createExperience(
      {},
      {
        flowFactories: {
          create: () => {
            if (++attempts === 1) throw new Error("factory failed");
            return client.createIdentityFlow();
          }
        }
      }
    );
    await experience.start();
    await experience.send({ type: "continue" });
    await experience.send({ type: "choose", intent: "create" });
    expect(experience.snapshot().status).toBe("error");
    await experience.send({ type: "retry" });
    expect(experience.snapshot()).toMatchObject({
      intent: "access",
      route: "create",
      status: "active"
    });
    expect(attempts).toBe(2);
    await experience.send({ type: "back" });
    expect(experience.snapshot().route).toBe("choose");
    client.dispose();
  });
});
