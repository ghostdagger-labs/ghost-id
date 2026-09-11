import {
  defineComponent,
  h,
  onBeforeUnmount,
  ref,
  shallowRef,
  type Component,
  type PropType,
  type Slots,
  type VNodeChild
} from "vue";
import { formatGhostIdCopy } from "./config.js";
import { useGhostId } from "./context.js";
import { GhostIdButton, ScreenFrame as TypedScreenFrame } from "./primitives.js";
import type { GhostIdStringCopy, GhostIdTerminology } from "./types.js";

const ScreenFrame = TypedScreenFrame as Component;

const statusProps = {
  busy: Boolean,
  error: {
    type: [String, Object] as PropType<string | { message?: string } | undefined>,
    default: undefined
  },
  step: Number,
  totalSteps: Number
};

function createWaitingScreen(
  name: string,
  part: string,
  titleKey: keyof GhostIdStringCopy,
  descriptionKey: keyof GhostIdStringCopy
): Component {
  return defineComponent({
    name,
    props: statusProps,
    emits: ["cancel"],
    setup(props, { emit, slots }) {
      const { config } = useGhostId();
      return () => {
        const title = formatGhostIdCopy(config.copy.strings[titleKey], config.terminology);
        const description = formatGhostIdCopy(
          config.copy.strings[descriptionKey],
          config.terminology
        );
        return h(
          ScreenFrame,
          {
            part,
            title,
            description,
            busy: true,
            error: props.error,
            step: props.step,
            totalSteps: props.totalSteps
          },
          {
            ...slots,
            default: () =>
              slots.default?.() ??
              h(
                "p",
                { role: "status", "aria-live": "polite", "data-ghostid-part": "waiting-status" },
                description
              ),
            actions: () =>
              slots.actions?.() ??
              h(
                GhostIdButton,
                { part: "cancel-button", onClick: () => emit("cancel") },
                () => config.copy.actions.cancel
              )
          }
        );
      };
    }
  });
}

function createResultScreen(
  name: string,
  part: string,
  fallbackTitleKey: keyof GhostIdStringCopy
): Component {
  return defineComponent({
    name,
    props: {
      success: Boolean,
      title: String,
      message: { type: String, default: "" },
      error: {
        type: [String, Object] as PropType<string | { message?: string } | undefined>,
        default: undefined
      }
    },
    emits: ["complete", "retry"],
    setup(props, { emit, slots }) {
      const { config } = useGhostId();
      return () =>
        h(
          ScreenFrame,
          {
            part,
            title:
              props.title ??
              formatGhostIdCopy(config.copy.strings[fallbackTitleKey], config.terminology),
            description: props.message,
            state: props.success ? "success" : "error",
            error: props.error
          },
          {
            ...slots,
            actions: () =>
              slots.actions?.() ??
              (props.success
                ? h(
                    GhostIdButton,
                    { part: "complete-button", onClick: () => emit("complete") },
                    () => config.copy.actions.continue
                  )
                : h(
                    GhostIdButton,
                    { part: "retry-button", onClick: () => emit("retry") },
                    () => config.copy.actions.retry
                  ))
          }
        );
    }
  });
}

export const ShareStart = defineComponent({
  name: "GhostIdShareStart",
  props: statusProps,
  emits: ["begin", "cancel"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    return () =>
      h(
        ScreenFrame,
        {
          part: "share-start",
          title: formatGhostIdCopy(config.copy.strings.shareStartTitle, config.terminology),
          description: config.copy.strings.shareStartDescription,
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps
        },
        {
          ...slots,
          default: () =>
            slots.default?.() ??
            h(
              "p",
              { role: "note", "data-ghostid-part": "clone-warning" },
              config.copy.strings.shareStartWarning
            ),
          actions: () =>
            slots.actions?.() ?? [
              h(
                GhostIdButton,
                { part: "cancel-button", onClick: () => emit("cancel") },
                () => config.copy.actions.cancel
              ),
              h(
                GhostIdButton,
                { part: "begin-share-button", disabled: props.busy, onClick: () => emit("begin") },
                () => config.copy.strings.beginSharing
              )
            ]
        }
      );
  }
});

