import {
  defineComponent,
  h,
  onMounted,
  onScopeDispose,
  shallowReadonly,
  shallowRef,
  watch,
  type Component,
  type PropType
} from "vue";
import {
  GhostIdError,
  type ExperienceFlow,
  type ExperienceFlowFactories,
  type ExperienceFlowOutcome,
  type GhostIdExperienceAction,
  type GhostIdExperienceCancellation,
  type GhostIdExperienceIntent,
  type GhostIdExperienceRequest,
  type GhostIdExperienceResult
} from "@ghostdagger/ghostid-core";
import { useGhostId } from "./context.js";
import { formatGhostIdCopy } from "./config.js";
import { GhostIdButton, ScreenFrame } from "./primitives.js";
import { Welcome, ChooseAction, SelectIdentity } from "./screens-setup.js";
import {
  CreateIdentityFlowHost,
  RestoreIdentityFlowHost,
  UnlockFlowHost,
  IdentityFlowHost,
  ShareIdentityFlowHost,
  JoinIdentityFlowHost
} from "./hosts.js";

/** One mounted journey. Unmounting disposes the journey, never the provider's client. */
export function useGhostIdExperience(request: GhostIdExperienceRequest = {}) {
  const { client, experienceFlowFactories } = useGhostId();
  if (!client.createExperience)
    throw new GhostIdError("CONFIG_INVALID", {
      message: "GhostIdExperience requires a client with createExperience()."
    });
  // Only forward explicit provider overrides. Default factories retain target identity arguments.
  const factories: ExperienceFlowFactories = experienceFlowFactories;
  const coordinator = client.createExperience(request, { flowFactories: factories });
  const state = shallowRef(coordinator.snapshot());
  const activeFlow = shallowRef<ExperienceFlow>();
  const stop = coordinator.subscribe((snapshot) => {
    activeFlow.value = coordinator.getActiveFlow();
    state.value = snapshot;
  });
  let disposed = false;
  onMounted(() => {
    if (!disposed) void coordinator.start().catch(() => undefined);
  });
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    stop();
    await coordinator.dispose();
    activeFlow.value = undefined;
  };
  onScopeDispose(() => void dispose());
  return {
    state: shallowReadonly(state),
    activeFlow: shallowReadonly(activeFlow),
    send: (action: GhostIdExperienceAction) => coordinator.send(action),
    dispose
  };
}

const hosts: Record<ExperienceFlow["kind"], Component> = {
  create: CreateIdentityFlowHost,
  restore: RestoreIdentityFlowHost,
  unlock: UnlockFlowHost,
  identity: IdentityFlowHost,
  share: ShareIdentityFlowHost,
  join: JoinIdentityFlowHost
};

