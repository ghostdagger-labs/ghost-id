import { computed, onScopeDispose, readonly, ref, shallowRef, watch, type Ref } from "vue";
import { isGhostIdError } from "@ghostdagger/ghostid-core";
import { useGhostId } from "./context.js";
import type {
  FlowBinding,
  FlowBindingOptions,
  FlowControllerLike,
  FlowKind,
  GhostIdFlowActionByKind,
  GhostIdFlowSnapshotByKind,
  IdentitiesBinding,
  IdentitySummaryLike
} from "./types.js";

function stopSubscription(subscription: (() => void) | { unsubscribe(): void } | undefined): void {
  if (typeof subscription === "function") subscription();
  else subscription?.unsubscribe();
}

function bindFlow<Snapshot, Action>(
  kind: FlowKind,
  explicit?: FlowControllerLike<Snapshot, Action>,
  options: FlowBindingOptions = {}
): FlowBinding<Snapshot, Action> {
  const context = useGhostId();
  const factory = context.flowFactories[kind] as
    | (() => FlowControllerLike<Snapshot, Action> | Promise<FlowControllerLike<Snapshot, Action>>)
    | undefined;
  if (!explicit && !factory) {
    throw new Error(`No ${kind} flow factory was configured for this GhostIdProvider.`);
  }
  const state = shallowRef<Snapshot>();
  const initializationError = shallowRef<unknown>();
  let controller: FlowControllerLike<Snapshot, Action> | undefined;
  let subscription: (() => void) | { unsubscribe(): void } | undefined;
  let disposed = false;
  const attach = (next: FlowControllerLike<Snapshot, Action>) => {
    if (disposed) {
      if (options.ownership !== "borrowed")
        void Promise.resolve(next.dispose()).catch(() => undefined);
      return;
    }
    controller = next;
    state.value = next.snapshot();
    subscription = next.subscribe((snapshot) => {
      state.value = snapshot;
    });
  };
  let ready: Promise<void>;
  try {
    const created = explicit ?? factory!();
    if (created instanceof Promise) {
      ready = created
        .then((next) => attach(next))
        .catch((error: unknown) => {
          initializationError.value = error;
          throw error;
        });
    } else {
      attach(created);
      ready = Promise.resolve();
    }
  } catch (error) {
    initializationError.value = error;
    ready = Promise.reject(error);
  }
  // Keep the public promise rejectable for callers that await it, while ensuring an
  // async factory failure is observed even when a host unmounts before initialization.
  void ready.catch(() => undefined);
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    try {
      await ready;
    } catch {
      return;
    }
    stopSubscription(subscription);
    subscription = undefined;
    if (options.ownership !== "borrowed") await controller?.dispose();
    controller = undefined;
    if (options.ownership === "borrowed") state.value = undefined;
  };
  onScopeDispose(() => void dispose().catch(() => undefined));
  const send = async (action: Action) => {
    if (disposed) throw new Error(`${kind} flow is disposed.`);
    await ready;
    if (!controller) throw new Error(`${kind} flow controller is unavailable.`);
    const handler = controller.dispatch ?? controller.send;
    const result = handler
      ? await handler.call(controller, action)
      : await invokeCoreController(kind, controller, action);
    if (!disposed) {
      try {
        state.value = controller.snapshot();
      } catch (error) {
        if (!isGhostIdError(error, "DISPOSED")) throw error;
      }
    }
    return result;
  };
  return {
    state: state as Readonly<typeof state>,
    initializationError: readonly(initializationError),
    ready,
    send,
    dispose
  };
}

