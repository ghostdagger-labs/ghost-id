import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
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
  totalSteps: Number,
  stepLabel: { type: String, default: undefined }
};

function normalizedExpiry(value: number | string | undefined): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return undefined;
    const milliseconds = value < 10_000_000_000 ? value * 1_000 : value;
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  const numeric = Number(value);
  if (value.trim() && Number.isFinite(numeric)) return normalizedExpiry(numeric);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function expiryMilliseconds(value: number | string | undefined): number | undefined {
  const normalized = normalizedExpiry(value);
  if (!normalized) return undefined;
  const milliseconds = Date.parse(normalized);
  return Number.isFinite(milliseconds) ? milliseconds : undefined;
}

function useSessionRemainingSeconds(
  explicit: () => number | undefined,
  expiresAt: () => number | string | undefined
) {
  const now = ref(Date.now());
  let interval: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (interval !== undefined) clearInterval(interval);
    interval = undefined;
  };
  watch(
    [explicit, expiresAt],
    () => {
      stop();
      now.value = Date.now();
      if (Number.isFinite(explicit()) || expiryMilliseconds(expiresAt()) === undefined) return;
      interval = setInterval(() => {
        now.value = Date.now();
        const expiry = expiryMilliseconds(expiresAt());
        if (expiry !== undefined && expiry <= now.value) stop();
      }, 1_000);
    },
    { immediate: true }
  );
  onBeforeUnmount(stop);
  return computed(() => {
    const supplied = explicit();
    if (Number.isFinite(supplied)) return Math.max(0, Math.ceil(supplied ?? 0));
    const expiry = expiryMilliseconds(expiresAt());
    return expiry === undefined ? undefined : Math.max(0, Math.ceil((expiry - now.value) / 1_000));
  });
}

function renderSessionCountdown(
  remainingSeconds: number | undefined,
  expiry: string | undefined,
  label: string
): VNodeChild {
  if (remainingSeconds === undefined) return undefined;
  const countdown = h(
    "span",
    {
      "data-ghostid-part": "session-countdown",
      "data-remaining-seconds": String(remainingSeconds)
    },
    label
  );
  return expiry
    ? h("time", { datetime: expiry, "data-ghostid-part": "session-expiry" }, countdown)
    : h("p", { "data-ghostid-part": "session-countdown-container" }, countdown);
}

