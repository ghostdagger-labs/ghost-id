import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { flushPromises, mount } from "@vue/test-utils";
import { createGhostId, MemoryIdentityStore, validateMnemonic } from "@ghostdagger/ghostid-core";
import { GhostIdProvider, JoinEnterKey } from "@ghostdagger/ghostid-vue";
import { h, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCameraScanner } from "../src/camera.js";
import type { CameraScannerError } from "../src/camera.js";
import { formatSanitizedEvent } from "../src/event-log.js";
import {
  identityFixture,
  secondIdentityFixture,
  thirdIdentityFixture,
  VALID_24_MNEMONIC,
  VALID_MNEMONIC
} from "../src/gallery.js";
import { ENDPOINT_PRESETS, LiveRuntimeCoordinator, type LiveClient } from "../src/live.js";
import { buildExperienceUrl, parseWorkbenchLocation } from "../src/windowing.js";
import App from "../src/App.vue";

const createLiveClientMock = vi.hoisted(() => vi.fn());
vi.mock("../src/live.js", async (importOriginal) => {
  const original = (await importOriginal()) as object;
  return { ...original, createLiveClient: createLiveClientMock };
});

// Real coordinator/vault with inexpensive test-only key derivation.
function testClient() {
  return createGhostId({
    appId: "dev.ghostid.workbench.test",
    defaultChainId: "test:chain",
    store: new MemoryIdentityStore(),
    broadcastChannelFactory: () => undefined,
    adapters: [
      {
        chainId: "test:chain",
        derivePublic: async () => ({
          publicKey: new Uint8Array(33),
          address: identityFixture.publicProfile!.addresses[0]!.address,
          path: "test"
        }),
        signMessage: async () => "signed",
        verifyMessage: async () => true
      }
    ],
    keystore: {
      deriver: {
        deriveKey: async (password, salt) =>
          new Uint8Array(
            await crypto.subtle.digest("SHA-256", new Uint8Array([...password, ...salt]))
          )
      }
    },
    linking: { relayUrls: ["ws://localhost:8787/v1/ws"] }
  });
}

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");

function setSurface(
  surface: "configuration" | "ledger" | "pairing" | "gallery",
  values: Readonly<Record<string, string>> = {}
) {
  const params = new URLSearchParams(values);
  if (surface !== "configuration") params.set("surface", surface);
  window.history.replaceState({}, "", `/${params.size ? `?${params}` : ""}`);
}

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
  vi.restoreAllMocks();
  setSurface("configuration");
});

beforeEach(() => {
  createLiveClientMock.mockReset();
  createLiveClientMock.mockImplementation(async () => ({
    client: testClient(),
    flowFactories: {}
  }));
  setSurface("configuration");
  vi.spyOn(window, "open").mockReturnValue({ opener: null } as Window);
  TestBarcodeDetector.result = [];
});

