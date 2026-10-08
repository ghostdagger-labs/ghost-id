import { orreryIcons, orreryIconsKey } from "./orrery-icons.js";
import {
  ArrowRight,
  ChevronRight,
  CircleCheck,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  ScanLine,
  ShieldCheck,
  Timer,
  Trash2,
  TriangleAlert
} from "@lucide/vue";
import { defineComponent, h, inject, type Component, type PropType } from "vue";

const icons = {
  arrow: ArrowRight,
  chevron: ChevronRight,
  hide: EyeOff,
  key: KeyRound,
  lock: Lock,
  rename: Pencil,
  reveal: Eye,
  scan: ScanLine,
  shield: ShieldCheck,
  success: CircleCheck,
  timer: Timer,
  trash: Trash2,
  warning: TriangleAlert
} as const satisfies Readonly<Record<string, Component>>;

export type PrototypeIconName = keyof typeof icons;

/**
 * Decorative icons used by the styled workbench only. The headless package
 * continues to own the accessible label and interaction around each slot.
 */
export const PrototypeIcon = defineComponent({
  name: "GhostIdPrototypeIcon",
  inheritAttrs: false,
  props: {
    name: { type: String as PropType<PrototypeIconName>, required: true },
    size: { type: Number, default: 17 }
  },
  setup(props, { attrs }) {
    const useOrrery = inject(orreryIconsKey);
    return () =>
      h((useOrrery?.value ? orreryIcons : icons)[props.name], {
        ...attrs,
        size: props.size,
        strokeWidth: useOrrery?.value ? 1.75 : 2,
        absoluteStrokeWidth: false,
        "aria-hidden": "true",
        focusable: "false",
        "data-workbench-icon": props.name
      });
  }
});
