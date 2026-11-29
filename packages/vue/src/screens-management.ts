import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  watch,
  type Component,
  type PropType
} from "vue";
import { formatGhostIdCopy } from "./config.js";
import { useGhostId } from "./context.js";
import { GhostIdButton, PasswordField, ScreenFrame as TypedScreenFrame } from "./primitives.js";
import {
  defaultPasswordAssessor,
  passwordStrengthPresentation,
  usePasswordAssessment,
  type PasswordAssessor
} from "./password.js";
import { SeedWords } from "./seed.js";
import type { AutoLockPolicyLike, IdentitySummaryLike } from "./types.js";

const ScreenFrame = TypedScreenFrame as Component;

function formatDisplayDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec"
  ] as const;
  return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function formatDisplayAddress(value: string): string {
  return value.length > 31 ? `${value.slice(0, 22)}…${value.slice(-8)}` : value;
}

const operationProps = {
  busy: Boolean,
  error: {
    type: [String, Object] as PropType<string | { message?: string } | undefined>,
    default: undefined
  }
};

function sameAutoLockPolicy(
  left: AutoLockPolicyLike | null | undefined,
  right: AutoLockPolicyLike | null | undefined
): boolean {
  if (left == null || right == null) return left === right;
  if (left.mode !== right.mode) return false;
  if (left.mode === "never" || right.mode === "never") return true;
  return (
    left.durationMs === right.durationMs &&
    Boolean(left.resetOnActivity) === Boolean(right.resetOnActivity)
  );
}

