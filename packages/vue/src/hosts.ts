import {
  defineComponent,
  h,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
  type Component,
  type PropType,
  type Slots
} from "vue";
import {
  useCreateIdentity,
  useIdentityController,
  useJoinIdentity,
  useRestoreIdentity,
  useShareIdentity,
  useUnlock
} from "./composables.js";
import { formatGhostIdCopy } from "./config.js";
import type { FlowBinding, FlowControllerLike, ResolvedGhostIdUiConfig } from "./types.js";
import { GhostIdButton, ScreenFrame } from "./primitives.js";
import {
  BackupPrompt,
  ChooseAction,
  CreatePassword,
  EnterPassword,
  GenerateSeed,
  NameIdentity,
  RestoreSeed,
  SelectIdentity,
  SetupComplete,
  VerifySeed,
  Welcome
} from "./screens-setup.js";
import {
  AwaitingDevice,
  CreatingShareSession,
  JoinCompareWords,
  JoinConnecting,
  JoinEnterKey,
  JoinReceiving,
  JoinResult,
  JoinUnlock,
  ReviewDevice,
  ShareCode,
  ShareResult,
  ShareStart,
  Transferring
} from "./screens-linking.js";
import {
  AutoLockSettings,
  ChangePassword,
  IdentityHome,
  RenameIdentity,
  RevealSeed
} from "./screens-management.js";
import { useGhostId } from "./context.js";

export interface FlowHostSnapshot {
  readonly screen?: string;
  readonly state?: string;
  readonly savingFrom?: string;
  readonly props?: Readonly<Record<string, unknown>>;
  readonly [key: string]: unknown;
}

export interface FlowHostAction {
  readonly type: string;
  readonly payload?: unknown;
}

const supportedEvents = [
  "continue",
  "back",
  "cancel",
  "complete",
  "retry",
  "choose",
  "select",
  "create",
  "restore",
  "link",
  "reveal",
  "verified",
  "unlock",
  "all-identities",
  "forgot-password",
  "begin",
  "copy",
  "approve",
  "deny",
  "confirm",
  "reject",
  "scan-error",
  "rename",
  "change-password",
  "reveal-seed",
  "auto-lock",
  "delete",
  "save",
  "request",
  "hide",
  "done",
  "exit",
  "restart",
  "clear-sensitive",
  "update:modelValue",
  "update:password",
  "update:confirmation",
  "update:currentPassword",
  "update:nextPassword"
] as const;

const FlowTerminal = defineComponent({
  name: "GhostIdFlowTerminal",
  props: {
    success: Boolean,
    error: {
      type: [String, Object] as PropType<string | { message?: string } | undefined>,
      default: undefined
    },
    state: { type: String, default: "complete" }
  },
  emits: ["exit", "restart"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    return () =>
      h(
        ScreenFrame,
        {
          part: "flow-result",
          title: props.success
            ? config.copy.strings.flowCompleteTitle
            : props.state === "cancelled"
              ? config.copy.strings.flowCancelledTitle
              : config.copy.strings.flowStoppedTitle,
          description: props.success
            ? config.copy.strings.flowCompleteDescription
            : config.copy.strings.flowStoppedDescription,
          state: props.success ? "success" : props.error ? "error" : "idle",
          ...(props.error ? { error: props.error } : {})
        },
        {
          ...slots,
          actions: () =>
            props.error
              ? [
                  h(GhostIdButton, { part: "exit-button", onClick: () => emit("exit") }, () =>
                    formatGhostIdCopy(config.copy.strings.returnToIdentities, config.terminology)
                  ),
                  h(
                    GhostIdButton,
                    { part: "restart-button", onClick: () => emit("restart") },
                    () => config.copy.strings.startAgain
                  )
                ]
              : h(GhostIdButton, { part: "exit-button", onClick: () => emit("exit") }, () =>
                  formatGhostIdCopy(config.copy.strings.returnToIdentities, config.terminology)
                )
        }
      );
  }
});

function eventProp(event: string): string {
  if (event.startsWith("update:")) return `onUpdate:${event.slice("update:".length)}`;
  return `on${event
    .split(/[-:]/u)
    .map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
    .join("")}`;
}

function runHostAction(action: () => unknown): void {
  try {
    void Promise.resolve(action()).catch(() => undefined);
  } catch {
    // Controllers publish actionable failures through their snapshots. A DOM event
    // boundary must not also leak the same expected failure as an uncaught exception.
  }
}

