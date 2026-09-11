import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { flushPromises, mount } from "@vue/test-utils";
import { validateMnemonic } from "@ghostid/core";
import { GhostIdProvider, JoinEnterKey } from "@ghostid/vue";
import { h, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCameraScanner } from "../src/camera.js";
import type { CameraScannerError } from "../src/camera.js";
import { formatSanitizedEvent } from "../src/event-log.js";
import {
  createGalleryClient,
  identityFixture,
  VALID_24_MNEMONIC,
  VALID_MNEMONIC
} from "../src/gallery.js";
import { ENDPOINT_PRESETS, LiveRuntimeCoordinator, type LiveClient } from "../src/live.js";
import App from "../src/App.vue";

const createLiveClientMock = vi.hoisted(() => vi.fn());
vi.mock("../src/live.js", async (importOriginal) => {
  const original = (await importOriginal()) as object;
  return { ...original, createLiveClient: createLiveClientMock };
});

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");

function setGetUserMedia(
  implementation: (constraints: MediaStreamConstraints) => Promise<MediaStream>
) {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn(implementation) }
  });
}

class TestBarcodeDetector {
  static result: readonly { rawValue: string }[] = [];

  async detect(): Promise<readonly { rawValue: string }[]> {
    return TestBarcodeDetector.result;
  }
}

afterEach(() => {
  if (originalMediaDevices) Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
  else Reflect.deleteProperty(navigator, "mediaDevices");
  vi.unstubAllGlobals();
});

beforeEach(() => {
  createLiveClientMock.mockReset();
  TestBarcodeDetector.result = [];
});