export const CreatingShareSession = createWaitingScreen(
  "GhostIdCreatingShareSession",
  "creating-session",
  "creatingShareTitle",
  "creatingShareDescription"
);

export const ShareCode = defineComponent({
  name: "GhostIdShareCode",
  props: {
    ...statusProps,
    value: { type: String, required: true },
    expiresAt: String
  },
  emits: ["cancel", "copy"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    return () =>
      h(
        ScreenFrame,
        {
          part: "share-code",
          title: config.copy.strings.shareCodeTitle,
          description: config.copy.waitingForDevice,
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps
        },
        {
          ...slots,
          default: () => [
            slots.qr?.({ value: props.value }) ??
              (config.qr?.component
                ? h(config.qr.component, { value: props.value, "data-ghostid-part": "qr-code" })
                : h(
                    "output",
                    {
                      "data-ghostid-part": "qr-fallback",
                      "aria-label": config.copy.strings.deviceLinkValueLabel
                    },
                    props.value
                  )),
            h("label", { "data-ghostid-part": "share-value-field" }, [
              config.copy.strings.deviceLinkLabel,
              h("input", {
                readonly: true,
                value: props.value,
                "data-ghostid-part": "share-value",
                onFocus: (event: FocusEvent) => (event.target as HTMLInputElement).select()
              })
            ]),
            props.expiresAt
              ? h(
                  "time",
                  { datetime: props.expiresAt, "data-ghostid-part": "session-expiry" },
                  formatGhostIdCopy(config.copy.strings.expiresAt, config.terminology, {
                    expiresAt: props.expiresAt
                  })
                )
              : undefined
          ],
          actions: () =>
            slots.actions?.() ?? [
              h(
                GhostIdButton,
                { part: "copy-button", onClick: () => emit("copy", props.value) },
                () => config.copy.strings.copyLink
              ),
              h(
                GhostIdButton,
                { part: "cancel-button", onClick: () => emit("cancel") },
                () => config.copy.actions.cancel
              )
            ]
        }
      );
  }
});

export const AwaitingDevice = createWaitingScreen(
  "GhostIdAwaitingDevice",
  "awaiting-device",
  "awaitingDeviceTitle",
  "awaitingDeviceDescription"
);

interface PeerDetails {
  readonly name: string;
  readonly app?: string;
  readonly context?: string;
}

function SasConfirmation(
  props: { words: readonly string[]; peer?: PeerDetails; prompt: string },
  slots: Slots,
  confirmed: boolean,
  setConfirmed: (value: boolean) => void,
  copy: GhostIdStringCopy,
  terminology: GhostIdTerminology
): VNodeChild[] {
  return [
    props.peer
      ? h("dl", { "data-ghostid-part": "peer-details" }, [
          h("dt", copy.peerDeviceLabel),
          h("dd", { "data-ghostid-part": "peer-name" }, props.peer.name),
          props.peer.app
            ? [
                h("dt", copy.peerAppLabel),
                h("dd", { "data-ghostid-part": "peer-app" }, props.peer.app)
              ]
            : undefined,
          props.peer.context
            ? [
                h("dt", copy.peerContextLabel),
                h("dd", { "data-ghostid-part": "peer-context" }, props.peer.context)
              ]
            : undefined
        ])
      : undefined,
    h("p", { "data-ghostid-part": "sas-prompt" }, props.prompt),
    h(
      "ol",
      { "data-ghostid-part": "sas-words", "aria-label": copy.securityWordsLabel },
      props.words.map((word, index) =>
        h(
          "li",
          { key: index, "data-ghostid-part": "sas-word", "data-index": String(index + 1) },
          slots.word?.({ word, index }) ?? word
        )
      )
    ),
    h("label", { "data-ghostid-part": "sas-confirmation" }, [
      h("input", {
        type: "checkbox",
        checked: confirmed,
        onChange: (event: Event) => setConfirmed((event.target as HTMLInputElement).checked)
      }),
      slots.confirmation?.() ?? formatGhostIdCopy(copy.sasConfirmation, terminology)
    ])
  ];
}

