import { mount, type VueWrapper } from "@vue/test-utils";
import { h, type Component } from "vue";
import { describe, expect, it } from "vitest";
import {
  GhostIdProvider,
  JoinCompareWords,
  JoinResult,
  JoinUnlock,
  ReviewDevice,
  ShareResult,
  ShareStart,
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
  props: Readonly<Record<string, unknown>> = {},
  config: GhostIdUiConfig = {}
): VueWrapper {
  return mount(GhostIdProvider, {
    props: { client, config, disposeOnUnmount: false },
    slots: { default: () => h(component, props) }
  });
}

describe("linking screen anatomy", () => {
  it("explains all three consequences before sharing starts", () => {
    const host = mountScreen(ShareStart, { identityLabel: "Main Identity" });
    const notices = host.findAll('[data-ghostid-part="share-notice"]');

    expect(notices).toHaveLength(3);
    expect(notices.map((notice) => notice.attributes("data-notice"))).toEqual([
      "control",
      "encryption",
      "verification"
    ]);
    expect(notices.map((notice) => notice.get("strong").text())).toEqual([
      "Only link devices you physically control.",
      "The transfer is encrypted end to end",
      "You’ll compare four words"
    ]);
    expect(host.text()).toContain("never your seed or password");
    expect(host.text()).toContain("That check is what stops an impostor in the middle");
    expect(host.get('[data-ghostid-part="begin-share-button"]').text()).toBe(
      "I understand — start linking"
    );
    host.unmount();
  });

  it("puts the interception warning and approval consequence in both SAS paths", () => {
    const words = ["valley", "harbor", "cactus", "orbit"];
    const review = mountScreen(ReviewDevice, {
      words,
      peer: { name: "Maria's iPhone 15", app: "Ledger Desk 0.4.2" },
      receives: "Main Identity — full copy"
    });

    expect(review.get('[data-ghostid-part="approval-heading"]').text()).toBe("You are approving");
    expect(review.get('[data-ghostid-part="sas-security-note"]').text()).toContain(
      "someone may be sitting between your devices"
    );
    expect(review.get('[data-ghostid-part="peer-receives"]').text()).toBe(
      "Main Identity — full copy"
    );
    review.unmount();

    const join = mountScreen(JoinCompareWords, { words });
    expect(join.get('[data-ghostid-part="sas-prompt"]').text()).toBe(
      "Say them out loud in this order. All four must be identical on the other device before anyone approves."
    );
    expect(join.get('[data-ghostid-part="sas-security-note"]').text()).toContain(
      "Someone may be sitting between your devices"
    );
    expect(join.get('[data-ghostid-part="transfer-gate-note"]').text()).toBe(
      "Nothing moves until the other device approves. You can stop here at no cost."
    );
    join.unmount();
  });

  it("renders terminal-state-specific copy and safe actions", () => {
    const shared = mountScreen(ShareResult, {
      state: "success",
      deviceName: "Maria's iPhone"
    });
    expect(shared.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "Maria's iPhone now holds this identity."
    );
    expect(shared.get('[data-ghostid-part="result-detail"]').attributes("data-detail")).toBe(
      "risk"
    );
    expect(shared.get('[data-ghostid-part="complete-button"]').text()).toBe("Done");
    shared.unmount();

    const denied = mountScreen(JoinResult, { state: "denied" });
    expect(denied.get('[data-ghostid-part="screen-title"]').text()).toContain(
      "the words didn't match"
    );
    expect(denied.get('[data-ghostid-part="result-detail"]').attributes("data-detail")).toBe(
      "recovery"
    );
    expect(denied.get('[data-ghostid-part="retry-button"]').text()).toBe("Start over");
    expect(denied.get('[data-ghostid-part="restore-button"]').text()).toBe("Type my seed instead");
    denied.unmount();

    const timedOut = mountScreen(ShareResult, { state: "timeout" });
    expect(
      timedOut.get('[data-ghostid-part="result-indicator"]').attributes("data-terminal-state")
    ).toBe("timeout");
    expect(timedOut.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "The link timed out before the devices met."
    );
    expect(timedOut.find('[data-ghostid-part="complete-button"]').exists()).toBe(false);
    timedOut.unmount();

    const cancelled = mountScreen(JoinResult, { state: "cancelled" });
    expect(cancelled.get('[data-ghostid-part="complete-button"]').text()).toBe("Done");
    expect(cancelled.find('[data-ghostid-part="retry-button"]').exists()).toBe(false);
    cancelled.unmount();
  });

  it("explains the imported password while retaining the required cancel path", () => {
    const host = mountScreen(JoinUnlock, {
      identityLabel: "Main Identity",
      modelValue: ""
    });

    expect(host.get('[data-ghostid-part="screen-title"]').text()).toBe(
      "Enter the password from your other device."
    );
    expect(host.get('[data-ghostid-part="screen-description"]').text()).toBe(
      "The file arrived still locked. It uses the password you already set for “Main Identity” — not a new one, and it was never sent over the wire."
    );
    expect(host.get('[data-ghostid-part="unlock-button"]').text()).toBe("Unlock and finish");
    expect(host.find('[data-ghostid-part="cancel-button"]').exists()).toBe(true);
    host.unmount();
  });

  it("keeps an explicit cancellation path after local SAS confirmation", async () => {
    const host = mountScreen(JoinCompareWords, {
      words: ["valley", "harbor", "cactus", "orbit"],
      awaitingApproval: true,
      busy: true
    });
    const cancel = host.get('[data-ghostid-part="reject-button"]');
    expect(cancel.text()).toBe("Cancel");
    await cancel.trigger("click");
    expect(host.findComponent(JoinCompareWords).emitted("cancel")).toHaveLength(1);
    expect(host.findComponent(JoinCompareWords).emitted("reject")).toBeUndefined();
    host.unmount();
  });
});
