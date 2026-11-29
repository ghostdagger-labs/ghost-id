import { defineComponent, h, onBeforeUnmount, ref, useId, watch, type PropType } from "vue";
import { formatGhostIdCopy } from "./config.js";
import { useGhostId } from "./context.js";
import { GhostIdButton } from "./primitives.js";
import type { SeedRevealVariant, VerificationVariant } from "./types.js";

export const SeedWords = defineComponent({
  name: "GhostIdSeedWords",
  props: {
    words: { type: Array as PropType<readonly string[]>, required: true },
    wordCount: { type: Number, default: undefined },
    revealed: Boolean,
    variant: { type: String as PropType<SeedRevealVariant>, default: "grid" },
    activeIndex: { type: Number, default: 0 }
  },
  setup(props, { slots }) {
    const { config } = useGhostId();
    return () => {
      const wordCount = props.wordCount ?? props.words.length;
      if (!props.revealed) {
        return h(
          "div",
          {
            "data-ghostid-part": "seed-concealed",
            "data-word-count": String(wordCount),
            "aria-hidden": "true"
          },
          slots.concealed?.() ?? config.copy.strings.seedConcealed
        );
      }
      const visibleWords =
        props.variant === "one-at-a-time"
          ? props.words.slice(props.activeIndex, props.activeIndex + 1)
          : props.words;
      const list = h(
        "ol",
        {
          "data-ghostid-part": "seed-grid",
          "data-variant": props.variant,
          "data-word-count": String(wordCount),
          "aria-label": config.copy.strings.seedWordsLabel
        },
        visibleWords.map((word, localIndex) => {
          const index = props.variant === "one-at-a-time" ? props.activeIndex : localIndex;
          return h(
            "li",
            {
              key: index,
              "data-ghostid-part": "seed-word",
              "data-sheet-row": props.variant === "sheet" ? "true" : undefined,
              "data-index": String(index + 1)
            },
            slots.word?.({ word, index }) ?? [
              h(
                "span",
                { "aria-hidden": "true", "data-ghostid-part": "seed-word-number" },
                String(index + 1).padStart(2, "0")
              ),
              h("span", { "data-ghostid-part": "seed-word-value" }, word)
            ]
          );
        })
      );
      if (props.variant === "one-at-a-time") {
        return h(
          "section",
          {
            "data-ghostid-part": "seed-stepper",
            "data-word-count": String(wordCount),
            "data-active-index": String(props.activeIndex + 1)
          },
          [
            h(
              "p",
              { "data-ghostid-part": "seed-word-position" },
              formatGhostIdCopy(config.copy.strings.seedWordPosition, config.terminology, {
                position: props.activeIndex + 1,
                count: wordCount
              })
            ),
            list,
            h(
              "div",
              {
                "data-ghostid-part": "seed-word-progress",
                "data-word-count": String(wordCount),
                "aria-hidden": "true"
              },
              props.words.map((_, index) =>
                h("span", {
                  key: index,
                  "data-ghostid-part": "seed-word-dot",
                  "data-index": String(index + 1),
                  "data-state":
                    index < props.activeIndex
                      ? "complete"
                      : index === props.activeIndex
                        ? "active"
                        : "upcoming"
                })
              )
            )
          ]
        );
      }
      if (props.variant !== "sheet") return list;
      return h(
        "section",
        {
          "data-ghostid-part": "seed-sheet",
          "data-word-count": String(wordCount),
          "aria-label": config.copy.strings.seedSheetLabel
        },
        [
          h(
            "p",
            { "data-ghostid-part": "seed-sheet-heading" },
            formatGhostIdCopy(config.copy.strings.seedSheetHeading, config.terminology, {
              count: wordCount
            })
          ),
          list,
          h(
            "p",
            { "data-ghostid-part": "seed-sheet-order-note" },
            config.copy.strings.seedSheetOrderNote
          )
        ]
      );
    };
  }
});

