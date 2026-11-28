import { afterEach, describe, expect, test } from "bun:test";

import { createGhostId } from "../src/index.js";
import { defaultLifecycleSource } from "../src/lifecycle.js";
import {
  STRONG_PASSWORD,
  TestLifecycleSource,
  VECTOR_MNEMONIC,
  baseConfig,
  flushAsync
} from "./helpers.js";

const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
afterEach(() => {
  if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
  else Reflect.deleteProperty(globalThis, "document");
});

describe("default browser lifecycle", () => {
  test("locks and clears flows on window navigation, while preserving document visibility and teardown", async () => {
    const browserWindow = new TestLifecycleSource();
    const browserDocument = Object.assign(new TestLifecycleSource(), {
      defaultView: browserWindow
    });
    Object.defineProperty(globalThis, "document", { configurable: true, value: browserDocument });
    const client = createGhostId(
      baseConfig({
        lifecycle: { lockOnNavigateAway: true, lockOnHidden: true }
      })
    );
    try {
      const identity = await client.vault.createIdentity({
        mnemonic: VECTOR_MNEMONIC,
        label: "Lifecycle",
        password: STRONG_PASSWORD
      });
      const flow = client.createIdentityFlow({ mnemonic: VECTOR_MNEMONIC });
      flow.revealSeed();
      expect(browserWindow.listenerCount("pagehide")).toBe(2);
      expect(browserDocument.listenerCount("pagehide")).toBe(0);
      browserWindow.dispatch("pagehide");
      await flushAsync();
      expect(client.vault.getUnlockedIdentityId()).toBeUndefined();
      expect(() => flow.snapshot()).toThrow();

      await client.vault.unlock(identity.id, STRONG_PASSWORD);
      browserDocument.visibilityState = "hidden";
      browserDocument.dispatch("visibilitychange");
      await flushAsync();
      expect(client.vault.getUnlockedIdentityId()).toBeUndefined();
    } finally {
      client.dispose();
    }
    expect(browserWindow.listenerCount("pagehide")).toBe(0);
    expect(browserDocument.listenerCount("visibilitychange")).toBe(0);
  });

  test("does not install browser hooks in a server runtime", () => {
    Reflect.deleteProperty(globalThis, "document");
    expect(defaultLifecycleSource()).toBeUndefined();
  });
});
