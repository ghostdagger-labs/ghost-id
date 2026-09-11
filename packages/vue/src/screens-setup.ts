import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  ref,
  type Component,
  type PropType
} from "vue";
import { validateMnemonic } from "@ghostid/core";
import { wordlist as englishWordlist } from "@scure/bip39/wordlists/english.js";
import { formatGhostIdCopy } from "./config.js";
import { useGhostId } from "./context.js";
import { GhostIdButton, PasswordField, ScreenFrame as TypedScreenFrame } from "./primitives.js";
import {
  defaultPasswordAssessor,
  usePasswordAssessment,
  type PasswordAssessor
} from "./password.js";
import {
  SeedEntry,
  SeedPlacement,
  SeedRevealControl,
  SeedVerificationStatus,
  SeedWords
} from "./seed.js";
import type {
  IdentitySummaryLike,
  SeedRevealVariant,
  UnlockVariant,
  VerificationVariant
} from "./types.js";

const ScreenFrame = TypedScreenFrame as Component;

const progressProps = {
  step: Number,
  totalSteps: Number,
  busy: Boolean,
  error: {
    type: [String, Object] as PropType<string | { message?: string } | undefined>,
    default: undefined
  }
};

export const Welcome = defineComponent({
  name: "GhostIdWelcome",
  props: progressProps,
  emits: ["continue"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    return () =>
      h(
        ScreenFrame,
        {
          part: "welcome",
          title: config.copy.welcomeTitle,
          description: config.copy.welcomeDescription,
          step: props.step,
          totalSteps: props.totalSteps,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => slots.default?.(),
          actions: () =>
            slots.actions?.() ??
            h(
              GhostIdButton,
              { part: "continue-button", onClick: () => emit("continue") },
              () => config.copy.actions.continue
            )
        }
      );
  }
});

export const ChooseAction = defineComponent({
  name: "GhostIdChooseAction",
  props: progressProps,
  emits: {
    choose: (action: "create" | "restore" | "link") =>
      ["create", "restore", "link"].includes(action)
  },
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    return () =>
      h(
        ScreenFrame,
        {
          part: "choose-action",
          title: formatGhostIdCopy(config.copy.strings.chooseActionTitle, config.terminology),
          description: config.copy.strings.chooseActionDescription,
          step: props.step,
          totalSteps: props.totalSteps,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            slots.default?.({
              choose: (action: string) => emit("choose", action as "create" | "restore" | "link")
            }) ??
            h(
              "div",
              {
                "data-ghostid-part": "action-list",
                role: "group",
                "aria-label": formatGhostIdCopy(
                  config.copy.strings.chooseActionAriaLabel,
                  config.terminology
                )
              },
              [
                h(
                  GhostIdButton,
                  { part: "create-action", onClick: () => emit("choose", "create") },
                  () => config.copy.actions.create
                ),
                h(
                  GhostIdButton,
                  { part: "restore-action", onClick: () => emit("choose", "restore") },
                  () => config.copy.actions.restore
                ),
                h(
                  GhostIdButton,
                  { part: "link-action", onClick: () => emit("choose", "link") },
                  () => config.copy.actions.link
                )
              ]
            )
        }
      );
  }
});