function renderHost(
  binding: FlowBinding<FlowHostSnapshot, FlowHostAction>,
  screens: Readonly<Record<string, Component>>,
  slots: Slots,
  mapAction: (event: string, payload: readonly unknown[]) => FlowHostAction,
  config: ResolvedGhostIdUiConfig,
  screenProps?: Readonly<Record<string, unknown>>,
  handleEvent?: (event: string, payload: readonly unknown[]) => void | Promise<void>
) {
  const snapshot = binding.state.value;
  if (!snapshot) {
    return h(
      "div",
      { role: "status", "data-ghostid-part": "flow-loading", "data-state": "active" },
      config.copy.strings.preparingFlow
    );
  }
  if (slots.default) {
    return slots.default({ snapshot, send: binding.send });
  }
  const screenName =
    snapshot.screen ??
    (snapshot.state === "saving" && snapshot.savingFrom
      ? snapshot.savingFrom
      : (snapshot.state ?? "unknown"));
  const Screen = screens[screenName];
  if (!Screen) {
    return h(
      "div",
      { role: "alert", "data-ghostid-part": "unknown-screen", "data-state": "error" },
      formatGhostIdCopy(config.copy.strings.unknownScreen, config.terminology, {
        screen: screenName
      })
    );
  }
  const listeners = Object.fromEntries(
    supportedEvents.map((event) => [
      eventProp(event),
      (...payload: unknown[]) =>
        runHostAction(() =>
          handleEvent ? handleEvent(event, payload) : binding.send(mapAction(event, payload))
        )
    ])
  );
  const passthroughSlots = Object.fromEntries(
    Object.entries(slots).filter(([name]) => name !== "default")
  );
  return h(
    "div",
    {
      "data-ghostid-part": "flow-host",
      "data-screen": screenName,
      "data-state": snapshot.state ?? "active"
    },
    [h(Screen, { ...snapshot, ...snapshot.props, ...screenProps, ...listeners }, passthroughSlots)]
  );
}

