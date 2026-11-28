import { flushPromises, mount } from "@vue/test-utils";
import {
  GhostIdError,
  ManagementFlowController,
  type IdentitySummary,
  type Vault
} from "@ghostdagger/ghostid-core";
import { h, type Component } from "vue";
import { describe, expect, it, vi } from "vitest";

import {
  GhostIdProvider,
  IdentityFlowHost,
  type FlowControllerLike,
  type GhostIdClientLike
} from "../src/index.js";

const IDENTITY: IdentitySummary = {
  id: `identity_${"A".repeat(64)}`,
  fingerprint: "AAAAAAAA",
  publicKey: `02${"A".repeat(64)}`,
  label: "Managed identity",
  metadata: {},
  createdAt: "2026-09-11T12:00:00.000Z",
  locked: true
};

function providerClient(): GhostIdClientLike {
  return {
    vault: {
      listIdentities: async () => [IDENTITY],
      getIdentity: async () => IDENTITY,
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
}

function invalidationClient(): {
  readonly client: GhostIdClientLike;
  readonly publish: (event: unknown) => void;
} {
  let listener: ((snapshot: unknown, event?: unknown) => void) | undefined;
  const client: GhostIdClientLike = {
    ...providerClient(),
    subscribe(next) {
      listener = next;
      return () => {
        listener = undefined;
      };
    }
  };
  return {
    client,
    publish: (event) => listener?.(client.snapshot(), event)
  };
}

function managementVault(overrides: Partial<Vault> = {}): Vault {
  return {
    renameIdentity: async () => undefined,
    changePassword: async () => undefined,
    revealMnemonic: async () => "",
    setAutoLockPolicy: async () => undefined,
    clearAutoLockOverride: async () => undefined,
    deleteIdentity: async () => undefined,
    getIdentity: async () => IDENTITY,
    ...overrides
  } as Vault;
}

function mountHost(
  controller: ManagementFlowController,
  client: GhostIdClientLike = providerClient(),
  screenProps: Readonly<Record<string, unknown>> = {}
) {
  return mount(GhostIdProvider, {
    attachTo: document.body,
    props: { client },
    slots: {
      default: () =>
        h(IdentityFlowHost as Component, {
          controller: controller as unknown as FlowControllerLike,
          screenProps
        })
    }
  });
}

describe("IdentityFlowHost management routing", () => {
  it("exits from identity home but returns editor cancellation to identity home", async () => {
    const homeController = new ManagementFlowController(managementVault(), IDENTITY);
    const home = mountHost(homeController);
    await home.get('[data-ghostid-part="back-button"]').trigger("click");
    await flushPromises();
    expect(home.getComponent(IdentityFlowHost).emitted("exit")).toHaveLength(1);
    expect(homeController.snapshot().state).toBe("identity-home");
    home.unmount();

    const editorController = new ManagementFlowController(managementVault(), IDENTITY);
    const editor = mountHost(editorController);
    await editor.get('[data-ghostid-part="rename-action"]').trigger("click");
    await flushPromises();
    expect(editor.get('[data-ghostid-part="rename-identity"]')).toBeTruthy();
    await editor.get('[data-ghostid-part="identity-name-input"]').setValue("");
    await flushPromises();
    expect(
      editor.get<HTMLInputElement>('[data-ghostid-part="identity-name-input"]').element.value
    ).toBe("");
    await editor.get('[data-ghostid-part="cancel-button"]').trigger("click");
    await flushPromises();
    expect(editorController.snapshot().state).toBe("identity-home");
    expect(editor.get('[data-ghostid-part="identity-home"]')).toBeTruthy();
    expect(editor.getComponent(IdentityFlowHost).emitted("exit")).toBeUndefined();
    editor.unmount();
  });

  it("locks through the provider vault before leaving identity home", async () => {
    const lock = vi.fn(async () => undefined);
    const baseClient = providerClient();
    const lockingClient: GhostIdClientLike = {
      ...baseClient,
      vault: { ...baseClient.vault, lock }
    };
    const controller = new ManagementFlowController(managementVault(), {
      ...IDENTITY,
      locked: false
    });
    const host = mountHost(controller, lockingClient);

    expect(host.get('[data-ghostid-part="lock-button"]').text()).toBe("Lock now");
    await host.get('[data-ghostid-part="lock-button"]').trigger("click");
    await flushPromises();

    expect(lock).toHaveBeenCalledWith(IDENTITY.id);
    expect(host.getComponent(IdentityFlowHost).emitted("exit")).toHaveLength(1);
    host.unmount();
  });

  it("locks after a completed management edit returns to identity home", async () => {
    const lock = vi.fn(async () => undefined);
    const baseClient = providerClient();
    const controller = new ManagementFlowController(managementVault(), IDENTITY);
    const host = mountHost(controller, {
      ...baseClient,
      vault: { ...baseClient.vault, lock }
    });

    await host.get('[data-ghostid-part="rename-action"]').trigger("click");
    await host.get('[data-ghostid-part="identity-name-input"]').setValue("New label");
    await host.get('[data-ghostid-part="save-button"]').trigger("click");
    await flushPromises();
    expect(controller.snapshot().state).toBe("complete");

    await host.get('[data-ghostid-part="lock-button"]').trigger("click");
    await flushPromises();

    expect(lock).toHaveBeenCalledWith(IDENTITY.id);
    expect(host.getComponent(IdentityFlowHost).emitted("exit")).toHaveLength(1);
    host.unmount();
  });

  it("renders the originating editor while saving", async () => {
    let finishRename: (() => void) | undefined;
    const rename = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishRename = resolve;
        })
    );
    const controller = new ManagementFlowController(
      managementVault({ renameIdentity: rename }),
      IDENTITY
    );
    const host = mountHost(controller);
    await host.get('[data-ghostid-part="rename-action"]').trigger("click");
    await host.get('[data-ghostid-part="identity-name-input"]').setValue("New label");
    await host.get('[data-ghostid-part="save-button"]').trigger("click");
    await flushPromises();

    expect(controller.snapshot()).toMatchObject({
      state: "saving",
      savingFrom: "rename",
      busy: true
    });
    expect(host.get('[data-ghostid-part="flow-host"]').attributes("data-state")).toBe("saving");
    expect(host.get('[data-ghostid-part="rename-identity"]')).toBeTruthy();
    expect(host.find('[data-ghostid-part="unknown-screen"]').exists()).toBe(false);
    expect(host.get('[data-ghostid-part="cancel-button"]').attributes("disabled")).toBeDefined();
    expect(() => controller.back()).toThrow(expect.objectContaining({ code: "OPERATION_FAILED" }));
    await host.get('[data-ghostid-part="cancel-button"]').trigger("click");
    expect(controller.snapshot().state).toBe("saving");

    finishRename?.();
    await flushPromises();
    expect(controller.snapshot().state).toBe("complete");
    host.unmount();
  });

  it("does not exit or dispatch another action while deletion is in flight", async () => {
    let finishDelete: (() => void) | undefined;
    const deleteIdentity = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishDelete = resolve;
        })
    );
    const controller = new ManagementFlowController(managementVault({ deleteIdentity }), IDENTITY);
    const host = mountHost(controller, providerClient(), { showDelete: true });

    await host.get('[data-ghostid-part="delete-action"]').trigger("click");
    await flushPromises();
    expect(controller.snapshot()).toMatchObject({
      state: "saving",
      savingFrom: "identity-home",
      busy: true
    });
    for (const part of [
      "rename-action",
      "change-password-action",
      "reveal-seed-action",
      "auto-lock-action",
      "delete-action",
      "back-button"
    ]) {
      expect(host.get(`[data-ghostid-part="${part}"]`).attributes("disabled")).toBeDefined();
    }
    await host.get('[data-ghostid-part="back-button"]').trigger("click");
    expect(host.getComponent(IdentityFlowHost).emitted("exit")).toBeUndefined();

    finishDelete?.();
    await flushPromises();
    expect(host.getComponent(IdentityFlowHost).emitted("exit")).toHaveLength(1);
    host.unmount();
  });

  it("clears and exits a locked management form after critical client invalidation", async () => {
    const invalidation = invalidationClient();
    const controller = new ManagementFlowController(managementVault(), IDENTITY);
    controller.open("change-password");
    const host = mountHost(controller, invalidation.client, {
      assess: () => ({ valid: true, score: 4 })
    });
    const inputs = host.findAll<HTMLInputElement>('[data-ghostid-part="password-input"]');
    await inputs[0]!.setValue("current password canary");
    await inputs[1]!.setValue("next password canary");
    await inputs[2]!.setValue("next password canary");

    invalidation.publish({
      type: "VAULT_INVALIDATED",
      action: "deleted",
      identityId: IDENTITY.id
    });
    await flushPromises();

    expect(host.getComponent(IdentityFlowHost).emitted("exit")).toHaveLength(1);
    expect(
      host
        .findAll<HTMLInputElement>('[data-ghostid-part="password-input"]')
        .map((input) => input.element.value)
    ).toEqual(["", "", ""]);
    expect(() => controller.snapshot()).toThrow(expect.objectContaining({ code: "DISPOSED" }));
    host.unmount();
  });

  it("clears password-change and reveal inputs after click-driven inline failures", async () => {
    const failure = () => Promise.reject(new GhostIdError("UNLOCK_FAILED"));
    const controller = new ManagementFlowController(
      managementVault({ changePassword: failure, revealMnemonic: failure }),
      IDENTITY
    );
    controller.open("change-password");
    const host = mountHost(controller, providerClient(), {
      assess: () => ({ valid: true, score: 4 })
    });
    const passwordInputs = host.findAll<HTMLInputElement>('[data-ghostid-part="password-input"]');
    await passwordInputs[0]!.setValue("wrong current password");
    await passwordInputs[1]!.setValue("new strong password 9482!");
    await passwordInputs[2]!.setValue("new strong password 9482!");
    await host.get('[data-ghostid-part="save-button"]').trigger("click");
    await flushPromises();
    expect(controller.snapshot().state).toBe("change-password");
    expect(host.get('[data-ghostid-part="change-password"]')).toBeTruthy();
    expect(host.get('[data-ghostid-part="error-message"]').attributes("role")).toBe("alert");
    expect(
      host
        .findAll<HTMLInputElement>('[data-ghostid-part="password-input"]')
        .map((input) => input.element.value)
    ).toEqual(["", "", ""]);

    controller.back();
    controller.open("reveal-seed");
    await flushPromises();
    await host.get('[data-ghostid-part="password-input"]').setValue("wrong reveal password");
    await host.get('[data-ghostid-part="reveal-button"]').trigger("click");
    await flushPromises();
    expect(controller.snapshot().state).toBe("reveal-seed");
    expect(host.get('[data-ghostid-part="reveal-seed"]')).toBeTruthy();
    expect(host.get('[data-ghostid-part="error-message"]').attributes("role")).toBe("alert");
    expect(host.get<HTMLInputElement>('[data-ghostid-part="password-input"]').element.value).toBe(
      ""
    );
    host.unmount();
  });

  it("surfaces direct delete and clear-auto-lock storage failures inline", async () => {
    const failure = () => Promise.reject(new GhostIdError("STORAGE_FAILED"));
    const deleteController = new ManagementFlowController(
      managementVault({ deleteIdentity: failure }),
      IDENTITY
    );
    const deletion = mountHost(deleteController, providerClient(), { showDelete: true });
    await deletion.get('[data-ghostid-part="delete-action"]').trigger("click");
    await flushPromises();
    expect(deleteController.snapshot()).toMatchObject({
      state: "identity-home",
      error: { code: "STORAGE_FAILED" }
    });
    expect(deletion.get('[data-ghostid-part="error-message"]').attributes("role")).toBe("alert");
    expect(deletion.getComponent(IdentityFlowHost).emitted("exit")).toBeUndefined();
    deletion.unmount();

    const clearController = new ManagementFlowController(
      managementVault({ clearAutoLockOverride: failure }),
      IDENTITY
    );
    clearController.open("auto-lock");
    const clearing = mountHost(clearController);
    await clearing.get('[data-ghostid-part="save-button"]').trigger("click");
    await flushPromises();
    expect(clearController.snapshot()).toMatchObject({
      state: "auto-lock",
      error: { code: "STORAGE_FAILED" }
    });
    expect(clearing.get('[data-ghostid-part="error-message"]').attributes("role")).toBe("alert");
    clearing.unmount();
  });

  it("submits changed auto-lock policy objects and preserves the selected option", async () => {
    const setAutoLockPolicy = vi.fn(async () => undefined);
    const controller = new ManagementFlowController(
      managementVault({ setAutoLockPolicy }),
      IDENTITY
    );
    const host = mountHost(controller);
    await host.get('[data-ghostid-part="auto-lock-action"]').trigger("click");
    await flushPromises();

    const select = host.get<HTMLSelectElement>('[data-ghostid-part="auto-lock-select"]');
    expect(select.element.value).toBe("0");
    await select.setValue("1");
    await flushPromises();
    expect(select.element.value).toBe("1");

    await host.get('[data-ghostid-part="save-button"]').trigger("click");
    await flushPromises();
    expect(setAutoLockPolicy).toHaveBeenCalledWith(
      { mode: "duration", durationMs: 300_000, resetOnActivity: true },
      IDENTITY.id
    );
    host.unmount();
  });

  it("preserves a null auto-lock selection and clears the local override", async () => {
    const existingPolicy = {
      mode: "duration" as const,
      durationMs: 300_000,
      resetOnActivity: true
    };
    const identity = { ...IDENTITY, autoLock: existingPolicy };
    const clearAutoLockOverride = vi.fn(async () => undefined);
    const setAutoLockPolicy = vi.fn(async () => undefined);
    const controller = new ManagementFlowController(
      managementVault({
        clearAutoLockOverride,
        setAutoLockPolicy,
        getIdentity: async () => identity
      }),
      identity
    );
    const host = mountHost(controller);
    await host.get('[data-ghostid-part="auto-lock-action"]').trigger("click");
    await flushPromises();

    const select = host.get<HTMLSelectElement>('[data-ghostid-part="auto-lock-select"]');
    expect(select.element.value).toBe("1");
    await select.setValue("0");
    await flushPromises();
    expect(select.element.value).toBe("0");

    await host.get('[data-ghostid-part="save-button"]').trigger("click");
    await flushPromises();
    expect(clearAutoLockOverride).toHaveBeenCalledWith(IDENTITY.id);
    expect(setAutoLockPolicy).not.toHaveBeenCalled();
    host.unmount();
  });

  it("clears and exits an identity-bound host when the provider reports auto-lock", async () => {
    type Snapshot = {
      readonly status: "ready";
      readonly unlockedIdentityId?: string;
      readonly revision: number;
    };
    let snapshot: Snapshot = {
      status: "ready",
      unlockedIdentityId: IDENTITY.id,
      revision: 1
    };
    const listeners = new Set<(value: Snapshot) => void>();
    const scopedClient = providerClient() as GhostIdClientLike<Snapshot>;
    scopedClient.snapshot = () => snapshot;
    scopedClient.subscribe = (listener) => {
      listeners.add(listener);
      listener(snapshot);
      return () => listeners.delete(listener);
    };
    const controller = new ManagementFlowController(managementVault(), IDENTITY);
    const host = mountHost(controller, scopedClient);

    snapshot = { status: "ready", revision: 2 };
    for (const listener of listeners) listener(snapshot);
    await flushPromises();

    expect(host.getComponent(IdentityFlowHost).emitted("exit")).toHaveLength(1);
    expect(() => controller.snapshot()).toThrow(expect.objectContaining({ code: "DISPOSED" }));
    host.unmount();
  });
});
