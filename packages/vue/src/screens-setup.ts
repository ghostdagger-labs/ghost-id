import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  ref,
  useId,
  watch,
  type Component,
  type PropType
} from "vue";
import { validateMnemonic } from "@ghostdagger/ghostid-core";
import { wordlist as englishWordlist } from "@scure/bip39/wordlists/english.js";
import { formatGhostIdCopy } from "./config.js";
import { useGhostId } from "./context.js";
import { GhostIdButton, PasswordField, ScreenFrame as TypedScreenFrame } from "./primitives.js";
import {
  defaultPasswordAssessor,
  passwordStrengthPresentation,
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
  stepLabel: { type: String, default: undefined },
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
          title: config.copy.strings.welcomeTitle,
          description: config.copy.strings.welcomeDescription,
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          before: () =>
            slots.before?.() ??
            h(
              "span",
              { "data-ghostid-part": "welcome-mark", "aria-hidden": "true" },
              slots.mark?.() ?? "G"
            ),
          default: () =>
            slots.default?.() ??
            h(
              "aside",
              { "data-ghostid-part": "welcome-warning", role: "note" },
              slots.warning?.() ?? [
                h(
                  "strong",
                  { "data-ghostid-part": "welcome-warning-title" },
                  slots.warningTitle?.() ?? config.copy.strings.welcomeWarningTitle
                ),
                " ",
                h(
                  "span",
                  { "data-ghostid-part": "welcome-warning-description" },
                  slots.warningDescription?.() ??
                    formatGhostIdCopy(
                      config.copy.strings.welcomeWarningDescription,
                      config.terminology
                    )
                )
              ]
            ),
          actions: () =>
            slots.actions?.() ??
            h(
              GhostIdButton,
              { part: "continue-button", intent: "primary", onClick: () => emit("continue") },
              () => slots.continue?.() ?? config.copy.strings.welcomeContinue
            )
        }
      );
  }
});