/** Button-based reconstruction used by the `verification: "place"` behavior. */
export const SeedPlacement = defineComponent({
  name: "GhostIdSeedPlacement",
  props: {
    words: { type: Array as PropType<readonly string[]>, required: true },
    modelValue: { type: Array as PropType<readonly string[]>, required: true },
    wordCount: { type: Number as PropType<12 | 24>, default: 12 },
    matches: { type: Array as PropType<readonly (boolean | "unknown")[]>, default: () => [] }
  },
  emits: {
    "update:modelValue": (value: readonly string[]) => Array.isArray(value)
  },
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const labelId = useId();
    const selected = ref<readonly number[]>([]);

    const restoreSelection = (): void => {
      const used = new Set<number>();
      const next: number[] = [];
      for (const rawWord of props.modelValue.slice(0, props.wordCount)) {
        const word = rawWord.normalize("NFC").trim().toLowerCase();
        if (!word) continue;
        const index = props.words.findIndex(
          (candidate, candidateIndex) =>
            !used.has(candidateIndex) && candidate.normalize("NFC").trim().toLowerCase() === word
        );
        if (index === -1) break;
        used.add(index);
        next.push(index);
      }
      selected.value = next;
    };
    watch([() => props.words, () => props.modelValue, () => props.wordCount], restoreSelection, {
      immediate: true,
      deep: true
    });

    const publish = (indices: readonly number[]): void => {
      selected.value = indices;
      emit(
        "update:modelValue",
        Array.from({ length: props.wordCount }, (_, index) => {
          const sourceIndex = indices[index];
          return sourceIndex === undefined ? "" : (props.words[sourceIndex] ?? "");
        })
      );
    };
    const place = (sourceIndex: number): void => {
      if (selected.value.includes(sourceIndex) || selected.value.length >= props.wordCount) return;
      publish([...selected.value, sourceIndex]);
    };
    const remove = (position: number): void => {
      if (position >= selected.value.length) return;
      publish(selected.value.filter((_, index) => index !== position));
    };

    return () => {
      const selectedSet = new Set(selected.value);
      return h("fieldset", { "data-ghostid-part": "seed-placement" }, [
        h(
          "legend",
          { "data-ghostid-part": "field-label" },
          config.copy.strings.seedPlacementLegend
        ),
        h(
          "ol",
          {
            "data-ghostid-part": "placement-slots",
            "data-word-count": String(props.wordCount),
            "aria-label": config.copy.strings.seedPositionsLabel
          },
          Array.from({ length: props.wordCount }, (_, position) => {
            const sourceIndex = selected.value[position];
            const word = sourceIndex === undefined ? undefined : props.words[sourceIndex];
            return h("li", { key: position }, [
              h(
                "button",
                {
                  type: "button",
                  disabled: word === undefined,
                  "data-ghostid-part": "placement-slot",
                  "data-index": String(position + 1),
                  "data-filled": String(word !== undefined),
                  "data-match": String(props.matches[position] ?? "unknown"),
                  "aria-label":
                    word === undefined
                      ? formatGhostIdCopy(
                          config.copy.strings.seedEmptyPosition,
                          config.terminology,
                          { position: position + 1 }
                        )
                      : formatGhostIdCopy(
                          config.copy.strings.seedFilledPositionRemove,
                          config.terminology,
                          { position: position + 1, word }
                        ),
                  onClick: () => remove(position)
                },
                slots.slot?.({ word, position }) ??
                  h("span", { "data-ghostid-part": "placement-label" }, [
                    h(
                      "span",
                      { "data-ghostid-part": "placement-number" },
                      String(position + 1).padStart(2, "0")
                    ),
                    " ",
                    h(
                      "span",
                      { "data-ghostid-part": "placement-word" },
                      word ?? config.copy.strings.seedEmptySlot
                    )
                  ])
              )
            ]);
          })
        ),
        h("section", { "data-ghostid-part": "word-bank", "aria-labelledby": labelId }, [
          h(
            "h3",
            { id: labelId, "data-ghostid-part": "word-bank-label" },
            config.copy.strings.seedWordBankInstruction
          ),
          h(
            "div",
            { "data-ghostid-part": "word-tiles" },
            props.words.slice(0, props.wordCount).map((word, sourceIndex) =>
              h(
                "button",
                {
                  key: sourceIndex,
                  type: "button",
                  disabled: selectedSet.has(sourceIndex),
                  "aria-pressed": String(selectedSet.has(sourceIndex)),
                  "data-ghostid-part": "word-tile",
                  "data-source-index": String(sourceIndex),
                  onClick: () => place(sourceIndex)
                },
                slots.word?.({ word, sourceIndex }) ?? word
              )
            )
          )
        ])
      ]);
    };
  }
});