export const GenerateSeed = defineComponent({
  name: "GhostIdGenerateSeed",
  props: {
    ...progressProps,
    words: { type: Array as PropType<readonly string[]>, required: true },
    variant: { type: String as PropType<SeedRevealVariant>, default: undefined }
  },
  emits: ["continue", "back", "reveal", "hide", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const revealed = ref(false);
    const acknowledged = ref(false);
    const activeIndex = ref(0);
    const clear = () => {
      revealed.value = false;
      acknowledged.value = false;
      activeIndex.value = 0;
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    const back = () => {
      clear();
      emit("back");
    };
    const next = () => {
      if (revealed.value && acknowledged.value) emit("continue");
    };
    return () => {
      const variant = props.variant ?? config.seedReveal;
      return h(
        ScreenFrame,
        {
          part: "generate-seed",
          title: config.copy.strings.generateSeedTitle,
          description: config.copy.seedWarning,
          step: props.step,
          totalSteps: props.totalSteps,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            h(
              "div",
              { "data-ghostid-part": "seed-warning", role: "note" },
              slots.warning?.() ?? config.copy.seedWarning
            ),
            h(
              SeedWords,
              {
                words: props.words,
                revealed: revealed.value,
                variant,
                activeIndex: activeIndex.value
              },
              slots
            ),
            h(SeedRevealControl, {
              modelValue: revealed.value,
              "onUpdate:modelValue": (value: boolean) => {
                revealed.value = value;
                emit(value ? "reveal" : "hide");
              }
            }),
            variant === "one-at-a-time" && revealed.value
              ? h("div", { "data-ghostid-part": "seed-navigation" }, [
                  h(
                    GhostIdButton,
                    {
                      part: "previous-word-button",
                      disabled: activeIndex.value === 0,
                      onClick: () => {
                        activeIndex.value -= 1;
                      }
                    },
                    () => config.copy.strings.previousWord
                  ),
                  h(
                    GhostIdButton,
                    {
                      part: "next-word-button",
                      disabled: activeIndex.value >= props.words.length - 1,
                      onClick: () => {
                        activeIndex.value += 1;
                      }
                    },
                    () => config.copy.strings.nextWord
                  )
                ])
              : undefined,
            revealed.value
              ? h("label", { "data-ghostid-part": "backup-acknowledgement" }, [
                  h("input", {
                    type: "checkbox",
                    checked: acknowledged.value,
                    onChange: (event: Event) => {
                      acknowledged.value = (event.target as HTMLInputElement).checked;
                    }
                  }),
                  slots.acknowledgement?.() ?? config.copy.strings.backupAcknowledgement
                ])
              : undefined
          ],
          actions: () =>
            slots.actions?.({ canContinue: revealed.value && acknowledged.value }) ?? [
              h(
                GhostIdButton,
                { part: "back-button", onClick: back },
                () => config.copy.actions.back
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  disabled: !revealed.value || !acknowledged.value || props.busy,
                  onClick: next
                },
                () => config.copy.actions.continue
              )
            ]
        }
      );
    };
  }
});

export const BackupPrompt = defineComponent({
  name: "GhostIdBackupPrompt",
  props: progressProps,
  emits: ["continue", "back"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const stored = ref(false);
    return () =>
      h(
        ScreenFrame,
        {
          part: "backup-prompt",
          title: config.copy.strings.backupPromptTitle,
          description: config.copy.strings.backupPromptDescription,
          step: props.step,
          totalSteps: props.totalSteps,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            slots.default?.() ??
            h("label", { "data-ghostid-part": "offline-backup-confirmation" }, [
              h("input", {
                type: "checkbox",
                checked: stored.value,
                onChange: (event: Event) => {
                  stored.value = (event.target as HTMLInputElement).checked;
                }
              }),
              config.copy.strings.backupPromptAcknowledgement
            ]),
          actions: () =>
            slots.actions?.({ canContinue: stored.value }) ?? [
              h(
                GhostIdButton,
                { part: "back-button", onClick: () => emit("back") },
                () => config.copy.actions.back
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  disabled: !stored.value || props.busy,
                  onClick: () => emit("continue")
                },
                () => config.copy.actions.continue
              )
            ]
        }
      );
  }
});