function createWaitingScreen(
  name: string,
  part: string,
  titleKey: keyof GhostIdStringCopy,
  descriptionKey: keyof GhostIdStringCopy,
  progressLabelKey?: keyof GhostIdStringCopy
): Component {
  return defineComponent({
    name,
    props: {
      ...statusProps,
      title: { type: String, default: undefined },
      status: { type: String, default: undefined },
      progress: { type: Number, default: undefined },
      progressLabel: { type: String, default: undefined },
      cancelDisabled: Boolean,
      remainingSeconds: { type: Number, default: undefined },
      expiresAt: {
        type: [Number, String] as PropType<number | string | undefined>,
        default: undefined
      }
    },
    emits: ["cancel"],
    setup(props, { emit, slots }) {
      const { config } = useGhostId();
      const remainingSeconds = useSessionRemainingSeconds(
        () => props.remainingSeconds,
        () => props.expiresAt
      );
      return () => {
        const title =
          props.title ?? formatGhostIdCopy(config.copy.strings[titleKey] ?? "", config.terminology);
        const description = formatGhostIdCopy(
          config.copy.strings[descriptionKey] ?? "",
          config.terminology
        );
        const progress =
          Number.isFinite(props.progress) && (props.progress ?? -1) >= 0
            ? Math.min(100, props.progress ?? 0)
            : undefined;
        const expiry = normalizedExpiry(props.expiresAt);
        return h(
          ScreenFrame,
          {
            part,
            title,
            description,
            busy: true,
            error: props.error,
            step: props.step,
            totalSteps: props.totalSteps,
            stepLabel: props.stepLabel
          },
          {
            ...slots,
            default: () => [
              progress === undefined
                ? h(
                    "div",
                    {
                      "data-ghostid-part": "waiting-indicator",
                      "data-state": "active",
                      "aria-hidden": "true"
                    },
                    Array.from({ length: 3 }, (_, index) =>
                      h("span", {
                        key: index,
                        "data-ghostid-part": "waiting-pulse",
                        "data-index": String(index + 1)
                      })
                    )
                  )
                : h("div", { "data-ghostid-part": "transfer-progress-group" }, [
                    h("div", { "data-ghostid-part": "transfer-progress-header" }, [
                      h(
                        "span",
                        { "data-ghostid-part": "transfer-progress-label" },
                        slots.progressLabel?.({ progress }) ??
                          props.progressLabel ??
                          (progressLabelKey
                            ? formatGhostIdCopy(
                                config.copy.strings[progressLabelKey] ?? "",
                                config.terminology
                              )
                            : title)
                      ),
                      h(
                        "output",
                        { "data-ghostid-part": "transfer-progress-value" },
                        `${Math.round(progress)}%`
                      )
                    ]),
                    h("progress", {
                      max: 100,
                      value: progress,
                      "data-ghostid-part": "transfer-progress",
                      "data-value": String(progress),
                      "aria-label":
                        props.progressLabel ??
                        (progressLabelKey
                          ? formatGhostIdCopy(
                              config.copy.strings[progressLabelKey] ?? "",
                              config.terminology
                            )
                          : title)
                    }),
                    h(
                      "span",
                      {
                        "data-ghostid-part": "transfer-progress-track",
                        "aria-hidden": "true"
                      },
                      h("span", {
                        "data-ghostid-part": "transfer-progress-fill",
                        style: { "--ghostid-transfer-progress": String(progress / 100) }
                      })
                    )
                  ]),
              slots.default?.() ??
                h(
                  "p",
                  {
                    role: "status",
                    "aria-live": "polite",
                    "data-ghostid-part": "waiting-status"
                  },
                  props.status ?? description
                ),
              renderSessionCountdown(
                remainingSeconds.value,
                expiry,
                formatGhostIdCopy(config.copy.strings.sessionRemaining, config.terminology, {
                  seconds: remainingSeconds.value ?? 0
                })
              )
            ],
            actions: () =>
              slots.actions?.() ??
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  intent: "secondary",
                  disabled: props.cancelDisabled,
                  onClick: () => emit("cancel")
                },
                () => config.copy.actions.cancel
              )
          }
        );
      };
    }
  });
}

