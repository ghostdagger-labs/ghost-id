import {
  createGhostId,
  MemoryIdentityStore,
  type GhostIdClient,
  type GhostIdExperienceResult
} from "@ghostdagger/ghostid-core";
import { mount, flushPromises } from "@vue/test-utils";
import { defineComponent, h, ref, type Component } from "vue";
import { describe, expect, it, vi } from "vitest";
import { GhostIdExperience, GhostIdProvider, CreateIdentityFlowHost } from "../src/index.js";

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const PASSWORD = "correct horse battery staple! 2026";
function testClient(linking = false, store = new MemoryIdentityStore()): GhostIdClient {
  return createGhostId({
    appId: "com.example.vue.experience",
    defaultChainId: "test:chain",
    store,
    broadcastChannelFactory: () => undefined,
    adapters: [
      {
        chainId: "test:chain",
        derivePublic: async () => ({
          publicKey: new Uint8Array(33),
          address: "test:public",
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
    ...(linking ? { linking: { relayUrls: ["ws://localhost:8787/v1/ws"] } } : {})
  });
}

describe("GhostIdExperience", () => {
  it("coordinates welcome, acquisition and back while hiding unavailable linking", async () => {
    const client = testClient();
    const host = mount(GhostIdProvider, {
      props: { client },
      slots: { default: () => h(GhostIdExperience) }
    });
    await flushPromises();
    expect(host.find('[data-ghostid-screen="welcome"]').exists()).toBe(true);
    expect(host.find('[data-ghostid-part="link-existing-button"]').exists()).toBe(false);
    await host.get('[data-ghostid-part="continue-button"]').trigger("click");
    await flushPromises();
    expect(host.find('[data-action="link"]').exists()).toBe(false);
    await host.get('[data-action="create"]').trigger("click");
    await flushPromises();
    expect(host.find('[data-ghostid-screen="generate-seed"]').exists()).toBe(true);
    await host.get('[data-ghostid-part="back-button"]').trigger("click");
    await flushPromises();
    expect(host.find('[data-ghostid-screen="choose-action"]').exists()).toBe(true);
    host.unmount();
  });

  it("keeps an access journey independent of provider lifetime and permits reopening", async () => {
    const client = testClient();
    const record = await client.vault.createIdentity({
      mnemonic: MNEMONIC,
      password: PASSWORD,
      label: "Vue"
    });
    const open = ref(true);
    const complete = vi.fn<(result: GhostIdExperienceResult) => void>(() => {
      open.value = false;
    });
    const host = mount(GhostIdProvider, {
      props: { client },
      slots: { default: () => (open.value ? h(GhostIdExperience, { onComplete: complete }) : null) }
    });
    await flushPromises();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith({
      intent: "access",
      identityId: record.id,
      reason: "unlocked"
    });
    expect(client.vault.getUnlockedIdentityId()).toBe(record.id);
    open.value = true;
    await flushPromises();
    expect(complete).toHaveBeenCalledTimes(2);
    host.unmount();
    expect(client.snapshot().status).toBe("disposed");
  });

  it("preserves result acknowledgement and typed outcomes without double disposal", async () => {
    const client = testClient();
    const flow = client.createIdentityFlow({ mnemonic: MNEMONIC });
    const dispose = vi.fn(() => flow.dispose());
    const presented = {
      snapshot: () => flow.snapshot(),
      subscribe: (listener: Parameters<typeof flow.subscribe>[0]) => flow.subscribe(listener),
      dispose
    };
    const complete = vi.fn();
    const host = mount(GhostIdProvider, {
      props: { client, flowFactories: { create: () => presented } },
      slots: { default: () => h(GhostIdExperience, { intent: "create", onComplete: complete }) }
    });
    await flushPromises();
    flow.revealSeed();
    flow.acknowledgeSeed();
    flow.beginVerification();
    flow.verifySeed(MNEMONIC);
    flow.setLabel("Vue");
    await flow.submitPassword(PASSWORD);
    await flushPromises();
    expect(host.find('[data-ghostid-screen="setup-complete"]').exists()).toBe(true);
    expect(complete).not.toHaveBeenCalled();
    await host.get('[data-ghostid-part="complete-button"]').trigger("click");
    await flushPromises();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
    host.unmount();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("borrowed standalone bindings detach without disposing their controller", async () => {
    const client = testClient();
    const flow = client.createIdentityFlow();
    const dispose = vi.spyOn(flow, "dispose");
    const host = mount(GhostIdProvider, {
      props: { client, disposeOnUnmount: false },
      slots: {
        default: () =>
          h(CreateIdentityFlowHost as Component, {
            controller: flow,
            controllerOwnership: "borrowed"
          })
      }
    });
    await flushPromises();
    host.unmount();
    await flushPromises();
    expect(dispose).not.toHaveBeenCalled();
    expect(flow.snapshot().state).toBe("generate-seed");
    client.dispose();
  });

  it("forwards slots and updates presentation without recreating its controller", async () => {
    const client = testClient();
    const create = vi.spyOn(client, "createIdentityFlow");
    const copy = ref("Original");
    const Root = defineComponent({
      setup: () => () =>
        h(
          GhostIdProvider,
          { client, config: { copy: { strings: { generateSeedTitle: copy.value } } } },
          {
            default: () =>
              h(
                GhostIdExperience,
                { intent: "create" },
                { revealIcon: () => h("span", { "data-test-icon": "yes" }) }
              )
          }
        )
    });
    const host = mount(Root);
    await flushPromises();
    expect(host.find('[data-test-icon="yes"]').exists()).toBe(true);
    copy.value = "Updated";
    await flushPromises();
    expect(host.get('[data-ghostid-part="screen-title"]').text()).toBe("Updated");
    expect(create).toHaveBeenCalledTimes(1);
    host.unmount();
  });

  it("rejects a second surface without disturbing the first and reports a typed error", async () => {
    const client = testClient();
    const error = vi.fn();
    const host = mount(GhostIdProvider, {
      props: { client },
      slots: {
        default: () => [
          h(GhostIdExperience),
          h(GhostIdExperience, { intent: "create", onError: error })
        ]
      }
    });
    await flushPromises();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0].code).toBe("EXPERIENCE_BUSY");
    expect(host.find('[data-ghostid-screen="welcome"]').exists()).toBe(true);
    expect(host.find('[data-ghostid-part="experience-error"]').exists()).toBe(true);
    host.unmount();
  });

  it("prefills a pairing link without starting a connection and freezes mounted request props", async () => {
    const client = testClient(true);
    const link = ref("ghostid://initial-public-link");
    const host = mount(GhostIdProvider, {
      props: { client },
      slots: { default: () => h(GhostIdExperience, { intent: "join", pairingLink: link.value }) }
    });
    await flushPromises();
    expect(host.find('[data-ghostid-part="join-enter-key"]').exists()).toBe(true);
    expect(host.get<HTMLInputElement>('[data-ghostid-part="join-value-input"]').element.value).toBe(
      link.value
    );
    link.value = "ghostid://another-link";
    await flushPromises();
    expect(host.get<HTMLInputElement>('[data-ghostid-part="join-value-input"]').element.value).toBe(
      "ghostid://initial-public-link"
    );
    host.unmount();
  });
  it("reports initialization failure once and retries through the same surface", async () => {
    class RetryStore extends MemoryIdentityStore {
      attempts = 0;
      override initialize() {
        if (++this.attempts === 1) return Promise.reject(new Error("storage detail canary"));
        return super.initialize();
      }
    }
    const store = new RetryStore();
    const client = testClient(false, store);
    const error = vi.fn();
    const host = mount(GhostIdProvider, {
      props: { client },
      slots: { default: () => h(GhostIdExperience, { onError: error }) }
    });
    await flushPromises();
    expect(error).toHaveBeenCalledTimes(1);
    expect(host.find('[data-ghostid-part="experience-error"]').exists()).toBe(true);
    expect(host.text()).not.toContain("storage detail canary");
    await host.get('[data-ghostid-part="retry-button"]').trigger("click");
    await flushPromises();
    expect(host.find('[data-ghostid-screen="welcome"]').exists()).toBe(true);
    expect(store.attempts).toBe(2);
    host.unmount();
  });
});
