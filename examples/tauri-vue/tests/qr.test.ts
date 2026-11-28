import { mount } from "@vue/test-utils";
import { GhostIdProvider, ShareCode } from "@ghostdagger/ghostid-vue";
import { h } from "vue";
import { describe, expect, it } from "vitest";
import { createGalleryClient } from "../src/gallery.js";
import { createDeviceLinkQrDataUrl, renderDeviceLinkQrSvg, workbenchQrAdapter } from "../src/qr.js";

const DEVICE_LINK = "ghostid://link/v1/ZXhhbXBsZS1wdWJsaWMtZGV2aWNlLWxpbms";
const DATA_URL_PREFIX = "data:image/svg+xml;charset=utf-8,";

describe("workbench QR adapter", () => {
  it("renders deterministic, local-only SVG for the complete device link", () => {
    const first = renderDeviceLinkQrSvg(DEVICE_LINK);
    const second = renderDeviceLinkQrSvg(DEVICE_LINK);

    expect(first).toBe(second);
    expect(first).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+">/u);
    expect(first).toContain('<rect fill="#ffffff"');
    expect(first).toContain('<path fill="#12171a"');
    expect(first).not.toContain(DEVICE_LINK);
    expect(renderDeviceLinkQrSvg(`${DEVICE_LINK}-other`)).not.toBe(first);

    const dataUrl = createDeviceLinkQrDataUrl(DEVICE_LINK);
    expect(dataUrl.startsWith(DATA_URL_PREFIX)).toBe(true);
    expect(decodeURIComponent(dataUrl.slice(DATA_URL_PREFIX.length))).toBe(first);
  });

  it("receives the headless ShareCode part attribute and renders an accessible image", () => {
    const host = mount(GhostIdProvider, {
      props: {
        client: createGalleryClient(),
        config: { qr: workbenchQrAdapter }
      },
      slots: {
        default: () => h(ShareCode, { value: DEVICE_LINK })
      }
    });

    const qr = host.get('img[data-ghostid-part="qr-code"]');
    expect(qr.attributes("alt")).toBe("QR code for this one-time device link");
    expect(qr.attributes("draggable")).toBe("false");
    expect(qr.attributes("src")?.startsWith(DATA_URL_PREFIX)).toBe(true);
    expect(decodeURIComponent(qr.attributes("src")!.slice(DATA_URL_PREFIX.length))).toBe(
      renderDeviceLinkQrSvg(DEVICE_LINK)
    );

    host.unmount();
  });
});