function createResultScreen(name: string, part: string, kind: "share" | "join"): Component {
  return defineComponent({
    name,
    props: {
      success: Boolean,
      state: { type: String, default: undefined },
      title: String,
      message: { type: String, default: "" },
      deviceName: { type: String, default: undefined },
      identityLabel: { type: String, default: undefined },
      error: {
        type: [String, Object] as PropType<string | { message?: string } | undefined>,
        default: undefined
      }
    },
    emits: ["complete", "retry", "restore"],
    setup(props, { emit, slots }) {
      const { config } = useGhostId();
      return () => {
        const terminalState = ["success", "denied", "cancelled", "timeout", "error"].includes(
          props.state ?? ""
        )
          ? (props.state as "success" | "denied" | "cancelled" | "timeout" | "error")
          : props.success
            ? "success"
            : "error";
        const success = terminalState === "success";
        const values = {
          device: props.deviceName ?? config.copy.strings.linkedDeviceFallback,
          label:
            props.identityLabel ??
            (kind === "join"
              ? formatGhostIdCopy(config.copy.strings.importedIdentityLabel, config.terminology)
              : config.terminology.identity)
        };
        const titleKey: keyof GhostIdStringCopy =
          terminalState === "success"
            ? kind === "share"
              ? "shareResultTitle"
              : "joinResultTitle"
            : terminalState === "denied"
              ? kind === "share"
                ? "shareDeniedTitle"
                : "joinDeniedTitle"
              : terminalState === "cancelled"
                ? "linkingCancelledTitle"
                : terminalState === "timeout"
                  ? "linkingTimeoutTitle"
                  : "linkingErrorTitle";
        const descriptionKey: keyof GhostIdStringCopy =
          terminalState === "success"
            ? kind === "share"
              ? "shareResultDescription"
              : "joinResultDescription"
            : terminalState === "denied"
              ? kind === "share"
                ? "shareDeniedDescription"
                : "joinDeniedDescription"
              : terminalState === "cancelled"
                ? "linkingCancelledDescription"
                : terminalState === "timeout"
                  ? "linkingTimeoutDescription"
                  : "linkingErrorDescription";
        const detail =
          success && kind === "share"
            ? config.copy.strings.shareResultWarning
            : terminalState === "denied" && kind === "join"
              ? config.copy.strings.joinDeniedGuidance
              : undefined;
        return h(
          ScreenFrame,
          {
            part,
            title:
              props.title ??
              formatGhostIdCopy(config.copy.strings[titleKey] ?? "", config.terminology, values),
            description:
              props.message ||
              formatGhostIdCopy(
                config.copy.strings[descriptionKey] ?? "",
                config.terminology,
                values
              ),
            state: success ? "success" : terminalState === "cancelled" ? "idle" : "error",
            error: props.error
          },
          {
            ...slots,
            default: () => [
              h(
                "div",
                {
                  "data-ghostid-part": "result-indicator",
                  "data-state": success ? "success" : "error",
                  "data-terminal-state": terminalState,
                  "aria-hidden": "true"
                },
                h(
                  "span",
                  { "data-ghostid-part": "result-symbol" },
                  h(
                    "span",
                    { "data-ghostid-part": "result-icon" },
                    slots.resultIcon?.({ success, state: terminalState })
                  )
                )
              ),
              detail
                ? h(
                    "p",
                    {
                      role: "note",
                      "data-ghostid-part": "result-detail",
                      "data-detail": success ? "risk" : "recovery"
                    },
                    formatGhostIdCopy(detail, config.terminology, values)
                  )
                : undefined,
              slots.default?.({ success, state: terminalState })
            ],
            actions: () =>
              slots.actions?.({ success, state: terminalState }) ??
              (success || terminalState === "cancelled"
                ? h(
                    GhostIdButton,
                    {
                      part: "complete-button",
                      intent: "primary",
                      onClick: () => emit("complete")
                    },
                    () => config.copy.strings.done
                  )
                : [
                    h(
                      GhostIdButton,
                      {
                        part: "retry-button",
                        intent: "primary",
                        onClick: () => emit("retry")
                      },
                      () => config.copy.strings.linkStartOver
                    ),
                    kind === "join" && terminalState === "denied"
                      ? h(
                          GhostIdButton,
                          {
                            part: "restore-button",
                            intent: "secondary",
                            onClick: () => emit("restore")
                          },
                          () => config.copy.strings.typeSeedInstead
                        )
                      : undefined
                  ])
          }
        );
      };
    }
  });
}