export const IdentityHome = defineComponent({
  name: "GhostIdIdentityHome",
  props: {
    ...operationProps,
    identity: { type: Object as PropType<IdentitySummaryLike>, required: true },
    /** Optional app-owned presentation text when it has a more precise lock status. */
    status: { type: String, default: undefined },
    /** Optional human-readable timeout label when the app owns custom policies. */
    autoLockLabel: { type: String, default: undefined },
    /** Per-screen override for the opt-in destructive management row. */
    showDelete: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    /** The prototype header action; disable only when the host supplies locking elsewhere. */
    showLock: { type: Boolean, default: true },
    /** Effective inherited policy, kept separate from the record's optional override. */
    effectivePolicy: {
      type: Object as PropType<AutoLockPolicyLike | undefined>,
      default: undefined
    }
  },
  emits: ["lock", "rename", "change-password", "reveal-seed", "auto-lock", "delete", "back"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const showDelete = computed(() => props.showDelete ?? config.showDelete);
    const initials = computed(() =>
      props.identity.label
        .trim()
        .split(/\s+/u)
        .map((word) => Array.from(word)[0] ?? "")
        .join("")
        .slice(0, 2)
        .toUpperCase()
    );
    const duration = computed(() => {
      if (props.autoLockLabel) return props.autoLockLabel;
      const policy = props.identity.autoLock ?? props.effectivePolicy;
      if (!policy) return config.copy.strings.autoLockAppDefaultDuration;
      if (policy.mode === "never") return undefined;
      const minutes = Math.max(1, Math.round(policy.durationMs / 60_000));
      return formatGhostIdCopy(
        minutes === 1
          ? config.copy.strings.autoLockMinuteDuration
          : config.copy.strings.autoLockMinutesDuration,
        config.terminology,
        { count: minutes }
      );
    });
    const status = computed(() => {
      if (props.status) return props.status;
      if (props.identity.locked === true) return config.copy.strings.identityLockedStatus;
      if (props.identity.locked === false) {
        if ((props.identity.autoLock ?? props.effectivePolicy)?.mode === "never")
          return config.copy.strings.identityUnlockedUntilQuitStatus;
        return formatGhostIdCopy(config.copy.strings.identityUnlockedStatus, config.terminology, {
          duration: duration.value ?? config.copy.strings.autoLockAppDefaultDuration
        });
      }
      return config.copy.strings.encryptedOnDevice;
    });
    const autoLockDescription = computed(() =>
      (props.identity.autoLock ?? props.effectivePolicy)?.mode === "never"
        ? config.copy.strings.autoLockNeverDescription
        : formatGhostIdCopy(config.copy.strings.autoLockActionDescription, config.terminology, {
            duration: duration.value ?? config.copy.strings.autoLockAppDefaultDuration
          })
    );
    const action = (
      name: "rename" | "change-password" | "reveal-seed" | "auto-lock" | "delete",
      label: string,
      description: string,
      intent: "secondary" | "danger" = "secondary"
    ) => {
      const iconSlot =
        name === "rename"
          ? slots.renameIcon
          : name === "change-password"
            ? slots.changePasswordIcon
            : name === "reveal-seed"
              ? slots.revealSeedIcon
              : name === "auto-lock"
                ? slots.autoLockIcon
                : slots.deleteIcon;
      return h(
        GhostIdButton,
        {
          part: `${name}-action`,
          intent,
          disabled: props.busy,
          onClick: () => emit(name)
        },
        () => [
          h("span", { "data-ghostid-part": "management-action-leading" }, [
            h("span", { "data-ghostid-part": "management-action-heading" }, [
              h(
                "span",
                {
                  "data-ghostid-part": `${name}-icon`,
                  "data-action": name,
                  "aria-hidden": "true"
                },
                iconSlot?.({ identity: props.identity, action: name })
              ),
              h("span", { "data-ghostid-part": "management-action-label" }, label)
            ]),
            h("span", { "data-ghostid-part": "management-action-description" }, description)
          ]),
          h(
            "span",
            { "data-ghostid-part": "action-chevron", "data-action": name, "aria-hidden": "true" },
            slots.actionChevron?.({ identity: props.identity, action: name })
          )
        ]
      );
    };
    return () =>
      h(
        ScreenFrame,
        {
          part: "identity-home",
          title: props.identity.label,
          description: formatGhostIdCopy(
            config.copy.strings.identityHomeDescription,
            config.terminology
          ),
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          title: () =>
            slots.title?.({ identity: props.identity, status: status.value }) ?? [
              h(
                "span",
                { "data-ghostid-part": "identity-avatar", "aria-hidden": "true" },
                slots.identityAvatar?.({ identity: props.identity, initials: initials.value }) ??
                  initials.value
              ),
              h("span", { "data-ghostid-part": "identity-heading-copy" }, [
                h("span", { "data-ghostid-part": "identity-name" }, props.identity.label),
                h(
                  "span",
                  {
                    "data-ghostid-part": "identity-status",
                    "data-state":
                      props.identity.locked === true
                        ? "locked"
                        : props.identity.locked === false
                          ? "unlocked"
                          : "stored"
                  },
                  [
                    h(
                      "span",
                      { "data-ghostid-part": "identity-status-label" },
                      `${config.copy.strings.statusLabel}: `
                    ),
                    h("span", { "data-ghostid-part": "identity-status-value" }, status.value)
                  ]
                ),
                h(
                  "span",
                  { "data-ghostid-part": "identity-storage-status", hidden: true },
                  config.copy.strings.encryptedOnDevice
                )
              ])
            ],
          headerActions: () =>
            slots.headerActions?.({ identity: props.identity }) ??
            (props.showLock
              ? h(
                  GhostIdButton,
                  {
                    part: "lock-button",
                    intent: "secondary",
                    disabled: props.busy,
                    onClick: () => emit("lock")
                  },
                  () => [
                    h(
                      "span",
                      { "data-ghostid-part": "lock-icon", "aria-hidden": "true" },
                      slots.lockIcon?.({ identity: props.identity })
                    ),
                    h(
                      "span",
                      { "data-ghostid-part": "lock-label" },
                      config.copy.strings.lockNowAction
                    )
                  ]
                )
              : undefined),
          default: () =>
            slots.default?.({ identity: props.identity }) ?? [
              h("section", { "data-ghostid-part": "identity-public-data" }, [
                h("h3", { "data-ghostid-part": "public-data-heading" }, [
                  h(
                    "span",
                    { "data-ghostid-part": "overview-icon", "aria-hidden": "true" },
                    slots.overviewIcon?.({ identity: props.identity })
                  ),
                  h(
                    "span",
                    { "data-ghostid-part": "public-data-title" },
                    config.copy.strings.identityPublicDataTitle
                  )
                ]),
                props.identity.publicProfile?.addresses.length
                  ? h(
                      "ul",
                      { "data-ghostid-part": "address-list" },
                      props.identity.publicProfile.addresses.map((entry) => {
                        const chainId = entry.chainId.split(":", 1)[0] ?? entry.chainId;
                        const chain = `${chainId.charAt(0).toUpperCase()}${chainId.slice(1)}`;
                        return h(
                          "li",
                          {
                            key: `${entry.chainId}:${entry.address}`,
                            "data-ghostid-part": "address-item"
                          },
                          [
                            h(
                              "span",
                              { "data-ghostid-part": "chain-name" },
                              formatGhostIdCopy(
                                config.copy.strings.identityAddressLabel,
                                config.terminology,
                                { chain }
                              )
                            ),
                            h(
                              "code",
                              {
                                "data-ghostid-part": "address",
                                title: entry.address,
                                "aria-label": entry.address
                              },
                              formatDisplayAddress(entry.address)
                            )
                          ]
                        );
                      })
                    )
                  : undefined,
                h("dl", { "data-ghostid-part": "identity-overview" }, [
                  props.identity.fingerprint
                    ? [
                        h("dt", config.copy.strings.fingerprintLabel),
                        h(
                          "dd",
                          { "data-ghostid-part": "identity-fingerprint" },
                          props.identity.fingerprint
                        )
                      ]
                    : undefined,
                  props.identity.createdAt
                    ? [
                        h("dt", config.copy.strings.createdLabel),
                        h(
                          "dd",
                          { "data-ghostid-part": "identity-created" },
                          h(
                            "time",
                            { datetime: props.identity.createdAt },
                            formatDisplayDate(props.identity.createdAt)
                          )
                        )
                      ]
                    : undefined,
                  props.identity.lastAccess
                    ? [
                        h("dt", config.copy.strings.lastUsedLabel),
                        h(
                          "dd",
                          { "data-ghostid-part": "identity-last-used" },
                          h(
                            "time",
                            { datetime: props.identity.lastAccess },
                            formatDisplayDate(props.identity.lastAccess)
                          )
                        )
                      ]
                    : undefined
                ])
              ]),
              h(
                "nav",
                {
                  "aria-label": formatGhostIdCopy(
                    config.copy.strings.managementAriaLabel,
                    config.terminology
                  ),
                  "data-ghostid-part": "management-actions"
                },
                [
                  slots.managementActionsBefore?.({
                    identity: props.identity,
                    busy: props.busy
                  }),
                  action(
                    "rename",
                    config.copy.strings.renameAction,
                    config.copy.strings.renameActionDescription
                  ),
                  action(
                    "change-password",
                    config.copy.strings.changePasswordAction,
                    config.copy.strings.changePasswordActionDescription
                  ),
                  action(
                    "auto-lock",
                    config.copy.strings.autoLockAction,
                    autoLockDescription.value
                  ),
                  action(
                    "reveal-seed",
                    config.copy.strings.revealSeedAction,
                    config.copy.strings.revealSeedActionDescription
                  ),
                  showDelete.value
                    ? action(
                        "delete",
                        formatGhostIdCopy(
                          config.copy.strings.deleteIdentityAction,
                          config.terminology
                        ),
                        config.copy.strings.deleteIdentityActionDescription,
                        "danger"
                      )
                    : undefined
                ]
              )
            ],
          actions: () =>
            slots.actions?.() ??
            h(
              GhostIdButton,
              {
                part: "back-button",
                intent: "secondary",
                disabled: props.busy,
                onClick: () => emit("back")
              },
              () => config.copy.actions.back
            )
        }
      );
  }
});