export const VerifySeed = defineComponent({
  name: "GhostIdVerifySeed",
  props: {
    ...progressProps,
    modelValue: { type: Array as PropType<readonly string[]>, required: true },
    wordCount: { type: Number as PropType<12 | 24>, default: 12 },
    variant: { type: String as PropType<VerificationVariant>, default: undefined },
    validateWord: {
      type: Function as PropType<(word: string) => boolean>,
      default: (word: string) => englishWordlist.includes(word)
    },
    verify: {
      type: Function as PropType<(words: readonly string[]) => boolean | Promise<boolean>>,
      default: undefined
    },
    verificationAttempts: { type: Number, default: 0 },
    verificationResult: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    placementWords: {
      type: Array as PropType<readonly string[]>,
      default: () => []
    },
    autocompleteWords: {
      type: Array as PropType<readonly string[]>,
      default: () => englishWordlist
    }
  },
  emits: ["update:modelValue", "verified", "back", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const submitted = ref(false);
    const valid = ref<boolean>();
    const clear = () => {
      emit("update:modelValue", []);
      emit("clear-sensitive");
      submitted.value = false;
      valid.value = undefined;
    };
    onBeforeUnmount(clear);
    const submit = async () => {
      submitted.value = true;
      if (props.verify) {
        valid.value = await props.verify(props.modelValue);
        if (valid.value) emit("verified", [...props.modelValue]);
      } else {
        valid.value = undefined;
        emit("verified", [...props.modelValue]);
      }
    };
    return () => {
      const variant = props.variant ?? config.verification;
      // Positional match information deliberately stays unknown after a failed whole-phrase check.
      const effectiveSubmitted = submitted.value || props.verificationAttempts > 0;
      const effectiveValid = props.verificationResult ?? valid.value;
      const matches = Array.from({ length: props.wordCount }, () =>
        effectiveSubmitted && effectiveValid ? true : ("unknown" as const)
      );
      return h(
        ScreenFrame,
        {
          part: "verify-seed",
          title: config.copy.strings.verifySeedTitle,
          description:
            variant === "place"
              ? config.copy.strings.verifySeedPlaceDescription
              : config.copy.strings.verifySeedTypeDescription,
          step: props.step,
          totalSteps: props.totalSteps,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            variant === "place"
              ? h(
                  SeedPlacement,
                  {
                    words:
                      props.placementWords.length > 0
                        ? props.placementWords
                        : props.modelValue.filter(Boolean),
                    modelValue: props.modelValue,
                    wordCount: props.wordCount,
                    matches,
                    "onUpdate:modelValue": (words: readonly string[]) => {
                      submitted.value = false;
                      valid.value = undefined;
                      emit("update:modelValue", words);
                    }
                  },
                  slots
                )
              : h(
                  SeedEntry,
                  {
                    modelValue: props.modelValue,
                    wordCount: props.wordCount,
                    revealed: true,
                    validateWord: props.validateWord,
                    matches,
                    autocompleteWords: props.autocompleteWords ?? englishWordlist,
                    "onUpdate:modelValue": (words: readonly string[]) => {
                      submitted.value = false;
                      valid.value = undefined;
                      emit("update:modelValue", words);
                    }
                  },
                  slots
                ),
            h(
              SeedVerificationStatus,
              { variant, submitted: effectiveSubmitted, valid: effectiveValid },
              slots.status ? { default: slots.status } : undefined
            )
          ],
          actions: () =>
            slots.actions?.({ submitted: effectiveSubmitted, valid: effectiveValid }) ?? [
              h(
                GhostIdButton,
                {
                  part: "back-button",
                  onClick: () => {
                    clear();
                    emit("back");
                  }
                },
                () => config.copy.actions.back
              ),
              h(
                GhostIdButton,
                { part: "verify-button", disabled: props.busy, onClick: () => void submit() },
                () => config.copy.strings.checkPhrase
              )
            ]
        }
      );
    };
  }
});

export const RestoreSeed = defineComponent({
  name: "GhostIdRestoreSeed",
  props: {
    ...progressProps,
    modelValue: { type: Array as PropType<readonly string[]>, required: true },
    wordCount: { type: Number as PropType<12 | 24>, default: 12 },
    validateWord: {
      type: Function as PropType<(word: string) => boolean>,
      default: (word: string) => englishWordlist.includes(word)
    },
    validatePhrase: {
      type: Function as PropType<(words: readonly string[]) => boolean>,
      default: (words: readonly string[]) => validateMnemonic(words.join(" "))
    },
    autocompleteWords: {
      type: Array as PropType<readonly string[]>,
      default: () => englishWordlist
    }
  },
  emits: ["update:modelValue", "continue", "back", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const revealed = ref(false);
    const submitted = ref(false);
    const valid = computed(() => props.validatePhrase(props.modelValue));
    const clear = () => {
      revealed.value = false;
      submitted.value = false;
      emit("update:modelValue", []);
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    return () =>
      h(
        ScreenFrame,
        {
          part: "restore-seed",
          title: formatGhostIdCopy(config.copy.strings.restoreSeedTitle, config.terminology),
          description: config.copy.strings.restoreSeedDescription,
          step: props.step,
          totalSteps: props.totalSteps,
          error:
            submitted.value && !valid.value
              ? config.copy.strings.restoreSeedMalformed
              : props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            h("p", { role: "note", "data-ghostid-part": "seed-warning" }, config.copy.seedWarning),
            h(
              SeedEntry,
              {
                modelValue: props.modelValue,
                wordCount: props.wordCount,
                revealed: revealed.value,
                validateWord: props.validateWord,
                autocompleteWords: props.autocompleteWords ?? englishWordlist,
                "onUpdate:modelValue": (words: readonly string[]) => {
                  submitted.value = false;
                  emit("update:modelValue", words);
                }
              },
              slots
            ),
            h(SeedRevealControl, {
              modelValue: revealed.value,
              "onUpdate:modelValue": (value: boolean) => {
                revealed.value = value;
              }
            })
          ],
          actions: () =>
            slots.actions?.({ valid: valid.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "back-button",
                  onClick: () => {
                    clear();
                    emit("back");
                  }
                },
                () => config.copy.actions.back
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  disabled: props.busy,
                  onClick: () => {
                    submitted.value = true;
                    if (valid.value) emit("continue", [...props.modelValue]);
                  }
                },
                () => config.copy.actions.continue
              )
            ]
        }
      );
  }
});

