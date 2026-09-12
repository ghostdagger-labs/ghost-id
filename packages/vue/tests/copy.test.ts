import { mount, type VueWrapper } from "@vue/test-utils";
import { h, type Component } from "vue";
import { describe, expect, it } from "vitest";
import {
  ChooseAction,
  GhostIdProvider,
  IdentityHome,
  PasswordField,
  SeedWords,
  ShareStart,
  Welcome,
  type GhostIdClientLike,
  type GhostIdUiConfig
} from "../src/index.js";

const client: GhostIdClientLike = {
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
  snapshot: () => ({}),
  subscribe: () => () => undefined,
  recordActivity: () => undefined,
  dispose: () => undefined
};

function mountScreen(
  component: Component,
  props: Readonly<Record<string, unknown>>,
  config: GhostIdUiConfig
): VueWrapper {
  return mount(GhostIdProvider, {
    props: { client, config, disposeOnUnmount: false },
    slots: { default: () => h(component, props) }
  });
}

describe("provider-scoped copy", () => {
  it("overrides arbitrary setup and linking strings with terminology interpolation", () => {
    const config: GhostIdUiConfig = {
      terminology: { identity: "vault", identities: "vaults" },
      copy: {
        strings: {
          chooseActionTitle: "Create a private {identity}",
          chooseActionEyebrow: "ADD A {Identity}",
          chooseActionDescription: "SETUP DESCRIPTION",
          chooseActionAriaLabel: "SETUP ARIA {identities}",
          chooseCreateTitle: "NEW {Identity}",
          chooseCreateDescription: "CREATE ROUTE DESCRIPTION",
          welcomeWarningTitle: "WELCOME WARNING",
          welcomeWarningDescription: "PROTECT THIS {identity}",
          welcomeContinue: "WELCOME ACTION",
          shareStartTitle: "Send this {identity} elsewhere",
          shareStartWarning: "LINK WARNING",
          beginSharing: "LINK ACTION"
        }
      }
    };
    const setup = mountScreen(ChooseAction, {}, config);
    expect(setup.get('[data-ghostid-part="screen-title"]').text()).toBe("Create a private vault");
    expect(setup.get('[data-ghostid-part="screen-eyebrow"]').text()).toBe("ADD A Vault");
    expect(setup.text()).toContain("SETUP DESCRIPTION");
    expect(setup.get('[data-ghostid-part="action-list"]').attributes("aria-label")).toBe(
      "SETUP ARIA vaults"
    );
    expect(
      setup
        .get('[data-ghostid-part="create-action"]')
        .get('[data-ghostid-part="action-title"]')
        .text()
    ).toBe("NEW Vault");
    expect(
      setup
        .get('[data-ghostid-part="create-action"]')
        .get('[data-ghostid-part="action-description"]')
        .text()
    ).toBe("CREATE ROUTE DESCRIPTION");

    const welcome = mountScreen(Welcome, {}, config);
    expect(welcome.get('[data-ghostid-part="welcome-warning-title"]').text()).toBe(
      "WELCOME WARNING"
    );
    expect(welcome.get('[data-ghostid-part="welcome-warning-description"]').text()).toBe(
      "PROTECT THIS vault"
    );
    expect(welcome.get('[data-ghostid-part="continue-button"]').text()).toBe("WELCOME ACTION");

    const linking = mountScreen(ShareStart, {}, config);
    expect(linking.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "Send this vault elsewhere"
    );
    expect(linking.text()).toContain("LINK WARNING");
    expect(linking.get('[data-ghostid-part="begin-share-button"]').text()).toBe("LINK ACTION");

    setup.unmount();
    welcome.unmount();
    linking.unmount();
  });

  it("overrides management, seed, primitive, and dynamic template strings", () => {
    const config: GhostIdUiConfig = {
      terminology: { identity: "profile", identities: "profiles" },
      copy: {
        strings: {
          identityHomeDescription: "MANAGE {identity}",
          statusLabel: "STATE LABEL",
          encryptedOnDevice: "LOCAL CIPHERTEXT",
          deleteIdentityAction: "ERASE {Identity}",
          seedWordsLabel: "WORDS ARIA",
          seedSheetLabel: "SHEET ARIA",
          seedSheetHeading: "SHEET COUNT={count}",
          seedSheetOrderNote: "SHEET NOTE",
          passwordLabel: "PASSPHRASE LABEL",
          showPassword: "DISCLOSE PASSWORD",
          hidePassword: "CONCEAL PASSWORD"
        }
      }
    };
    const management = mountScreen(
      IdentityHome,
      { identity: { id: "identity_example", label: "Example", locked: true }, showDelete: true },
      config
    );
    expect(management.text()).toContain("MANAGE profile");
    expect(management.text()).toContain("STATE LABEL");
    expect(management.text()).toContain("LOCAL CIPHERTEXT");
    expect(
      management
        .get('[data-ghostid-part="delete-action"]')
        .get('[data-ghostid-part="management-action-label"]')
        .text()
    ).toBe("ERASE Profile");

    const seed = mountScreen(
      SeedWords,
      { words: ["alpha", "bravo"], revealed: true, variant: "sheet" },
      config
    );
    expect(seed.get('[data-ghostid-part="seed-sheet"]').attributes("aria-label")).toBe(
      "SHEET ARIA"
    );
    expect(seed.get('[data-ghostid-part="seed-grid"]').attributes("aria-label")).toBe("WORDS ARIA");
    expect(seed.text()).toContain("SHEET COUNT=2");
    expect(seed.text()).toContain("SHEET NOTE");

    const password = mountScreen(PasswordField, { modelValue: "secret", revealed: false }, config);
    expect(password.get('[data-ghostid-part="field-label"]').text()).toBe("PASSPHRASE LABEL");
    expect(password.get('[data-ghostid-part="reveal-toggle"]').text()).toBe("DISCLOSE PASSWORD");
    const revealedPassword = mountScreen(
      PasswordField,
      { modelValue: "secret", revealed: true },
      config
    );
    expect(revealedPassword.get('[data-ghostid-part="reveal-toggle"]').text()).toBe(
      "CONCEAL PASSWORD"
    );

    management.unmount();
    seed.unmount();
    password.unmount();
    revealedPassword.unmount();
  });

  it("does not leak copy or terminology between providers", () => {
    const overridden = mountScreen(
      ChooseAction,
      {},
      {
        terminology: { identity: "account", identities: "accounts" },
        copy: { strings: { chooseActionTitle: "OVERRIDE {identity}" } }
      }
    );
    const defaults = mountScreen(ChooseAction, {}, {});

    expect(overridden.get('[data-ghostid-part="screen-title"]').text()).toBe("OVERRIDE account");
    expect(defaults.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "Three ways in. All of them end the same way."
    );
    expect(defaults.get('[data-ghostid-part="screen-eyebrow"]').text()).toBe("Add an identity");

    overridden.unmount();
    defaults.unmount();
  });
});