async function invokeCoreController<Snapshot, Action>(
  kind: FlowKind,
  controller: FlowControllerLike<Snapshot, Action>,
  action: Action
): Promise<unknown> {
  const record = controller as unknown as Record<string, unknown>;
  const value = action as { readonly type?: string; readonly payload?: unknown };
  const type = value?.type;
  if (!type) throw new Error(`${kind} flow action must have a type.`);
  const current = controller.snapshot() as { readonly state?: string };
  const call = async (method: string, ...args: unknown[]) => {
    const target = record[method];
    if (typeof target !== "function")
      throw new Error(`${kind} flow controller does not implement ${method}().`);
    return await Reflect.apply(target, controller, args);
  };
  const words = (payload: unknown) =>
    Array.isArray(payload) ? payload.join(" ") : String(payload ?? "");

  if ((type === "back" || type === "cancel") && kind === "identity") return call("back");
  if (type === "back" && kind === "create" && current.state !== "generate-seed")
    return call("back");
  if (type === "back" && kind === "restore" && current.state !== "restore-seed")
    return call("back");
  if (type === "cancel" || type === "back") return call("cancel");
  if (kind === "create") {
    if (type === "reveal") return call("revealSeed");
    if (type === "verification-options") return call("verificationWords");
    if (type === "verified") return call("verifySeed", words(value.payload));
    if (type === "continue" && current.state === "generate-seed") return call("acknowledgeSeed");
    if (type === "continue" && current.state === "backup-prompt") return call("beginVerification");
    if (type === "continue" && current.state === "name-identity")
      return call("setLabel", value.payload);
    if (type === "continue" && current.state === "create-password")
      return call("submitPassword", value.payload);
  }
  if (kind === "restore") {
    if (type === "continue" && current.state === "restore-seed")
      return call("submitMnemonic", words(value.payload));
    if (type === "continue" && current.state === "name-identity")
      return call("setLabel", value.payload);
    if (type === "continue" && current.state === "create-password")
      return call("submitPassword", value.payload);
  }
  if (kind === "unlock" && type === "unlock") return call("submit", value.payload);
  if (kind === "share") {
    if (type === "begin")
      return value.payload === undefined ? call("begin") : call("begin", value.payload);
    if (type === "approve") {
      await call("affirmWordsMatch", true);
      return call("approve");
    }
    if (type === "deny" || type === "reject") return call("deny");
  }
  if (kind === "join") {
    if (type === "continue") return call("connect", value.payload);
    if (type === "confirm") {
      await call("affirmWordsMatch", true);
      return call("beginReceiving");
    }
    if (type === "reject" || type === "deny") return call("denied");
    if (type === "unlock") return call("unlock", value.payload);
  }
  if (kind === "identity") {
    if (["rename", "change-password", "reveal-seed", "auto-lock"].includes(type)) {
      return call("open", type === "rename" ? "rename" : type);
    }
    if (type === "save" && current.state === "rename") return call("rename", value.payload);
    if (type === "save" && current.state === "change-password") {
      const passwords = value.payload as { readonly current: string; readonly next: string };
      return call("changePassword", passwords.current, passwords.next);
    }
    if (type === "request") return call("revealSeed", value.payload);
    if (type === "save" && current.state === "auto-lock") {
      return value.payload === null ? call("clearAutoLock") : call("setAutoLock", value.payload);
    }
    if (type === "delete" && current.state === "identity-home") return call("deleteIdentity");
    if (type === "done") return call("back");
  }
  if (type === "clear-sensitive" || type === "hide" || type.startsWith("update:")) return;
  throw new Error(
    `Unsupported ${kind} flow action '${type}' in state '${current.state ?? "unknown"}'.`
  );
}

export function useIdentities(): IdentitiesBinding {
  const { client } = useGhostId();
  const identities = ref<readonly IdentitySummaryLike[]>([]);
  const pending = ref(false);
  const error = ref<unknown>();
  let refreshRevision = 0;
  let disposed = false;
  const refresh = async () => {
    const revision = ++refreshRevision;
    pending.value = true;
    error.value = undefined;
    try {
      const next = await client.vault.listIdentities();
      if (!disposed && revision === refreshRevision) identities.value = next;
    } catch (reason) {
      if (!disposed && revision === refreshRevision) error.value = reason;
    } finally {
      if (!disposed && revision === refreshRevision) pending.value = false;
    }
  };
  const select = async (id: string) => {
    if (client.vault.selectIdentity) await client.vault.selectIdentity(id);
    await refresh();
  };
  void refresh().catch(() => undefined);
  const subscription = client.subscribe(() => void refresh().catch(() => undefined));
  onScopeDispose(() => {
    disposed = true;
    refreshRevision += 1;
    stopSubscription(subscription);
  });
  return {
    identities: readonly(identities),
    pending: readonly(pending),
    error: readonly(error),
    refresh,
    select
  };
}