export const NameIdentity = defineComponent({
  name: "GhostIdNameIdentity",
  props: { ...progressProps, modelValue: { type: String, required: true } },
  emits: ["update:modelValue", "continue", "back"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const valid = computed(() => props.modelValue.trim().length > 0);
    const submit = (event: Event) => {
      event.preventDefault();
      if (valid.value) emit("continue", props.modelValue.trim());
    };
    return () =>
      h(
        ScreenFrame,
        {
          part: "name-identity",
          title: formatGhostIdCopy(config.copy.strings.nameIdentityTitle, config.terminology),
          description: config.copy.strings.nameIdentityDescription,
          step: props.step,
          totalSteps: props.totalSteps,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            h("form", { "data-ghostid-part": "name-form", onSubmit: submit }, [
              h("label", { "data-ghostid-part": "field-label" }, [
                slots.label?.() ??
                  formatGhostIdCopy(config.copy.strings.identityNameLabel, config.terminology),
                h("input", {
                  value: props.modelValue,
                  required: true,
                  autocomplete: "off",
                  "data-ghostid-part": "identity-name-input",
                  onInput: (event: Event) =>
                    emit("update:modelValue", (event.target as HTMLInputElement).value)
                })
              ]),
              h(
                "button",
                { type: "submit", hidden: true, tabindex: -1 },
                config.copy.actions.continue
              )
            ]),
          actions: () =>
            slots.actions?.({ valid: valid.value }) ?? [
              h(
                GhostIdButton,
                { part: "back-button", onClick: () => emit("back") },
                () => config.copy.actions.back
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  disabled: !valid.value || props.busy,
                  onClick: () => {
                    if (valid.value) emit("continue", props.modelValue.trim());
                  }
                },
                () => config.copy.actions.continue
              )
            ]
        }
      );
  }
});

export type { PasswordAssessment } from "./password.js";

