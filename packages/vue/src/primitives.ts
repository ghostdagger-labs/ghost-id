import {
  defineComponent,
  h,
  nextTick,
  onMounted,
  ref,
  useId,
  type PropType,
  type VNodeChild
} from "vue";
import { formatGhostIdCopy } from "./config.js";
import { useGhostId } from "./context.js";

export type ScreenStatus = "idle" | "active" | "success" | "error";

export const ScreenFrame = defineComponent({
  name: "GhostIdScreenFrame",
  inheritAttrs: false,
  props: {
    part: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    state: { type: String as PropType<ScreenStatus>, default: "active" },
    step: Number,
    totalSteps: Number,
    error: {
      type: [String, Object] as PropType<string | { message?: string } | undefined>,
      default: undefined
    },
    busy: Boolean
  },
  setup(props, { attrs, slots }) {
    const { config } = useGhostId();
    const titleId = useId();
    const descriptionId = useId();
    const errorId = useId();
    const titleElement = ref<HTMLElement>();
    onMounted(() => {
      void nextTick(() => titleElement.value?.focus({ preventScroll: true }));
    });
    return () => {
      const describedBy =
        [props.description ? descriptionId : "", props.error ? errorId : ""]
          .filter(Boolean)
          .join(" ") || undefined;
      const stepText =
        props.step && props.totalSteps
          ? formatGhostIdCopy(config.copy.strings.stepIndicator, config.terminology, {
              step: props.step,
              total: props.totalSteps
            })
          : undefined;
      const step =
        props.step && props.totalSteps
          ? h(
              "p",
              {
                "data-ghostid-part": "step-indicator",
                "data-step": String(props.step),
                "aria-label": stepText
              },
              slots.step?.({ step: props.step, total: props.totalSteps }) ?? stepText
            )
          : undefined;
      return h(
        "section",
        {
          ...attrs,
          "data-ghostid-part": props.part,
          "data-state": props.error ? "error" : props.state,
          "aria-busy": props.busy || undefined,
          "aria-labelledby": titleId,
          "aria-describedby": describedBy
        },
        [
          slots.before?.(),
          h("header", { "data-ghostid-part": "screen-header" }, [
            step,
            h(
              "h2",
              {
                ref: titleElement,
                id: titleId,
                tabindex: -1,
                "data-ghostid-part": "screen-title"
              },
              slots.title?.() ?? props.title
            ),
            props.description
              ? h(
                  "p",
                  { id: descriptionId, "data-ghostid-part": "screen-description" },
                  slots.description?.() ?? props.description
                )
              : undefined
          ]),
          props.error
            ? h(
                "p",
                { id: errorId, role: "alert", "data-ghostid-part": "error-message" },
                slots.error?.({ error: props.error }) ??
                  (typeof props.error === "string"
                    ? props.error
                    : (props.error.message ?? config.copy.strings.actionFailed))
              )
            : undefined,
          h("div", { "data-ghostid-part": "screen-content" }, slots.default?.()),
          slots.actions
            ? h("footer", { "data-ghostid-part": "screen-actions" }, slots.actions())
            : undefined,
          slots.after?.()
        ]
      );
    };
  }
});

export const GhostIdButton = defineComponent({
  name: "GhostIdButton",
  inheritAttrs: false,
  props: {
    part: { type: String, default: "button" },
    disabled: Boolean,
    type: { type: String as PropType<"button" | "submit" | "reset">, default: "button" }
  },
  emits: { click: (event: MouseEvent) => event instanceof MouseEvent },
  setup(props, { attrs, emit, slots }) {
    return () =>
      h(
        "button",
        {
          ...attrs,
          type: props.type,
          disabled: props.disabled,
          "data-ghostid-part": props.part,
          onClick: (event: MouseEvent) => emit("click", event)
        },
        slots.default?.()
      );
  }
});

export const PasswordField = defineComponent({
  name: "GhostIdPasswordField",
  inheritAttrs: false,
  props: {
    modelValue: { type: String, required: true },
    label: { type: String, default: undefined },
    revealed: Boolean,
    invalid: Boolean,
    autocomplete: { type: String, default: "off" },
    describedBy: String
  },
  emits: {
    "update:modelValue": (value: string) => typeof value === "string",
    "update:revealed": (value: boolean) => typeof value === "boolean"
  },
  setup(props, { attrs, emit, slots }) {
    const { config } = useGhostId();
    const id = useId();
    return () =>
      h("div", { "data-ghostid-part": "password-field", "data-revealed": String(props.revealed) }, [
        h(
          "label",
          { for: id, "data-ghostid-part": "field-label" },
          slots.label?.() ?? props.label ?? config.copy.strings.passwordLabel
        ),
        h("input", {
          ...attrs,
          id,
          type: props.revealed ? "text" : "password",
          value: props.modelValue,
          autocomplete: props.autocomplete,
          autocapitalize: "none",
          spellcheck: false,
          "aria-invalid": props.invalid || undefined,
          "aria-describedby": props.describedBy,
          "data-ghostid-part": "password-input",
          "data-invalid": props.invalid || undefined,
          onInput: (event: Event) =>
            emit("update:modelValue", (event.target as HTMLInputElement).value)
        }),
        h(
          "button",
          {
            type: "button",
            "data-ghostid-part": "reveal-toggle",
            "aria-controls": id,
            "aria-pressed": props.revealed,
            onClick: () => emit("update:revealed", !props.revealed)
          },
          slots.toggle?.({ revealed: props.revealed }) ??
            (props.revealed ? config.copy.strings.hidePassword : config.copy.strings.showPassword)
        )
      ]);
  }
});

export function screenActions(...children: VNodeChild[]): VNodeChild[] {
  return children;
}