export const ReviewDevice = defineComponent({
  name: "GhostIdReviewDevice",
  props: {
    ...statusProps,
    words: { type: Array as PropType<readonly string[]>, required: true },
    peer: { type: Object as PropType<PeerDetails>, required: true }
  },
  emits: ["approve", "deny", "cancel", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const confirmed = ref(false);
    const clear = () => {
      confirmed.value = false;
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    return () =>
      h(
        ScreenFrame,
        {
          part: "review-device",
          title: config.copy.strings.reviewDeviceTitle,
          description: config.copy.matchPrompt,
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps
        },
        {
          ...slots,
          default: () =>
            SasConfirmation(
              { words: props.words, peer: props.peer, prompt: config.copy.matchPrompt },
              slots,
              confirmed.value,
              (value) => {
                confirmed.value = value;
              },
              config.copy.strings,
              config.terminology
            ),
          actions: () =>
            slots.actions?.({ confirmed: confirmed.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "deny-button",
                  onClick: () => {
                    clear();
                    emit("deny");
                  }
                },
                () => config.copy.actions.deny
              ),
              h(
                GhostIdButton,
                {
                  part: "approve-button",
                  disabled: !confirmed.value || props.busy,
                  onClick: () => {
                    if (confirmed.value) emit("approve");
                  }
                },
                () => config.copy.actions.approve
              )
            ]
        }
      );
  }
});

export const Transferring = createWaitingScreen(
  "GhostIdTransferring",
  "transferring",
  "transferringTitle",
  "transferringDescription"
);

export const ShareResult = createResultScreen(
  "GhostIdShareResult",
  "share-result",
  "shareResultTitle"
);

export const JoinEnterKey = defineComponent({
  name: "GhostIdJoinEnterKey",
  props: { ...statusProps, modelValue: { type: String, required: true } },
  emits: ["update:modelValue", "continue", "cancel", "scan-error", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const scanning = ref(false);
    const scanError = ref("");
    const controller = shallowRef<AbortController>();
    const clear = () => {
      controller.value?.abort();
      controller.value = undefined;
      scanning.value = false;
      scanError.value = "";
      emit("update:modelValue", "");
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    const scan = async () => {
      if (!config.scanner || scanning.value) return;
      const activeController = new AbortController();
      controller.value = activeController;
      scanning.value = true;
      scanError.value = "";
      try {
        const value = await config.scanner.scan(activeController.signal);
        if (!activeController.signal.aborted) emit("update:modelValue", value);
      } catch (reason) {
        if (!activeController.signal.aborted) {
          scanError.value =
            reason instanceof Error ? reason.message : config.copy.strings.cameraScanFailed;
          emit("scan-error", reason);
        }
      } finally {
        if (controller.value === activeController) {
          scanning.value = false;
          controller.value = undefined;
        }
      }
    };
    return () =>
      h(
        ScreenFrame,
        {
          part: "join-enter-key",
          title: config.copy.strings.joinEnterTitle,
          description: config.copy.strings.joinEnterDescription,
          error: props.error ?? (scanError.value || undefined),
          busy: props.busy || scanning.value,
          step: props.step,
          totalSteps: props.totalSteps
        },
        {
          ...slots,
          default: () =>
            h("label", { "data-ghostid-part": "join-value-field" }, [
              config.copy.strings.deviceLinkLabel,
              h("textarea", {
                value: props.modelValue,
                autocomplete: "off",
                autocapitalize: "none",
                spellcheck: false,
                "data-ghostid-part": "join-value-input",
                onInput: (event: Event) => {
                  scanError.value = "";
                  emit("update:modelValue", (event.target as HTMLTextAreaElement).value.trim());
                }
              })
            ]),
          actions: () =>
            slots.actions?.({ scanning: scanning.value }) ?? [
              config.scanner
                ? h(
                    GhostIdButton,
                    { part: "scan-button", disabled: scanning.value, onClick: scan },
                    () =>
                      scanning.value ? config.copy.strings.scanning : config.copy.strings.scanCode
                  )
                : undefined,
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  onClick: () => {
                    clear();
                    emit("cancel");
                  }
                },
                () => config.copy.actions.cancel
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  disabled: !props.modelValue || props.busy,
                  onClick: () => emit("continue", props.modelValue)
                },
                () => config.copy.actions.continue
              )
            ]
        }
      );
  }
});

