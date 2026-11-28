import type { QrAdapter } from "@ghostdagger/ghostid-vue";
import { computed, defineComponent, h, markRaw } from "vue";
import { renderSVG, type QrCodeGenerateSvgOptions } from "uqr";

const QR_DATA_URL_PREFIX = "data:image/svg+xml;charset=utf-8,";
const QR_IMAGE_ALT = "QR code for this one-time device link";
const QR_OPTIONS = Object.freeze({
  border: 4,
  boostEcc: true,
  ecc: "M",
  pixelSize: 1,
  blackColor: "#12171a",
  whiteColor: "#ffffff"
} satisfies QrCodeGenerateSvgOptions);

/** Render the exact public device-link value as a standards-compliant QR SVG. */
export function renderDeviceLinkQrSvg(value: string): string {
  return renderSVG(value, QR_OPTIONS);
}

/** Keep generated SVG out of the HTML parser while still producing a local-only image. */
export function createDeviceLinkQrDataUrl(value: string): string {
  return `${QR_DATA_URL_PREFIX}${encodeURIComponent(renderDeviceLinkQrSvg(value))}`;
}

export const WorkbenchQrCode = markRaw(
  defineComponent({
    name: "GhostIdWorkbenchQrCode",
    inheritAttrs: false,
    props: {
      value: { type: String, required: true }
    },
    setup(props, { attrs }) {
      const source = computed(() => createDeviceLinkQrDataUrl(props.value));

      return () =>
        h("img", {
          ...attrs,
          alt: typeof attrs.alt === "string" ? attrs.alt : QR_IMAGE_ALT,
          decoding: "async",
          draggable: false,
          src: source.value
        });
    }
  })
);

/** Opt-in adapter for the headless Vue provider used by the example app. */
export const workbenchQrAdapter = Object.freeze({
  component: WorkbenchQrCode
}) satisfies QrAdapter;
