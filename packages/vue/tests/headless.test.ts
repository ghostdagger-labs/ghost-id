import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref, type Component, type VNodeChild } from "vue";
import { describe, expect, it, vi } from "vitest";
import {
  AutoLockSettings,
  AwaitingDevice,
  BackupPrompt,
  ChangePassword,
  ChooseAction,
  CreateIdentityFlowHost,
  CreatePassword,
  EnterPassword,
  GenerateSeed,
  GhostIdProvider,
  IdentityHome,
  JoinCompareWords,
  JoinConnecting,
  JoinEnterKey,
  JoinIdentityFlowHost,
  JoinUnlock,
  NameIdentity,
  RenameIdentity,
  RestoreIdentityFlowHost,
  RestoreSeed,
  RevealSeed,
  ReviewDevice,
  ShareCode,
  ShareIdentityFlowHost,
  ShareResult,
  ShareStart,
  SelectIdentity,
  SetupComplete,
  UnlockFlowHost,
  VerifySeed,
  Welcome,
  resolveGhostIdUiConfig,
  useGhostId,
  useIdentities,
  useIdentity,
  type FlowControllerLike,
  type FlowHostAction,
  type FlowHostSnapshot,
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
  it("switches theme, content, copy, and scheme without replacing provider behavior", async () => {
    const dispose = vi.fn();
    const probeSetups = vi.fn();
    const scopedClient = client("themed");
    scopedClient.dispose = dispose;
    const Probe = defineComponent({
      setup() {
        probeSetups();
        const context = useGhostId<{ name: string }>();
        return () =>
          h("output", `${context.config.seedReveal}:${context.config.copy.strings.welcomeTitle}`);
      }
    });
    const host = mount(GhostIdProvider, {
      attrs: {
        "data-ghostid-theme": "forwarded-theme",
        "data-ghostid-color-scheme": "forwarded-scheme",
        "data-ghostid-accent": "plum"
      },
      props: {
        client: scopedClient,
        disposeOnUnmount: false,
        config: { seedReveal: "sheet" },
        theme: {
          id: "ghost",
          content: { copy: { strings: { welcomeTitle: "Ghost voice" } } }
        }
      },
      slots: { default: () => h(Probe) }
    });

    expect(host.attributes("data-ghostid-theme")).toBe("ghost");
    expect(host.attributes("data-ghostid-color-scheme")).toBe("light");
    expect(host.attributes("data-ghostid-accent")).toBe("plum");
    expect(host.text()).toBe("sheet:Ghost voice");

    await host.setProps({
      colorScheme: "dark",
      content: {
        id: "brand",
        content: { copy: { strings: { welcomeTitle: "Brand voice" } } }
      }
    });
    expect(host.attributes("data-ghostid-color-scheme")).toBe("dark");
    expect(host.text()).toBe("sheet:Brand voice");

    await host.setProps({
      theme: {
        id: "midnight",
        content: { copy: { strings: { welcomeTitle: "Midnight voice" } } }
      },
      content: { id: "empty", content: {} },
      config: {
        seedReveal: "one-at-a-time",
        copy: { strings: { welcomeTitle: "Application voice" } }
      }
    });
    await nextTick();
    expect(host.attributes("data-ghostid-theme")).toBe("midnight");
    expect(host.text()).toBe("sheet:Application voice");
    expect(probeSetups).toHaveBeenCalledTimes(1);
    expect(dispose).not.toHaveBeenCalled();

    host.unmount();
  });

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
      expect(host.get('[data-ghostid-screen="generate-seed"]').attributes("data-variant")).toBe(
        variant
      );
      expect(host.get('[data-ghostid-part="seed-grid"]').attributes("data-word-count")).toBe("12");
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
      expect(host.get('[data-ghostid-screen="verify-seed"]').attributes("data-variant")).toBe(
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
      expect(host.get('[data-ghostid-screen="enter-password"]').attributes("data-variant")).toBe(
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

  it("exposes split-unlock identity and acquisition intents without owning navigation", async () => {
    const identities = [
      IDENTITY,
      { ...IDENTITY, id: "identity_second", label: "Cold Storage", lastAccess: undefined }
    ];
    const host = mountScreen(EnterPassword, {
      identity: IDENTITY,
      identities,
      modelValue: "",
      variant: "split"
    });
    expect(host.get('[data-ghostid-part="unlock-sidebar-heading"]').text()).toBe("On this device");
    expect(host.findAll('[data-ghostid-part="unlock-identity-option"]')).toHaveLength(2);
    await host.findAll('[data-ghostid-part="unlock-identity-option"]')[1]!.trigger("click");
    expect(host.getComponent(EnterPassword).emitted("select")).toEqual([["identity_second"]]);
    for (const [part, event] of [
      ["create-action", "create"],
      ["restore-action", "restore"],
      ["link-action", "link"]
    ] as const) {
      await host.get(`[data-ghostid-part="${part}"]`).trigger("click");
      expect(host.getComponent(EnterPassword).emitted(event)).toHaveLength(1);
    }
    host.unmount();
  });

  it("applies terminology and copy overrides without module-global state", () => {
    const config: GhostIdUiConfig = {
      terminology: { identity: "account", identities: "accounts" },
      copy: {
        strings: { welcomeTitle: "Private access starts here" },
        actions: { create: "Make an account", continue: "Proceed privately" }
      }
    };
    const welcome = mountScreen(Welcome, {}, config);
    expect(welcome.text()).toContain("Private access starts here");
    expect(welcome.get('[data-ghostid-part="continue-button"]').text()).toBe("Proceed privately");
    welcome.unmount();

    const choose = mountScreen(ChooseAction, {}, config);
    expect(choose.text()).toContain("Add an account");
    expect(choose.text()).toContain("your account, encrypted");
    expect(
      choose
        .get('[data-ghostid-part="create-action"]')
        .get('[data-ghostid-part="action-title"]')
        .text()
    ).toBe("Make an account");
    choose.unmount();
  });

  it("exposes complete entry-screen anatomy while keeping acquisition routes equal", async () => {
    const welcome = mountScreen(Welcome);
    expect(welcome.get('[data-ghostid-part="welcome-mark"]').text()).toBe("G");
    expect(welcome.get('[data-ghostid-part="welcome-mark"]').attributes("aria-hidden")).toBe(
      "true"
    );
    expect(welcome.get('[data-ghostid-part="welcome-warning"]').attributes("role")).toBe("note");
    expect(welcome.get('[data-ghostid-part="welcome-warning-title"]').text()).toBe(
      "Read this before you start."
    );
    expect(welcome.get('[data-ghostid-part="welcome-warning-description"]').text()).toBe(
      "You will be shown a list of words. That list is your identity. Anyone who sees it becomes you, and if you lose it, nobody — not us, not anyone — can give it back."
    );
    expect(welcome.get('[data-ghostid-part="continue-button"]').text()).toBe(
      "I understand — get started"
    );
    welcome.unmount();

    const choose = mountScreen(ChooseAction);
    expect(choose.get('[data-ghostid-part="screen-eyebrow"]').text()).toBe("Add an identity");
    expect(choose.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "Three ways in. All of them end the same way."
    );
    const actions = choose.findAll('[data-ghostid-part="action-list"] > [data-action]');
    expect(actions).toHaveLength(3);
    expect(actions.map((action) => action.attributes("data-intent"))).toEqual([
      "secondary",
      "secondary",
      "secondary"
    ]);
    expect(actions.map((action) => action.attributes("data-action"))).toEqual([
      "create",
      "restore",
      "link"
    ]);
    for (const action of actions) {
      expect(action.find('[data-ghostid-part="action-icon"]').attributes("aria-hidden")).toBe(
        "true"
      );
      expect(action.find('[data-ghostid-part="action-title"]').text()).not.toBe("");
      expect(action.find('[data-ghostid-part="action-description"]').text()).not.toBe("");
    }
    await actions[0]!.trigger("click");
    expect(choose.getComponent(ChooseAction).emitted("choose")?.[0]).toEqual(["create"]);
    choose.unmount();
  });

  it("allows entry-screen marks and action-card content to be replaced through named slots", () => {
    const welcome = mountScreen(
      Welcome,
      {},
      {},
      {
        mark: () => h("span", { "data-custom-mark": "" }, "Custom mark"),
        warningTitle: () => h("span", { "data-custom-warning": "" }, "Take care")
      }
    );
    expect(welcome.get("[data-custom-mark]").text()).toBe("Custom mark");
    expect(welcome.get("[data-custom-warning]").text()).toBe("Take care");
    expect(welcome.get('[data-ghostid-part="welcome-warning"]').attributes("role")).toBe("note");
    welcome.unmount();

    const choose = mountScreen(
      ChooseAction,
      {},
      {},
      {
        createIcon: () => h("svg", { "data-custom-create-icon": "" }),
        createTitle: () => h("strong", { "data-custom-create-title": "" }, "Generate locally"),
        createDescription: () => h("span", "Custom route details")
      }
    );
    const createAction = choose.get('[data-ghostid-part="create-action"]');
    expect(createAction.find("[data-custom-create-icon]").exists()).toBe(true);
    expect(createAction.get("[data-custom-create-title]").text()).toBe("Generate locally");
    expect(createAction.get('[data-ghostid-part="action-description"]').text()).toBe(
      "Custom route details"
    );
    choose.unmount();
  });

  it("exposes prototype-ready anatomy across setup, restore, unlock, and completion", async () => {
    const generated = mountScreen(
      GenerateSeed,
      { words: WORDS, wordCount: 12 },
      {},
      { revealIcon: () => h("svg", { "data-test-icon": "eye" }) }
    );
    expect(generated.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "Write these 12 words down, in order, on paper."
    );
    expect(generated.find('[data-ghostid-part="seed-warning"]').exists()).toBe(false);
    expect(
      generated
        .get('[data-ghostid-part="seed-cover"]')
        .find('[data-ghostid-part="reveal-toggle"]')
        .exists()
    ).toBe(true);
    expect(
      generated.get('[data-ghostid-part="seed-concealed"]').attributes("data-word-count")
    ).toBe("12");
    expect(generated.find('[data-test-icon="eye"]').exists()).toBe(true);
    generated.unmount();

    const backup = mountScreen(BackupPrompt, { wordCount: 24 });
    expect(
      backup
        .findAll('[data-ghostid-part="backup-notice"]')
        .map((item) => item.attributes("data-tone"))
    ).toEqual(["danger", "warning", "positive"]);
    expect(backup.get('[data-ghostid-part="offline-backup-confirmation"]').text()).toContain(
      "all 24 words"
    );
    expect(backup.get('[data-ghostid-part="back-button"]').text()).toBe("Show the words again");
    backup.unmount();

    const verify = mountScreen(VerifySeed, {
      modelValue: ["abandon", "about", ...Array.from({ length: 10 }, () => "")]
    });
    expect(verify.get('[data-ghostid-part="seed-entry-progress"]').text()).toBe("2 of 12 entered");
    expect(verify.get('[data-ghostid-part="back-button"]').text()).toBe("Start over");
    expect(verify.get('[data-ghostid-part="verify-button"]').text()).toBe("Fill in all 12 words");
    expect(verify.get('[data-ghostid-part="verify-button"]').attributes("disabled")).toBe("");
    expect(verify.findAll('[data-ghostid-part="seed-input-control"]')).toHaveLength(12);
    expect(
      verify.findAll('[data-ghostid-part="seed-word-validity"]')[0]?.attributes("data-state")
    ).toBe("valid");
    verify.unmount();

    const restore = mountScreen(RestoreSeed, {
      modelValue: Array.from({ length: 12 }, () => "")
    });
    expect(restore.get('[data-ghostid-part="screen-eyebrow"]').text()).toBe("Restore an identity");
    expect(
      restore
        .get('[data-ghostid-part="word-count-option"][data-word-count="12"]')
        .attributes("aria-pressed")
    ).toBe("true");
    expect(restore.findAll('[data-ghostid-part="word-count-option"]')).toHaveLength(2);
    expect(
      restore.get('[data-ghostid-part="seed-mask-toggle"]').attributes("checked")
    ).toBeUndefined();
    expect(restore.get('[data-ghostid-part="seed-entry-status"]').attributes("data-state")).toBe(
      "incomplete"
    );
    restore.unmount();

    const name = mountScreen(NameIdentity, { modelValue: "" });
    expect(name.get('[data-ghostid-part="identity-name-input"]').attributes("maxlength")).toBe(
      "32"
    );
    expect(name.findAll('[data-ghostid-part="name-suggestion"]')).toHaveLength(3);
    await name.findAll('[data-ghostid-part="name-suggestion"]')[1]!.trigger("click");
    expect(name.getComponent(NameIdentity).emitted("update:modelValue")?.at(-1)).toEqual(["Work"]);
    name.unmount();

    const password = mountScreen(CreatePassword, {
      password: "four unrelated words are safer 4829",
      confirmation: "four unrelated words are safer 4829",
      assess: () => ({ valid: true, score: 4, message: "Strong local phrase." })
    });
    await flushPromises();
    expect(password.get('[data-ghostid-part="strength-summary"]').attributes("data-score")).toBe(
      "4"
    );
    expect(password.get('[data-ghostid-part="strength-label"]').text()).toBe("Strong");
    expect(password.get('[data-ghostid-part="password-warning-title"]').text()).toBe(
      "No reset exists."
    );
    expect(password.get('[data-ghostid-part="password-warning-copy"]').text()).toBe(
      "No reset exists. Forget this password and the only way back in is your seed phrase. That is deliberate: a reset would mean someone else could do it too."
    );
    password.unmount();

    const fullAddress = "kaspa:qqd6e65yefepe9wk0m9vuxdufxd80sphy67gwwd0vdaumzdt4tc9s3qt0lqeh";
    const identity = {
      ...IDENTITY,
      publicProfile: { addresses: [{ chainId: "kaspa:mainnet", address: fullAddress }] }
    };
    const selection = mountScreen(
      SelectIdentity,
      { identities: [identity] },
      {},
      {
        identityChevron: () => h("svg", { "data-test-icon": "chevron" })
      }
    );
    expect(selection.get('[data-ghostid-part="identity-avatar"]').text()).toBe("TI");
    expect(selection.get('[data-ghostid-part="identity-copy"]').text()).toContain(
      "Encrypted on this device"
    );
    expect(selection.get('[data-ghostid-part="address-preview"]').text()).toBe(
      "kaspa:qqd6e65yef…t0lqeh"
    );
    expect(selection.find('[data-test-icon="chevron"]').exists()).toBe(true);
    expect(selection.get('[data-ghostid-part="create-action"]').text()).toBe("Create new");
    selection.unmount();

    const unlock = mountScreen(
      EnterPassword,
      { identity, modelValue: "", variant: "focus" },
      {},
      { unlockIcon: () => h("svg", { "data-test-icon": "arrow" }) }
    );
    expect(unlock.get('[data-ghostid-part="unlock-identity"]').text()).toContain("Test identity");
    expect(unlock.get('[data-ghostid-part="address-preview"]').text()).toBe(
      "kaspa:qqd6e65yefep…t0lqeh"
    );
    expect(unlock.get('[data-ghostid-part="local-affordance"]').text()).toBe("local only");
    expect(unlock.get('[data-ghostid-part="unlock-secondary-actions"]').text()).toContain(
      "Switch identity"
    );
    expect(unlock.find('[data-test-icon="arrow"]').exists()).toBe(true);
    unlock.unmount();

    const fullIdentityId =
      "identity_B690735F6FA658805D17567D9BF43F6F9EB73EFB52D4B3A87492AA05C08DB511";
    const complete = mountScreen(
      SetupComplete,
      { identity: { ...identity, id: fullIdentityId } },
      {},
      { resultIcon: () => h("svg", { "data-test-icon": "check" }) }
    );
    expect(complete.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "“Test identity” is yours, and it's on this device only."
    );
    expect(complete.findAll('[data-ghostid-part="setup-summary-row"]')).toHaveLength(3);
    expect(complete.get('[data-ghostid-part="address-preview"]').text()).toBe(
      "kaspa:qqd6e65yefepe9wk…3qt0lqeh"
    );
    const identityId = complete.get('[data-ghostid-part="identity-id"]');
    expect(identityId.text()).toBe("identity_B690735F…C08DB511");
    expect(identityId.attributes("title")).toBe(fullIdentityId);
    expect(identityId.attributes("aria-label")).toBe(fullIdentityId);
    expect(complete.get('[data-field="keystore"] [data-ghostid-part="summary-value"]').text()).toBe(
      "Encrypted · Argon2id + AES-256-GCM"
    );
    expect(complete.find('[data-test-icon="check"]').exists()).toBe(true);
    expect(complete.get('[data-ghostid-part="complete-button"]').text()).toBe("Open my identity");
    complete.unmount();
  });

  it("renders optional link context, waiting presentation, and authenticated reveal state", () => {
    const share = mountScreen(ShareStart, { identityLabel: "Main Identity" });
    expect(share.get('[data-ghostid-part="screen-description"]').text()).toContain(
      "holder of “Main Identity”"
    );
    share.unmount();

    const review = mountScreen(ReviewDevice, {
      words: ["alpha", "bravo", "cactus", "daring"],
      peer: { name: "Phone", app: "Ledger Desk" },
      receives: "Main Identity — full copy"
    });
    expect(review.get('[data-ghostid-part="peer-receives"]').text()).toBe(
      "Main Identity — full copy"
    );
    review.unmount();

    const waiting = mountScreen(AwaitingDevice, { remainingSeconds: 93, progress: 42 });
    expect(waiting.get('[data-ghostid-part="session-countdown"]').text()).toBe(
      "93 seconds remaining"
    );
    expect(waiting.get('[data-ghostid-part="transfer-progress"]').attributes("value")).toBe("42");
    waiting.unmount();

    const connecting = mountScreen(JoinConnecting, {
      progress: 38,
      progressLabel: "Connecting",
      title: "Verifying the pairing keys…",
      cancelDisabled: true
    });
    expect(connecting.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "Verifying the pairing keys…"
    );
    expect(connecting.get('[data-ghostid-part="transfer-progress"]').attributes("value")).toBe(
      "38"
    );
    expect(
      connecting
        .get<HTMLElement>('[data-ghostid-part="transfer-progress-fill"]')
        .element.style.getPropertyValue("--ghostid-transfer-progress")
    ).toBe("0.38");
    expect(connecting.get('[data-ghostid-part="waiting-status"]').text()).toContain(
      "opening a private connection"
    );
    expect(connecting.get('[data-ghostid-part="cancel-button"]').attributes("disabled")).toBe("");
    connecting.unmount();

    const expiry = mountScreen(ShareCode, {
      value: "ghostid://link/v1/public",
      expiresAt: 1_800_000_000
    });
    expect(expiry.get('[data-ghostid-part="session-expiry"]').attributes("datetime")).toContain(
      "2027"
    );
    expiry.unmount();

    const approval = mountScreen(JoinCompareWords, {
      words: ["alpha", "bravo", "cactus", "daring"],
      awaitingApproval: true
    });
    expect(approval.get('[data-ghostid-part="confirm-button"]').text()).toBe(
      "They match — waiting for approval"
    );
    expect(approval.get('[data-ghostid-part="confirm-button"]').attributes("disabled")).toBe("");
    approval.unmount();

    const revealed = mountScreen(RevealSeed, { password: "", words: WORDS });
    expect(revealed.findAll('[data-ghostid-part="seed-word-value"]')).toHaveLength(12);
    expect(revealed.get('[data-ghostid-part="reveal-toggle"]').text()).toContain("Hide now");
    revealed.unmount();
  });

  it("exposes prototype-ready management anatomy without coupling icons or styles", async () => {
    const identity = {
      ...IDENTITY,
      locked: false,
      autoLock: { mode: "duration" as const, durationMs: 900_000, resetOnActivity: true },
      createdAt: "2026-03-04T00:00:00.000Z",
      publicProfile: {
        addresses: [{ chainId: "kaspa", address: "kaspa:qqd6e65yefepe9wk0m9vuxdufxd80sample" }]
      }
    };
    const home = mountScreen(
      IdentityHome,
      { identity },
      {},
      {
        identityAvatar: ({ initials }) => h("span", { "data-test-avatar": "" }, String(initials)),
        overviewIcon: () => h("svg", { "data-test-overview": "" }),
        managementActionsBefore: () =>
          h("button", { "data-ghostid-part": "link-device-action" }, "Link device"),
        renameIcon: () => h("svg", { "data-test-rename": "" }),
        actionChevron: ({ action }) => h("svg", { "data-test-chevron": String(action) })
      }
    );
    expect(home.get('[data-ghostid-part="identity-status-value"]').text()).toContain(
      "auto-locks after 15 minutes"
    );
    expect(home.get('[data-ghostid-part="public-data-title"]').text()).toBe(
      "Readable without unlocking"
    );
    expect(home.get('[data-ghostid-part="chain-name"]').text()).toBe("Kaspa address");
    expect(home.get('[data-ghostid-part="address"]').text()).toBe(
      "kaspa:qqd6e65yefepe9wk…80sample"
    );
    expect(home.get('[data-ghostid-part="address"]').attributes("aria-label")).toBe(
      "kaspa:qqd6e65yefepe9wk0m9vuxdufxd80sample"
    );
    expect(home.get('[data-ghostid-part="identity-created"]').text()).toBe("4 Mar 2026");
    expect(home.findAll('[data-ghostid-part="management-action-description"]')).toHaveLength(4);
    expect(
      home
        .findAll('[data-ghostid-part="management-actions"] > button')
        .map((button) => button.attributes("data-ghostid-part"))
    ).toEqual([
      "link-device-action",
      "rename-action",
      "change-password-action",
      "auto-lock-action",
      "reveal-seed-action"
    ]);
    expect(home.get('[data-ghostid-part="lock-button"]').text()).toBe("Lock now");
    expect(home.find('[data-ghostid-part="delete-action"]').exists()).toBe(false);
    expect(home.find("[data-test-avatar]").exists()).toBe(true);
    expect(home.find("[data-test-overview]").exists()).toBe(true);
    expect(home.find('[data-test-chevron="rename"]').exists()).toBe(true);
    home.unmount();

    const destructive = mountScreen(IdentityHome, { identity }, { showDelete: true });
    expect(destructive.findAll('[data-ghostid-part="management-actions"] > button')).toHaveLength(
      5
    );
    expect(destructive.find('[data-ghostid-part="delete-action"]').exists()).toBe(true);
    destructive.unmount();

    const rename = mountScreen(RenameIdentity, { modelValue: "Main Identity" });
    expect(rename.get('[data-ghostid-part="screen-title"]').text()).toBe("Rename this identity");
    expect(rename.get('[data-ghostid-part="screen-description"]').text()).toBe(
      "Changing the label doesn't touch the keystore, the seed, or the address. Nothing is decrypted to do this."
    );
    expect(rename.get('[data-ghostid-part="save-button"]').text()).toBe("Save name");
    rename.unmount();

    const password = mountScreen(ChangePassword, {
      currentPassword: "current password",
      nextPassword: "next password is long",
      confirmation: "next password is long",
      assess: () => ({ valid: true, score: 4 })
    });
    await flushPromises();
    expect(password.find('[data-ghostid-part="password-divider"]').exists()).toBe(true);
    expect(password.find('[data-ghostid-part="current-password-group"]').exists()).toBe(true);
    expect(password.find('[data-ghostid-part="new-password-group"]').exists()).toBe(true);
    expect(password.get('[data-ghostid-part="screen-description"]').text()).toBe(
      "This re-locks the same identity with a new password. Your seed phrase does not change — the paper you wrote stays valid forever."
    );
    const toggles = password.findAll('[data-ghostid-part="reveal-toggle"]');
    await toggles[0]!.trigger("click");
    const inputs = password.findAll('[data-ghostid-part="password-input"]');
    expect(inputs.map((input) => input.attributes("type"))).toEqual([
      "text",
      "password",
      "password"
    ]);
    expect(password.get('[data-ghostid-part="save-button"]').text()).toBe(
      "Re-encrypt with new password"
    );
    password.unmount();

    const gate = mountScreen(RevealSeed, { password: "", words: [] });
    expect(gate.get('[data-ghostid-part="reveal-eyebrow"]').text()).toBe("Highest consequence");
    expect(gate.get('[data-ghostid-part="reveal-warning"]').text()).toContain("screen-share");
    expect(gate.find('[data-ghostid-part="back-button"]').exists()).toBe(true);
    await gate.get('[data-ghostid-part="reveal-button"]').trigger("click");
    expect(gate.get('[data-ghostid-part="error-message"]').text()).toBe("Enter your password.");
    expect(gate.getComponent(RevealSeed).emitted("request")).toBeUndefined();
    gate.unmount();

    const shown = mountScreen(RevealSeed, {
      password: "",
      words: WORDS,
      identityLabel: "Main Identity",
      remainingSeconds: 42
    });
    expect(shown.get('[data-ghostid-part="reveal-countdown"]').text()).toBe(
      "Visible for 42 seconds"
    );
    expect(shown.get('[data-ghostid-part="screen-title"]').text()).toContain("Main Identity");
    expect(shown.get('[data-ghostid-part="reveal-note"]').text()).toContain("Copy it by hand");
    shown.unmount();

    const autoLock = mountScreen(AutoLockSettings, { modelValue: null });
    const options = autoLock.findAll('[data-ghostid-part="auto-lock-option"]');
    expect(options.length).toBeGreaterThanOrEqual(4);
    expect(options[0]!.attributes("data-state")).toBe("selected");
    await options[1]!.get('[data-ghostid-part="auto-lock-radio"]').setValue(true);
    expect(
      autoLock.getComponent(AutoLockSettings).emitted("update:modelValue")?.at(-1)?.[0]
    ).toEqual({ mode: "duration", durationMs: 300_000, resetOnActivity: true });
    autoLock.unmount();

    const inherited = mountScreen(
      AutoLockSettings,
      {
        modelValue: null,
        effectivePolicy: {
          mode: "duration",
          durationMs: 900_000,
          resetOnActivity: true
        }
      },
      {
        autoLockOptions: [
          {
            label: "After 5 minutes",
            policy: { mode: "duration", durationMs: 300_000, resetOnActivity: true }
          },
          {
            label: "After 15 minutes",
            policy: { mode: "duration", durationMs: 900_000, resetOnActivity: true }
          },
          {
            label: "After 30 minutes",
            policy: { mode: "duration", durationMs: 1_800_000, resetOnActivity: true }
          },
          { label: "Never, until I quit", policy: { mode: "never" } }
        ]
      }
    );
    const inheritedOptions = inherited.findAll('[data-ghostid-part="auto-lock-option"]');
    expect(inheritedOptions[1]!.attributes("data-state")).toBe("selected");
    expect(
      inherited.get<HTMLSelectElement>('[data-ghostid-part="auto-lock-select"]').element.value
    ).toBe("1");
    await inherited.get('[data-ghostid-part="save-button"]').trigger("click");
    expect(inherited.getComponent(AutoLockSettings).emitted("save")?.at(-1)).toEqual([null]);
    inherited.unmount();
  });

  it("automatically clears an uncontrolled revealed seed when its safety window expires", async () => {
    vi.useFakeTimers();
    try {
      const done = vi.fn();
      const clear = vi.fn();
      const revealed = mountScreen(RevealSeed, {
        password: "",
        words: WORDS,
        revealDurationSeconds: 1,
        onDone: done,
        onClearSensitive: clear
      });
      expect(revealed.get('[data-ghostid-part="reveal-countdown"]').text()).toBe(
        "Visible for 1 second"
      );
      await vi.advanceTimersByTimeAsync(1_000);
      expect(done).toHaveBeenCalledTimes(1);
      expect(clear).toHaveBeenCalledTimes(1);
      revealed.unmount();
      expect(clear).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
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
    expect(host.get('[data-ghostid-part="sas-words"]').attributes("data-word-count")).toBe("4");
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
    const host = mountScreen(Welcome, {
      error: "Controlled failure",
      step: 2,
      totalSteps: 4
    });
    const screen = host.get('[data-ghostid-part="welcome"]');
    expect(screen.attributes("data-ghostid-screen")).toBe("welcome");
    expect(screen.attributes("data-state")).toBe("error");
    expect(screen.attributes("aria-labelledby")).toBeTruthy();
    expect(screen.attributes("style")).toBeUndefined();
    expect(host.get('[data-ghostid-part="error-message"]').attributes("role")).toBe("alert");
    expect(host.get('[data-ghostid-part="screen-title"]').element.tagName).toBe("H2");
    expect(host.get('[data-ghostid-part="screen-actions"]').element.tagName).toBe("FOOTER");
    expect(host.get('[data-ghostid-part="continue-button"]').attributes("data-intent")).toBe(
      "primary"
    );
    expect(host.get('[data-ghostid-part="step-track"]').attributes("data-total-steps")).toBe("4");
    expect(
      host
        .findAll('[data-ghostid-part="step-segment"]')
        .map((segment) => segment.attributes("data-state"))
    ).toEqual(["complete", "active", "upcoming", "upcoming"]);
    host.unmount();
  });

  it("provides stable QR, waiting, and result anatomy for optional themes", () => {
    const fallback = mountScreen(ShareCode, { value: "ghostid://link/v1/test" });
    expect(fallback.get('[data-ghostid-part="qr-container"]').attributes("data-state")).toBe(
      "fallback"
    );
    expect(fallback.find('[data-ghostid-part="qr-fallback"]').exists()).toBe(true);
    fallback.unmount();

    const Qr = defineComponent({
      inheritAttrs: false,
      props: { value: { type: String, required: true } },
      setup(props) {
        return () => h("svg", { "data-test-qr": props.value });
      }
    });
    const rendered = mountScreen(
      ShareCode,
      { value: "ghostid://link/v1/rendered" },
      { qr: { component: Qr } }
    );
    expect(rendered.get('[data-ghostid-part="qr-container"]').attributes("data-state")).toBe(
      "ready"
    );
    expect(rendered.find("[data-test-qr]").exists()).toBe(true);
    rendered.unmount();

    const waiting = mountScreen(AwaitingDevice);
    expect(waiting.get('[data-ghostid-part="waiting-indicator"]').attributes("data-state")).toBe(
      "active"
    );
    expect(waiting.findAll('[data-ghostid-part="waiting-pulse"]')).toHaveLength(3);
    waiting.unmount();

    const result = mountScreen(ShareResult, { success: true });
    expect(result.get('[data-ghostid-part="result-indicator"]').attributes("data-state")).toBe(
      "success"
    );
    expect(result.get('[data-ghostid-part="complete-button"]').attributes("data-intent")).toBe(
      "primary"
    );
    result.unmount();
  });

  it("never enables SAS approval before explicit affirmation", async () => {
    const host = mountScreen(ReviewDevice, {
      words: ["alpha", "bravo", "cactus", "daring"],
      peer: { name: "Laptop", app: "Example" }
    });
    const approve = host.get('[data-ghostid-part="approve-button"]');
    expect(approve.attributes("data-intent")).toBe("primary");
    expect(host.get('[data-ghostid-part="deny-button"]').attributes("data-intent")).toBe("danger");
    expect(approve.attributes("disabled")).toBeDefined();
    await host.get('[data-ghostid-part="sas-confirmation"] input').setValue(true);
    expect(approve.attributes("disabled")).toBeUndefined();
    host.unmount();
  });

  it("matches the prototype's deliberate hidden-seed action states", async () => {
    const host = mountScreen(GenerateSeed, { words: WORDS });
    expect(host.find('[data-ghostid-part="seed-word-value"]').exists()).toBe(false);
    expect(host.get('[data-ghostid-part="seed-cover-message"]').text()).toBe(
      "Hidden until you ask. Anyone who reads these words controls this identity."
    );
    expect(host.get('[data-ghostid-part="reveal-label"]').text()).toBe("Reveal the words");
    const continueButton = host.get('[data-ghostid-part="continue-button"]');
    expect(continueButton.text()).toBe("Reveal the words first");
    expect(continueButton.attributes("disabled")).toBeDefined();
    await host.get('[data-ghostid-part="reveal-toggle"]').trigger("click");
    expect(host.find('[data-ghostid-part="seed-word-value"]').exists()).toBe(true);
    expect(host.find('[data-ghostid-part="backup-acknowledgement"]').exists()).toBe(false);
    expect(continueButton.text()).toBe("I've written them down");
    expect(continueButton.attributes("disabled")).toBeUndefined();
    await continueButton.trigger("click");
    expect(host.getComponent(GenerateSeed).emitted("continue")).toEqual([[]]);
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

  it("uses the shared accessible suggestions during type-based seed verification", async () => {
    const host = mountScreen(VerifySeed, {
      variant: "type",
      modelValue: ["bod", ...Array.from({ length: 11 }, () => "")],
      autocompleteWords: ["body", "embody", "abandon"]
    });
    const input = host.get('[data-ghostid-part="seed-word-input"]');
    await input.trigger("focus");

    expect(input.attributes("role")).toBe("combobox");
    expect(input.attributes("aria-expanded")).toBe("true");
    expect(
      host.findAll('[data-ghostid-part="seed-word-suggestion"]').map((item) => item.text())
    ).toEqual(["body", "embody"]);
    await input.setValue("bo");
    expect(input.attributes("aria-expanded")).toBe("true");
    expect(
      host.findAll('[data-ghostid-part="seed-word-suggestion"]').map((item) => item.text())
    ).toEqual(["body", "embody"]);
    host.unmount();
  });

  it("renders empty placement slots as dots while preserving their accessible labels", () => {
    const host = mountScreen(VerifySeed, {
      variant: "place",
      modelValue: Array.from({ length: 12 }, () => ""),
      placementWords: WORDS
    });
    const slots = host.findAll('[data-ghostid-part="placement-slot"]');
    expect(slots).toHaveLength(12);
    expect(slots[0]?.text()).toBe("01 ·");
    expect(slots[0]?.attributes("aria-label")).toBe("Position 1, empty");
    host.unmount();
  });

  it("shows restore words and accessible suggestions by default while retaining the privacy toggle", async () => {
    const update = vi.fn();
    const host = mountScreen(RestoreSeed, {
      modelValue: ["bod", ...Array.from({ length: 11 }, () => "")],
      validatePhrase: () => false,
      autocompleteWords: ["body", "embody", "abandon"],
      "onUpdate:modelValue": update
    });
    const input = host.get('[data-ghostid-part="seed-word-input"]');
    expect(input.attributes("type")).toBe("text");
    expect(input.attributes("autocomplete")).toBe("off");
    expect(input.attributes("spellcheck")).toBe("false");
    await input.trigger("focus");
    expect(input.attributes("role")).toBe("combobox");
    expect(input.attributes("aria-expanded")).toBe("true");
    expect(
      host.findAll('[data-ghostid-part="seed-word-suggestion"]').map((item) => item.text())
    ).toEqual(["body", "embody"]);
    await input.trigger("keydown", { key: "ArrowDown" });
    expect(
      host
        .get('[data-ghostid-part="seed-word-suggestion"][data-highlighted="true"]')
        .attributes("aria-selected")
    ).toBe("true");
    await input.trigger("keydown", { key: "Enter" });
    expect(update).toHaveBeenLastCalledWith(["body", ...Array.from({ length: 11 }, () => "")]);

    await host.get('[data-ghostid-part="seed-mask-toggle"]').setValue(true);
    expect(host.get('[data-ghostid-part="seed-word-input"]').attributes("type")).toBe("password");
    expect(
      host.get('[data-ghostid-part="seed-word-input"]').attributes("aria-expanded")
    ).toBeUndefined();

    const clipboardData = {
      getData: () =>
        "abandon ability able about above absent absorb abstract absurd abuse access accident"
    };
    await host.get('[data-ghostid-part="seed-word-input"]').trigger("paste", { clipboardData });
    await nextTick();
    expect(update).toHaveBeenCalledWith(clipboardData.getData().split(" "));
    host.unmount();
  });

  it("switches restore between 12 and 24 words without retaining discarded secrets", async () => {
    const firstTwelve = [...WORDS];
    const twelve = mountScreen(RestoreSeed, { modelValue: firstTwelve, wordCount: 12 });
    await twelve
      .get('[data-ghostid-part="word-count-option"][data-word-count="24"]')
      .trigger("click");
    expect(twelve.findAll('[data-ghostid-part="seed-word-input"]')).toHaveLength(24);
    expect(twelve.getComponent(RestoreSeed).emitted("update:wordCount")).toEqual([[24]]);
    expect(twelve.getComponent(RestoreSeed).emitted("update:modelValue")?.at(-1)?.[0]).toEqual([
      ...firstTwelve,
      ...Array.from({ length: 12 }, () => "")
    ]);
    twelve.unmount();

    const twentyFour = [...WORDS, ...Array.from({ length: 12 }, (_, index) => `secret-${index}`)];
    const twentyFourHost = mountScreen(RestoreSeed, {
      modelValue: twentyFour,
      wordCount: 24
    });
    await twentyFourHost
      .get('[data-ghostid-part="word-count-option"][data-word-count="12"]')
      .trigger("click");
    expect(twentyFourHost.findAll('[data-ghostid-part="seed-word-input"]')).toHaveLength(12);
    expect(
      twentyFourHost.getComponent(RestoreSeed).emitted("update:modelValue")?.at(-1)?.[0]
    ).toEqual(firstTwelve);
    twentyFourHost.unmount();
  });

  it("uses direct join confirmation while preserving the administrator approval wait", async () => {
    const host = mountScreen(JoinCompareWords, {
      words: ["alpha", "bravo", "cactus", "daring"]
    });
    expect(host.find('[data-ghostid-part="sas-confirmation"]').exists()).toBe(false);
    const confirm = host.get('[data-ghostid-part="confirm-button"]');
    expect(confirm.text()).toBe("These match");
    expect(confirm.attributes("disabled")).toBeUndefined();
    await confirm.trigger("click");
    expect(host.getComponent(JoinCompareWords).emitted("confirm")).toEqual([[]]);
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

    expect(host.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "Write these 12 words down, in order, on paper."
    );
    expect(host.get('[data-ghostid-part="step-indicator"]').text()).toBe(
      "Step 1 of 5 · Your seed phrase"
    );
    expect(host.findAll('[data-ghostid-part="step-segment"]')).toHaveLength(5);

    await host.get('[data-ghostid-part="reveal-toggle"]').trigger("click");
    await flushPromises();

    expect(revealSeed).toHaveBeenCalledOnce();
    expect(host.findAll('[data-ghostid-part="seed-word-value"]')).toHaveLength(12);
    host.unmount();
  });

  it("injects canonical flow progress while preserving explicit screen overrides", () => {
    const cases: ReadonlyArray<readonly [Component, Record<string, unknown>, string, string]> = [
      [
        RestoreIdentityFlowHost,
        { flow: "restore", state: "restore-seed", knownIdentity: false },
        "Step 3 of 5 · Restore",
        "3"
      ],
      [
        ShareIdentityFlowHost,
        {
          flow: "share",
          state: "review-device",
          identityId: IDENTITY.id,
          sasWords: ["alpha", "bravo", "cactus", "daring"],
          deviceName: "Phone",
          wordsMatch: false,
          importAcknowledged: false
        },
        "Sharing device · step 3 of 4 · Stop and check",
        "3"
      ],
      [
        JoinIdentityFlowHost,
        {
          flow: "join",
          state: "compare-words",
          sasWords: ["alpha", "bravo", "cactus", "daring"],
          wordsMatch: false
        },
        "New device · step 2 of 4 · Stop and check",
        "2"
      ]
    ];

    for (const [component, snapshot, label, step] of cases) {
      const controller: FlowControllerLike = {
        snapshot: () => snapshot,
        subscribe: (listener) => {
          listener(snapshot);
          return () => undefined;
        },
        send: vi.fn(),
        dispose: vi.fn()
      };
      const host = mountScreen(component, { controller });
      expect(host.get('[data-ghostid-part="step-indicator"]').text()).toBe(label);
      expect(host.get('[data-ghostid-part="step-indicator"]').attributes("data-step")).toBe(step);
      host.unmount();
    }

    const snapshot = {
      flow: "create",
      state: "generate-seed",
      wordCount: 12,
      revealed: false,
      backupAcknowledged: false,
      verificationAttempts: 0,
      verified: false
    };
    const override = mountScreen(CreateIdentityFlowHost, {
      controller: {
        snapshot: () => snapshot,
        subscribe: (listener: (value: typeof snapshot) => void) => {
          listener(snapshot);
          return () => undefined;
        },
        dispose: vi.fn()
      },
      screenProps: { step: 2, totalSteps: 2, stepLabel: "Custom progress" }
    });
    expect(override.get('[data-ghostid-part="step-indicator"]').text()).toBe("Custom progress");
    expect(override.findAll('[data-ghostid-part="step-segment"]')).toHaveLength(2);
    override.unmount();
  });

  it("derives share presentation labels from the provider client snapshot", async () => {
    const contextualClient: GhostIdClientLike<{
      readonly identities: readonly (typeof IDENTITY)[];
    }> = {
      ...client("share-context"),
      snapshot: () => ({ identities: [IDENTITY] }),
      subscribe: (listener) => {
        listener({ identities: [IDENTITY] });
        return () => undefined;
      }
    };
    let snapshot: FlowHostSnapshot = {
      flow: "share",
      state: "share-start",
      identityId: IDENTITY.id,
      sasWords: []
    };
    const listeners = new Set<(value: FlowHostSnapshot) => void>();
    const controller: FlowControllerLike<FlowHostSnapshot, FlowHostAction> = {
      snapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        listener(snapshot);
        return () => listeners.delete(listener);
      },
      send: vi.fn(),
      dispose: vi.fn()
    };
    const host = mount(GhostIdProvider, {
      props: { client: contextualClient, disposeOnUnmount: false },
      slots: { default: () => h(ShareIdentityFlowHost, { controller }) }
    });
    expect(host.get('[data-ghostid-part="screen-description"]').text()).toContain(
      "holder of “Test identity”"
    );

    snapshot = {
      ...snapshot,
      state: "review-device",
      sasWords: ["alpha", "bravo", "cactus", "daring"],
      deviceName: "Phone",
      appContext: "Desktop workbench"
    };
    for (const listener of listeners) listener(snapshot);
    await nextTick();
    expect(host.get('[data-ghostid-part="peer-receives"]').text()).toBe(
      "Test identity — full copy"
    );
    expect(host.get('[data-ghostid-part="peer-context"]').text()).toContain("Desktop workbench");
    host.unmount();
  });

  it("seeds a join link from screenProps and keeps subsequent input locally controlled", async () => {
    let snapshot: FlowHostSnapshot = { flow: "join", state: "enter-key" };
    const listeners = new Set<(value: FlowHostSnapshot) => void>();
    const send = vi.fn();
    const controller: FlowControllerLike<FlowHostSnapshot, FlowHostAction> = {
      snapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        listener(snapshot);
        return () => listeners.delete(listener);
      },
      send,
      dispose: vi.fn()
    };
    const host = mountScreen(JoinIdentityFlowHost, {
      controller,
      screenProps: { modelValue: "ghostid://link/v1/prefilled" }
    });
    const input = host.get<HTMLInputElement>('[data-ghostid-part="join-value-input"]');
    expect(input.element.value).toBe("ghostid://link/v1/prefilled");

    await input.setValue("ghostid://link/v1/edited");
    await nextTick();
    expect(input.element.value).toBe("ghostid://link/v1/edited");
    await host.get('[data-ghostid-part="continue-button"]').trigger("click");
    await flushPromises();
    expect(send).toHaveBeenCalledWith({
      type: "continue",
      payload: "ghostid://link/v1/edited"
    });

    snapshot = {
      flow: "join",
      state: "join-unlock",
      identityLabel: "Imported identity"
    };
    for (const listener of listeners) listener(snapshot);
    await nextTick();
    const password = host.get<HTMLInputElement>('[data-ghostid-part="password-input"]');
    expect(password.element.value).toBe("");
    await password.setValue("A local password only");
    await nextTick();
    expect(password.element.value).toBe("A local password only");
    host.unmount();
  });

  it("uses the exact core password policy by default and compares confirmations after NFC", async () => {
    const short = mountScreen(CreatePassword, {
      password: "tiny",
      confirmation: ""
    });
    await vi.waitFor(() => {
      expect(short.get('[data-ghostid-part="strength-summary"]').attributes("data-state")).toBe(
        "too-short"
      );
      expect(short.get('[data-ghostid-part="strength-meter"]').attributes("value")).toBe("0.44");
      expect(short.get('[data-ghostid-part="strength-label"]').text()).toBe("Too short");
      expect(short.get('[data-ghostid-part="password-guidance"]').text()).toBe(
        "Needs at least 12 characters. Blocked until it is."
      );
    });
    short.unmount();

    const weak = mountScreen(CreatePassword, {
      password: "aaaaaaaaaaaa",
      confirmation: "aaaaaaaaaaaa"
    });
    await vi.waitFor(() => {
      expect(
        weak.get('[data-ghostid-part="continue-button"]').attributes("disabled")
      ).toBeDefined();
      expect(weak.get('[data-ghostid-part="strength-meter"]').attributes("value")).toBe("0.5");
      expect(weak.get('[data-ghostid-part="strength-label"]').text()).toBe("Weak");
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

    for (const [part, emitted, payload] of [
      ["create-action", "create", undefined],
      ["restore-action", "restore", undefined],
      ["link-action", "link", undefined],
      ["unlock-identity-option", "select", "identity_second"]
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
      const unlockHost = mountScreen(UnlockFlowHost, {
        controller,
        screenProps: {
          variant: "split",
          identities: [IDENTITY, { ...IDENTITY, id: "identity_second", label: "Cold Storage" }]
        }
      });
      const target =
        emitted === "select"
          ? unlockHost.findAll(`[data-ghostid-part="${part}"]`)[1]!
          : unlockHost.get(`[data-ghostid-part="${part}"]`);
      await target.trigger("click");
      await flushPromises();
      expect(send).toHaveBeenCalledWith({ type: "cancel" });
      expect(unlockHost.getComponent(UnlockFlowHost).emitted(emitted)).toEqual([
        payload === undefined ? [] : [payload]
      ]);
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

  it("emits restore from a denied join result without dispatching an unsupported action", async () => {
    const snapshot: FlowHostSnapshot = { flow: "join", state: "denied" };
    const send = vi.fn();
    const controller: FlowControllerLike<FlowHostSnapshot, FlowHostAction> = {
      snapshot: () => snapshot,
      subscribe: (listener) => {
        listener(snapshot);
        return () => undefined;
      },
      send,
      dispose: vi.fn()
    };
    const host = mountScreen(JoinIdentityFlowHost, { controller });

    await host.get('[data-ghostid-part="restore-button"]').trigger("click");
    await flushPromises();

    expect(host.getComponent(JoinIdentityFlowHost).emitted("restore")).toEqual([[]]);
    expect(send).not.toHaveBeenCalled();
    host.unmount();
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

  it("returns to the host application immediately after a successful unlock", async () => {
    let snapshot: FlowHostSnapshot = { state: "enter-password", identity: IDENTITY };
    const listeners = new Set<(value: FlowHostSnapshot) => void>();
    const send = vi.fn(async () => {
      snapshot = { state: "complete", identity: IDENTITY };
      for (const listener of listeners) listener(snapshot);
    });
    const controller: FlowControllerLike<FlowHostSnapshot, FlowHostAction> = {
      snapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        listener(snapshot);
        return () => listeners.delete(listener);
      },
      send,
      dispose: vi.fn()
    };
    const host = mountScreen(UnlockFlowHost, { controller });

    await host.get('[data-ghostid-part="password-input"]').setValue("secret passphrase");
    await host.get('[data-ghostid-part="unlock-form"]').trigger("submit");
    await flushPromises();

    expect(send).toHaveBeenCalledWith({ type: "unlock", payload: "secret passphrase" });
    expect(host.getComponent(UnlockFlowHost).emitted("exit")).toEqual([[]]);
    host.unmount();
  });

  it("renders a recoverable error for a rejected asynchronous flow factory", async () => {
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
    expect(host.find('[data-ghostid-part="flow-loading"]').exists()).toBe(false);
    expect(
      host.get('[data-ghostid-part="flow-initialization-error"]').attributes("data-state")
    ).toBe("error");
    expect(host.get('[data-ghostid-part="error-message"]').text()).toBe(
      "The action could not be completed."
    );
    expect(host.text()).not.toContain("Expected factory failure");
    expect(host.find('[data-ghostid-part="exit-button"]').exists()).toBe(true);
    expect(host.find('[data-ghostid-part="restart-button"]').exists()).toBe(true);
    host.unmount();
    await flushPromises();
  });

  it("contains synchronous flow-factory failures without breaking the provider", () => {
    const host = mount(GhostIdProvider, {
      props: {
        client: client("sync-factory-failure"),
        flowFactories: {
          unlock: () => {
            throw new Error("Synchronous factory canary");
          }
        }
      },
      slots: { default: () => h(UnlockFlowHost) }
    });

    expect(host.find('[data-ghostid-part="flow-initialization-error"]').exists()).toBe(true);
    expect(host.text()).not.toContain("Synchronous factory canary");
    host.unmount();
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

  it("gives the scanner its rendered video element and exposes preview fallback anatomy", async () => {
    let observedVideo: HTMLVideoElement | undefined;
    const scanner = {
      scan: vi.fn(
        async (
          _signal: AbortSignal,
          context?: { readonly video?: HTMLVideoElement }
        ): Promise<string> => {
          observedVideo = context?.video;
          return "ghostid://link/v1/scanned";
        }
      )
    };
    const host = mountScreen(JoinEnterKey, { modelValue: "" }, { scanner });
    const preview = host.get('[data-ghostid-part="scanner-preview"]');
    const video = host.get<HTMLVideoElement>('[data-ghostid-part="scanner-video"]');

    expect(preview.attributes("data-state")).toBe("idle");
    expect(video.element.tagName).toBe("VIDEO");
    expect(host.find('[data-ghostid-part="scanner-overlay"]').exists()).toBe(true);
    expect(host.find('[data-ghostid-part="scanner-guide"]').exists()).toBe(true);
    expect(host.find('[data-ghostid-part="scanner-preview-label"]').exists()).toBe(true);
    expect(host.find('[data-ghostid-part="manual-entry-divider"]').exists()).toBe(true);

    await host.get('[data-ghostid-part="scan-button"]').trigger("click");
    await flushPromises();

    expect(scanner.scan).toHaveBeenCalledOnce();
    expect(observedVideo).toBe(video.element);
    expect(host.getComponent(JoinEnterKey).emitted("update:modelValue")).toContainEqual([
      "ghostid://link/v1/scanned"
    ]);
    host.unmount();
  });

  it("ticks an expiresAt countdown and releases its interval on unmount", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    let host: VueWrapper | undefined;
    try {
      host = mountScreen(ShareCode, {
        value: "ghostid://link/v1/countdown",
        expiresAt: 1_800_000_005_000
      });
      const countdown = () => host?.get('[data-ghostid-part="session-countdown"]');

      expect(countdown()?.attributes("data-remaining-seconds")).toBe("5");
      expect(vi.getTimerCount()).toBe(1);

      await vi.advanceTimersByTimeAsync(1_000);
      await nextTick();

      expect(countdown()?.attributes("data-remaining-seconds")).toBe("4");
      host.unmount();
      host = undefined;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      host?.unmount();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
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
        [RestoreIdentityFlowHost, makeController({ state: "cancelled" }), {}],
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
      if (component === CreateIdentityFlowHost) {
        expect(host.get('[data-ghostid-part="screen-title"]').text()).toBe("Flow cancelled");
        expect(host.get('[data-ghostid-part="screen-description"]').text()).toBe(
          "No sensitive input from this flow was retained."
        );
        expect(host.get('[data-ghostid-part="exit-button"]').text()).toBe("Return to identities");
      }
      if (
        component === RestoreIdentityFlowHost &&
        host.get('[data-ghostid-part="flow-host"]').attributes("data-state") === "cancelled"
      ) {
        expect(host.get('[data-ghostid-part="screen-title"]').text()).toBe("Restore cancelled");
      }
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