export const RenameIdentity = defineComponent({
  name: "GhostIdRenameIdentity",
  props: { ...operationProps, modelValue: { type: String, required: true } },
  emits: ["update:modelValue", "save", "cancel"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const draft = ref(props.modelValue);
    watch(
      () => props.modelValue,
      (value) => {
        draft.value = value;
      }
    );
    const valid = computed(() => draft.value.trim().length > 0);
    return () =>
      h(
        ScreenFrame,
        {
          part: "rename-identity",
          title: formatGhostIdCopy(config.copy.strings.renameIdentityTitle, config.terminology),
          description: config.copy.strings.renameIdentityDescription,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            h("label", { "data-ghostid-part": "field-label" }, [
              formatGhostIdCopy(config.copy.strings.identityNameLabel, config.terminology),
              h("input", {
                value: draft.value,
                required: true,
                autocomplete: "off",
                "data-ghostid-part": "identity-name-input",
                onInput: (event: Event) => {
                  draft.value = (event.target as HTMLInputElement).value;
                  emit("update:modelValue", draft.value);
                }
              })
            ]),
          actions: () =>
            slots.actions?.({ valid: valid.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  intent: "secondary",
                  disabled: props.busy,
                  onClick: () => emit("cancel")
                },
                () => config.copy.actions.cancel
              ),
              h(
                GhostIdButton,
                {
                  part: "save-button",
                  intent: "primary",
                  disabled: !valid.value || props.busy,
                  onClick: () => {
                    if (valid.value) emit("save", draft.value.trim());
                  }
                },
                () => config.copy.strings.saveIdentityName
              )
            ]
        }
      );
  }
});