export const ShareStart = defineComponent({
  name: "GhostIdShareStart",
  props: {
    ...statusProps,
    identityLabel: { type: String, default: undefined }
  },
  emits: ["begin", "cancel"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    return () => {
      const identityLabel =
        props.identityLabel ??
        formatGhostIdCopy(config.copy.strings.shareStartDefaultIdentityLabel, config.terminology);
      const notices = [
        {
          kind: "control",
          title: config.copy.strings.shareStartWarning,
          description: config.copy.strings.shareControlDescription
        },
        {
          kind: "encryption",
          title: config.copy.strings.shareEncryptionTitle,
          description: config.copy.strings.shareEncryptionDescription
        },
        {
          kind: "verification",
          title: config.copy.strings.shareVerificationTitle,
          description: config.copy.strings.shareVerificationDescription
        }
      ] as const;
      return h(
        ScreenFrame,
        {
          part: "share-start",
          title: formatGhostIdCopy(config.copy.strings.shareStartTitle, config.terminology),
          description: formatGhostIdCopy(
            config.copy.strings.shareStartDescription,
            config.terminology,
            { label: identityLabel }
          ),
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel
        },
        {
          ...slots,
          default: () =>
            slots.default?.() ??
            h(
              "div",
              { role: "note", "data-ghostid-part": "clone-warning" },
              h(
                "ul",
                { "data-ghostid-part": "share-notices" },
                notices.map((notice, index) =>
                  h(
                    "li",
                    {
                      key: notice.kind,
                      "data-ghostid-part": "share-notice",
                      "data-notice": notice.kind
                    },
                    [
                      h(
                        "div",
                        { "data-ghostid-part": "share-notice-copy" },
                        slots.notice?.({ ...notice, index }) ?? [
                          h(
                            "strong",
                            { "data-ghostid-part": "share-notice-title" },
                            formatGhostIdCopy(notice.title, config.terminology)
                          ),
                          " ",
                          h(
                            "span",
                            { "data-ghostid-part": "share-notice-description" },
                            formatGhostIdCopy(notice.description, config.terminology)
                          )
                        ]
                      )
                    ]
                  )
                )
              )
            ),
          actions: () =>
            slots.actions?.() ?? [
              h(
                GhostIdButton,
                { part: "cancel-button", intent: "secondary", onClick: () => emit("cancel") },
                () => config.copy.strings.shareStartCancel
              ),
              h(
                GhostIdButton,
                {
                  part: "begin-share-button",
                  intent: "primary",
                  disabled: props.busy,
                  onClick: () => emit("begin")
                },
                () => config.copy.strings.beginSharing
              )
            ]
        }
      );
    };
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
    expiresAt: {
      type: [Number, String] as PropType<number | string | undefined>,
      default: undefined
    },
    remainingSeconds: { type: Number, default: undefined }
  },
  emits: ["cancel", "copy"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const remainingSeconds = useSessionRemainingSeconds(
      () => props.remainingSeconds,
      () => props.expiresAt
    );
    return () => {
      const expiry = normalizedExpiry(props.expiresAt);
      return h(
        ScreenFrame,
        {
          part: "share-code",
          title: config.copy.strings.shareCodeTitle,
          description: config.copy.strings.waitingForDevice,
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel
        },
        {
          ...slots,
          default: () => [
            h(
              "div",
              {
                "data-ghostid-part": "qr-container",
                "data-state": slots.qr || config.qr?.component ? "ready" : "fallback"
              },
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
                    ))
            ),
            h("label", { "data-ghostid-part": "share-value-field" }, [
              config.copy.strings.deviceLinkLabel,
              h("input", {
                readonly: true,
                value: props.value,
                "data-ghostid-part": "share-value",
                onFocus: (event: FocusEvent) => (event.target as HTMLInputElement).select()
              })
            ]),
            renderSessionCountdown(
              remainingSeconds.value,
              expiry,
              formatGhostIdCopy(config.copy.strings.sessionRemaining, config.terminology, {
                seconds: remainingSeconds.value ?? 0
              })
            )
          ],
          actions: () =>
            slots.actions?.() ?? [
              h(
                GhostIdButton,
                {
                  part: "copy-button",
                  intent: "secondary",
                  onClick: () => emit("copy", props.value)
                },
                () => config.copy.strings.copyLink
              ),
              h(
                GhostIdButton,
                { part: "cancel-button", intent: "secondary", onClick: () => emit("cancel") },
                () => config.copy.actions.cancel
              )
            ]
        }
      );
    };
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
  props: {
    words: readonly string[];
    peer?: PeerDetails;
    prompt: string;
    receives?: string;
    approvalHeading?: string;
    securityNote?: string;
    transferGateNote?: string;
    confirmationDisabled?: boolean;
    showConfirmation?: boolean;
  },
  slots: Slots,
  confirmed: boolean,
  setConfirmed: (value: boolean) => void,
  copy: GhostIdStringCopy,
  terminology: GhostIdTerminology
): VNodeChild[] {
  return [
    props.prompt ? h("p", { "data-ghostid-part": "sas-prompt" }, props.prompt) : undefined,
    h(
      "ol",
      {
        "data-ghostid-part": "sas-words",
        "data-word-count": String(props.words.length),
        "aria-label": copy.securityWordsLabel
      },
      props.words.map((word, index) =>
        h(
          "li",
          { key: index, "data-ghostid-part": "sas-word", "data-index": String(index + 1) },
          slots.word?.({ word, index }) ?? word
        )
      )
    ),
    props.securityNote
      ? h(
          "p",
          { role: "note", "data-ghostid-part": "sas-security-note" },
          slots.securityNote?.() ?? props.securityNote
        )
      : undefined,
    props.peer && props.approvalHeading
      ? h(
          "h2",
          { "data-ghostid-part": "approval-heading" },
          slots.approvalHeading?.() ?? props.approvalHeading
        )
      : undefined,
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
            : undefined,
          props.receives
            ? [
                h("dt", copy.peerReceivesLabel),
                h("dd", { "data-ghostid-part": "peer-receives" }, props.receives)
              ]
            : undefined
        ])
      : undefined,
    props.showConfirmation === false
      ? undefined
      : h("label", { "data-ghostid-part": "sas-confirmation" }, [
          h("input", {
            type: "checkbox",
            checked: confirmed,
            disabled: props.confirmationDisabled,
            onChange: (event: Event) => setConfirmed((event.target as HTMLInputElement).checked)
          }),
          slots.confirmation?.() ?? formatGhostIdCopy(copy.sasConfirmation, terminology)
        ]),
    props.transferGateNote
      ? h(
          "p",
          { role: "note", "data-ghostid-part": "transfer-gate-note" },
          slots.transferGateNote?.() ?? props.transferGateNote
        )
      : undefined
  ];
}