describe("Tauri workbench", () => {
  it("uses a published, internally consistent BIP-39 gallery vector", () => {
    expect(VALID_MNEMONIC).toBe(
      "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"
    );
    expect(identityFixture).toMatchObject({
      id: "identity_B690735F6FA658805D17567D9BF43F6F9EB73EFB52D4B3A87492AA05C08DB511",
      fingerprint: "73C5DA0A",
      publicKey: "03D902F35F560E0470C63313C7369168D9D7DF2D49BF295FD9FB7CB109CCEE0494"
    });
    expect(identityFixture.publicProfile?.addresses).toContainEqual({
      chainId: "kaspa:testnet-10",
      address: "kaspatest:qqd6e65yefepe9wk0m9vuxdufxd80sphy67gwwd0vdaumzdt4tc9ssxd5s7gn"
    });
    expect(VALID_24_MNEMONIC.split(" ")).toHaveLength(24);
    expect(VALID_24_MNEMONIC).toMatch(/^abandon(?: abandon){22} art$/u);
    expect(validateMnemonic(VALID_24_MNEMONIC)).toBe(true);
  });

  it("renders the valid published 24-word fixture when that configuration is selected", async () => {
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    await host.get('[data-workbench-part="word-count"]').setValue("24");
    await host.get('[data-workbench-part="gallery-screen"]').setValue("GenerateSeed");
    await host.get('[data-ghostid-part="reveal-toggle"]').trigger("click");

    const words = host.findAll('[data-ghostid-part="seed-word-value"]');
    expect(words).toHaveLength(24);
    expect(words.at(-1)?.text()).toBe("art");
    host.unmount();
  });

  it("never serializes seed, password, or device-link payloads into diagnostics", () => {
    const secrets = [
      VALID_MNEMONIC.split(" "),
      "correct horse battery staple",
      "ghostid://link/v1/session-capability"
    ];
    for (const secret of secrets) {
      const entry = formatSanitizedEvent("continue", secret, new Date("2026-09-11T12:00:00.000Z"));
      expect(entry).toContain("[payload omitted]");
      expect(entry).not.toContain(Array.isArray(secret) ? secret.join(" ") : secret);
    }
  });

  it("keeps the native host core-only and constrains production connectivity", () => {
    const config = JSON.parse(
      readFileSync(resolve(process.cwd(), "src-tauri/tauri.conf.json"), "utf8")
    ) as {
      identifier: string;
      app: {
        withGlobalTauri: boolean;
        windows: readonly { incognito: boolean }[];
        security: { csp: string };
      };
    };
    const capability = JSON.parse(
      readFileSync(resolve(process.cwd(), "src-tauri/capabilities/default.json"), "utf8")
    ) as { permissions: readonly string[] };
    expect(config.identifier).toBe("dev.ghostid.workbench");
    expect(config.app.withGlobalTauri).toBe(false);
    expect(config.app.windows[0]?.incognito).toBe(false);
    expect(config.app.security.csp).toContain("object-src 'none'");
    expect(config.app.security.csp).toContain("ws://127.0.0.1:8787");
    for (const iceSource of [
      "stun://127.0.0.1:3478",
      "stuns://127.0.0.1:3478",
      "turn://127.0.0.1:3478",
      "turns://127.0.0.1:3478"
    ]) {
      expect(config.app.security.csp).toContain(iceSource);
    }
    expect(config.app.security.csp).not.toMatch(/(?:^|\s)(?:stun|stuns|turn|turns):(?:\s|;)/u);
    expect(config.app.security.csp).not.toContain("https:");
    expect(capability.permissions).toEqual(["core:default"]);
  });

  it("offers direct, forced-TURN, and custom endpoint presets and remounts configuration", async () => {
    expect(Object.keys(ENDPOINT_PRESETS)).toEqual(["local-direct", "local-forced-turn", "custom"]);
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    const originalProvider = host.get('[data-ghostid-part="provider"]').element;
    const preset = host.get<HTMLSelectElement>('[data-workbench-part="endpoint-preset"]');
    const relay = host.get<HTMLInputElement>('[data-workbench-part="relay-base-url"]');

    await preset.setValue("local-forced-turn");
    expect(relay.element.value).toBe("http://127.0.0.1:8787");
    expect(host.get('[data-workbench-part="ice-policy-expectation"]').text()).toContain("relay");
    await host.get('[data-workbench-part="apply-configuration"]').trigger("click");
    await flushPromises();
    expect(host.get('[data-ghostid-part="provider"]').element).not.toBe(originalProvider);

    await relay.setValue("http://127.0.0.1:9876");
    expect(preset.element.value).toBe("custom");
    expect(relay.element.value).toBe("http://127.0.0.1:9876");
    host.unmount();
  });

  it("disposes a live runtime exactly once when switching back to gallery", async () => {
    const liveClient = createGalleryClient();
    liveClient.dispose = vi.fn();
    createLiveClientMock.mockResolvedValue({ client: liveClient, flowFactories: {} });
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    await host.get('input[value="live"]').setValue(true);
    await flushPromises();
    expect(createLiveClientMock).toHaveBeenCalledTimes(1);
    expect(host.find('[data-ghostid-part="live-workbench"]').exists()).toBe(true);

    await host.get('input[value="gallery"]').setValue(true);
    await flushPromises();
    expect(liveClient.dispose).toHaveBeenCalledTimes(1);
    expect(host.find('[data-ghostid-part="live-workbench"]').exists()).toBe(false);
    host.unmount();
    expect(liveClient.dispose).toHaveBeenCalledTimes(1);
  });

  it("disposes stale async initializations and retains only the latest live client", async () => {
    const coordinator = new LiveRuntimeCoordinator();
    const staleClient = createGalleryClient();
    staleClient.dispose = vi.fn();
    const currentClient = createGalleryClient();
    currentClient.dispose = vi.fn();
    let resolveStale: ((runtime: LiveClient) => void) | undefined;
    const stale = coordinator.replace(
      () =>
        new Promise<LiveClient>((resolve) => {
          resolveStale = resolve;
        })
    );
    await Promise.resolve();
    expect(resolveStale).toBeTypeOf("function");
    const current = coordinator.replace(async () => ({
      client: currentClient,
      flowFactories: {}
    }));
    resolveStale?.({ client: staleClient, flowFactories: {} });

    await expect(stale).resolves.toBeUndefined();
    await expect(current).resolves.toMatchObject({ client: currentClient });
    expect(staleClient.dispose).toHaveBeenCalledTimes(1);
    expect(currentClient.dispose).not.toHaveBeenCalled();
    expect(coordinator.current).toBe(currentClient);
    await coordinator.dispose();
    expect(currentClient.dispose).toHaveBeenCalledTimes(1);
  });

  it("maps camera denial without requesting microphone access", async () => {
    const getUserMedia = vi.fn(async () => {
      throw new DOMException("Denied", "NotAllowedError");
    });
    setGetUserMedia(getUserMedia);
    vi.stubGlobal("BarcodeDetector", TestBarcodeDetector);

    await expect(createCameraScanner().scan(new AbortController().signal)).rejects.toMatchObject({
      code: "CAMERA_DENIED"
    } satisfies Partial<CameraScannerError>);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: { facingMode: { ideal: "environment" } }
    });
  });

  it("stops camera tracks immediately after a successful QR scan", async () => {
    const stop = vi.fn();
    const stream = new MediaStream();
    Object.defineProperty(stream, "getTracks", {
      value: () => [{ stop } as unknown as MediaStreamTrack]
    });
    setGetUserMedia(async () => stream);
    TestBarcodeDetector.result = [{ rawValue: "ghostid://link/v1/public-value" }];
    vi.stubGlobal("BarcodeDetector", TestBarcodeDetector);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);

    await expect(createCameraScanner().scan(new AbortController().signal)).resolves.toBe(
      "ghostid://link/v1/public-value"
    );
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("keeps the permanent paste fallback usable after camera denial", async () => {
    setGetUserMedia(async () => {
      throw new DOMException("Denied", "NotAllowedError");
    });
    vi.stubGlobal("BarcodeDetector", TestBarcodeDetector);
    const scanError = vi.fn();
    const update = vi.fn();
    const host = mount(GhostIdProvider, {
      props: {
        client: createGalleryClient(),
        config: { scanner: createCameraScanner() }
      },
      slots: {
        default: () =>
          h(JoinEnterKey, {
            modelValue: "",
            onScanError: scanError,
            "onUpdate:modelValue": update
          })
      }
    });

    await host.get('[data-ghostid-part="scan-button"]').trigger("click");
    await flushPromises();
    await nextTick();
    expect(scanError).toHaveBeenCalledWith(expect.objectContaining({ code: "CAMERA_DENIED" }));
    await vi.waitFor(() => {
      expect(host.find('[data-ghostid-part="error-message"]').exists()).toBe(true);
    });
    expect(host.get('[data-ghostid-part="error-message"]').text()).toContain(
      "Camera access was denied"
    );
    const paste = host.get<HTMLTextAreaElement>('[data-ghostid-part="join-value-input"]');
    await paste.setValue("ghostid://link/v1/pasted-value");
    expect(update).toHaveBeenCalledWith("ghostid://link/v1/pasted-value");
    expect(host.find('[data-ghostid-part="join-value-input"]').exists()).toBe(true);
    host.unmount();
  });
});