export const ChooseAction = defineComponent({
  name: "GhostIdChooseAction",
  props: {
    ...progressProps,
    linkingAvailable: { type: Boolean, default: true },
    showBack: Boolean
  },
  emits: {
    back: () => true,
    choose: (action: "create" | "restore" | "link") =>
      ["create", "restore", "link"].includes(action)
  },
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const choose = (action: "create" | "restore" | "link") => emit("choose", action);
    const actionCard = (
      action: "create" | "restore" | "link",
      title: string,
      description: string
    ) => {
      const scope = { action, choose: () => choose(action) };
      const iconSlot = slots[`${action}Icon`];
      const titleSlot = slots[`${action}Title`];
      const descriptionSlot = slots[`${action}Description`];
      return h(
        GhostIdButton,
        {
          part: `${action}-action`,
          intent: "secondary",
          "data-action": action,
          onClick: scope.choose
        },
        () => [
          h(
            "span",
            {
              "data-ghostid-part": "action-icon",
              "data-action": action,
              "aria-hidden": "true"
            },
            iconSlot?.(scope)
          ),
          h("span", { "data-ghostid-part": "action-copy" }, [
            h(
              "span",
              { "data-ghostid-part": "action-title" },
              titleSlot?.(scope) ?? formatGhostIdCopy(title, config.terminology)
            ),
            h(
              "span",
              { "data-ghostid-part": "action-description" },
              descriptionSlot?.(scope) ?? formatGhostIdCopy(description, config.terminology)
            )
          ])
        ]
      );
    };
    return () =>
      h(
        ScreenFrame,
        {
          part: "choose-action",
          title: formatGhostIdCopy(
            props.linkingAvailable
              ? config.copy.strings.chooseActionTitle
              : config.copy.strings.chooseActionTitleWithoutLink,
            config.terminology
          ),
          description: formatGhostIdCopy(
            config.copy.strings.chooseActionDescription,
            config.terminology
          ),
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          before: () =>
            slots.before?.() ??
            h(
              "p",
              { "data-ghostid-part": "screen-eyebrow" },
              slots.eyebrow?.() ??
                formatGhostIdCopy(config.copy.strings.chooseActionEyebrow, config.terminology)
            ),
          actions: props.showBack
            ? () =>
                h(
                  GhostIdButton,
                  { part: "back-button", intent: "quiet", onClick: () => emit("back") },
                  () => config.copy.actions.back
                )
            : slots.actions,
          default: () =>
            slots.default?.({
              choose: (action: string) => choose(action as "create" | "restore" | "link")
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
                actionCard(
                  "create",
                  config.copy.strings.chooseCreateTitle,
                  config.copy.strings.chooseCreateDescription
                ),
                actionCard(
                  "restore",
                  config.copy.strings.chooseRestoreTitle,
                  config.copy.strings.chooseRestoreDescription
                ),
                props.linkingAvailable
                  ? actionCard(
                      "link",
                      config.copy.strings.chooseLinkTitle,
                      config.copy.strings.chooseLinkDescription
                    )
                  : null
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
    wordCount: { type: Number as PropType<12 | 24 | undefined>, default: undefined },
    variant: { type: String as PropType<SeedRevealVariant>, default: undefined },
    initiallyRevealed: Boolean
  },
  emits: ["continue", "back", "reveal", "hide", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const revealed = ref(props.initiallyRevealed);
    const activeIndex = ref(0);
    const clear = () => {
      revealed.value = false;
      activeIndex.value = 0;
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    const back = () => {
      clear();
      emit("back");
    };
    const next = () => {
      if (revealed.value) emit("continue");
    };
    return () => {
      const variant = props.variant ?? config.seedReveal;
      const wordCount = props.wordCount ?? props.words.length;
      const setRevealed = (value: boolean) => {
        revealed.value = value;
        emit(value ? "reveal" : "hide");
      };
      const revealControl = () =>
        h(
          SeedRevealControl,
          {
            modelValue: revealed.value,
            "onUpdate:modelValue": setRevealed
          },
          {
            ...(slots.revealIcon ? { icon: slots.revealIcon } : {}),
            default: (scope: { revealed: boolean }) =>
              slots.revealLabel?.(scope) ?? [
                h(
                  "span",
                  { "data-ghostid-part": "reveal-icon", "aria-hidden": "true" },
                  slots.revealIcon?.(scope)
                ),
                h(
                  "span",
                  { "data-ghostid-part": "reveal-label" },
                  scope.revealed
                    ? config.copy.strings.hideWords
                    : variant === "grid"
                      ? config.copy.strings.generateSeedReveal
                      : config.copy.strings.revealWords
                )
              ]
          }
        );
      return h(
        ScreenFrame,
        {
          part: "generate-seed",
          "data-variant": variant,
          "data-word-count": String(wordCount),
          title: formatGhostIdCopy(config.copy.strings.generateSeedTitle, config.terminology, {
            count: wordCount
          }),
          description: formatGhostIdCopy(
            config.copy.strings.generateSeedDescription,
            config.terminology
          ),
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            h(
              "section",
              {
                "data-ghostid-part": "seed-surface",
                "data-variant": variant,
                "data-revealed": String(revealed.value),
                "data-word-count": String(wordCount)
              },
              [
                h(
                  SeedWords,
                  {
                    words: props.words,
                    wordCount,
                    revealed: revealed.value,
                    variant,
                    activeIndex: activeIndex.value
                  },
                  slots
                ),
                !revealed.value
                  ? h("div", { "data-ghostid-part": "seed-cover", role: "note" }, [
                      h(
                        "p",
                        { "data-ghostid-part": "seed-cover-message" },
                        slots.warning?.() ??
                          formatGhostIdCopy(
                            config.copy.strings.seedCoverMessage,
                            config.terminology
                          )
                      ),
                      revealControl()
                    ])
                  : revealControl(),
                variant === "one-at-a-time" && revealed.value
                  ? [
                      h("div", { "data-ghostid-part": "seed-navigation" }, [
                        h(
                          GhostIdButton,
                          {
                            part: "previous-word-button",
                            intent: "secondary",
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
                            intent: "primary",
                            disabled: activeIndex.value >= props.words.length - 1,
                            onClick: () => {
                              activeIndex.value += 1;
                            }
                          },
                          () => config.copy.strings.nextWord
                        )
                      ]),
                      h(
                        "p",
                        { "data-ghostid-part": "one-at-a-time-note" },
                        config.copy.strings.oneAtATimeNote
                      )
                    ]
                  : undefined
              ]
            )
          ],
          actions: () =>
            slots.actions?.({ canContinue: revealed.value }) ?? [
              h(
                GhostIdButton,
                { part: "back-button", intent: "secondary", onClick: back },
                () => config.copy.actions.back
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  intent: "primary",
                  disabled: !revealed.value || props.busy,
                  onClick: next
                },
                () =>
                  revealed.value
                    ? config.copy.strings.generateSeedContinue
                    : config.copy.strings.generateSeedRevealRequired
              )
            ]
        }
      );
    };
  }
});

export const BackupPrompt = defineComponent({
  name: "GhostIdBackupPrompt",
  props: {
    ...progressProps,
    wordCount: { type: Number as PropType<12 | 24>, default: 12 }
  },
  emits: ["continue", "back"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const stored = ref(false);
    const notice = (
      tone: "danger" | "warning" | "positive",
      slotName: "loss" | "exposure" | "password",
      title: string,
      description: string
    ) => {
      const scope = { tone };
      const iconSlot = slots[`${slotName}Icon`];
      const noticeSlot = slots[`${slotName}Notice`];
      return h("div", { "data-ghostid-part": "backup-notice", "data-tone": tone }, [
        h("span", { "data-ghostid-part": "notice-icon", "aria-hidden": "true" }, iconSlot?.(scope)),
        h(
          "span",
          { "data-ghostid-part": "notice-copy" },
          noticeSlot?.(scope) ?? [
            h("strong", { "data-ghostid-part": "notice-title" }, title),
            " ",
            h("span", { "data-ghostid-part": "notice-description" }, description)
          ]
        )
      ]);
    };
    return () =>
      h(
        ScreenFrame,
        {
          part: "backup-prompt",
          "data-word-count": String(props.wordCount),
          title: config.copy.strings.backupPromptTitle,
          description: config.copy.strings.backupPromptDescription,
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            slots.default?.() ?? [
              h("div", { "data-ghostid-part": "backup-notices" }, [
                notice(
                  "danger",
                  "loss",
                  formatGhostIdCopy(config.copy.strings.backupLossTitle, config.terminology),
                  config.copy.strings.backupLossDescription
                ),
                notice(
                  "warning",
                  "exposure",
                  config.copy.strings.backupExposureTitle,
                  config.copy.strings.backupExposureDescription
                ),
                notice(
                  "positive",
                  "password",
                  config.copy.strings.backupPasswordTitle,
                  formatGhostIdCopy(
                    config.copy.strings.backupPasswordDescription,
                    config.terminology
                  )
                )
              ]),
              h("label", { "data-ghostid-part": "offline-backup-confirmation" }, [
                h("input", {
                  type: "checkbox",
                  checked: stored.value,
                  onChange: (event: Event) => {
                    stored.value = (event.target as HTMLInputElement).checked;
                  }
                }),
                h(
                  "span",
                  { "data-ghostid-part": "confirmation-copy" },
                  formatGhostIdCopy(
                    config.copy.strings.backupPromptAcknowledgement,
                    config.terminology,
                    { count: props.wordCount }
                  )
                )
              ])
            ],
          actions: () =>
            slots.actions?.({ canContinue: stored.value }) ?? [
              h(
                GhostIdButton,
                { part: "back-button", intent: "secondary", onClick: () => emit("back") },
                () => config.copy.strings.backupPromptBack
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  intent: "primary",
                  disabled: !stored.value || props.busy,
                  onClick: () => emit("continue")
                },
                () => config.copy.strings.backupPromptContinue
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
      const entered = props.modelValue
        .slice(0, props.wordCount)
        .filter((word) => word.trim().length > 0).length;
      const complete = entered === props.wordCount;
      const matches = Array.from({ length: props.wordCount }, () =>
        effectiveSubmitted && effectiveValid ? true : ("unknown" as const)
      );
      return h(
        ScreenFrame,
        {
          part: "verify-seed",
          "data-variant": variant,
          "data-word-count": String(props.wordCount),
          title: config.copy.strings.verifySeedTitle,
          description: formatGhostIdCopy(
            variant === "place"
              ? config.copy.strings.verifySeedPlaceDescription
              : config.copy.strings.verifySeedTypeDescription,
            config.terminology
          ),
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            h(
              "p",
              {
                role: "status",
                "aria-live": "polite",
                "data-ghostid-part": "seed-entry-progress",
                "data-entered": String(entered),
                "data-word-count": String(props.wordCount)
              },
              slots.progress?.({ entered, count: props.wordCount }) ??
                formatGhostIdCopy(config.copy.strings.seedEnteredCount, config.terminology, {
                  entered,
                  count: props.wordCount
                })
            ),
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
                  intent: "secondary",
                  onClick: () => {
                    clear();
                    emit("back");
                  }
                },
                () => config.copy.strings.startOver
              ),
              h(
                GhostIdButton,
                {
                  part: "verify-button",
                  intent: "primary",
                  disabled: !complete || props.busy,
                  onClick: () => void submit()
                },
                () =>
                  complete
                    ? config.copy.strings.checkPhrase
                    : formatGhostIdCopy(config.copy.strings.fillAllSeedWords, config.terminology, {
                        count: props.wordCount
                      })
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
  emits: ["update:modelValue", "update:wordCount", "continue", "back", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const revealed = ref(true);
    const submitted = ref(false);
    const selectedWordCount = ref<12 | 24>(props.wordCount);
    watch(
      () => props.wordCount,
      (wordCount) => {
        selectedWordCount.value = wordCount;
      }
    );
    const entered = computed(
      () =>
        props.modelValue.slice(0, selectedWordCount.value).filter((word) => word.trim().length > 0)
          .length
    );
    const complete = computed(() => entered.value === selectedWordCount.value);
    const valid = computed(
      () =>
        complete.value && props.validatePhrase(props.modelValue.slice(0, selectedWordCount.value))
    );
    const setWordCount = (wordCount: 12 | 24) => {
      if (wordCount === selectedWordCount.value) return;
      const nextWords = Array.from(
        { length: wordCount },
        (_, index) => props.modelValue[index] ?? ""
      );
      selectedWordCount.value = wordCount;
      submitted.value = false;
      emit("update:wordCount", wordCount);
      emit("update:modelValue", nextWords);
    };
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
          "data-word-count": String(selectedWordCount.value),
          title: formatGhostIdCopy(config.copy.strings.restoreSeedTitle, config.terminology),
          description: formatGhostIdCopy(
            config.copy.strings.restoreSeedDescription,
            config.terminology
          ),
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel,
          error:
            submitted.value && !valid.value
              ? config.copy.strings.restoreSeedMalformed
              : props.error,
          busy: props.busy
        },
        {
          ...slots,
          before: () =>
            slots.before?.({ wordCount: selectedWordCount.value }) ??
            h("div", { "data-ghostid-part": "restore-toolbar" }, [
              h(
                "p",
                { "data-ghostid-part": "screen-eyebrow" },
                formatGhostIdCopy(config.copy.strings.restoreSeedEyebrow, config.terminology)
              ),
              h(
                "div",
                {
                  "data-ghostid-part": "word-count-selector",
                  role: "group",
                  "aria-label": config.copy.strings.seedPhraseLabel
                },
                slots.wordCountControl?.({
                  wordCount: selectedWordCount.value,
                  select: setWordCount
                }) ??
                  ([12, 24] as const).map((wordCount) =>
                    h(
                      "button",
                      {
                        type: "button",
                        "data-ghostid-part": "word-count-option",
                        "data-word-count": String(wordCount),
                        "data-selected": String(selectedWordCount.value === wordCount),
                        "aria-pressed": String(selectedWordCount.value === wordCount),
                        onClick: () => setWordCount(wordCount)
                      },
                      formatGhostIdCopy(config.copy.strings.seedWordCount, config.terminology, {
                        count: wordCount
                      })
                    )
                  )
              )
            ]),
          default: () => [
            h(
              SeedEntry,
              {
                modelValue: props.modelValue,
                wordCount: selectedWordCount.value,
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
            h("div", { "data-ghostid-part": "seed-entry-controls" }, [
              h("label", { "data-ghostid-part": "reveal-toggle" }, [
                h("input", {
                  type: "checkbox",
                  checked: !revealed.value,
                  "data-ghostid-part": "seed-mask-toggle",
                  onChange: (event: Event) => {
                    revealed.value = !(event.target as HTMLInputElement).checked;
                  }
                }),
                h(
                  "span",
                  { "data-ghostid-part": "reveal-label" },
                  config.copy.strings.hideWordsWhileTyping
                )
              ]),
              h(
                "p",
                {
                  role: "status",
                  "aria-live": "polite",
                  "data-ghostid-part": "seed-entry-status",
                  "data-state": valid.value ? "valid" : "incomplete"
                },
                valid.value
                  ? formatGhostIdCopy(config.copy.strings.seedPhraseReady, config.terminology, {
                      count: selectedWordCount.value
                    })
                  : formatGhostIdCopy(
                      config.copy.strings.seedPhraseIncomplete,
                      config.terminology,
                      {
                        entered: entered.value,
                        count: selectedWordCount.value
                      }
                    )
              )
            ])
          ],
          actions: () =>
            slots.actions?.({ valid: valid.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "back-button",
                  intent: "secondary",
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
                  intent: "primary",
                  disabled: !complete.value || props.busy,
                  onClick: () => {
                    submitted.value = true;
                    if (valid.value)
                      emit("continue", [...props.modelValue.slice(0, selectedWordCount.value)]);
                  }
                },
                () =>
                  complete.value
                    ? config.copy.actions.continue
                    : formatGhostIdCopy(config.copy.strings.fillAllSeedWords, config.terminology, {
                        count: selectedWordCount.value
                      })
              )
            ]
        }
      );
  }
});

export const NameIdentity = defineComponent({
  name: "GhostIdNameIdentity",
  props: {
    ...progressProps,
    modelValue: { type: String, required: true },
    suggestions: {
      type: Array as PropType<readonly string[] | undefined>,
      default: undefined
    },
    maxLength: { type: Number, default: 32 }
  },
  emits: ["update:modelValue", "continue", "back"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const inputId = useId();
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
          description: formatGhostIdCopy(
            config.copy.strings.nameIdentityDescription,
            config.terminology
          ),
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => {
            const suggestions = props.suggestions ?? [
              config.copy.strings.identityNameSuggestionMain,
              config.copy.strings.identityNameSuggestionWork,
              config.copy.strings.identityNameSuggestionTravel
            ];
            return h("form", { "data-ghostid-part": "name-form", onSubmit: submit }, [
              h(
                "label",
                { for: inputId, "data-ghostid-part": "field-label" },
                slots.label?.() ??
                  formatGhostIdCopy(config.copy.strings.identityNameLabel, config.terminology)
              ),
              h("input", {
                id: inputId,
                value: props.modelValue,
                required: true,
                maxlength: props.maxLength,
                placeholder: config.copy.strings.identityNamePlaceholder,
                autocomplete: "off",
                "data-ghostid-part": "identity-name-input",
                onInput: (event: Event) =>
                  emit("update:modelValue", (event.target as HTMLInputElement).value)
              }),
              suggestions.length
                ? h(
                    "div",
                    { "data-ghostid-part": "name-suggestions" },
                    suggestions.map((suggestion, index) => {
                      const selected = props.modelValue.trim() === suggestion;
                      const select = () => emit("update:modelValue", suggestion);
                      return h(
                        "button",
                        {
                          key: `${suggestion}-${index}`,
                          type: "button",
                          "data-ghostid-part": "name-suggestion",
                          "data-selected": String(selected),
                          "aria-pressed": String(selected),
                          onClick: select
                        },
                        slots.suggestion?.({ suggestion, index, selected, select }) ?? suggestion
                      );
                    })
                  )
                : undefined,
              h(
                "button",
                { type: "submit", hidden: true, tabindex: -1 },
                config.copy.actions.continue
              )
            ]);
          },
          actions: () =>
            slots.actions?.({ valid: valid.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "back-button",
                  intent: "secondary",
                  onClick: () => emit("back")
                },
                () => config.copy.actions.back
              ),
              h(
                GhostIdButton,
                {
                  part: "continue-button",
                  intent: "primary",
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
          description: formatGhostIdCopy(
            config.copy.strings.createPasswordDescription,
            config.terminology
          ),
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            h("div", { "data-ghostid-part": "password-fields" }, [
              h(
                PasswordField,
                {
                  modelValue: props.password,
                  revealed: reveal.value,
                  autocomplete: "off",
                  placeholder: config.copy.strings.newPasswordLabel,
                  "onUpdate:modelValue": (value: string) => emit("update:password", value),
                  "onUpdate:revealed": (value: boolean) => {
                    reveal.value = value;
                  }
                },
                {
                  ...(slots.passwordLabel ? { label: slots.passwordLabel } : {}),
                  ...(slots.passwordToggle ? { toggle: slots.passwordToggle } : {})
                }
              ),
              h(
                PasswordField,
                {
                  modelValue: props.confirmation,
                  label: config.copy.strings.confirmPasswordLabel,
                  revealed: reveal.value,
                  invalid: props.confirmation.length > 0 && !matches.value,
                  autocomplete: "off",
                  placeholder: config.copy.strings.confirmPasswordLabel,
                  "onUpdate:modelValue": (value: string) => emit("update:confirmation", value),
                  "onUpdate:revealed": (value: boolean) => {
                    reveal.value = value;
                  }
                },
                {
                  ...(slots.confirmationLabel ? { label: slots.confirmationLabel } : {}),
                  ...(slots.confirmationToggle ? { toggle: slots.confirmationToggle } : {})
                }
              ),
              (() => {
                const strength = passwordStrengthPresentation(props.password, assessment.value);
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
                        "aria-label": config.copy.strings.passwordStrengthLabel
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
            ]),
            h(
              "aside",
              { "data-ghostid-part": "password-warning", role: "note" },
              h("span", { "data-ghostid-part": "password-warning-copy" }, [
                h(
                  "strong",
                  { "data-ghostid-part": "password-warning-title" },
                  slots.warningTitle?.() ?? config.copy.strings.passwordNoResetTitle
                ),
                " ",
                h(
                  "span",
                  { "data-ghostid-part": "password-warning-description" },
                  slots.warningDescription?.() ?? config.copy.strings.passwordNoResetDescription
                )
              ])
            )
          ],
          actions: () =>
            slots.actions?.({ assessment: assessment.value, matches: matches.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "back-button",
                  intent: "secondary",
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
                  intent: "primary",
                  disabled: !canSubmit.value,
                  onClick: () => {
                    if (canSubmit.value) emit("continue", props.password);
                  }
                },
                () =>
                  (!assessment.value.valid && !assessmentPending.value
                    ? config.copy.strings.createPasswordStrengthRequired
                    : config.copy.strings.createPasswordContinue) ?? config.copy.actions.continue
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

function identityInitials(label: string): string {
  const parts = label.trim().split(/\s+/u).filter(Boolean);
  const letters = (parts.length > 1 ? [parts[0], parts.at(-1)] : parts)
    .flatMap((part) => Array.from(part ?? "").slice(0, 1))
    .join("")
    .toLocaleUpperCase();
  return letters || "ID";
}

function formatDisplayAddress(address: string, leading: number, trailing: number): string {
  return address.length > leading + trailing + 1
    ? `${address.slice(0, leading)}…${address.slice(-trailing)}`
    : address;
}

function formatDisplayIdentityId(identityId: string): string {
  const prefix = "identity_";
  const value = identityId.startsWith(prefix) ? identityId.slice(prefix.length) : identityId;
  return value.length > 16
    ? `${identityId.startsWith(prefix) ? prefix : ""}${value.slice(0, 8)}…${value.slice(-8)}`
    : identityId;
}

function displayAddress(address: string, leading: number, trailing: number) {
  return h(
    "code",
    {
      "data-ghostid-part": "address-preview",
      title: address,
      "aria-label": address
    },
    formatDisplayAddress(address, leading, trailing)
  );
}

export const SelectIdentity = defineComponent({
  name: "GhostIdSelectIdentity",
  props: {
    ...progressProps,
    linkingAvailable: { type: Boolean, default: true },
    showBack: Boolean,
    identities: { type: Array as PropType<readonly IdentitySummaryLike[]>, required: true }
  },
  emits: ["select", "create", "restore", "link", "back"],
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
          busy: props.busy,
          step: props.step,
          totalSteps: props.totalSteps,
          stepLabel: props.stepLabel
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
                        "data-intent": "secondary",
                        "data-last-used": index === 0 || undefined,
                        "data-locked": String(identity.locked ?? true),
                        onClick: () => emit("select", identity.id)
                      },
                      [
                        h(
                          "span",
                          { "data-ghostid-part": "identity-avatar", "aria-hidden": "true" },
                          slots.identityAvatar?.({
                            identity,
                            index,
                            initials: identityInitials(identity.label)
                          }) ?? identityInitials(identity.label)
                        ),
                        h("span", { "data-ghostid-part": "identity-copy" }, [
                          h("span", { "data-ghostid-part": "identity-heading" }, [
                            h("strong", { "data-ghostid-part": "identity-name" }, identity.label),
                            index === 0
                              ? h(
                                  "span",
                                  { "data-ghostid-part": "last-used-badge" },
                                  config.copy.strings.lastUsedBadge
                                )
                              : undefined
                          ]),
                          identity.publicProfile?.addresses[0]
                            ? displayAddress(identity.publicProfile.addresses[0].address, 16, 6)
                            : undefined,
                          h("span", { "data-ghostid-part": "identity-security" }, [
                            h(
                              "span",
                              { "data-ghostid-part": "identity-status" },
                              config.copy.strings.encryptedOnDevice
                            ),
                            h("span", { "data-ghostid-part": "metadata-separator" }, " · "),
                            h(
                              "span",
                              { "data-ghostid-part": "identity-last-used" },
                              relativeTime(identity.lastAccess, config.copy.strings, format)
                            )
                          ])
                        ]),
                        h(
                          "span",
                          { "data-ghostid-part": "identity-chevron", "aria-hidden": "true" },
                          slots.identityChevron?.({ identity, index })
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
                { part: "create-action", intent: "secondary", onClick: () => emit("create") },
                () => config.copy.strings.createNewIdentity
              ),
              h(
                GhostIdButton,
                { part: "restore-action", intent: "secondary", onClick: () => emit("restore") },
                () => config.copy.actions.restore
              ),
              props.linkingAvailable
                ? h(
                    GhostIdButton,
                    { part: "link-action", intent: "secondary", onClick: () => emit("link") },
                    () => config.copy.actions.link
                  )
                : null,
              props.showBack
                ? h(
                    GhostIdButton,
                    { part: "back-button", intent: "quiet", onClick: () => emit("back") },
                    () => config.copy.actions.back
                  )
                : null
            ]
        }
      );
  }
});

export const EnterPassword = defineComponent({
  name: "GhostIdEnterPassword",
  props: {
    ...progressProps,
    linkingAvailable: { type: Boolean, default: true },
    identity: { type: Object as PropType<IdentitySummaryLike>, required: true },
    identities: {
      type: Array as PropType<readonly IdentitySummaryLike[]>,
      default: () => []
    },
    modelValue: { type: String, required: true },
    variant: { type: String as PropType<UnlockVariant>, default: undefined }
  },
  emits: [
    "update:modelValue",
    "unlock",
    "select",
    "create",
    "restore",
    "link",
    "all-identities",
    "forgot-password",
    "clear-sensitive"
  ],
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
      const variant = props.variant ?? config.unlock;
      const address = props.identity.publicProfile?.addresses[0]?.address;
      const initials = identityInitials(props.identity.label);
      const identities = props.identities.length > 0 ? props.identities : [props.identity];
      const format = (template: string, values?: Readonly<Record<string, string | number>>) =>
        formatGhostIdCopy(template, config.terminology, values);
      const splitSidebar =
        variant === "split"
          ? h("aside", { "data-ghostid-part": "unlock-sidebar" }, [
              h(
                "p",
                { "data-ghostid-part": "unlock-sidebar-heading" },
                config.copy.strings.onThisDevice
              ),
              h(
                "ul",
                { "data-ghostid-part": "unlock-identity-list" },
                identities.map((identity, index) => {
                  const active = identity.id === props.identity.id;
                  return h("li", { key: identity.id }, [
                    h(
                      "button",
                      {
                        type: "button",
                        "data-ghostid-part": "unlock-identity-option",
                        "data-selected": String(active),
                        "aria-current": active ? "true" : undefined,
                        onClick: () => {
                          if (active) return;
                          clear();
                          emit("select", identity.id);
                        }
                      },
                      [
                        h(
                          "span",
                          { "data-ghostid-part": "identity-avatar", "aria-hidden": "true" },
                          slots.identityAvatar?.({
                            identity,
                            index,
                            initials: identityInitials(identity.label)
                          }) ?? identityInitials(identity.label)
                        ),
                        h("span", { "data-ghostid-part": "unlock-option-copy" }, [
                          h(
                            "strong",
                            { "data-ghostid-part": "unlock-option-name" },
                            identity.label
                          ),
                          h(
                            "span",
                            { "data-ghostid-part": "unlock-option-last-used" },
                            relativeTime(identity.lastAccess, config.copy.strings, format)
                          )
                        ])
                      ]
                    )
                  ]);
                })
              ),
              h("div", { "data-ghostid-part": "unlock-sidebar-actions" }, [
                h(
                  GhostIdButton,
                  {
                    part: "create-action",
                    intent: "secondary",
                    onClick: () => {
                      clear();
                      emit("create");
                    }
                  },
                  () => config.copy.actions.create
                ),
                h(
                  GhostIdButton,
                  {
                    part: "restore-action",
                    intent: "secondary",
                    onClick: () => {
                      clear();
                      emit("restore");
                    }
                  },
                  () => config.copy.actions.restore
                ),
                props.linkingAvailable
                  ? h(
                      GhostIdButton,
                      {
                        part: "link-action",
                        intent: "secondary",
                        onClick: () => {
                          clear();
                          emit("link");
                        }
                      },
                      () => config.copy.actions.link
                    )
                  : null
              ])
            ])
          : undefined;
      return h(
        ScreenFrame,
        {
          part: "enter-password",
          "data-variant": variant,
          title: formatGhostIdCopy(config.copy.strings.unlockIdentityTitle, config.terminology, {
            label: props.identity.label
          }),
          description: config.copy.strings.passwordLocal,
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
                "data-ghostid-part": "unlock-form",
                "data-variant": variant,
                onSubmit: (event: Event) => {
                  event.preventDefault();
                  if (props.modelValue && !props.busy) emit("unlock", props.modelValue);
                }
              },
              [
                splitSidebar,
                h("section", { "data-ghostid-part": "unlock-identity" }, [
                  h(
                    "span",
                    { "data-ghostid-part": "identity-avatar", "aria-hidden": "true" },
                    slots.identityAvatar?.({ identity: props.identity, initials }) ?? initials
                  ),
                  h("span", { "data-ghostid-part": "unlock-identity-copy" }, [
                    h("span", { "data-ghostid-part": "identity-heading" }, [
                      h("strong", { "data-ghostid-part": "identity-name" }, props.identity.label),
                      h(
                        "span",
                        { "data-ghostid-part": "last-used-badge" },
                        config.copy.strings.lastUsedBadge
                      )
                    ]),
                    address ? displayAddress(address, 18, 6) : undefined,
                    variant === "split"
                      ? h("span", { "data-ghostid-part": "unlock-identity-security" }, [
                          config.copy.strings.encryptedOnDevice,
                          h("span", { "data-ghostid-part": "metadata-separator" }, " · "),
                          relativeTime(props.identity.lastAccess, config.copy.strings, format)
                        ])
                      : undefined
                  ])
                ]),
                h("div", { "data-ghostid-part": "unlock-controls" }, [
                  h("div", { "data-ghostid-part": "unlock-password-control" }, [
                    h(
                      PasswordField,
                      {
                        modelValue: props.modelValue,
                        revealed: revealed.value,
                        placeholder:
                          variant === "card"
                            ? formatGhostIdCopy(
                                config.copy.strings.passwordForIdentity,
                                config.terminology
                              )
                            : config.copy.strings.passwordLabel,
                        "onUpdate:modelValue": (value: string) => emit("update:modelValue", value),
                        "onUpdate:revealed": (value: boolean) => {
                          revealed.value = value;
                        }
                      },
                      {
                        ...(slots.passwordLabel ? { label: slots.passwordLabel } : {}),
                        ...(slots.passwordToggle ? { toggle: slots.passwordToggle } : {})
                      }
                    ),
                    h("span", { "data-ghostid-part": "local-affordance" }, [
                      h(
                        "span",
                        { "data-ghostid-part": "local-icon", "aria-hidden": "true" },
                        slots.localIcon?.()
                      ),
                      h(
                        "span",
                        { "data-ghostid-part": "local-label" },
                        config.copy.strings.localOnly
                      )
                    ])
                  ]),
                  h(
                    GhostIdButton,
                    {
                      part: "unlock-button",
                      intent: "primary",
                      type: "submit",
                      disabled: !props.modelValue || props.busy
                    },
                    () => [
                      h(
                        "span",
                        { "data-ghostid-part": "unlock-button-label" },
                        config.copy.actions.unlock
                      ),
                      h(
                        "span",
                        { "data-ghostid-part": "unlock-icon", "aria-hidden": "true" },
                        slots.unlockIcon?.({ variant })
                      )
                    ]
                  )
                ]),
                config.copy.strings.unlockAssurance
                  ? h(
                      "p",
                      { "data-ghostid-part": "unlock-assurance" },
                      config.copy.strings.unlockAssurance
                    )
                  : undefined
              ]
            ),
          actions: () =>
            slots.actions?.() ??
            h("div", { "data-ghostid-part": "unlock-secondary-actions" }, [
              variant === "split"
                ? undefined
                : h(
                    GhostIdButton,
                    {
                      part: "all-identities-button",
                      intent: "quiet",
                      onClick: () => {
                        clear();
                        emit("all-identities");
                      }
                    },
                    () =>
                      variant === "focus"
                        ? formatGhostIdCopy(config.copy.strings.switchIdentity, config.terminology)
                        : config.copy.actions.allIdentities
                  ),
              h(
                GhostIdButton,
                {
                  part: "forgot-password-button",
                  intent: "quiet",
                  onClick: () => {
                    clear();
                    emit("forgot-password", props.identity.id);
                  }
                },
                () => config.copy.strings.forgotPassword
              )
            ])
        }
      );
    };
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
    return () => {
      const address = props.identity?.publicProfile?.addresses[0]?.address;
      return h(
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
          default: () => [
            h(
              "div",
              {
                "data-ghostid-part": "result-indicator",
                "data-state": "success",
                "aria-hidden": "true"
              },
              h(
                "span",
                { "data-ghostid-part": "result-symbol" },
                slots.resultIcon?.({ identity: props.identity })
              )
            ),
            props.identity
              ? h("dl", { "data-ghostid-part": "setup-summary" }, [
                  address
                    ? h(
                        "div",
                        { "data-ghostid-part": "setup-summary-row", "data-field": "address" },
                        [
                          h(
                            "dt",
                            { "data-ghostid-part": "summary-label" },
                            config.copy.strings.setupAddressLabel
                          ),
                          h(
                            "dd",
                            { "data-ghostid-part": "summary-value" },
                            displayAddress(address, 22, 8)
                          )
                        ]
                      )
                    : undefined,
                  h(
                    "div",
                    { "data-ghostid-part": "setup-summary-row", "data-field": "identity-id" },
                    [
                      h(
                        "dt",
                        { "data-ghostid-part": "summary-label" },
                        formatGhostIdCopy(
                          config.copy.strings.setupIdentityIdLabel,
                          config.terminology
                        )
                      ),
                      h(
                        "dd",
                        { "data-ghostid-part": "summary-value" },
                        h(
                          "code",
                          {
                            "data-ghostid-part": "identity-id",
                            title: props.identity.id,
                            "aria-label": props.identity.id
                          },
                          formatDisplayIdentityId(props.identity.id)
                        )
                      )
                    ]
                  ),
                  h("div", { "data-ghostid-part": "setup-summary-row", "data-field": "keystore" }, [
                    h(
                      "dt",
                      { "data-ghostid-part": "summary-label" },
                      config.copy.strings.setupKeystoreLabel
                    ),
                    h(
                      "dd",
                      { "data-ghostid-part": "summary-value", "data-state": "encrypted" },
                      config.copy.strings.setupKeystoreValue
                    )
                  ])
                ])
              : undefined,
            config.copy.strings.setupCompleteReminder
              ? h(
                  "p",
                  { "data-ghostid-part": "setup-reminder" },
                  config.copy.strings.setupCompleteReminder
                )
              : undefined,
            slots.default?.({ identity: props.identity })
          ],
          actions: () =>
            slots.actions?.() ??
            h(
              GhostIdButton,
              { part: "complete-button", intent: "primary", onClick: () => emit("complete") },
              () => formatGhostIdCopy(config.copy.strings.openIdentity, config.terminology)
            )
        }
      );
    };
  }
});