export const ChangePassword = defineComponent({
  name: "GhostIdChangePassword",
  props: {
    ...operationProps,
    currentPassword: { type: String, required: true },
    nextPassword: { type: String, required: true },
    confirmation: { type: String, required: true },
    assess: {
      type: Function as PropType<PasswordAssessor>,
      default: defaultPasswordAssessor
    }
  },
  emits: [
    "update:currentPassword",
    "update:nextPassword",
    "update:confirmation",
    "save",
    "cancel",
    "clear-sensitive"
  ],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const currentRevealed = ref(false);
    const nextRevealed = ref(false);
    const confirmationRevealed = ref(false);
    const { assessment, pending: assessmentPending } = usePasswordAssessment(
      () => props.nextPassword,
      () => props.assess
    );
    const matches = computed(
      () =>
        props.nextPassword.normalize("NFC") === props.confirmation.normalize("NFC") &&
        props.confirmation.length > 0
    );
    const ready = computed(
      () =>
        props.currentPassword.length > 0 &&
        assessment.value.valid &&
        matches.value &&
        !assessmentPending.value &&
        !props.busy
    );
    const clear = () => {
      currentRevealed.value = false;
      nextRevealed.value = false;
      confirmationRevealed.value = false;
      emit("update:currentPassword", "");
      emit("update:nextPassword", "");
      emit("update:confirmation", "");
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    return () =>
      h(
        ScreenFrame,
        {
          part: "change-password",
          title: config.copy.strings.changePasswordTitle,
          description: formatGhostIdCopy(
            config.copy.strings.changePasswordDescription,
            config.terminology
          ),
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            h("div", { "data-ghostid-part": "current-password-group" }, [
              h(
                PasswordField,
                {
                  modelValue: props.currentPassword,
                  label: config.copy.strings.currentPasswordLabel,
                  placeholder: config.copy.strings.currentPasswordLabel,
                  revealed: currentRevealed.value,
                  "onUpdate:modelValue": (value: string) => emit("update:currentPassword", value),
                  "onUpdate:revealed": (value: boolean) => {
                    currentRevealed.value = value;
                  }
                },
                {
                  ...(slots.currentPasswordLabel ? { label: slots.currentPasswordLabel } : {}),
                  ...(slots.currentPasswordToggle ? { toggle: slots.currentPasswordToggle } : {})
                }
              )
            ]),
            h("div", { "data-ghostid-part": "password-divider", "aria-hidden": "true" }),
            h("div", { "data-ghostid-part": "new-password-group" }, [
              h(
                PasswordField,
                {
                  modelValue: props.nextPassword,
                  label: config.copy.strings.newPasswordLabel,
                  placeholder: config.copy.strings.newPasswordLabel,
                  revealed: nextRevealed.value,
                  autocomplete: "off",
                  "onUpdate:modelValue": (value: string) => emit("update:nextPassword", value),
                  "onUpdate:revealed": (value: boolean) => {
                    nextRevealed.value = value;
                  }
                },
                {
                  ...(slots.newPasswordLabel ? { label: slots.newPasswordLabel } : {}),
                  ...(slots.newPasswordToggle ? { toggle: slots.newPasswordToggle } : {})
                }
              ),
              h(
                PasswordField,
                {
                  modelValue: props.confirmation,
                  label: config.copy.strings.confirmNewPasswordLabel,
                  placeholder: config.copy.strings.confirmNewPasswordLabel,
                  revealed: confirmationRevealed.value,
                  invalid: props.confirmation.length > 0 && !matches.value,
                  autocomplete: "off",
                  "onUpdate:modelValue": (value: string) => emit("update:confirmation", value),
                  "onUpdate:revealed": (value: boolean) => {
                    confirmationRevealed.value = value;
                  }
                },
                {
                  ...(slots.confirmationLabel ? { label: slots.confirmationLabel } : {}),
                  ...(slots.confirmationToggle ? { toggle: slots.confirmationToggle } : {})
                }
              ),
              (() => {
                const strength = passwordStrengthPresentation(props.nextPassword, assessment.value);
                const labels = {
                  empty: config.copy.strings.passwordStrengthEmpty,
                  "too-short": config.copy.strings.passwordStrengthTooShort,
                  weak: config.copy.strings.passwordStrengthWeak,
                  fair: config.copy.strings.passwordStrengthFair,
                  good: config.copy.strings.passwordStrengthGood,
                  strong: config.copy.strings.passwordStrengthStrong
                };
                return h(
                  "div",
                  {
                    "data-ghostid-part": "strength-summary",
                    "data-score": String(strength.score),
                    "data-state": strength.state,
                    "data-valid": String(assessment.value.valid)
                  },
                  [
                    h(
                      "meter",
                      {
                        min: 0,
                        max: 4,
                        value: strength.meterValue,
                        "data-ghostid-part": "strength-meter",
                        "aria-label": config.copy.strings.newPasswordStrengthLabel
                      },
                      String(strength.meterValue)
                    ),
                    h(
                      "span",
                      {
                        "data-ghostid-part": "strength-label",
                        "data-score": String(strength.score),
                        "data-state": strength.state
                      },
                      slots.strengthLabel?.({
                        score: strength.score,
                        assessment: assessment.value
                      }) ?? labels[strength.state]
                    )
                  ]
                );
              })(),
              assessment.value.message
                ? h(
                    "p",
                    { role: "status", "data-ghostid-part": "password-guidance" },
                    assessment.value.message
                  )
                : undefined,
              !matches.value && props.confirmation
                ? h(
                    "p",
                    { role: "alert", "data-ghostid-part": "password-match-error" },
                    config.copy.strings.passwordsMismatch
                  )
                : undefined
            ])
          ],
          actions: () =>
            slots.actions?.({ ready: ready.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  intent: "secondary",
                  disabled: props.busy,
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
                  part: "save-button",
                  intent: "primary",
                  disabled: !ready.value,
                  onClick: () => {
                    if (ready.value)
                      emit("save", { current: props.currentPassword, next: props.nextPassword });
                  }
                },
                () => config.copy.strings.changePasswordSubmit
              )
            ]
        }
      );
  }
});