function createFlowHost(
  name: string,
  screens: Readonly<Record<string, Component>>,
  useBinding: (
    controller?: FlowControllerLike<FlowHostSnapshot, FlowHostAction>
  ) => FlowBinding<FlowHostSnapshot, FlowHostAction>
) {
  return defineComponent({
    name,
    emits: ["exit", "restart", "all-identities", "forgot-password", "copy"],
    props: {
      controller: {
        type: Object as PropType<FlowControllerLike<FlowHostSnapshot, FlowHostAction>>,
        default: undefined
      },
      screenProps: {
        type: Object as PropType<Readonly<Record<string, unknown>>>,
        default: () => ({})
      },
      mapAction: {
        type: Function as PropType<(event: string, payload: readonly unknown[]) => FlowHostAction>,
        default: (event: string, payload: readonly unknown[]) => ({
          type: event,
          ...(payload.length === 1
            ? { payload: payload[0] }
            : payload.length > 1
              ? { payload }
              : {})
        })
      }
    },
    setup(props, { emit, slots }) {
      const { config, snapshot: clientSnapshot, event: clientEvent } = useGhostId();
      const binding = useBinding(props.controller);
      // The core controller remains the source of truth for entropy. This short-lived
      // view copy exists only while words are actually rendered and is cleared on every exit.
      const transientWords = shallowRef<readonly string[]>([]);
      const enteredWords = shallowRef<readonly string[]>([]);
      const modelValue = ref("");
      const password = ref("");
      const confirmation = ref("");
      const currentPassword = ref("");
      const autoLock = shallowRef<unknown>(null);
      let autoLockInitialized = false;
      let disposing = false;
      let exitingForLock = false;
      const clearTransient = () => {
        transientWords.value = [];
        enteredWords.value = [];
        modelValue.value = "";
        password.value = "";
        confirmation.value = "";
        currentPassword.value = "";
        autoLock.value = null;
        autoLockInitialized = false;
      };
      onBeforeUnmount(() => {
        disposing = true;
        clearTransient();
      });
      const exitBoundFlow = (identityId: string): void => {
        if (exitingForLock) return;
        const flow = binding.state.value as
          | (FlowHostSnapshot & {
              readonly flow?: string;
              readonly identityId?: string;
              readonly identity?: { readonly id?: string };
            })
          | undefined;
        const boundIdentityId =
          flow?.flow === "share"
            ? flow.identityId
            : flow?.flow === "management"
              ? flow.identity?.id
              : undefined;
        if (boundIdentityId !== identityId) return;
        exitingForLock = true;
        clearTransient();
        void binding
          .dispose()
          .catch(() => undefined)
          .then(() => emit("exit"));
      };
      watch(
        () => binding.state.value?.state,
        (state) => {
          if (
            ["complete", "success", "denied", "cancelled", "timeout", "error"].includes(state ?? "")
          ) {
            clearTransient();
          }
        }
      );
      watch(
        () => {
          const snapshot = clientSnapshot.value as { readonly unlockedIdentityId?: unknown };
          return typeof snapshot?.unlockedIdentityId === "string"
            ? snapshot.unlockedIdentityId
            : undefined;
        },
        (unlockedIdentityId, previouslyUnlockedIdentityId) => {
          if (
            exitingForLock ||
            !previouslyUnlockedIdentityId ||
            unlockedIdentityId === previouslyUnlockedIdentityId
          ) {
            return;
          }
          exitBoundFlow(previouslyUnlockedIdentityId);
        }
      );
      watch(
        () => clientEvent.value,
        (value) => {
          if (!value || typeof value !== "object") return;
          const event = value as {
            readonly type?: unknown;
            readonly action?: unknown;
            readonly identityId?: unknown;
          };
          if (
            event.type !== "VAULT_INVALIDATED" ||
            !["deleted", "replaced", "reencrypted", "imported"].includes(String(event.action)) ||
            typeof event.identityId !== "string"
          ) {
            return;
          }
          exitBoundFlow(event.identityId);
        }
      );
      const handleEvent = async (event: string, payload: readonly unknown[]) => {
        if (disposing) return;
        if (event === "update:modelValue") {
          const eventSnapshot = binding.state.value;
          const eventState =
            eventSnapshot?.state === "saving" && eventSnapshot.savingFrom
              ? eventSnapshot.savingFrom
              : eventSnapshot?.state;
          if (
            name === "GhostIdIdentityFlowHost" &&
            eventState === "auto-lock" &&
            (payload[0] === null || typeof payload[0] === "object")
          ) {
            autoLock.value = payload[0] ?? null;
            autoLockInitialized = true;
          } else if (Array.isArray(payload[0])) {
            enteredWords.value = payload[0] as readonly string[];
          } else {
            modelValue.value = String(payload[0] ?? "");
          }
        }
        if (event === "update:password") password.value = String(payload[0] ?? "");
        if (event === "update:confirmation") confirmation.value = String(payload[0] ?? "");
        if (event === "update:currentPassword") currentPassword.value = String(payload[0] ?? "");
        if (event === "update:nextPassword") password.value = String(payload[0] ?? "");
        if (event.startsWith("update:")) return;
        if (event === "clear-sensitive") {
          clearTransient();
          return;
        }
        if (event === "scan-error") return;
        if (event === "copy") {
          const value = String(payload[0] ?? "");
          emit("copy", value);
          if (value && typeof navigator === "object" && navigator.clipboard?.writeText) {
            try {
              await navigator.clipboard.writeText(value);
            } catch {
              // The selectable field remains the permanent fallback when clipboard access fails.
            }
          }
          return;
        }
        if (["hide", "back", "cancel", "complete"].includes(event)) clearTransient();
        const terminalState = binding.state.value?.state;
        if (event === "restart") {
          clearTransient();
          emit("restart");
          return;
        }
        if (
          event === "retry" &&
          ["GhostIdShareIdentityFlowHost", "GhostIdJoinIdentityFlowHost"].includes(name) &&
          ["success", "denied", "cancelled", "timeout", "error"].includes(terminalState ?? "")
        ) {
          clearTransient();
          emit("restart");
          return;
        }
        if (
          event === "exit" ||
          ((event === "complete" || event === "retry") &&
            ["complete", "success", "denied", "cancelled", "timeout", "error"].includes(
              terminalState ?? ""
            ))
        ) {
          clearTransient();
          emit("exit");
          return;
        }
        const activeSnapshot = binding.state.value as
          (FlowHostSnapshot & Record<string, unknown>) | undefined;
        const activeIdentity = activeSnapshot?.identity as { readonly id?: string } | undefined;
        if (
          name === "GhostIdIdentityFlowHost" &&
          event === "back" &&
          ["identity-home", "complete"].includes(activeSnapshot?.state ?? "")
        ) {
          clearTransient();
          emit("exit");
          return;
        }
        if (event === "all-identities" || event === "forgot-password") {
          clearTransient();
          try {
            await binding.send(props.mapAction("cancel", []));
          } finally {
            if (event === "all-identities") emit("all-identities");
            else emit("forgot-password", String(payload[0] ?? activeIdentity?.id ?? ""));
          }
          return;
        }
        if (event === "delete" && activeIdentity?.id) {
          await binding.send(props.mapAction("delete", []));
          emit("exit");
          return;
        }
        const sensitiveState = activeSnapshot?.state ?? "";
        const clearAfterSensitiveAttempt =
          (event === "save" && sensitiveState === "change-password") ||
          (event === "request" && sensitiveState === "reveal-seed") ||
          (event === "unlock" && sensitiveState === "join-unlock");
        let result: unknown;
        try {
          result = await binding.send(props.mapAction(event, payload));
        } finally {
          // These fresh authentication inputs must not survive a rejected action
          // while the controller intentionally keeps its origin form mounted.
          if (clearAfterSensitiveAttempt) clearTransient();
        }
        if (
          event === "continue" &&
          activeSnapshot?.state === "backup-prompt" &&
          config.verification === "place"
        ) {
          try {
            const options = await binding.send({ type: "verification-options" });
            if (Array.isArray(options) && options.every((word) => typeof word === "string")) {
              transientWords.value = options;
            }
          } catch {
            // Custom flow controllers can instead provide placementWords through screenProps.
          }
        }
        const resultingState = binding.state.value?.state;
        if (
          ["unlock", "approve", "deny", "confirm", "reject"].includes(event) ||
          (event === "verified" && resultingState !== "verify-seed") ||
          (event === "continue" &&
            ["generate-seed", "create-password", "enter-key", "join-unlock"].includes(
              sensitiveState
            )) ||
          (event === "continue" &&
            ["verify-seed", "restore-seed"].includes(sensitiveState) &&
            resultingState !== sensitiveState) ||
          (event === "save" && sensitiveState === "change-password")
        ) {
          clearTransient();
        }
        if ((event === "reveal" || event === "request") && typeof result === "string") {
          transientWords.value = result.split(/\s+/u);
          password.value = "";
        }
      };
      return () => {
        const snapshot = binding.state.value as
          (FlowHostSnapshot & Record<string, unknown>) | undefined;
        const state = snapshot?.state;
        const renderedState =
          state === "saving" && typeof snapshot?.savingFrom === "string"
            ? snapshot.savingFrom
            : state;
        const viewProps: Record<string, unknown> = {
          ...props.screenProps,
          words:
            state === "generate-seed"
              ? transientWords.value
              : (snapshot?.sasWords ?? transientWords.value),
          modelValue: ["verify-seed", "restore-seed"].includes(state ?? "")
            ? enteredWords.value
            : modelValue.value,
          password: password.value,
          confirmation: confirmation.value,
          currentPassword: currentPassword.value,
          nextPassword: password.value,
          success: state === "success" || state === "complete",
          verificationAttempts: snapshot?.verificationAttempts ?? 0,
          verificationResult: snapshot?.verificationAttempts ? snapshot?.verified : undefined,
          ...(transientWords.value.length > 0 ? { placementWords: transientWords.value } : {})
        };
        if (snapshot?.wordCount) viewProps.wordCount = snapshot.wordCount;
        if (snapshot?.shareKey) viewProps.value = snapshot.shareKey;
        if (snapshot?.identity && typeof snapshot.identity === "object") {
          viewProps.identity = snapshot.identity;
          viewProps.identityLabel = (snapshot.identity as { label?: string }).label;
          if (renderedState === "rename" && !modelValue.value)
            modelValue.value = String((snapshot.identity as { label?: string }).label ?? "");
          if (renderedState === "auto-lock" && !autoLockInitialized) {
            autoLock.value = (snapshot.identity as { autoLock?: unknown }).autoLock ?? null;
            autoLockInitialized = true;
          }
        }
        if (state === "name-identity" && !modelValue.value)
          modelValue.value = String(snapshot?.label ?? "");
        if (snapshot?.deviceName) {
          viewProps.peer = {
            name: snapshot.deviceName,
            app: snapshot.appName,
            context: snapshot.context
          };
        }
        if (renderedState === "auto-lock") viewProps.modelValue = autoLock.value;
        return renderHost(binding, screens, slots, props.mapAction, config, viewProps, handleEvent);
      };
    }
  });
}