export const CreatePassword = defineComponent({
  name: "GhostIdCreatePassword",
  props: {
    ...progressProps,
    password: { type: String, required: true },
    confirmation: { type: String, required: true },
    assess: {
      type: Function as PropType<PasswordAssessor>,
      default: defaultPasswordAssessor
    }
  },
  emits: ["update:password", "update:confirmation", "continue", "back", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const reveal = ref(false);
    const { assessment, pending: assessmentPending } = usePasswordAssessment(
      () => props.password,
      () => props.assess
    );
    const matches = computed(
      () =>
        props.password.normalize("NFC") === props.confirmation.normalize("NFC") &&
        props.confirmation.length > 0
    );
    const canSubmit = computed(
      () => assessment.value.valid && matches.value && !assessmentPending.value && !props.busy
    );
    const clear = () => {
      reveal.value = false;
      emit("update:password", "");
      emit("update:confirmation", "");
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    return () =>
      h(
        ScreenFrame,
        {
          part: "create-password",
          title: formatGhostIdCopy(config.copy.strings.createPasswordTitle, config.terminology),
          description: config.copy.passwordLocal,
          step: props.step,
          totalSteps: props.totalSteps,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            h(PasswordField, {
              modelValue: props.password,
              revealed: reveal.value,
              autocomplete: "off",
              "onUpdate:modelValue": (value: string) => emit("update:password", value),
              "onUpdate:revealed": (value: boolean) => {
                reveal.value = value;
              }
            }),
            h(PasswordField, {
              modelValue: props.confirmation,
              label: config.copy.strings.confirmPasswordLabel,
              revealed: reveal.value,
              invalid: props.confirmation.length > 0 && !matches.value,
              autocomplete: "off",
              "onUpdate:modelValue": (value: string) => emit("update:confirmation", value),
              "onUpdate:revealed": (value: boolean) => {
                reveal.value = value;
              }
            }),
            h(
              "meter",
              {
                min: 0,
                max: 4,
                value: assessment.value.score ?? 0,
                "data-ghostid-part": "strength-meter",
                "aria-label": config.copy.strings.passwordStrengthLabel
              },
              String(assessment.value.score ?? 0)
            ),
            assessment.value.message
              ? h(
                  "p",
                  { "data-ghostid-part": "password-guidance", role: "status" },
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
          ],
          actions: () =>
            slots.actions?.({ assessment: assessment.value, matches: matches.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "back-button",
                  onClick: () => {
                    clear();
                    emit("back");
                  }
                },
                () => config.copy.actions.back
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  disabled: !canSubmit.value,
                  onClick: () => {
                    if (canSubmit.value) emit("continue", props.password);
                  }
                },
                () => config.copy.actions.continue
              )
            ]
        }
      );
  }
});

function relativeTime(
  value: string | undefined,
  strings: {
    readonly notUsedYet: string;
    readonly recentlyUsed: string;
    readonly usedJustNow: string;
    readonly usedMinuteAgo: string;
    readonly usedMinutesAgo: string;
    readonly usedHourAgo: string;
    readonly usedHoursAgo: string;
    readonly usedDayAgo: string;
    readonly usedDaysAgo: string;
  },
  format: (template: string, values?: Readonly<Record<string, string | number>>) => string
): string {
  if (!value) return strings.notUsedYet;
  const elapsed = Date.now() - Date.parse(value);
  if (!Number.isFinite(elapsed) || elapsed < 0) return strings.recentlyUsed;
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return strings.usedJustNow;
  if (minutes < 60)
    return minutes === 1
      ? strings.usedMinuteAgo
      : format(strings.usedMinutesAgo, { count: minutes });
  const days = Math.floor(minutes / 1_440);
  if (days < 1) {
    const hours = Math.floor(minutes / 60);
    return hours === 1 ? strings.usedHourAgo : format(strings.usedHoursAgo, { count: hours });
  }
  return days === 1 ? strings.usedDayAgo : format(strings.usedDaysAgo, { count: days });
}

export const SelectIdentity = defineComponent({
  name: "GhostIdSelectIdentity",
  props: {
    ...progressProps,
    identities: { type: Array as PropType<readonly IdentitySummaryLike[]>, required: true }
  },
  emits: ["select", "create", "restore", "link"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const format = (template: string, values?: Readonly<Record<string, string | number>>) =>
      formatGhostIdCopy(template, config.terminology, values);
    return () =>
      h(
        ScreenFrame,
        {
          part: "select-identity",
          title: format(config.copy.strings.selectIdentityTitle),
          description: props.identities.length
            ? config.copy.strings.selectIdentityDescription
            : format(config.copy.strings.selectIdentityEmpty),
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            h(
              "ul",
              { "data-ghostid-part": "identity-list" },
              props.identities.map((identity, index) =>
                h(
                  "li",
                  { key: identity.id, "data-ghostid-part": "identity-list-item" },
                  slots.identity?.({
                    identity,
                    index,
                    select: () => emit("select", identity.id)
                  }) ??
                    h(
                      "button",
                      {
                        type: "button",
                        "data-ghostid-part": "identity-card",
                        "data-last-used": index === 0 || undefined,
                        "data-locked": String(identity.locked ?? true),
                        onClick: () => emit("select", identity.id)
                      },
                      [
                        h("strong", { "data-ghostid-part": "identity-name" }, identity.label),
                        h(
                          "span",
                          { "data-ghostid-part": "identity-status" },
                          config.copy.strings.encryptedOnDevice
                        ),
                        h(
                          "span",
                          { "data-ghostid-part": "identity-last-used" },
                          relativeTime(identity.lastAccess, config.copy.strings, format)
                        ),
                        index === 0
                          ? h(
                              "span",
                              { "data-ghostid-part": "last-used-badge" },
                              config.copy.strings.lastUsedBadge
                            )
                          : undefined,
                        identity.publicProfile?.addresses[0]
                          ? h(
                              "code",
                              { "data-ghostid-part": "address-preview" },
                              identity.publicProfile.addresses[0].address
                            )
                          : undefined
                      ]
                    )
                )
              )
            ),
          actions: () =>
            slots.actions?.() ?? [
              h(
                GhostIdButton,
                { part: "create-action", onClick: () => emit("create") },
                () => config.copy.actions.create
              ),
              h(
                GhostIdButton,
                { part: "restore-action", onClick: () => emit("restore") },
                () => config.copy.actions.restore
              ),
              h(
                GhostIdButton,
                { part: "link-action", onClick: () => emit("link") },
                () => config.copy.actions.link
              )
            ]
        }
      );
  }
});