export const GhostIdExperience = defineComponent({
  name: "GhostIdExperience",
  props: {
    intent: { type: String as PropType<GhostIdExperienceIntent>, default: "access" },
    identityId: { type: String, default: undefined },
    pairingLink: { type: String, default: undefined }
  },
  emits: {
    complete: (result: GhostIdExperienceResult) => Boolean(result),
    cancel: (result: GhostIdExperienceCancellation) => Boolean(result),
    error: (error: GhostIdError) => Boolean(error),
    copy: (pairingLink: string) => typeof pairingLink === "string"
  },
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const request: GhostIdExperienceRequest =
      props.intent === "join"
        ? { intent: "join", ...(props.pairingLink ? { pairingLink: props.pairingLink } : {}) }
        : props.intent === "access" || props.intent === "manage" || props.intent === "share"
          ? { intent: props.intent, ...(props.identityId ? { identityId: props.identityId } : {}) }
          : { intent: props.intent };
    const pairingLink = props.pairingLink;
    const binding = useGhostIdExperience(request);
    let finished = false;
    let lastError: GhostIdError | undefined;
    watch(
      binding.state,
      (snapshot) => {
        if (!finished && snapshot.status === "complete" && snapshot.result) {
          finished = true;
          emit("complete", snapshot.result);
        } else if (!finished && snapshot.status === "cancelled" && snapshot.cancellation) {
          finished = true;
          emit("cancel", snapshot.cancellation);
        } else if (snapshot.status === "error" && snapshot.error && snapshot.error !== lastError) {
          lastError = snapshot.error;
          emit("error", snapshot.error);
        }
        if (snapshot.status !== "error") lastError = undefined;
      },
      { flush: "sync" }
    );
    const send = (action: GhostIdExperienceAction) => {
      void binding.send(action).catch(() => undefined);
    };
    const format = (value: string) => formatGhostIdCopy(value, config.terminology);
    const choose = (intent: "create" | "restore" | "join" | "share") =>
      send({ type: "choose", intent });
    const render = () => {
      const snapshot = binding.state.value;
      if (["complete", "cancelled", "disposed"].includes(snapshot.status)) return null;
      if (snapshot.status === "error") {
        return h(
          ScreenFrame,
          {
            part: "experience-error",
            title: config.copy.strings.flowStoppedTitle,
            description: config.copy.strings.flowStoppedDescription,
            state: "error",
            error: snapshot.error
          },
          {
            default: slots.error
              ? () => slots.error!({ error: snapshot.error, retry: () => send({ type: "retry" }) })
              : undefined,
            actions: () => [
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  intent: "secondary",
                  onClick: () => send({ type: "cancel" })
                },
                () => config.copy.actions.cancel
              ),
              h(
                GhostIdButton,
                { part: "retry-button", intent: "primary", onClick: () => send({ type: "retry" }) },
                () => config.copy.strings.startAgain
              )
            ]
          }
        );
      }
      if (snapshot.status === "idle" || snapshot.busy || snapshot.route === "boot") {
        return (
          slots.loading?.() ??
          h(
            "section",
            {
              "data-ghostid-part": "boot",
              "data-ghostid-screen": "boot",
              "data-state": "active",
              role: "status",
              "aria-live": "polite"
            },
            config.copy.strings.preparingFlow
          )
        );
      }
      const linkingAvailable = snapshot.capabilities.linking;
      if (snapshot.route === "welcome")
        return h(
          Welcome,
          { onContinue: () => send({ type: "continue" }) },
          {
            ...slots,
            actions:
              slots.actions ??
              (() => [
                h(
                  GhostIdButton,
                  {
                    part: "continue-button",
                    intent: "primary",
                    onClick: () => send({ type: "continue" })
                  },
                  () => config.copy.strings.welcomeContinue
                ),
                linkingAvailable
                  ? h(
                      GhostIdButton,
                      {
                        part: "link-existing-button",
                        intent: "quiet",
                        onClick: () => choose("join")
                      },
                      () => format(config.copy.strings.welcomeExistingLink)
                    )
                  : null
              ])
          }
        );
      if (snapshot.route === "choose")
        return h(
          ChooseAction,
          {
            linkingAvailable,
            showBack: true,
            onBack: () => send({ type: "back" }),
            onChoose: (intent: "create" | "restore" | "link") =>
              choose(intent === "link" ? "join" : intent)
          },
          slots
        );
      if (snapshot.route === "select")
        return h(
          SelectIdentity,
          {
            identities: snapshot.identities,
            linkingAvailable,
            showBack: true,
            onBack: () => send({ type: "back" }),
            onSelect: (identityId: string) => send({ type: "select", identityId }),
            onCreate: () => choose("create"),
            onRestore: () => choose("restore"),
            onLink: () => choose("join")
          },
          slots
        );
      const flow = binding.activeFlow.value;
      if (!flow) return null;
      const flowSlots = { ...slots };
      if (flow.kind === "identity" && linkingAvailable) {
        flowSlots.managementActionsBefore = (scope: { busy?: boolean }) => [
          h(
            GhostIdButton,
            {
              part: "link-device-action",
              intent: "secondary",
              disabled: scope.busy ?? false,
              onClick: () => choose("share")
            },
            () => [
              h("span", { "data-ghostid-part": "management-action-leading" }, [
                h("span", { "data-ghostid-part": "management-action-heading" }, [
                  h(
                    "span",
                    {
                      "data-ghostid-part": "link-device-icon",
                      "data-action": "link",
                      "aria-hidden": "true"
                    },
                    slots.linkIcon?.()
                  ),
                  h(
                    "span",
                    { "data-ghostid-part": "action-label" },
                    config.copy.strings.manageLinkTitle
                  )
                ]),
                h(
                  "span",
                  { "data-ghostid-part": "management-action-description" },
                  format(config.copy.strings.manageLinkDescription)
                )
              ]),
              h(
                "span",
                {
                  "data-ghostid-part": "action-chevron",
                  "data-action": "link",
                  "aria-hidden": "true"
                },
                slots.actionChevron?.()
              )
            ]
          ),
          ...(slots.managementActionsBefore?.(scope) ?? [])
        ];
      }
      return h(
        hosts[flow.kind],
        {
          key: flow.id,
          controller: flow.controller,
          controllerOwnership: "borrowed",
          screenProps: {
            linkingAvailable,
            ...(flow.kind === "join" && pairingLink ? { modelValue: pairingLink } : {})
          },
          onOutcome: (outcome: ExperienceFlowOutcome) =>
            send({ type: "flow-exit", flowId: flow.id, outcome }),
          onRestart: () => send({ type: "retry" }),
          onSelect: (identityId: string) => send({ type: "select", identityId }),
          onCreate: () => choose("create"),
          onRestore: () => choose("restore"),
          onLink: () => choose("join"),
          onAllIdentities: () => send({ type: "identities" }),
          onForgotPassword: () => choose("restore"),
          onCopy: (value: string) => emit("copy", value)
        },
        flowSlots
      );
    };
    return () =>
      h("div", { "data-ghostid-part": "experience", "data-state": binding.state.value.status }, [
        render()
      ]);
  }
});