export function useCreateIdentity<
  S = GhostIdFlowSnapshotByKind["create"],
  A = GhostIdFlowActionByKind["create"]
>(controller?: FlowControllerLike<S, A>, options: FlowBindingOptions = {}) {
  return bindFlow("create", controller, options);
}
export function useRestoreIdentity<
  S = GhostIdFlowSnapshotByKind["restore"],
  A = GhostIdFlowActionByKind["restore"]
>(controller?: FlowControllerLike<S, A>, options: FlowBindingOptions = {}) {
  return bindFlow("restore", controller, options);
}
export function useUnlock<
  S = GhostIdFlowSnapshotByKind["unlock"],
  A = GhostIdFlowActionByKind["unlock"]
>(controller?: FlowControllerLike<S, A>, options: FlowBindingOptions = {}) {
  return bindFlow("unlock", controller, options);
}
export function useShareIdentity<
  S = GhostIdFlowSnapshotByKind["share"],
  A = GhostIdFlowActionByKind["share"]
>(controller?: FlowControllerLike<S, A>, options: FlowBindingOptions = {}) {
  return bindFlow("share", controller, options);
}
export function useJoinIdentity<
  S = GhostIdFlowSnapshotByKind["join"],
  A = GhostIdFlowActionByKind["join"]
>(controller?: FlowControllerLike<S, A>, options: FlowBindingOptions = {}) {
  return bindFlow("join", controller, options);
}

/** Internal host binding for the controller-backed management flow. */
export function useIdentityController<
  S = GhostIdFlowSnapshotByKind["identity"],
  A = GhostIdFlowActionByKind["identity"]
>(controller?: FlowControllerLike<S, A>, options: FlowBindingOptions = {}) {
  return bindFlow("identity", controller, options);
}

export function useIdentity(id: Ref<string> | string) {
  const { client } = useGhostId();
  const identityId = computed(() => (typeof id === "string" ? id : id.value));
  const summary = shallowRef<IdentitySummaryLike>();
  const pending = ref(false);
  const error = ref<unknown>();
  let refreshRevision = 0;
  let disposed = false;
  const run = async <T>(operation: () => Promise<T>): Promise<T> => {
    pending.value = true;
    error.value = undefined;
    try {
      return await operation();
    } catch (reason) {
      error.value = reason;
      throw reason;
    } finally {
      pending.value = false;
    }
  };
  const refresh = async () => {
    const revision = ++refreshRevision;
    pending.value = true;
    error.value = undefined;
    try {
      const next = await client.vault.getIdentity(identityId.value);
      if (!disposed && revision === refreshRevision) summary.value = next;
    } catch (reason) {
      if (!disposed && revision === refreshRevision) {
        summary.value = undefined;
        error.value = reason;
      }
      throw reason;
    } finally {
      if (!disposed && revision === refreshRevision) pending.value = false;
    }
  };
  const stopIdentityWatch = watch(identityId, () => void refresh().catch(() => undefined), {
    immediate: true
  });
  const subscription = client.subscribe(() => void refresh().catch(() => undefined));
  onScopeDispose(() => {
    disposed = true;
    refreshRevision += 1;
    stopIdentityWatch();
    stopSubscription(subscription);
  });
  return {
    summary: readonly(summary),
    pending: readonly(pending),
    error: readonly(error),
    refresh,
    rename: async (label: string) => {
      await run(() => client.vault.renameIdentity(identityId.value, label.trim()));
      await refresh();
    },
    changePassword: (current: string, next: string) =>
      run(() => client.vault.changePassword(identityId.value, current, next)),
    revealSeed: (password: string) =>
      run(() => client.vault.revealMnemonic(identityId.value, password)),
    setAutoLock: (policy: Parameters<typeof client.vault.setAutoLockPolicy>[0] | null) =>
      run(() =>
        policy === null && client.vault.clearAutoLockOverride
          ? client.vault.clearAutoLockOverride(identityId.value)
          : client.vault.setAutoLockPolicy(policy!, identityId.value)
      ),
    lock: () => run(() => client.vault.lock(identityId.value)),
    remove: () => run(() => client.vault.deleteIdentity(identityId.value))
  };
}