describe("Tauri workbench", () => {
  it("defaults to Ocean and round-trips the v2 accent choices", () => {
    expect(parseWorkbenchLocation("").settings.accent).toBe("ocean");
    for (const accent of ["ocean", "kaspa", "emerald", "aqua"] as const) {
      const { settings } = parseWorkbenchLocation(`?accent=${accent}`);
      expect(settings.accent).toBe(accent);
      const url = buildExperienceUrl(settings, "http://localhost/");
      expect(parseWorkbenchLocation(url.search).settings.accent).toBe(accent);
    }
  });

  it("uses Ocean for old and unrecognized accent URLs", () => {
    for (const accent of ["spruce", "teal", "indigo", "plum", "unknown"]) {
      expect(parseWorkbenchLocation(`?accent=${accent}`).settings.accent).toBe("ocean");
    }
  });

  it("switches Orrery presentation without replacing a live client, provider, or active flow", async () => {
    const client = testClient();
    client.dispose = vi.fn();
    const state = { flow: "create", state: "name-identity", busy: false };
    const unsubscribe = vi.fn();
    const controller = {
      snapshot: () => state,
      subscribe: vi.fn(() => unsubscribe),
      dispose: vi.fn()
    };
    const create = vi.fn(() => controller);
    createLiveClientMock.mockResolvedValue({ client, flowFactories: { create } });
    setSurface("ledger");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    await host
      .findAll(".screen-rail button")
      .find((button) => button.text().includes("Create identity"))!
      .trigger("click");
    await flushPromises();
    const field = host.get('[data-ghostid-part="screen-content"] input');
    await field.setValue("Travel");
    const provider = host.findComponent(GhostIdProvider).vm;
    const live = host.get('[data-ghostid-part="live-workbench"]').element;
    await host.get('input[value="orrery"]').setValue();
    await host.get('input[value="dark"]').setValue();
    expect(host.findComponent(GhostIdProvider).vm).toBe(provider);
    expect(host.get('[data-ghostid-part="live-workbench"]').element).toBe(live);
    expect(createLiveClientMock).toHaveBeenCalledTimes(1);
    expect(client.dispose).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(controller.subscribe).toHaveBeenCalledTimes(2);
    expect(controller.dispose).not.toHaveBeenCalled();
    expect(unsubscribe).not.toHaveBeenCalled();
    expect((field.element as HTMLInputElement).value).toBe("Travel");
    expect(new URL(window.location.href).searchParams.get("themeName")).toBe("orrery");
    expect(host.get('[data-ghostid-part="provider"]').attributes()).toMatchObject({
      "data-ghostid-theme": "orrery",
      "data-ghostid-color-scheme": "dark"
    });
    host.unmount();
  });

  it("keeps edited gallery input and uses theme terminology until explicitly overridden", async () => {
    setSurface("gallery", { screenName: "NameIdentity" });
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    const input = host.get('[data-ghostid-part="screen-content"] input');
    await input.setValue("Travel");
    await host.get('input[value="orrery"]').setValue();
    expect(host.get('[data-ghostid-part="screen-description"]').text()).toContain("wallets");
    expect(host.get('[data-ghostid-part="screen-content"] input').element).toBe(input.element);
    expect((input.element as HTMLInputElement).value).toBe("Travel");
    const terminologySelect = host
      .findAll("select")
      .find((select) => select.find('option[value="profile"]').exists())!;
    await terminologySelect.setValue("profile");
    expect(host.get('[data-ghostid-part="screen-description"]').text()).toContain("profiles");
    host.unmount();
  });

  it("starts in a configuration-only window and opens Ledger Desk separately", async () => {
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    expect(host.find(".app-titlebar").exists()).toBe(false);
    expect(host.find(".preview-titlebar").exists()).toBe(false);
    expect(host.get("h1").text()).toBe("Configure Ledger Desk");
    expect(host.get<HTMLInputElement>('input[value="place"]').element.checked).toBe(true);
    expect(createLiveClientMock).not.toHaveBeenCalled();

    await host.get('[data-workbench-part="apply-configuration"]').trigger("click");
    await flushPromises();
    expect(window.open).toHaveBeenCalledTimes(1);
    const launchedUrl = new URL(vi.mocked(window.open).mock.calls[0]![0] as string);
    expect(launchedUrl.searchParams.get("surface")).toBe("ledger");
    expect(launchedUrl.searchParams.get("verification")).toBe("place");
    expect(createLiveClientMock).not.toHaveBeenCalled();
    expect(host.find('[data-ghostid-part="live-workbench"]').exists()).toBe(false);
    expect(host.get(".workbench-shell").attributes("data-route")).toBe("root");
    expect(
      host.get('[data-workbench-part="apply-configuration"]').attributes("data-launch-state")
    ).toBe("opened");
    host.unmount();
  });

  it("mounts the production-style GhostID host only in a Ledger Desk window", async () => {
    setSurface("ledger");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    expect(createLiveClientMock).toHaveBeenCalledTimes(1);
    expect(host.get(".workbench-shell").attributes("data-route")).toBe("experience");
    expect(host.find('[data-ghostid-part="live-workbench"]').exists()).toBe(true);
    expect(host.find(".ledger-home__preferences").exists()).toBe(false);
    host.unmount();
  });

  it("shows a compact authenticated address without changing its canonical value", async () => {
    const client = testClient();
    await client.vault.createIdentity({
      mnemonic: VALID_MNEMONIC,
      password: "correct horse battery staple! 2026",
      label: "Main"
    });
    createLiveClientMock.mockResolvedValueOnce({ client, flowFactories: {} });
    setSurface("ledger");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    const fullAddress = identityFixture.publicProfile?.addresses[0]?.address;
    const address = host.get(".ledger-home__identity code");
    expect(address.text()).toBe("kaspa:qqd6e65y…3qt0lqeh");
    expect(address.attributes("title")).toBe(fullAddress);
    expect(address.attributes("aria-label")).toBe(fullAddress);
    const settings = host.get<HTMLButtonElement>(".ledger-home__preferences");
    expect(settings.attributes("aria-label")).toBe("Manage identity");
    expect(settings.attributes("aria-expanded")).toBe("false");
    expect(
      Array.from(host.get(".ledger-home__bar").element.children).map((element) => element.className)
    ).toEqual(["ledger-home__preferences", "ledger-home__wordmark", "ledger-home__session"]);

    await settings.trigger("click");
    await flushPromises();
    const modal = host.get<HTMLElement>('[role="dialog"][aria-label="Manage identity"]');
    expect(host.find('[data-app-screen="authenticated"]').exists()).toBe(true);
    expect(host.get('[data-app-screen="authenticated"]').attributes("inert")).toBe("");
    expect(modal.attributes("aria-modal")).toBe("true");
    expect(host.find('[data-ghostid-part="identity-home"]').exists()).toBe(true);
    expect(
      modal
        .findAll('[data-ghostid-part="management-actions"] > button')
        .map((button) => button.attributes("data-ghostid-part"))
    ).toEqual([
      "link-device-action",
      "rename-action",
      "change-password-action",
      "auto-lock-action",
      "reveal-seed-action"
    ]);
    expect(settings.attributes("aria-expanded")).toBe("true");
    expect(modal.element.contains(document.activeElement)).toBe(true);

    await modal.trigger("keydown", { key: "Escape" });
    await flushPromises();
    expect(host.find('[role="dialog"][aria-label="Manage identity"]').exists()).toBe(false);
    expect(settings.attributes("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(settings.element);

    await settings.trigger("click");
    await flushPromises();
    await host.get(".ledger-home__modal-layer").trigger("pointerdown");
    await flushPromises();
    expect(host.find('[role="dialog"][aria-label="Manage identity"]').exists()).toBe(false);
    host.unmount();
  });

  it("keeps configuration visible and reports a blocked browser window", async () => {
    vi.mocked(window.open).mockReturnValueOnce(null);
    const host = mount(App, { attachTo: document.body });

    await host.get('[data-workbench-part="apply-configuration"]').trigger("click");
    await flushPromises();

    expect(host.get('[role="alert"]').text()).toContain("Allow pop-ups");
    expect(host.get(".workbench-shell").attributes("data-route")).toBe("root");
    expect(
      host.get('[data-workbench-part="apply-configuration"]').attributes("data-launch-state")
    ).toBe("error");
    host.unmount();
  });

  it("uses Place by default and safely rejects malformed window settings", () => {
    expect(parseWorkbenchLocation("").settings.verification).toBe("place");
    expect(
      parseWorkbenchLocation(
        "?surface=ledger&verification=invalid&wordCount=36&account=-1&addressIndex=2.5"
      )
    ).toEqual(
      expect.objectContaining({
        surface: "ledger",
        settings: expect.objectContaining({
          verification: "place",
          wordCount: 12,
          account: 0,
          addressIndex: 0
        })
      })
    );
  });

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
    expect(
      [identityFixture, secondIdentityFixture, thirdIdentityFixture].map(({ label }) => label)
    ).toEqual(["Main Identity", "Cold Storage", "Studio Treasury"]);
    expect(
      new Set([identityFixture, secondIdentityFixture, thirdIdentityFixture].map(({ id }) => id))
        .size
    ).toBe(3);
  });

  it("renders the valid published 24-word fixture when that configuration is selected", async () => {
    setSurface("gallery", { wordCount: "24", screenName: "GenerateSeed" });
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    await host.get('[data-ghostid-part="reveal-toggle"]').trigger("click");

    const words = host.findAll('[data-ghostid-part="seed-word-value"]');
    expect(words).toHaveLength(24);
    expect(words.at(-1)?.text()).toBe("art");
    host.unmount();
  });

  it("keeps the prototype's complete welcome actions in gallery mode", async () => {
    setSurface("gallery");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    expect(host.get('[data-ghostid-part="continue-button"]').text()).toBe("Get started");
    expect(host.get('[data-ghostid-part="link-existing-button"]').text()).toBe(
      "Link an existing identity"
    );

    await host.get('[data-ghostid-part="link-existing-button"]').trigger("click");
    expect(host.find('[data-ghostid-part="join-enter-key"]').exists()).toBe(true);
    host.unmount();
  });

  it("uses the correct plural for identity terminology", async () => {
    setSurface("gallery", { screenName: "EnterPassword", terminology: "identity" });
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    expect(host.get('[data-ghostid-part="all-identities-button"]').text()).toBe("All identities");
    expect(host.text()).not.toContain("identitys");
    host.unmount();
  });

  it("exposes the complete prototype linking rail with accurate step metadata", async () => {
    setSurface("gallery");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    const screen = host.get<HTMLSelectElement>('[data-workbench-part="gallery-screen"]');
    for (const [name, label] of [
      ["ShareStart", "Sharing device · step 1 of 4"],
      ["ShareCode", "Sharing device · step 2 of 4"],
      ["ReviewDevice", "Sharing device · step 3 of 4"],
      ["JoinEnterKey", "New device · step 1 of 4"],
      ["JoinCompareWords", "New device · step 2 of 4"],
      ["JoinUnlock", "New device · step 4 of 4"]
    ] as const) {
      await screen.setValue(name);
      expect(host.get('[data-ghostid-part="step-indicator"]').text()).toBe(label);
    }

    await screen.setValue("AwaitingDevice");
    expect(host.find('[data-ghostid-part="awaiting-device"]').exists()).toBe(true);
    expect(host.find('[data-ghostid-part="step-indicator"]').exists()).toBe(false);
    expect(host.get('[data-ghostid-part="session-countdown"]').attributes()).toMatchObject({
      "data-remaining-seconds": "272"
    });
    expect(
      host
        .findAll(".screen-rail button")
        .some((button) => button.text().includes("Awaiting device"))
    ).toBe(true);

    await screen.setValue("ReviewDevice");
    expect(host.get('[data-ghostid-part="peer-name"]').text()).toBe("Maria's iPhone 15");
    expect(host.get('[data-ghostid-part="peer-app"]').text()).toBe("Ledger Desk 0.4.2");
    expect(host.get('[data-ghostid-part="peer-receives"]').text()).toBe(
      "Main Identity — full copy"
    );
    expect(host.find('[data-ghostid-part="peer-context"]').exists()).toBe(false);

    await screen.setValue("SelectIdentity");
    expect(
      host.findAll('[data-ghostid-part="identity-name"]').map((identity) => identity.text())
    ).toEqual(["Main Identity", "Cold Storage", "Studio Treasury"]);

    await screen.setValue("Transferring");
    expect(host.get('[data-ghostid-part="transfer-progress"]').attributes("value")).toBe("64");
    expect(host.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "Sending your encrypted identity"
    );
    expect(host.get('[data-ghostid-part="transfer-progress-label"]').text()).toBe(
      "Sending encrypted identity"
    );

    await screen.setValue("JoinConnecting");
    expect(host.get('[data-ghostid-part="transfer-progress"]').attributes("value")).toBe("64");
    expect(host.get('[data-ghostid-part="screen-title"]').text()).toBe("Connecting securely");
    expect(host.get('[data-ghostid-part="transfer-progress-label"]').text()).toBe(
      "Connecting securely"
    );
    host.unmount();
  });

  it("includes the prototype boot and edge-case gallery surfaces", async () => {
    setSurface("gallery");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    const screen = host.get<HTMLSelectElement>('[data-workbench-part="gallery-screen"]');

    expect(screen.findAll("option").map((option) => option.attributes("value"))).toEqual(
      expect.arrayContaining(["Boot", "CorruptKeystore", "LinkTimeout"])
    );
    await screen.setValue("Boot");
    expect(host.get('[data-ghostid-part="boot"]').text()).toContain("Loading identities");
    await screen.setValue("CorruptKeystore");
    expect(host.get('[data-ghostid-part="screen-title"]').text()).toBe("Can't read this identity");
    expect(host.find('svg[data-workbench-icon="warning"]').exists()).toBe(true);
    await screen.setValue("LinkTimeout");
    expect(host.get('[data-ghostid-part="screen-title"]').text()).toBe("Link timed out");
    expect(host.get('[data-ghostid-part="retry-button"]').text()).toBe("New code");
    expect(host.find('svg[data-workbench-icon="timer"]').exists()).toBe(true);
    host.unmount();
  });

  it("offers distinct password-gate and authenticated seed gallery states", async () => {
    setSurface("gallery");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    const screen = host.get<HTMLSelectElement>('[data-workbench-part="gallery-screen"]');
    await screen.setValue("RevealSeedGate");
    expect(host.find('[data-ghostid-part="fresh-password-requirement"]').exists()).toBe(true);
    expect(host.find('[data-ghostid-part="seed-word-value"]').exists()).toBe(false);

    await screen.setValue("RevealSeedShown");
    expect(host.findAll('[data-ghostid-part="seed-word-value"]')).toHaveLength(12);
    expect(
      host
        .findAll(".screen-rail button")
        .some((button) => button.text().includes("Reveal seed · gate"))
    ).toBe(true);
    expect(
      host
        .findAll(".screen-rail button")
        .some((button) => button.text().includes("Reveal seed · shown"))
    ).toBe(true);
    host.unmount();
  });

  it("fills headless icon slots with deterministic prototype Lucide icons", async () => {
    setSurface("gallery", { unlock: "focus" });
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    const screen = host.get<HTMLSelectElement>('[data-workbench-part="gallery-screen"]');
    const state = host.get<HTMLSelectElement>('[data-workbench-part="gallery-state"]');
    await screen.setValue("ShareResult");
    await state.setValue("success");
    expect(host.find('svg[data-workbench-icon="success"]').exists()).toBe(true);
    await state.setValue("error");
    expect(host.find('svg[data-workbench-icon="warning"]').exists()).toBe(true);
    await state.setValue("normal");

    await screen.setValue("JoinEnterKey");
    expect(host.find('svg[data-workbench-icon="scan"]').exists()).toBe(true);

    await screen.setValue("GenerateSeed");
    expect(host.find('svg[data-workbench-icon="reveal"]').exists()).toBe(true);
    await host.get('[data-ghostid-part="reveal-toggle"]').trigger("click");
    expect(host.find('svg[data-workbench-icon="hide"]').exists()).toBe(true);

    await screen.setValue("BackupPrompt");
    expect(host.findAll('svg[data-ghostid-part="notice-icon"]')).toHaveLength(3);
    for (const icon of ["warning", "hide", "key"]) {
      expect(host.find(`svg[data-workbench-icon="${icon}"]`).exists()).toBe(true);
    }

    await screen.setValue("SelectIdentity");
    expect(host.find('svg[data-workbench-icon="chevron"]').exists()).toBe(true);

    await screen.setValue("EnterPassword");
    expect(host.find('svg[data-workbench-icon="lock"]').exists()).toBe(true);
    expect(host.find('svg[data-workbench-icon="arrow"]').exists()).toBe(true);

    await screen.setValue("IdentityHome");
    for (const icon of ["rename", "key", "timer", "reveal", "chevron", "shield", "lock"]) {
      expect(host.find(`svg[data-workbench-icon="${icon}"]`).exists()).toBe(true);
    }
    expect(host.find('svg[data-workbench-icon="trash"]').exists()).toBe(false);

    await screen.setValue("RevealSeedGate");
    expect(host.find('svg[data-ghostid-part="reveal-icon"]').exists()).toBe(true);
    await screen.setValue("RevealSeedShown");
    expect(host.find('svg[data-ghostid-part="hide-icon"]').exists()).toBe(true);
    host.unmount();
  });

  it("uses the prototype's four auto-lock cards and selects the inherited app policy", async () => {
    setSurface("gallery");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    await host
      .get<HTMLSelectElement>('[data-workbench-part="gallery-screen"]')
      .setValue("AutoLockSettings");

    const options = host.findAll('[data-ghostid-part="auto-lock-option"]');
    expect(
      options.map((option) => option.get('[data-ghostid-part="auto-lock-option-label"]').text())
    ).toEqual(["After 5 minutes", "After 15 minutes", "After 30 minutes", "Never, until I quit"]);
    expect(
      options.findIndex(
        (option) => option.get<HTMLInputElement>('input[type="radio"]').element.checked
      )
    ).toBe(1);
    host.unmount();
  });

  it("keeps password and auto-lock gallery controls fully controlled", async () => {
    setSurface("gallery");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    const screen = host.get<HTMLSelectElement>('[data-workbench-part="gallery-screen"]');

    await screen.setValue("EnterPassword");
    await host.get('[data-ghostid-part="password-input"]').setValue("unlock locally");
    expect(host.get<HTMLInputElement>('[data-ghostid-part="password-input"]').element.value).toBe(
      "unlock locally"
    );

    await screen.setValue("JoinUnlock");
    await host.get('[data-ghostid-part="password-input"]').setValue("finish import");
    expect(host.get<HTMLInputElement>('[data-ghostid-part="password-input"]').element.value).toBe(
      "finish import"
    );

    await screen.setValue("AutoLockSettings");
    const choices = host.findAll<HTMLInputElement>('[data-ghostid-part="auto-lock-radio"]');
    await choices[0]!.setValue(true);
    expect(choices[0]!.element.checked).toBe(true);
    expect(choices[1]!.element.checked).toBe(false);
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
        windows: readonly { height: number; incognito: boolean; title: string; width: number }[];
        security: { csp: string };
      };
    };
    const capability = JSON.parse(
      readFileSync(resolve(process.cwd(), "src-tauri/capabilities/default.json"), "utf8")
    ) as { permissions: readonly string[]; windows: readonly string[] };
    const experienceCapability = JSON.parse(
      readFileSync(resolve(process.cwd(), "src-tauri/capabilities/experience.json"), "utf8")
    ) as { permissions: readonly string[]; windows: readonly string[] };
    expect(config.identifier).toBe("dev.ghostid.workbench");
    expect(config.app.windows[0]?.title).toBe("GhostID Workbench Configuration");
    expect(config.app.windows[0]).toMatchObject({ label: "main", width: 860, height: 720 });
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
    expect(capability.windows).toEqual(["main"]);
    expect(capability.permissions).toEqual([
      "core:default",
      "core:webview:allow-create-webview-window"
    ]);
    expect(experienceCapability.windows).toEqual(["ledger-*", "pairing-*", "gallery-*"]);
    expect(experienceCapability.permissions).toEqual([
      "core:default",
      "core:window:allow-set-focus"
    ]);
  });

  it("serializes direct, forced-TURN, and custom endpoint settings into new windows", async () => {
    expect(Object.keys(ENDPOINT_PRESETS)).toEqual(["local-direct", "local-forced-turn", "custom"]);
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    const preset = host.get<HTMLSelectElement>('[data-workbench-part="endpoint-preset"]');
    const relay = host.get<HTMLInputElement>('[data-workbench-part="relay-base-url"]');

    await preset.setValue("local-forced-turn");
    expect(relay.element.value).toBe("http://127.0.0.1:8787");
    expect(host.get('[data-workbench-part="ice-policy-expectation"]').text()).toContain("relay");
    await host.get('[data-workbench-part="apply-configuration"]').trigger("click");
    await flushPromises();
    let launched = new URL(vi.mocked(window.open).mock.calls.at(-1)![0] as string);
    expect(launched.searchParams.get("endpointPreset")).toBe("local-forced-turn");

    await relay.setValue("http://127.0.0.1:9876");
    expect(preset.element.value).toBe("custom");
    expect(relay.element.value).toBe("http://127.0.0.1:9876");
    await host.get('[data-workbench-part="apply-configuration"]').trigger("click");
    await flushPromises();
    launched = new URL(vi.mocked(window.open).mock.calls.at(-1)![0] as string);
    expect(launched.searchParams.get("endpointPreset")).toBe("custom");
    expect(launched.searchParams.get("relayBaseUrl")).toBe("http://127.0.0.1:9876");
    host.unmount();
  });

  it("runs the pairing lab as two real clients with isolated durable device scopes", async () => {
    setSurface("pairing");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    expect(createLiveClientMock).toHaveBeenCalledTimes(2);
    expect(createLiveClientMock.mock.calls.map(([settings]) => settings)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ storageScope: "device-a", deviceName: "Workbench device A" }),
        expect.objectContaining({ storageScope: "device-b", deviceName: "Workbench device B" })
      ])
    );
    expect(host.findAll('[data-ghostid-part="provider"]')).toHaveLength(2);
    expect(host.findAll('[data-ghostid-part="live-workbench"]')).toHaveLength(2);
    host.unmount();
  });

  it.each([0, 1])("rolls back the other pairing runtime when device %i fails", async (failure) => {
    const survivor = testClient();
    survivor.dispose = vi.fn();
    let call = 0;
    createLiveClientMock.mockImplementation(async () => {
      const index = call++;
      if (index === failure) throw new Error("Expected isolated initialization failure");
      return { client: survivor, flowFactories: {} };
    });
    setSurface("pairing");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();

    await vi.waitFor(() => expect(survivor.dispose).toHaveBeenCalledTimes(1));
    expect(host.findAll('[data-ghostid-part="provider"]')).toHaveLength(0);
    expect(host.get('[role="alert"]').text()).toContain("Expected isolated initialization failure");
    host.unmount();
  });

  it("disposes a live runtime exactly once when its Ledger Desk window unmounts", async () => {
    const liveClient = testClient();
    liveClient.dispose = vi.fn();
    createLiveClientMock.mockResolvedValue({ client: liveClient, flowFactories: {} });
    setSurface("ledger");
    const host = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(createLiveClientMock).toHaveBeenCalledTimes(1);
    expect(host.find('[data-ghostid-part="live-workbench"]').exists()).toBe(true);

    host.unmount();
    await flushPromises();
    expect(liveClient.dispose).toHaveBeenCalledTimes(1);
  });

  it("disposes stale async initializations and retains only the latest live client", async () => {
    const coordinator = new LiveRuntimeCoordinator();
    const staleClient = testClient();
    staleClient.dispose = vi.fn();
    const currentClient = testClient();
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
        client: testClient(),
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
