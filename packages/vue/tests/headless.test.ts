import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref, type Component, type VNodeChild } from "vue";
import { describe, expect, it, vi } from "vitest";
import {
  ChangePassword,
  ChooseAction,
  CreateIdentityFlowHost,
  CreatePassword,
  EnterPassword,
  GenerateSeed,
  GhostIdProvider,
  JoinCompareWords,
  JoinEnterKey,
  JoinIdentityFlowHost,
  JoinUnlock,
  NameIdentity,
  RestoreIdentityFlowHost,
  RestoreSeed,
  RevealSeed,
  ReviewDevice,
  ShareIdentityFlowHost,
  UnlockFlowHost,
  VerifySeed,
  Welcome,
  resolveGhostIdUiConfig,
  useGhostId,
  useIdentities,
  useIdentity,
  type FlowControllerLike,
  type GhostIdClientLike,
  type GhostIdUiConfig
} from "../src/index.js";

const WORDS = [
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "about"
] as const;

const IDENTITY = {
  id: "identity_test",
  label: "Test identity",
  fingerprint: "73C5DA0A",
  locked: true
};

function client(name: string): GhostIdClientLike<{ name: string }> {
  return {
    vault: {
      listIdentities: async () => [],
      getIdentity: async () => {
        throw new Error("missing");
      },
      renameIdentity: async () => undefined,
      changePassword: async () => undefined,
      revealMnemonic: async () => "",
      deleteIdentity: async () => undefined,
      setAutoLockPolicy: async () => undefined,
      lock: async () => undefined
    },
    snapshot: () => ({ name }),
    subscribe: () => () => undefined,
    recordActivity: () => undefined,
    dispose: () => undefined
  };
}

function mountScreen(
  component: Component,
  props: Record<string, unknown> = {},
  config: GhostIdUiConfig = {},
  slots?: Record<string, (scope: Record<string, unknown>) => VNodeChild>
): VueWrapper {
  return mount(GhostIdProvider, {
    attachTo: document.body,
    props: { client: client("screen"), config },
    slots: { default: () => h(component, props, slots) }
  });
}

function passwordAssessment(value: string) {
  return { valid: value.length >= 12, score: value.length >= 12 ? 4 : 1 };
}