export const EnterPassword = defineComponent({
  name: "GhostIdEnterPassword",
  props: {
    ...progressProps,
    identity: { type: Object as PropType<IdentitySummaryLike>, required: true },
    modelValue: { type: String, required: true },
    variant: { type: String as PropType<UnlockVariant>, default: undefined }
  },
  emits: ["update:modelValue", "unlock", "all-identities", "forgot-password", "clear-sensitive"],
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
          part: "enter-password",
          title: formatGhostIdCopy(config.copy.strings.unlockIdentityTitle, config.terminology, {
            label: props.identity.label
          }),
          description: config.copy.passwordLocal,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            h(
              "form",
              {
                "data-ghostid-part": "unlock-form",
                "data-variant": props.variant ?? config.unlock,
                onSubmit: (event: Event) => {
                  event.preventDefault();
                  if (props.modelValue && !props.busy) emit("unlock", props.modelValue);
                }
              },
              [
                props.identity.publicProfile?.addresses[0]
                  ? h(
                      "code",
                      { "data-ghostid-part": "address-preview" },
                      props.identity.publicProfile.addresses[0].address
                    )
                  : undefined,
                h(PasswordField, {
                  modelValue: props.modelValue,
                  revealed: revealed.value,
                  "onUpdate:modelValue": (value: string) => emit("update:modelValue", value),
                  "onUpdate:revealed": (value: boolean) => {
                    revealed.value = value;
                  }
                }),
                h(
                  "button",
                  { type: "submit", hidden: true, tabindex: -1 },
                  config.copy.actions.unlock
                )
              ]
            ),
          actions: () =>
            slots.actions?.() ?? [
              h(
                GhostIdButton,
                {
                  part: "all-identities-button",
                  onClick: () => {
                    clear();
                    emit("all-identities");
                  }
                },
                () => config.copy.actions.allIdentities
              ),
              h(
                GhostIdButton,
                {
                  part: "forgot-password-button",
                  onClick: () => {
                    clear();
                    emit("forgot-password", props.identity.id);
                  }
                },
                () => config.copy.strings.forgotPassword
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

export const SetupComplete = defineComponent({
  name: "GhostIdSetupComplete",
  props: {
    ...progressProps,
    identity: { type: Object as PropType<IdentitySummaryLike>, default: undefined }
  },
  emits: ["complete"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    return () =>
      h(
        ScreenFrame,
        {
          part: "setup-complete",
          title: formatGhostIdCopy(config.copy.strings.setupCompleteTitle, config.terminology, {
            label:
              props.identity?.label ??
              formatGhostIdCopy(config.copy.strings.setupCompleteDefaultLabel, config.terminology)
          }),
          description: config.copy.strings.setupCompleteDescription,
          state: "success",
          error: props.error
        },
        {
          ...slots,
          actions: () =>
            slots.actions?.() ??
            h(
              GhostIdButton,
              { part: "complete-button", onClick: () => emit("complete") },
              () => config.copy.actions.continue
            )
        }
      );
  }
});