export const RevealSeed = defineComponent({
  name: "GhostIdRevealSeed",
  props: {
    ...operationProps,
    password: { type: String, required: true },
    words: { type: Array as PropType<readonly string[]>, default: () => [] },
    identityLabel: { type: String, default: undefined },
    /** A controller-owned countdown value. Supplying it disables the local countdown. */
    remainingSeconds: { type: Number, default: undefined },
    /** Local safety timeout used when remainingSeconds is not controlled by the app. */
    revealDurationSeconds: { type: Number, default: 60 }
  },
  emits: ["update:password", "request", "hide", "done", "back", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const passwordRevealed = ref(false);
    const requiredError = ref(false);
    const seedRevealed = ref(false);
    const countdown = ref(
      Math.max(0, Math.trunc(props.remainingSeconds ?? props.revealDurationSeconds))
    );
    let timer: ReturnType<typeof setInterval> | undefined;
    let mounted = false;
    let closing = false;
    const stopTimer = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const clear = () => {
      stopTimer();
      passwordRevealed.value = false;
      requiredError.value = false;
      seedRevealed.value = false;
      emit("update:password", "");
      emit("hide");
      emit("clear-sensitive");
    };
    const closeShown = () => {
      if (closing) return;
      closing = true;
      clear();
      emit("done");
    };
    const startTimer = () => {
      stopTimer();
      countdown.value = Math.max(
        0,
        Math.trunc(props.remainingSeconds ?? props.revealDurationSeconds)
      );
      if (
        !mounted ||
        !props.words.length ||
        props.remainingSeconds !== undefined ||
        countdown.value <= 0
      )
        return;
      timer = setInterval(() => {
        countdown.value = Math.max(0, countdown.value - 1);
        if (countdown.value === 0) closeShown();
      }, 1_000);
    };
    watch(
      () => props.words.length,
      (length) => {
        seedRevealed.value = length > 0;
        closing = false;
        if (length > 0) startTimer();
        else stopTimer();
      },
      { immediate: true }
    );
    watch(
      () => props.remainingSeconds,
      (seconds) => {
        if (seconds === undefined) {
          if (mounted && props.words.length) startTimer();
          return;
        }
        stopTimer();
        countdown.value = Math.max(0, Math.trunc(seconds));
        if (mounted && props.words.length && countdown.value === 0) closeShown();
      }
    );
    onMounted(() => {
      mounted = true;
      if (props.words.length) {
        startTimer();
        if (countdown.value === 0) closeShown();
      }
    });
    onBeforeUnmount(clear);
    return () => {
      const hasSeed = props.words.length > 0;
      const shownLabel =
        props.identityLabel ??
        formatGhostIdCopy(config.copy.strings.revealShownDefaultLabel, config.terminology);
      const duration = formatGhostIdCopy(
        countdown.value === 1
          ? config.copy.strings.revealSecondDuration
          : config.copy.strings.revealSecondsDuration,
        config.terminology,
        { count: countdown.value }
      );
      return h(
        ScreenFrame,
        {
          part: "reveal-seed",
          title: hasSeed
            ? formatGhostIdCopy(config.copy.strings.revealShownTitle, config.terminology, {
                label: shownLabel
              })
            : config.copy.strings.revealSeedTitle,
          description: hasSeed
            ? ""
            : formatGhostIdCopy(config.copy.strings.revealSeedDescription, config.terminology),
          error:
            props.error ?? (requiredError.value ? config.copy.strings.passwordRequired : undefined),
          busy: props.busy
        },
        {
          ...slots,
          before: () => [
            slots.before?.({ hasSeed, remainingSeconds: countdown.value }),
            hasSeed
              ? h("div", { "data-ghostid-part": "reveal-toolbar" }, [
                  h(
                    "p",
                    {
                      "data-ghostid-part": "reveal-countdown",
                      "data-remaining-seconds": String(countdown.value),
                      role: "status",
                      "aria-live": "polite"
                    },
                    formatGhostIdCopy(config.copy.strings.revealVisibleFor, config.terminology, {
                      seconds: duration
                    })
                  ),
                  h(
                    GhostIdButton,
                    {
                      part: "done-button",
                      intent: "secondary",
                      disabled: props.busy,
                      onClick: closeShown
                    },
                    () => [
                      h(
                        "span",
                        { "data-ghostid-part": "hide-icon", "aria-hidden": "true" },
                        slots.hideIcon?.()
                      ),
                      h(
                        "span",
                        { "data-ghostid-part": "reveal-toggle" },
                        config.copy.strings.revealHideNow
                      )
                    ]
                  )
                ])
              : h(
                  "p",
                  { "data-ghostid-part": "reveal-eyebrow" },
                  slots.eyebrow?.() ?? config.copy.strings.revealSeedEyebrow
                )
          ],
          default: () =>
            hasSeed
              ? [
                  h(
                    "div",
                    {
                      "data-ghostid-part": "revealed-seed-surface",
                      "data-word-count": String(props.words.length)
                    },
                    h(SeedWords, { words: props.words, revealed: seedRevealed.value })
                  ),
                  config.copy.strings.revealShownNote
                    ? h(
                        "p",
                        { role: "note", "data-ghostid-part": "reveal-note" },
                        config.copy.strings.revealShownNote
                      )
                    : undefined
                ]
              : [
                  h(
                    "aside",
                    { role: "note", "data-ghostid-part": "reveal-warning" },
                    slots.warning?.() ?? config.copy.strings.revealSeedWarning
                  ),
                  h(
                    PasswordField,
                    {
                      modelValue: props.password,
                      label: config.copy.strings.passwordLabel,
                      placeholder: config.copy.strings.passwordLabel,
                      revealed: passwordRevealed.value,
                      "onUpdate:modelValue": (value: string) => {
                        requiredError.value = false;
                        emit("update:password", value);
                      },
                      "onUpdate:revealed": (value: boolean) => {
                        passwordRevealed.value = value;
                      }
                    },
                    {
                      ...(slots.passwordLabel ? { label: slots.passwordLabel } : {}),
                      ...(slots.passwordToggle ? { toggle: slots.passwordToggle } : {})
                    }
                  ),
                  h(
                    "p",
                    { "data-ghostid-part": "fresh-password-requirement" },
                    formatGhostIdCopy(
                      config.copy.strings.freshPasswordRequirement,
                      config.terminology
                    )
                  )
                ],
          actions: () =>
            hasSeed
              ? slots.actions?.({ hasSeed, revealed: seedRevealed.value })
              : (slots.actions?.({ hasSeed, revealed: seedRevealed.value }) ?? [
                  h(
                    GhostIdButton,
                    {
                      part: "back-button",
                      intent: "secondary",
                      disabled: props.busy,
                      onClick: () => {
                        clear();
                        emit("back");
                      }
                    },
                    () => config.copy.actions.cancel
                  ),
                  h(
                    GhostIdButton,
                    {
                      part: "reveal-button",
                      intent: "primary",
                      disabled: props.busy,
                      onClick: () => {
                        if (!props.password) {
                          requiredError.value = true;
                          return;
                        }
                        emit("request", props.password);
                      }
                    },
                    () => [
                      h(
                        "span",
                        { "data-ghostid-part": "reveal-icon", "aria-hidden": "true" },
                        slots.revealIcon?.()
                      ),
                      h(
                        "span",
                        { "data-ghostid-part": "reveal-label" },
                        config.copy.strings.showSeedPhrase
                      )
                    ]
                  )
                ])
        }
      );
    };
  }
});