export const SeedEntry = defineComponent({
  name: "GhostIdSeedEntry",
  props: {
    modelValue: { type: Array as PropType<readonly string[]>, required: true },
    wordCount: { type: Number as PropType<12 | 24>, default: 12 },
    revealed: Boolean,
    validateWord: { type: Function as PropType<(word: string) => boolean>, default: () => true },
    matches: { type: Array as PropType<readonly (boolean | "unknown")[]>, default: () => [] },
    autocompleteWords: { type: Array as PropType<readonly string[]>, default: () => [] }
  },
  emits: {
    "update:modelValue": (value: readonly string[]) => Array.isArray(value),
    pastePhrase: (words: readonly string[]) => Array.isArray(words)
  },
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const baseId = useId();
    const activeInput = ref<number>();
    const activeQuery = ref("");
    const highlightedSuggestion = ref(-1);
    const normalize = (value: string) => value.normalize("NFC").trim().toLowerCase();
    const closeSuggestions = () => {
      activeInput.value = undefined;
      activeQuery.value = "";
      highlightedSuggestion.value = -1;
    };
    const suggestionsFor = (query: string): readonly string[] => {
      const normalizedQuery = normalize(query);
      if (!props.revealed || !normalizedQuery || props.autocompleteWords.length === 0) return [];
      const exact = props.autocompleteWords.some(
        (candidate) => normalize(candidate) === normalizedQuery
      );
      if (exact) return [];
      const starting: string[] = [];
      const containing: string[] = [];
      for (const candidate of props.autocompleteWords) {
        const normalizedCandidate = normalize(candidate);
        if (normalizedCandidate.startsWith(normalizedQuery)) starting.push(candidate);
        else if (normalizedCandidate.includes(normalizedQuery)) containing.push(candidate);
        if (starting.length >= 5) break;
      }
      return [...starting, ...containing].slice(0, 5);
    };
    const update = (index: number, value: string) => {
      const words = Array.from(
        { length: props.wordCount },
        (_, wordIndex) => props.modelValue[wordIndex] ?? ""
      );
      words[index] = normalize(value);
      emit("update:modelValue", words);
    };
    const paste = (event: ClipboardEvent, index: number) => {
      const phrase = event.clipboardData?.getData("text") ?? "";
      const pastedWords = phrase.trim().toLowerCase().split(/\s+/u).filter(Boolean);
      if (pastedWords.length <= 1) return;
      event.preventDefault();
      closeSuggestions();
      const words = Array.from(
        { length: props.wordCount },
        (_, wordIndex) => props.modelValue[wordIndex] ?? ""
      );
      pastedWords.slice(0, props.wordCount - index).forEach((word, offset) => {
        words[index + offset] = normalize(word);
      });
      emit("pastePhrase", pastedWords);
      emit("update:modelValue", words);
    };
    const selectSuggestion = (index: number, candidate: string) => {
      update(index, candidate);
      closeSuggestions();
    };
    watch(
      () => props.revealed,
      (revealed) => {
        if (!revealed) closeSuggestions();
      }
    );
    onBeforeUnmount(closeSuggestions);
    return () =>
      h(
        "fieldset",
        {
          "data-ghostid-part": "seed-entry",
          "data-revealed": String(props.revealed),
          "data-word-count": String(props.wordCount)
        },
        [
          h(
            "legend",
            { "data-ghostid-part": "field-label" },
            slots.legend?.() ?? config.copy.strings.seedPhraseLabel
          ),
          h(
            "div",
            {
              "data-ghostid-part": "seed-input-grid",
              "data-word-count": String(props.wordCount)
            },
            Array.from({ length: props.wordCount }, (_, index) => {
              const word = props.modelValue[index] ?? "";
              const valid = word.length === 0 || props.validateWord(word);
              const inputId = `${baseId}-${index}`;
              const listId = `${inputId}-words`;
              const match = props.matches[index] ?? "unknown";
              const suggestions =
                activeInput.value === index ? suggestionsFor(activeQuery.value) : [];
              const suggestionsOpen = suggestions.length > 0;
              return h(
                "div",
                {
                  key: index,
                  "data-ghostid-part": "seed-input-item",
                  "data-invalid": valid ? undefined : "true",
                  "data-match": String(match),
                  "data-suggestions-open": suggestionsOpen ? "true" : undefined
                },
                [
                  h("div", { "data-ghostid-part": "seed-input-control" }, [
                    h(
                      "label",
                      { for: inputId, "data-ghostid-part": "seed-word-number" },
                      String(index + 1).padStart(2, "0")
                    ),
                    h("input", {
                      id: inputId,
                      type: props.revealed ? "text" : "password",
                      value: word,
                      inputmode: "text",
                      autocomplete: "off",
                      autocapitalize: "none",
                      spellcheck: false,
                      role:
                        props.revealed && props.autocompleteWords.length ? "combobox" : undefined,
                      "aria-autocomplete":
                        props.revealed && props.autocompleteWords.length ? "list" : undefined,
                      "aria-controls": suggestionsOpen ? listId : undefined,
                      "aria-expanded":
                        props.revealed && props.autocompleteWords.length
                          ? String(suggestionsOpen)
                          : undefined,
                      "aria-activedescendant":
                        suggestionsOpen && highlightedSuggestion.value >= 0
                          ? `${listId}-${highlightedSuggestion.value}`
                          : undefined,
                      "aria-label": formatGhostIdCopy(
                        config.copy.strings.seedWordLabel,
                        config.terminology,
                        { position: index + 1 }
                      ),
                      "aria-invalid": valid ? undefined : "true",
                      "data-ghostid-part": "seed-word-input",
                      onFocus: () => {
                        activeInput.value = index;
                        activeQuery.value = word;
                        highlightedSuggestion.value = -1;
                      },
                      onBlur: closeSuggestions,
                      onInput: (event: Event) => {
                        const value = (event.target as HTMLInputElement).value;
                        activeInput.value = index;
                        activeQuery.value = value;
                        highlightedSuggestion.value = -1;
                        update(index, value);
                      },
                      onKeydown: (event: KeyboardEvent) => {
                        if (!suggestionsOpen) return;
                        if (event.key === "ArrowDown") {
                          event.preventDefault();
                          highlightedSuggestion.value =
                            (highlightedSuggestion.value + 1) % suggestions.length;
                        } else if (event.key === "ArrowUp") {
                          event.preventDefault();
                          highlightedSuggestion.value =
                            highlightedSuggestion.value <= 0
                              ? suggestions.length - 1
                              : highlightedSuggestion.value - 1;
                        } else if (event.key === "Enter" && highlightedSuggestion.value >= 0) {
                          event.preventDefault();
                          const candidate = suggestions[highlightedSuggestion.value];
                          if (candidate) selectSuggestion(index, candidate);
                        } else if (event.key === "Escape") {
                          event.preventDefault();
                          closeSuggestions();
                        }
                      },
                      onPaste: (event: ClipboardEvent) => paste(event, index)
                    }),
                    h(
                      "span",
                      {
                        "data-ghostid-part": "seed-word-validity",
                        "data-state": word.length === 0 ? "empty" : valid ? "valid" : "invalid",
                        "aria-hidden": "true"
                      },
                      slots.validity?.({ word, index, valid }) ??
                        (word.length === 0 ? "" : valid ? "✓" : "?")
                    )
                  ]),
                  suggestionsOpen
                    ? h(
                        "ul",
                        {
                          id: listId,
                          role: "listbox",
                          "data-ghostid-part": "seed-word-suggestions"
                        },
                        suggestions.map((candidate, suggestionIndex) =>
                          h(
                            "li",
                            {
                              id: `${listId}-${suggestionIndex}`,
                              role: "option",
                              "aria-selected": String(
                                highlightedSuggestion.value === suggestionIndex
                              ),
                              "data-highlighted":
                                highlightedSuggestion.value === suggestionIndex
                                  ? "true"
                                  : undefined,
                              "data-ghostid-part": "seed-word-suggestion",
                              onPointerdown: (event: PointerEvent) => event.preventDefault(),
                              onClick: () => selectSuggestion(index, candidate)
                            },
                            candidate
                          )
                        )
                      )
                    : undefined
                ]
              );
            })
          )
        ]
      );
  }
});

