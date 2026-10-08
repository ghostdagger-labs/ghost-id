import {
  ArrowRight,
  ChevronRight,
  CircleCheck,
  Download,
  Eye,
  EyeOff,
  Ghost,
  KeyRound,
  Lock,
  Pencil,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Timer,
  Trash2,
  TriangleAlert
} from "lucide-vue-next";
import { defineComponent, h, type ComputedRef, type InjectionKey } from "vue";

/** Application-owned icon adapter; the theme package has no Vue dependency. */
export const orreryIconsKey: InjectionKey<ComputedRef<boolean>> = Symbol("orrery-icons");
export const orreryIcons = {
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
};
// ChooseAction exposes leading icon slots; the adapter also owns the decorative
// trailing chevron without changing the shared screen's behavior or slot contract.
const decorative = (
  icon: typeof Ghost,
  name: string,
  size = 17,
  strokeWidth = 1.75,
  choice = false
) =>
  defineComponent({
    name,
    setup: () => () => [
      h(icon, { size, strokeWidth, "aria-hidden": "true", focusable: "false" }),
      choice
        ? h(ChevronRight, {
            "data-orrery-choice-chevron": "",
            size: 15,
            strokeWidth: 1.75,
            "aria-hidden": "true",
            focusable: "false"
          })
        : null
    ]
  });
export const OrreryMark = decorative(Ghost, "OrreryMark", 30, 2);
export const OrreryCreateIcon = decorative(KeyRound, "OrreryCreateIcon", 17, 1.75, true);
export const OrreryImportIcon = decorative(Download, "OrreryImportIcon", 17, 1.75, true);
export const OrreryLinkIcon = decorative(Smartphone, "OrreryLinkIcon", 17, 1.75, true);