const setupScreens: Readonly<Record<string, Component>> = {
  Welcome,
  ChooseAction,
  GenerateSeed,
  BackupPrompt,
  VerifySeed,
  RestoreSeed,
  NameIdentity,
  CreatePassword,
  SetupComplete,
  "generate-seed": GenerateSeed,
  "backup-prompt": BackupPrompt,
  "verify-seed": VerifySeed,
  "restore-seed": RestoreSeed,
  "name-identity": NameIdentity,
  "create-password": CreatePassword,
  persisting: defineComponent({
    name: "GhostIdPersisting",
    setup() {
      const { config } = useGhostId();
      return () =>
        h(ScreenFrame, {
          part: "persisting",
          title: config.copy.strings.persistingTitle,
          description: formatGhostIdCopy(
            config.copy.strings.persistingDescription,
            config.terminology
          ),
          busy: true
        });
    }
  }),
  complete: SetupComplete,
  cancelled: FlowTerminal,
  error: FlowTerminal
};

const unlockScreens: Readonly<Record<string, Component>> = {
  SelectIdentity,
  EnterPassword,
  "select-identity": SelectIdentity,
  "enter-password": EnterPassword,
  unlocking: defineComponent({
    name: "GhostIdUnlocking",
    setup() {
      const { config } = useGhostId();
      return () =>
        h(ScreenFrame, {
          part: "unlocking",
          title: config.copy.strings.unlockingTitle,
          description: config.copy.strings.unlockingDescription,
          busy: true
        });
    }
  }),
  complete: SetupComplete,
  cancelled: FlowTerminal,
  error: EnterPassword
};
const shareScreens: Readonly<Record<string, Component>> = {
  ShareStart,
  CreatingShareSession,
  ShareCode,
  AwaitingDevice,
  ReviewDevice,
  Transferring,
  ShareResult,
  "share-start": ShareStart,
  "creating-session": CreatingShareSession,
  "share-code": ShareCode,
  "awaiting-device": AwaitingDevice,
  "review-device": ReviewDevice,
  transferring: Transferring,
  success: ShareResult,
  denied: ShareResult,
  cancelled: ShareResult,
  timeout: ShareResult,
  error: ShareResult
};
const joinScreens: Readonly<Record<string, Component>> = {
  JoinEnterKey,
  JoinConnecting,
  JoinCompareWords,
  JoinReceiving,
  JoinUnlock,
  JoinResult,
  "enter-key": JoinEnterKey,
  connecting: JoinConnecting,
  "compare-words": JoinCompareWords,
  receiving: JoinReceiving,
  "join-unlock": JoinUnlock,
  success: JoinResult,
  denied: JoinResult,
  cancelled: JoinResult,
  timeout: JoinResult,
  error: JoinResult
};
const managementScreens: Readonly<Record<string, Component>> = {
  IdentityHome,
  RenameIdentity,
  ChangePassword,
  RevealSeed,
  AutoLockSettings,
  "identity-home": IdentityHome,
  rename: RenameIdentity,
  "change-password": ChangePassword,
  "reveal-seed": RevealSeed,
  "auto-lock": AutoLockSettings,
  complete: IdentityHome,
  error: IdentityHome,
  cancelled: FlowTerminal
};