export const SeedRevealControl = defineComponent({
  name: "GhostIdSeedRevealControl",
  props: { modelValue: Boolean },
  emits: { "update:modelValue": (value: boolean) => typeof value === "boolean" },
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    return () =>
      h(
        GhostIdButton,
        {
          part: "reveal-toggle",
          intent: "quiet",
          "aria-pressed": props.modelValue,
          onClick: () => emit("update:modelValue", !props.modelValue)
        },
        {
          default: () => {
            const scope = { revealed: props.modelValue };
            return (
              slots.default?.(scope) ?? [
                h(
                  "span",
                  { "data-ghostid-part": "reveal-icon", "aria-hidden": "true" },
                  slots.icon?.(scope)
                ),
                h(
                  "span",
                  { "data-ghostid-part": "reveal-label" },
                  props.modelValue ? config.copy.strings.hideWords : config.copy.strings.revealWords
                )
              ]
            );
          }
        }
      );
  }
});

export const SeedVerificationStatus = defineComponent({
  name: "GhostIdSeedVerificationStatus",
  props: {
    variant: { type: String as PropType<VerificationVariant>, default: "type" },
    submitted: Boolean,
    valid: { type: Boolean as PropType<boolean | undefined>, default: undefined }
  },
  setup(props, { slots }) {
    const { config } = useGhostId();
    return () =>
      h(
        "p",
        {
          role: props.submitted ? "status" : undefined,
          "aria-live": "polite",
          "data-ghostid-part": "verification-status",
          "data-state": !props.submitted ? "idle" : props.valid ? "success" : "error",
          "data-variant": props.variant
        },
        slots.default?.({ submitted: props.submitted, valid: props.valid }) ??
          (!props.submitted
            ? config.copy.strings.verificationIdle
            : props.valid
              ? config.copy.strings.verificationSuccess
              : config.copy.strings.verificationFailure)
      );
  }
});