export const JoinConnecting = createWaitingScreen(
  "GhostIdJoinConnecting",
  "join-connecting",
  "joinConnectingTitle",
  "joinConnectingDescription"
);

export const JoinCompareWords = defineComponent({
  name: "GhostIdJoinCompareWords",
  props: {
    ...statusProps,
    words: { type: Array as PropType<readonly string[]>, required: true }
  },
  emits: ["confirm", "reject", "cancel", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const confirmed = ref(false);
    const clear = () => {
      confirmed.value = false;
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    return () =>
      h(
        ScreenFrame,
        {
          part: "join-compare-words",
          title: config.copy.strings.joinCompareTitle,
          description: config.copy.matchPrompt,
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps
        },
        {
          ...slots,
          default: () =>
            SasConfirmation(
              { words: props.words, prompt: config.copy.matchPrompt },
              slots,
              confirmed.value,
              (value) => {
                confirmed.value = value;
              },
              config.copy.strings,
              config.terminology
            ),
          actions: () =>
            slots.actions?.({ confirmed: confirmed.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "reject-button",
                  onClick: () => {
                    clear();
                    emit("reject");
                  }
                },
                () => config.copy.strings.sasMismatch
              ),
              h(
                GhostIdButton,
                {
                  part: "confirm-button",
                  disabled: !confirmed.value || props.busy,
                  onClick: () => {
                    if (confirmed.value) emit("confirm");
                  }
                },
                () => config.copy.strings.sasMatch
              )
            ]
        }
      );
  }
});

export const JoinReceiving = createWaitingScreen(
  "GhostIdJoinReceiving",
  "join-receiving",
  "joinReceivingTitle",
  "joinReceivingDescription"
);

export const JoinUnlock = defineComponent({
  name: "GhostIdJoinUnlock",
  props: {
    ...statusProps,
    modelValue: { type: String, required: true },
    identityLabel: { type: String, default: undefined }
  },
  emits: ["update:modelValue", "unlock", "cancel", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const revealed = ref(false);
    const clear = () => {
      revealed.value = false;
      emit("update:modelValue", "");
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    return () =>
      h(
        ScreenFrame,
        {
          part: "join-unlock",
          title: formatGhostIdCopy(config.copy.strings.joinUnlockTitle, config.terminology, {
            label:
              props.identityLabel ??
              formatGhostIdCopy(config.copy.strings.importedIdentityLabel, config.terminology)
          }),
          description: config.copy.originalPassword,
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps
        },
        {
          ...slots,
          default: () =>
            h(
              "form",
              {
                onSubmit: (event: Event) => {
                  event.preventDefault();
                  if (props.modelValue) emit("unlock", props.modelValue);
                }
              },
              [
                h("label", { "data-ghostid-part": "field-label" }, [
                  config.copy.strings.originalPasswordLabel,
                  h("input", {
                    type: revealed.value ? "text" : "password",
                    value: props.modelValue,
                    autocomplete: "off",
                    "data-ghostid-part": "password-input",
                    onInput: (event: Event) =>
                      emit("update:modelValue", (event.target as HTMLInputElement).value)
                  })
                ]),
                h(
                  GhostIdButton,
                  {
                    part: "reveal-toggle",
                    onClick: () => {
                      revealed.value = !revealed.value;
                    },
                    "aria-pressed": revealed.value
                  },
                  () =>
                    revealed.value
                      ? config.copy.strings.hidePassword
                      : config.copy.strings.showPassword
                )
              ]
            ),
          actions: () =>
            slots.actions?.() ?? [
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  onClick: () => {
                    clear();
                    emit("cancel");
                  }
                },
                () => config.copy.actions.cancel
              ),
              h(
                GhostIdButton,
                {
                  part: "unlock-button",
                  disabled: !props.modelValue || props.busy,
                  onClick: () => emit("unlock", props.modelValue)
                },
                () => config.copy.actions.unlock
              )
            ]
        }
      );
  }
});

export const JoinResult = createResultScreen("GhostIdJoinResult", "join-result", "joinResultTitle");
