import { expect, test, type Page } from "@playwright/test";
import type * as Core from "@ghostdagger/ghostid-core";

interface LifecycleProbe {
  snapshot(): { unlocked: boolean; flowDisposed: boolean };
  dispose(): void;
}

declare global {
  interface Window {
    ghostIdLifecycleProbe: LifecycleProbe;
  }
}

async function setup(page: Page): Promise<void> {
  await page.goto("/");
  // Vite serves the built package and its dependencies through the same public exports.
  const coreUrl = `/@fs${new URL("../../packages/core/dist/index.js", import.meta.url).pathname}`;
  await page.evaluate(async (url) => {
    const { createGhostId, MemoryIdentityStore } = (await import(url)) as typeof Core;
    const client = createGhostId({
      appId: "dev.ghostid.lifecycle-test",
      adapters: [
        {
          chainId: "test:lifecycle",
          derivePublic: async () => {
            throw new Error("No public profiles requested");
          },
          signMessage: async () => {
            throw new Error("No signing requested");
          },
          verifyMessage: async () => false
        }
      ],
      defaultChainId: "test:lifecycle",
      profilePaths: [],
      store: new MemoryIdentityStore(),
      broadcastChannelFactory: () => undefined,
      defaultAutoLock: { mode: "never" },
      lifecycle: { lockOnNavigateAway: true },
      // Fast test-only derivation; the vault still encrypts with real Web Crypto.
      keystore: { deriver: { deriveKey: async () => new Uint8Array(32).fill(7) } }
    });
    await client.vault.createIdentity({
      mnemonic:
        "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
      label: "Navigation regression",
      password: "correct horse battery staple! 2026"
    });
    const flow = client.createIdentityFlow();
    flow.revealSeed();
    const snapshot = () => {
      let flowDisposed = false;
      try {
        flow.snapshot();
      } catch {
        flowDisposed = true;
      }
      return { unlocked: Boolean(client.vault.getUnlockedIdentityId()), flowDisposed };
    };
    window.ghostIdLifecycleProbe = { snapshot, dispose: () => client.dispose() };
    // Persist only booleans so the next document can observe real navigation cleanup.
    const recordCleanup = () => {
      sessionStorage.setItem("ghostid-lifecycle-result", JSON.stringify(snapshot()));
    };
    client.vault.subscribe((event) => {
      if (event.type === "LOCKED") recordCleanup();
    });
    // Native dispatch may flush the vault's promise between event listeners.
    // Observe both completion points so the last record includes client cleanup.
    window.addEventListener("pagehide", recordCleanup, { once: true });
  }, coreUrl);
  expect(await page.evaluate(() => window.ghostIdLifecycleProbe.snapshot())).toEqual({
    unlocked: true,
    flowDisposed: false
  });
}

test("window pagehide with persisted state locks the vault and clears revealed setup", async ({
  page
}) => {
  await setup(page);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))
  );
  await expect
    .poll(() => page.evaluate(() => window.ghostIdLifecycleProbe.snapshot()))
    .toEqual({
      unlocked: false,
      flowDisposed: true
    });
  await page.evaluate(() => window.ghostIdLifecycleProbe.dispose());
});

test("actual navigation and history return do not retain an unlocked identity or revealed flow", async ({
  page
}) => {
  await setup(page);
  await page.goto("/?lifecycle-away=1");
  expect(
    await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("ghostid-lifecycle-result") ?? "null")
    )
  ).toEqual({
    unlocked: false,
    flowDisposed: true
  });
  await page.goBack();
  // A back-cache restore keeps the original client; a reload creates no probe.
  const restored = await page.evaluate(() => window.ghostIdLifecycleProbe?.snapshot());
  if (restored) expect(restored).toEqual({ unlocked: false, flowDisposed: true });
});