describe("headless Vue contract", () => {
  it("keeps configuration provider-scoped and immutable", () => {
    const Probe = defineComponent({
      setup() {
        const context = useGhostId<{ name: string }>();
        return () => h("output", `${context.snapshot.value.name}:${context.config.seedReveal}`);
      }
    });
    const firstConfig = {
      seedReveal: "sheet" as "grid" | "sheet" | "one-at-a-time"
    };
    const first = mount(GhostIdProvider, {
      props: { client: client("one"), config: firstConfig },
      slots: { default: () => h(Probe) }
    });
    const second = mount(GhostIdProvider, {
      props: { client: client("two"), config: { seedReveal: "one-at-a-time" } },
      slots: { default: () => h(Probe) }
    });

    firstConfig.seedReveal = "grid";
    expect(first.text()).toContain("one:sheet");
    expect(second.text()).toContain("two:one-at-a-time");
    expect(first.find('[data-ghostid-part="provider"]').attributes("style")).toBeUndefined();
  });

  it("keeps identity composables current across client events and reactive identity changes", async () => {
    const second = { ...IDENTITY, id: "identity_second", label: "Second identity" };
    let records = [IDENTITY];
    const listeners = new Set<(snapshot: { name: string }, event?: unknown) => void>();
    const unsubscribe = vi.fn();
    const scopedClient = client("reactive");
    scopedClient.vault.listIdentities = async () => records;
    scopedClient.vault.getIdentity = async (id: string) => {
      const match = records.find((identity) => identity.id === id);
      if (!match) throw new Error("missing");
      return match;
    };
    scopedClient.subscribe = (listener) => {
      listeners.add(listener);
      listener({ name: "reactive" });
      return () => {
        listeners.delete(listener);
        unsubscribe();
      };
    };

    const Probe = defineComponent({
      setup() {
        const selected = ref(IDENTITY.id);
        const inventory = useIdentities();
        const identity = useIdentity(selected);
        return () =>
          h("div", [
            h(
              "output",
              { "data-inventory": "" },
              inventory.identities.value.map(({ label }) => label).join(",")
            ),
            h("output", { "data-current": "" }, identity.summary.value?.label ?? "missing"),
            h("button", { onClick: () => (selected.value = second.id) }, "Select second")
          ]);
      }
    });
    const host = mount(GhostIdProvider, {
      props: { client: scopedClient },
      slots: { default: () => h(Probe) }
    });
    await flushPromises();
    expect(host.get("[data-inventory]").text()).toBe("Test identity");
    expect(host.get("[data-current]").text()).toBe("Test identity");

    records = [IDENTITY, second];
    for (const listener of [...listeners]) listener({ name: "reactive" });
    await flushPromises();
    expect(host.get("[data-inventory]").text()).toContain("Second identity");
    await host.get("button").trigger("click");
    await flushPromises();
    expect(host.get("[data-current]").text()).toBe("Second identity");

    host.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(3);
  });

  it("clones immutable auto-lock configuration without freezing consumer objects", () => {
    const policy = { mode: "duration" as const, durationMs: 60_000, resetOnActivity: true };
    const option = { label: "One minute", policy };
    const resolved = resolveGhostIdUiConfig({ autoLockOptions: [option] });

    option.label = "Changed externally";
    policy.durationMs = 120_000;
    expect(resolved.autoLockOptions[0]).toEqual({
      label: "One minute",
      policy: { mode: "duration", durationMs: 60_000, resetOnActivity: true }
    });
    expect(Object.isFrozen(option)).toBe(false);
    expect(Object.isFrozen(resolved.autoLockOptions[0])).toBe(true);
  });

  it("applies every behavior variant and lets component props override the provider", async () => {
    for (const variant of ["grid", "sheet", "one-at-a-time"] as const) {
      const host = mountScreen(GenerateSeed, { words: WORDS }, { seedReveal: variant });
      await host.get('[data-ghostid-part="reveal-toggle"]').trigger("click");
      expect(host.get('[data-ghostid-part="seed-grid"]').attributes("data-variant")).toBe(variant);
      host.unmount();
    }

    for (const variant of ["type", "place"] as const) {
      const host = mountScreen(
        VerifySeed,
        { modelValue: WORDS, verificationResult: false, verificationAttempts: 1 },
        { verification: variant }
      );
      expect(host.get('[data-ghostid-part="verification-status"]').attributes("data-variant")).toBe(
        variant
      );
      host.unmount();
    }

    for (const variant of ["card", "split", "focus"] as const) {
      const host = mountScreen(
        EnterPassword,
        { identity: IDENTITY, modelValue: "" },
        { unlock: variant }
      );
      expect(host.get('[data-ghostid-part="unlock-form"]').attributes("data-variant")).toBe(
        variant
      );
      host.unmount();
    }

    const override = mountScreen(
      GenerateSeed,
      { words: WORDS, variant: "one-at-a-time" },
      { seedReveal: "sheet" }
    );
    await override.get('[data-ghostid-part="reveal-toggle"]').trigger("click");
    expect(override.get('[data-ghostid-part="seed-grid"]').attributes("data-variant")).toBe(
      "one-at-a-time"
    );
    override.unmount();

    const verificationOverride = mountScreen(
      VerifySeed,
      { modelValue: WORDS, variant: "type" },
      { verification: "place" }
    );
    expect(
      verificationOverride
        .get('[data-ghostid-part="verification-status"]')
        .attributes("data-variant")
    ).toBe("type");
    verificationOverride.unmount();

    const unlockOverride = mountScreen(
      EnterPassword,
      { identity: IDENTITY, modelValue: "", variant: "card" },
      { unlock: "split" }
    );
    expect(unlockOverride.get('[data-ghostid-part="unlock-form"]').attributes("data-variant")).toBe(
      "card"
    );
    unlockOverride.unmount();
  });

  it("applies terminology and copy overrides without module-global state", () => {
    const config: GhostIdUiConfig = {
      terminology: { identity: "account", identities: "accounts" },
      copy: {
        welcomeTitle: "Private access starts here",
        actions: { create: "Make an account", continue: "Proceed privately" }
      }
    };
    const welcome = mountScreen(Welcome, {}, config);
    expect(welcome.text()).toContain("Private access starts here");
    expect(welcome.get('[data-ghostid-part="continue-button"]').text()).toBe("Proceed privately");
    welcome.unmount();

    const choose = mountScreen(ChooseAction, {}, config);
    expect(choose.text()).toContain("Add an account");
    expect(choose.get('[data-ghostid-part="create-action"]').text()).toBe("Make an account");
    choose.unmount();
  });

  it("supports scoped slots while preserving semantic named parts", () => {
    const host = mountScreen(
      ReviewDevice,
      { words: ["alpha", "bravo", "cactus", "daring"], peer: { name: "Laptop" } },
      {},
      {
        word: ({ word, index }) =>
          h("strong", { "data-test-word": String(index) }, `secure-${String(word)}`),
        confirmation: () =>
          h("span", { "data-test-confirmation": "custom" }, "I compared both displays.")
      }
    );

    expect(host.findAll('[data-ghostid-part="sas-word"]')).toHaveLength(4);
    expect(host.findAll("[data-test-word]").map((word) => word.text())).toEqual([
      "secure-alpha",
      "secure-bravo",
      "secure-cactus",
      "secure-daring"
    ]);
    expect(host.get('[data-test-confirmation="custom"]').text()).toContain("both displays");
    expect(host.get('[data-ghostid-part="review-device"]').attributes("data-state")).toBe("active");
    host.unmount();
  });

  it("exposes stable state attributes, alert semantics, and no brand styles", () => {
    const host = mountScreen(Welcome, { error: "Controlled failure" });
    const screen = host.get('[data-ghostid-part="welcome"]');
    expect(screen.attributes("data-state")).toBe("error");
    expect(screen.attributes("aria-labelledby")).toBeTruthy();
    expect(screen.attributes("style")).toBeUndefined();
    expect(host.get('[data-ghostid-part="error-message"]').attributes("role")).toBe("alert");
    expect(host.get('[data-ghostid-part="screen-title"]').element.tagName).toBe("H2");
    expect(host.get('[data-ghostid-part="screen-actions"]').element.tagName).toBe("FOOTER");
    host.unmount();
  });

  it("never enables SAS approval before explicit affirmation", async () => {
    const host = mountScreen(ReviewDevice, {
      words: ["alpha", "bravo", "cactus", "daring"],
      peer: { name: "Laptop", app: "Example" }
    });
    const approve = host.get('[data-ghostid-part="approve-button"]');
    expect(approve.attributes("disabled")).toBeDefined();
    await host.get('[data-ghostid-part="sas-confirmation"] input').setValue(true);
    expect(approve.attributes("disabled")).toBeUndefined();
    host.unmount();
  });

  it("hides generated words until reveal and requires a backup acknowledgement", async () => {
    const host = mountScreen(GenerateSeed, { words: WORDS });
    expect(host.find('[data-ghostid-part="seed-word-value"]').exists()).toBe(false);
    expect(host.get('[data-ghostid-part="continue-button"]').attributes("disabled")).toBeDefined();
    await host.get('[data-ghostid-part="reveal-toggle"]').trigger("click");
    expect(host.find('[data-ghostid-part="seed-word-value"]').exists()).toBe(true);
    expect(host.get('[data-ghostid-part="continue-button"]').attributes("disabled")).toBeDefined();
    await host.get('[data-ghostid-part="backup-acknowledgement"] input').setValue(true);
    expect(
      host.get('[data-ghostid-part="continue-button"]').attributes("disabled")
    ).toBeUndefined();
    host.unmount();
  });

  it("reports wordlist validity during entry but keeps positions private after a failed phrase", async () => {
    const attemptedWords = ["not-a-bip39-word", ...WORDS.slice(1)];
    const host = mountScreen(VerifySeed, {
      modelValue: attemptedWords,
      validateWord: (word: string) => WORDS.includes(word as (typeof WORDS)[number]),
      verify: () => false
    });

    expect(
      host.findAll('[data-ghostid-part="seed-input-item"]')[0]?.attributes("data-invalid")
    ).toBe("true");
    await host.get('[data-ghostid-part="verify-button"]').trigger("click");
    await flushPromises();
    expect(host.get('[data-ghostid-part="verification-status"]').attributes("data-state")).toBe(
      "error"
    );
    expect(
      host
        .findAll('[data-ghostid-part="seed-input-item"]')
        .map((item) => item.attributes("data-match"))
    ).toEqual(Array.from({ length: 12 }, () => "unknown"));
    host.unmount();
  });

  it("distributes a pasted phrase and keeps restore fields masked initially", async () => {
    const update = vi.fn();
    const host = mountScreen(RestoreSeed, {
      modelValue: Array.from({ length: 12 }, () => ""),
      validatePhrase: () => false,
      "onUpdate:modelValue": update
    });
    const input = host.get('[data-ghostid-part="seed-word-input"]');
    expect(input.attributes("type")).toBe("password");
    expect(input.attributes("autocomplete")).toBe("off");
    expect(input.attributes("spellcheck")).toBe("false");
    const clipboardData = {
      getData: () =>
        "abandon ability able about above absent absorb abstract absurd abuse access accident"
    };
    await input.trigger("paste", { clipboardData });
    await nextTick();
    expect(update).toHaveBeenCalledWith(clipboardData.getData().split(" "));
    host.unmount();
  });

  it("uses native form submission, focus, and pressed-state semantics", async () => {
    const name = mountScreen(NameIdentity, { modelValue: "" });
    const nameComponent = name.getComponent(NameIdentity);
    await name.get('[data-ghostid-part="name-form"]').trigger("submit");
    expect(nameComponent.emitted("continue")).toBeUndefined();
    name.unmount();

    const named = mountScreen(NameIdentity, { modelValue: "  Primary  " });
    const namedComponent = named.getComponent(NameIdentity);
    await named.get('[data-ghostid-part="name-form"]').trigger("submit");
    expect(namedComponent.emitted("continue")).toEqual([["Primary"]]);
    named.unmount();

    const unlock = mountScreen(EnterPassword, {
      identity: IDENTITY,
      modelValue: "secret passphrase"
    });
    const input = unlock.get<HTMLInputElement>('[data-ghostid-part="password-input"]');
    input.element.focus();
    expect(document.activeElement).toBe(input.element);
    const reveal = unlock.get('[data-ghostid-part="reveal-toggle"]');
    expect(reveal.attributes("aria-pressed")).toBe("false");
    await reveal.trigger("click");
    expect(reveal.attributes("aria-pressed")).toBe("true");
    expect(input.attributes("type")).toBe("text");
    unlock.unmount();
  });

  it("moves focus to each newly mounted screen heading", async () => {
    const host = mountScreen(Welcome);
    await nextTick();
    const heading = host.get<HTMLElement>('[data-ghostid-part="screen-title"]');
    expect(heading.attributes("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(heading.element);
    host.unmount();
  });

  it("disables persistent autofill for every seed, password, and device-link field", () => {
    const cases: ReadonlyArray<readonly [Component, Record<string, unknown>]> = [
      [CreatePassword, { password: "", confirmation: "", assess: passwordAssessment }],
      [EnterPassword, { identity: IDENTITY, modelValue: "" }],
      [JoinUnlock, { identityLabel: "Imported", modelValue: "" }],
      [
        ChangePassword,
        { currentPassword: "", nextPassword: "", confirmation: "", assess: passwordAssessment }
      ],
      [RevealSeed, { password: "", words: [] }],
      [RestoreSeed, { modelValue: Array.from({ length: 12 }, () => "") }],
      [JoinEnterKey, { modelValue: "" }]
    ];

    for (const [component, props] of cases) {
      const host = mountScreen(component, props);
      const sensitiveFields = host.findAll(
        '[data-ghostid-part="password-input"], [data-ghostid-part="seed-word-input"], [data-ghostid-part="join-value-input"]'
      );
      expect(sensitiveFields.length).toBeGreaterThan(0);
      expect(sensitiveFields.every((field) => field.attributes("autocomplete") === "off")).toBe(
        true
      );
      host.unmount();
    }
  });

  it("clears each sensitive screen whenever navigation tears it down", () => {
    const cases: ReadonlyArray<readonly [string, Component, Record<string, unknown>]> = [
      ["generated seed", GenerateSeed, { words: WORDS }],
      ["verification seed", VerifySeed, { modelValue: WORDS }],
      ["restore seed", RestoreSeed, { modelValue: WORDS }],
      [
        "new password",
        CreatePassword,
        {
          password: "secret passphrase",
          confirmation: "secret passphrase",
          assess: passwordAssessment
        }
      ],
      ["unlock password", EnterPassword, { identity: IDENTITY, modelValue: "secret passphrase" }],
      [
        "admin SAS",
        ReviewDevice,
        { words: ["alpha", "bravo", "cactus", "daring"], peer: { name: "Laptop" } }
      ],
      ["device link", JoinEnterKey, { modelValue: "ghostid://link/v1/public" }],
      ["joiner SAS", JoinCompareWords, { words: ["alpha", "bravo", "cactus", "daring"] }],
      ["join unlock", JoinUnlock, { identityLabel: "Imported", modelValue: "secret passphrase" }],
      [
        "changed password",
        ChangePassword,
        {
          currentPassword: "old passphrase",
          nextPassword: "new passphrase",
          confirmation: "new passphrase",
          assess: passwordAssessment
        }
      ],
      ["revealed seed", RevealSeed, { password: "secret passphrase", words: WORDS }]
    ];

    for (const [name, component, props] of cases) {
      const clear = vi.fn();
      const host = mountScreen(component, { ...props, onClearSensitive: clear });
      host.unmount();
      expect(clear, name).toHaveBeenCalledTimes(1);
    }
  });

  it("clears secrets on explicit back, deny, reject, cancel, and identity-switch exits", async () => {
    const cases: ReadonlyArray<readonly [Component, Record<string, unknown>, string]> = [
      [GenerateSeed, { words: WORDS }, "back-button"],
      [VerifySeed, { modelValue: WORDS }, "back-button"],
      [RestoreSeed, { modelValue: WORDS }, "back-button"],
      [
        CreatePassword,
        {
          password: "secret passphrase",
          confirmation: "secret passphrase",
          assess: passwordAssessment
        },
        "back-button"
      ],
      [
        EnterPassword,
        { identity: IDENTITY, modelValue: "secret passphrase" },
        "all-identities-button"
      ],
      [
        ReviewDevice,
        { words: ["alpha", "bravo", "cactus", "daring"], peer: { name: "Laptop" } },
        "deny-button"
      ],
      [JoinEnterKey, { modelValue: "ghostid://link/v1/public" }, "cancel-button"],
      [JoinCompareWords, { words: ["alpha", "bravo", "cactus", "daring"] }, "reject-button"],
      [JoinUnlock, { identityLabel: "Imported", modelValue: "secret passphrase" }, "cancel-button"],
      [
        ChangePassword,
        {
          currentPassword: "old passphrase",
          nextPassword: "new passphrase",
          confirmation: "new passphrase",
          assess: passwordAssessment
        },
        "cancel-button"
      ],
      [RevealSeed, { password: "secret passphrase", words: WORDS }, "done-button"]
    ];

    for (const [component, props, part] of cases) {
      const clear = vi.fn();
      const host = mountScreen(component, { ...props, onClearSensitive: clear });
      await host.get(`[data-ghostid-part="${part}"]`).trigger("click");
      expect(clear).toHaveBeenCalledTimes(1);
      host.unmount();
      expect(clear).toHaveBeenCalledTimes(2);
    }
  });

  it("renders one CreatePassword back action and clears before emitting back", async () => {
    const clear = vi.fn();
    const back = vi.fn();
    const host = mountScreen(CreatePassword, {
      password: "secret passphrase",
      confirmation: "secret passphrase",
      assess: passwordAssessment,
      onClearSensitive: clear,
      onBack: back
    });
    expect(host.findAll('[data-ghostid-part="back-button"]')).toHaveLength(1);
    await host.get('[data-ghostid-part="back-button"]').trigger("click");
    expect(clear).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
    host.unmount();
  });

  it("starts the live share controller without inventing setup credentials", async () => {
    const begin = vi.fn(async () => undefined);
    const snapshot = { state: "share-start" };
    const controller = {
      snapshot: () => snapshot,
      subscribe: (listener: (value: typeof snapshot) => void) => {
        listener(snapshot);
        return () => undefined;
      },
      begin,
      dispose: vi.fn()
    };
    const host = mountScreen(ShareIdentityFlowHost, { controller });

    await host.get('[data-ghostid-part="begin-share-button"]').trigger("click");
    await flushPromises();

    expect(begin).toHaveBeenCalledOnce();
    expect(begin).toHaveBeenCalledWith();
    host.unmount();
  });

  it("routes reveal through the stock create host and renders the returned words", async () => {
    const snapshot = {
      flow: "create",
      state: "generate-seed",
      revision: 0,
      busy: false,
      wordCount: 12,
      revealed: false,
      backupAcknowledged: false,
      verificationAttempts: 0,
      verified: false
    };
    const listeners = new Set<(value: typeof snapshot) => void>();
    const revealSeed = vi.fn(() => WORDS.join(" "));
    const controller = {
      snapshot: () => snapshot,
      subscribe: (listener: (value: typeof snapshot) => void) => {
        listeners.add(listener);
        listener(snapshot);
        return () => listeners.delete(listener);
      },
      revealSeed,
      dispose: vi.fn()
    };
    const host = mountScreen(CreateIdentityFlowHost, { controller });

    await host.get('[data-ghostid-part="reveal-toggle"]').trigger("click");
    await flushPromises();

    expect(revealSeed).toHaveBeenCalledOnce();
    expect(host.findAll('[data-ghostid-part="seed-word-value"]')).toHaveLength(12);
    host.unmount();
  });

  it("uses the exact core password policy by default and compares confirmations after NFC", async () => {
    const weak = mountScreen(CreatePassword, {
      password: "aaaaaaaaaaaa",
      confirmation: "aaaaaaaaaaaa"
    });
    await vi.waitFor(() => {
      expect(
        weak.get('[data-ghostid-part="continue-button"]').attributes("disabled")
      ).toBeDefined();
      expect(weak.get('[data-ghostid-part="strength-meter"]').attributes("value")).toBe("0");
    });
    weak.unmount();

    const normalized = mountScreen(CreatePassword, {
      password: "Cafe\u0301 galaxies orbit quietly 4829!",
      confirmation: "Café galaxies orbit quietly 4829!",
      assess: () => ({ valid: true, score: 4 })
    });
    await flushPromises();
    expect(
      normalized.get('[data-ghostid-part="continue-button"]').attributes("disabled")
    ).toBeUndefined();
    normalized.unmount();
  });

  it("handles copy and unlock-navigation controls without dispatching unsupported actions", async () => {
    const creatingSnapshot = { state: "creating-session", busy: true };
    const creating = mountScreen(ShareIdentityFlowHost, {
      controller: {
        snapshot: () => creatingSnapshot,
        subscribe: (listener) => {
          listener(creatingSnapshot);
          return () => undefined;
        },
        send: vi.fn(),
        dispose: vi.fn()
      } satisfies FlowControllerLike
    });
    expect(creating.get('[data-ghostid-part="creating-session"]')).toBeTruthy();
    creating.unmount();

    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    try {
      const shareSnapshot = { state: "share-code", shareKey: "ghostid://link/v1/public" };
      const shareController: FlowControllerLike = {
        snapshot: () => shareSnapshot,
        subscribe: (listener) => {
          listener(shareSnapshot);
          return () => undefined;
        },
        send: vi.fn(),
        dispose: vi.fn()
      };
      const share = mountScreen(ShareIdentityFlowHost, { controller: shareController });
      expect(
        (share.get('[data-ghostid-part="share-value"]').element as HTMLInputElement).value
      ).toBe("ghostid://link/v1/public");
      await share.get('[data-ghostid-part="copy-button"]').trigger("click");
      await flushPromises();
      expect(writeText).toHaveBeenCalledWith("ghostid://link/v1/public");
      expect(share.getComponent(ShareIdentityFlowHost).emitted("copy")).toEqual([
        ["ghostid://link/v1/public"]
      ]);
      expect(shareController.send).not.toHaveBeenCalled();
      share.unmount();
    } finally {
      if (clipboardDescriptor) Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
      else Reflect.deleteProperty(navigator, "clipboard");
    }

    for (const [part, emitted] of [
      ["all-identities-button", "all-identities"],
      ["forgot-password-button", "forgot-password"]
    ] as const) {
      const snapshot = { state: "enter-password", identity: IDENTITY };
      const send = vi.fn(async () => undefined);
      const controller: FlowControllerLike = {
        snapshot: () => snapshot,
        subscribe: (listener) => {
          listener(snapshot);
          return () => undefined;
        },
        send,
        dispose: vi.fn()
      };
      const unlockHost = mountScreen(UnlockFlowHost, { controller });
      await unlockHost.get(`[data-ghostid-part="${part}"]`).trigger("click");
      await flushPromises();
      expect(send).toHaveBeenCalledWith({ type: "cancel" });
      expect(unlockHost.getComponent(UnlockFlowHost).emitted(emitted)).toHaveLength(1);
      unlockHost.unmount();
    }
  });

  it("restarts share and join flows when a terminal result is retried", async () => {
    for (const component of [ShareIdentityFlowHost, JoinIdentityFlowHost]) {
      const snapshot = { state: "error", error: { message: "Pairing failed" } };
      const send = vi.fn();
      const controller: FlowControllerLike = {
        snapshot: () => snapshot,
        subscribe: (listener) => {
          listener(snapshot);
          return () => undefined;
        },
        send,
        dispose: vi.fn()
      };
      const host = mountScreen(component, { controller });

      await host.get('[data-ghostid-part="retry-button"]').trigger("click");
      await flushPromises();

      expect(host.getComponent(component).emitted("restart")).toHaveLength(1);
      expect(host.getComponent(component).emitted("exit")).toBeUndefined();
      expect(send).not.toHaveBeenCalled();
      host.unmount();
    }
  });

  it("clears a join-unlock password when the local unlock attempt fails", async () => {
    let snapshot = {
      state: "join-unlock",
      identity: IDENTITY,
      error: undefined as { message: string } | undefined
    };
    const listeners = new Set<(value: typeof snapshot) => void>();
    const send = vi.fn(async () => {
      snapshot = { ...snapshot, error: { message: "Unlock failed" } };
      for (const listener of listeners) listener(snapshot);
      throw new Error("Expected unlock failure");
    });
    const controller: FlowControllerLike<typeof snapshot> = {
      snapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        listener(snapshot);
        return () => listeners.delete(listener);
      },
      send,
      dispose: vi.fn()
    };
    const host = mountScreen(JoinIdentityFlowHost, { controller });

    await host.get('[data-ghostid-part="password-input"]').setValue("wrong local password");
    await host.get('[data-ghostid-part="unlock-button"]').trigger("click");
    await flushPromises();

    expect(send).toHaveBeenCalledWith({ type: "unlock", payload: "wrong local password" });
    expect(host.get<HTMLInputElement>('[data-ghostid-part="password-input"]').element.value).toBe(
      ""
    );
    expect(host.get('[data-ghostid-part="error-message"]').attributes("role")).toBe("alert");
    host.unmount();
  });

  it("contains rejected controller actions at the DOM event boundary", async () => {
    const send = vi.fn(async () => {
      throw new Error("Expected controller failure");
    });
    const snapshot = {
      state: "enter-password",
      identity: IDENTITY
    };
    const controller: FlowControllerLike = {
      snapshot: () => snapshot,
      subscribe: (listener) => {
        listener(snapshot);
        return () => undefined;
      },
      send,
      dispose: vi.fn()
    };
    const host = mountScreen(UnlockFlowHost, { controller });

    await host.get('[data-ghostid-part="password-input"]').setValue("secret passphrase");
    await host.get('[data-ghostid-part="unlock-form"]').trigger("submit");
    await flushPromises();

    expect(send).toHaveBeenCalledOnce();
    host.unmount();
  });

  it("observes a rejected asynchronous flow factory during teardown", async () => {
    const host = mount(GhostIdProvider, {
      props: {
        client: client("factory-failure"),
        flowFactories: {
          unlock: async () => {
            throw new Error("Expected factory failure");
          }
        }
      },
      slots: { default: () => h(UnlockFlowHost) }
    });

    await flushPromises();
    expect(host.get('[data-ghostid-part="flow-loading"]').attributes("role")).toBe("status");
    host.unmount();
    await flushPromises();
  });

  it("aborts an in-flight scanner when its screen exits while retaining paste UI", async () => {
    let observedSignal: AbortSignal | undefined;
    const scanner = {
      scan: vi.fn(
        (signal: AbortSignal) =>
          new Promise<string>((_resolve, reject) => {
            observedSignal = signal;
            signal.addEventListener(
              "abort",
              () => reject(new DOMException("Aborted", "AbortError")),
              {
                once: true
              }
            );
          })
      )
    };
    const host = mountScreen(JoinEnterKey, { modelValue: "" }, { scanner });
    expect(host.find('[data-ghostid-part="join-value-input"]').exists()).toBe(true);
    await host.get('[data-ghostid-part="scan-button"]').trigger("click");
    await nextTick();
    expect(observedSignal?.aborted).toBe(false);
    host.unmount();
    expect(observedSignal?.aborted).toBe(true);
    await flushPromises();
  });

  it("maps create, restore, and unlock terminal states to accessible screens", () => {
    const makeController = (snapshot: Record<string, unknown>): FlowControllerLike => ({
      snapshot: () => snapshot,
      subscribe: (listener) => {
        listener(snapshot);
        return () => undefined;
      },
      dispose: vi.fn()
    });
    const cases: ReadonlyArray<readonly [Component, FlowControllerLike, Record<string, unknown>]> =
      [
        [CreateIdentityFlowHost, makeController({ state: "cancelled" }), {}],
        [
          RestoreIdentityFlowHost,
          makeController({ state: "error", error: { message: "Storage failed" } }),
          {}
        ],
        [
          UnlockFlowHost,
          makeController({
            state: "error",
            error: { message: "Unlock failed" },
            identity: IDENTITY
          }),
          { identity: IDENTITY }
        ]
      ];

    for (const [component, controller, screenProps] of cases) {
      const host = mountScreen(component, { controller, screenProps });
      expect(host.find('[data-ghostid-part="unknown-screen"]').exists()).toBe(false);
      expect(
        host.find('[role="alert"]').exists() ||
          host.find('[data-ghostid-part="flow-result"]').exists()
      ).toBe(true);
      host.unmount();
    }
  });

  it("owns and tears down client subscriptions exactly once", () => {
    const unsubscribe = vi.fn();
    const dispose = vi.fn();
    const scopedClient = client("owned");
    scopedClient.subscribe = vi.fn(() => unsubscribe);
    scopedClient.dispose = dispose;
    const host = mount(GhostIdProvider, {
      props: { client: scopedClient },
      slots: { default: () => h("p", "content") }
    });
    expect(scopedClient.subscribe).toHaveBeenCalledTimes(1);
    host.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