export const ReviewDevice = defineComponent({
  name: "GhostIdReviewDevice",
  props: {
    ...statusProps,
    words: { type: Array as PropType<readonly string[]>, required: true },
    peer: { type: Object as PropType<PeerDetails>, required: true },
    receives: { type: String, default: undefined }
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
          description: config.copy.strings.matchPrompt,
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel
        },
        {
          ...slots,
          default: () =>
            SasConfirmation(
              {
                words: props.words,
                peer: props.peer,
                prompt: config.copy.strings.matchPrompt,
                approvalHeading: config.copy.strings.reviewApprovalHeading,
                securityNote: config.copy.strings.mismatchPrompt,
                ...(props.receives ? { receives: props.receives } : {})
              },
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
                  intent: "danger",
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
                  intent: "primary",
                  disabled: !confirmed.value || props.busy,
                  onClick: () => {
                    if (confirmed.value) emit("approve");
                  }
                },
                () => config.copy.strings.approveAndSend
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
  "transferringDescription",
  "transferringProgressLabel"
);

export const ShareResult = createResultScreen("GhostIdShareResult", "share-result", "share");

export const JoinEnterKey = defineComponent({
  name: "GhostIdJoinEnterKey",
  props: { ...statusProps, modelValue: { type: String, required: true } },
  emits: ["update:modelValue", "continue", "cancel", "scan-error", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const scanning = ref(false);
    const scanError = ref("");
    const controller = shallowRef<AbortController>();
    const scannerVideo = shallowRef<HTMLVideoElement>();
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
        const value = await config.scanner.scan(
          activeController.signal,
          scannerVideo.value ? { video: scannerVideo.value } : undefined
        );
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
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel
        },
        {
          ...slots,
          default: () => [
            config.scanner
              ? (slots.scannerPreview?.({ scanning: scanning.value, video: scannerVideo.value }) ??
                h(
                  "div",
                  {
                    "data-ghostid-part": "scanner-preview",
                    "data-state": scanning.value ? "scanning" : "idle"
                  },
                  [
                    h("video", {
                      ref: scannerVideo,
                      autoplay: true,
                      muted: true,
                      playsinline: true,
                      "aria-hidden": "true",
                      "data-ghostid-part": "scanner-video"
                    }),
                    h(
                      "button",
                      {
                        type: "button",
                        "data-ghostid-part": "scan-button",
                        "aria-label": scanning.value
                          ? config.copy.strings.scanning
                          : config.copy.strings.scanCode,
                        disabled: scanning.value,
                        onClick: scan
                      },
                      h("span", { "data-ghostid-part": "scanner-overlay" }, [
                        h(
                          "span",
                          { "data-ghostid-part": "scanner-guide", "aria-hidden": "true" },
                          slots.scanIcon?.({ scanning: scanning.value })
                        ),
                        h(
                          "span",
                          { "data-ghostid-part": "scanner-preview-label" },
                          scanning.value
                            ? config.copy.strings.cameraPreviewScanning
                            : config.copy.strings.cameraPreviewIdle
                        )
                      ])
                    )
                  ]
                ))
              : undefined,
            config.scanner
              ? h(
                  "div",
                  { "data-ghostid-part": "manual-entry-divider", "aria-hidden": "true" },
                  h("span", config.copy.strings.joinManualEntryDivider)
                )
              : undefined,
            h("label", { "data-ghostid-part": "join-value-field" }, [
              config.copy.strings.deviceLinkLabel,
              h("input", {
                type: "text",
                value: props.modelValue,
                autocomplete: "off",
                autocapitalize: "none",
                spellcheck: false,
                "data-ghostid-part": "join-value-input",
                onInput: (event: Event) => {
                  scanError.value = "";
                  emit("update:modelValue", (event.target as HTMLInputElement).value.trim());
                }
              })
            ])
          ],
          actions: () =>
            slots.actions?.({ scanning: scanning.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  intent: "secondary",
                  onClick: () => {
                    clear();
                    emit("cancel");
                  }
                },
                () => config.copy.actions.back
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  intent: "primary",
                  disabled: !props.modelValue || props.busy,
                  onClick: () => emit("continue", props.modelValue)
                },
                () => config.copy.strings.joinConnect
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
    words: { type: Array as PropType<readonly string[]>, required: true },
    awaitingApproval: Boolean
  },
  emits: ["confirm", "reject", "cancel", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const clear = () => {
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    return () =>
      h(
        ScreenFrame,
        {
          part: "join-compare-words",
          "data-awaiting-approval": String(props.awaitingApproval),
          title: config.copy.strings.joinCompareTitle,
          description: config.copy.strings.matchPrompt,
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel
        },
        {
          ...slots,
          default: () =>
            SasConfirmation(
              {
                words: props.words,
                prompt: config.copy.strings.joinSasInstruction,
                securityNote: config.copy.strings.joinMismatchWarning,
                transferGateNote: config.copy.strings.joinTransferGate,
                showConfirmation: false
              },
              slots,
              true,
              () => undefined,
              config.copy.strings,
              config.terminology
            ),
          actions: () =>
            slots.actions?.({ confirmed: true, awaitingApproval: props.awaitingApproval }) ?? [
              h(
                GhostIdButton,
                {
                  part: "reject-button",
                  intent: "danger",
                  onClick: () => {
                    clear();
                    emit(props.awaitingApproval ? "cancel" : "reject");
                  }
                },
                () =>
                  props.awaitingApproval
                    ? config.copy.actions.cancel
                    : config.copy.strings.sasMismatch
              ),
              h(
                GhostIdButton,
                {
                  part: "confirm-button",
                  intent: "primary",
                  disabled: props.busy || props.awaitingApproval,
                  "data-state": props.awaitingApproval ? "waiting" : "ready",
                  onClick: () => {
                    emit("confirm");
                  }
                },
                () =>
                  props.awaitingApproval
                    ? config.copy.strings.sasWaitingApproval
                    : config.copy.strings.sasMatch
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
  "joinReceivingDescription",
  "joinReceivingProgressLabel"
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
    return () => {
      const identityLabel =
        props.identityLabel ??
        formatGhostIdCopy(config.copy.strings.importedIdentityLabel, config.terminology);
      return h(
        ScreenFrame,
        {
          part: "join-unlock",
          title: formatGhostIdCopy(config.copy.strings.joinUnlockTitle, config.terminology, {
            label: identityLabel
          }),
          description: formatGhostIdCopy(config.copy.strings.originalPassword, config.terminology, {
            label: identityLabel
          }),
          error: props.error,
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel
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
                    intent: "quiet",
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
                  intent: "secondary",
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
                  intent: "primary",
                  disabled: !props.modelValue || props.busy,
                  onClick: () => emit("unlock", props.modelValue)
                },
                () => config.copy.strings.joinUnlockAction
              )
            ]
        }
      );
    };
  }
});

export const JoinResult = createResultScreen("GhostIdJoinResult", "join-result", "join");