export const CreateIdentityFlowHost = createFlowHost(
  "GhostIdCreateIdentityFlowHost",
  setupScreens,
  useCreateIdentity
);
export const RestoreIdentityFlowHost = createFlowHost(
  "GhostIdRestoreIdentityFlowHost",
  setupScreens,
  useRestoreIdentity
);
export const UnlockFlowHost = createFlowHost("GhostIdUnlockFlowHost", unlockScreens, useUnlock);
export const ShareIdentityFlowHost = createFlowHost(
  "GhostIdShareIdentityFlowHost",
  shareScreens,
  useShareIdentity
);
export const JoinIdentityFlowHost = createFlowHost(
  "GhostIdJoinIdentityFlowHost",
  joinScreens,
  useJoinIdentity
);

// Management operations have a richer, identity-specific composable. A controller-backed
// host is still exported so applications can use the same deterministic state-machine shape.
export const IdentityFlowHost = createFlowHost(
  "GhostIdIdentityFlowHost",
  managementScreens,
  useIdentityController
);

export const GhostIdFlowHost = defineComponent({
  name: "GhostIdFlowHost",
  props: {
    binding: {
      type: Object as PropType<FlowBinding<FlowHostSnapshot, FlowHostAction>>,
      required: true
    },
    screens: { type: Object as PropType<Readonly<Record<string, Component>>>, required: true },
    screenProps: {
      type: Object as PropType<Readonly<Record<string, unknown>>>,
      default: () => ({})
    },
    mapAction: {
      type: Function as PropType<(event: string, payload: readonly unknown[]) => FlowHostAction>,
      default: (event: string, payload: readonly unknown[]) => ({
        type: event,
        ...(payload.length ? { payload: payload.length === 1 ? payload[0] : payload } : {})
      })
    }
  },
  setup(props, { slots }) {
    const { config } = useGhostId();
    return () =>
      renderHost(props.binding, props.screens, slots, props.mapAction, config, props.screenProps);
  }
});