export const AutoLockSettings = defineComponent({
  name: "GhostIdAutoLockSettings",
  props: {
    ...operationProps,
    modelValue: { type: Object as PropType<AutoLockPolicyLike | null>, default: null },
    /** Effective inherited policy used only to show selection when no null option exists. */
    effectivePolicy: {
      type: Object as PropType<AutoLockPolicyLike | undefined>,
      default: undefined
    }
  },
  emits: ["update:modelValue", "save", "cancel"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const groupName = useId();
    const selectedIndex = computed(() => {
      const overrideIndex = config.autoLockOptions.findIndex((option) =>
        sameAutoLockPolicy(option.policy, props.modelValue)
      );
      if (overrideIndex >= 0) return overrideIndex;
      if (props.modelValue === null && props.effectivePolicy) {
        const effectiveIndex = config.autoLockOptions.findIndex((option) =>
          sameAutoLockPolicy(option.policy, props.effectivePolicy)
        );
        if (effectiveIndex >= 0) return effectiveIndex;
      }
      return 0;
    });
    const update = (index: number) =>
      emit("update:modelValue", config.autoLockOptions[index]?.policy ?? null);
    return () =>
      h(
        ScreenFrame,
        {
          part: "auto-lock-settings",
          title: config.copy.strings.autoLockTitle,
          description: formatGhostIdCopy(
            config.copy.strings.autoLockDescription,
            config.terminology
          ),
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            // Retain the original native-select hook as a compatibility bridge. It is
            // hidden from users; the radios below are the accessible interactive surface.
            h(
              "select",
              {
                value: String(selectedIndex.value),
                hidden: true,
                disabled: props.busy,
                "aria-hidden": "true",
                tabindex: -1,
                "data-ghostid-part": "auto-lock-select",
                onChange: (event: Event) =>
                  update(Number((event.target as HTMLSelectElement).value))
              },
              config.autoLockOptions.map((option, index) =>
                h("option", { value: String(index), key: index }, option.label)
              )
            ),
            h("fieldset", { "data-ghostid-part": "auto-lock-choice-group" }, [
              h(
                "legend",
                { "data-ghostid-part": "auto-lock-legend" },
                config.copy.strings.lockAfterLabel
              ),
              h(
                "div",
                { "data-ghostid-part": "auto-lock-options" },
                config.autoLockOptions.map((option, index) => {
                  const selected = selectedIndex.value === index;
                  return h(
                    "label",
                    {
                      key: index,
                      "data-ghostid-part": "auto-lock-option",
                      "data-index": String(index),
                      "data-state": selected ? "selected" : "idle",
                      "data-selected": String(selected)
                    },
                    [
                      h("input", {
                        type: "radio",
                        name: groupName,
                        value: String(index),
                        checked: selected,
                        disabled: props.busy,
                        "data-ghostid-part": "auto-lock-radio",
                        onChange: (event: Event) => {
                          if ((event.target as HTMLInputElement).checked) update(index);
                        }
                      }),
                      h("span", {
                        "data-ghostid-part": "auto-lock-option-indicator",
                        "aria-hidden": "true"
                      }),
                      h(
                        "span",
                        { "data-ghostid-part": "auto-lock-option-copy" },
                        slots.option?.({ option, index, selected }) ?? [
                          h(
                            "span",
                            { "data-ghostid-part": "auto-lock-option-label" },
                            option.label
                          ),
                          option.description
                            ? h(
                                "span",
                                { "data-ghostid-part": "auto-lock-option-description" },
                                option.description
                              )
                            : undefined
                        ]
                      )
                    ]
                  );
                })
              )
            ])
          ],
          actions: () =>
            slots.actions?.() ?? [
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  intent: "secondary",
                  disabled: props.busy,
                  onClick: () => emit("cancel")
                },
                () => config.copy.actions.cancel
              ),
              h(
                GhostIdButton,
                {
                  part: "save-button",
                  intent: "primary",
                  disabled: props.busy,
                  onClick: () => emit("save", props.modelValue)
                },
                () => config.copy.actions.save
              )
            ]
        }
      );
  }
});
