// Opt-in real relay/TURN acceptance coverage.
import { expect, test, type Page } from "@playwright/test";

const RUN_FORCED_TURN = process.env.GHOSTID_RUN_FORCED_TURN === "1";

interface HarnessSnapshot {
  readonly state: string;
  readonly sasWords: readonly string[];
  readonly importStarted: boolean;
  readonly importCommitted: boolean;
  readonly errorCode?: string;
}

interface PairingHarnessApi {
  startAdmin(signalingUrl?: string): Promise<string>;
  startJoiner(pairingLink: string, signalingUrl?: string): Promise<void>;
  confirmSas(matches?: boolean): void;
  transfer(): Promise<void>;
  allowImport(): void;
  snapshot(): HarnessSnapshot;
  selectedCandidatePair(): Promise<
    | {
        readonly localCandidateType?: string;
        readonly remoteCandidateType?: string;
      }
    | undefined
  >;
  hasDurableIdentity(): Promise<boolean>;
  dispose(): void;
}

declare global {
  interface Window {
    readonly ghostIdPairingHarness: PairingHarnessApi;
  }
}

function harnessSnapshot(page: Page): Promise<HarnessSnapshot> {
  return page.evaluate(() => window.ghostIdPairingHarness.snapshot());
}

async function waitForPairingState(page: Page, peerPage: Page, expected: string): Promise<void> {
  await expect
    .poll(async () => {
      const [snapshot, peerSnapshot] = await Promise.all([
        harnessSnapshot(page),
        harnessSnapshot(peerPage)
      ]);
      if (snapshot.errorCode !== undefined || peerSnapshot.errorCode !== undefined) {
        throw new Error(
          `Pairing terminated before ${expected}: ${JSON.stringify({ snapshot, peerSnapshot })}`
        );
      }
      return snapshot.state;
    })
    .toBe(expected);
}

test.describe("@pairing @forced-turn live browser pairing", () => {
  test.skip(
    !RUN_FORCED_TURN,
    "Set GHOSTID_RUN_FORCED_TURN=1 after starting the forced-relay Docker stack."
  );

  test("commits the locked import before ACK and selects TURN relay candidates", async ({
    baseURL,
    browser,
    browserName,
    request
  }) => {
    test.skip(
      browserName !== "chromium",
      "The v0.1 native acceptance browser is Chromium/WebView."
    );
    test.setTimeout(90_000);

    const health = await request.get("http://127.0.0.1:8787/healthz");
    expect(health.ok(), "The forced-relay signaling stack must be running.").toBe(true);
    expect(baseURL).toBeTruthy();

    const adminContext = await browser.newContext({ baseURL });
    const joinerContext = await browser.newContext({ baseURL });
    const adminPage = await adminContext.newPage();
    const joinerPage = await joinerContext.newPage();

    try {
      await Promise.all([
        adminPage.goto("/pairing-harness.html"),
        joinerPage.goto("/pairing-harness.html")
      ]);
      await Promise.all([
        expect(
          adminPage.getByRole("heading", { name: "GhostID live pairing harness" })
        ).toBeVisible(),
        expect(
          joinerPage.getByRole("heading", { name: "GhostID live pairing harness" })
        ).toBeVisible()
      ]);

      const pairingLink = await adminPage.evaluate(() => window.ghostIdPairingHarness.startAdmin());
      await joinerPage.evaluate(
        (link) => window.ghostIdPairingHarness.startJoiner(link),
        pairingLink
      );

      await waitForPairingState(adminPage, joinerPage, "compare-sas");
      await waitForPairingState(joinerPage, adminPage, "compare-sas");
      const [adminSas, joinerSas] = await Promise.all([
        harnessSnapshot(adminPage),
        harnessSnapshot(joinerPage)
      ]);
      expect(adminSas.sasWords).toEqual(joinerSas.sasWords);
      expect(adminSas.sasWords).toHaveLength(4);

      await adminPage.evaluate(() => window.ghostIdPairingHarness.confirmSas());
      await joinerPage.evaluate(() => window.ghostIdPairingHarness.confirmSas());
      await waitForPairingState(adminPage, joinerPage, "ready-to-transfer");
      await waitForPairingState(joinerPage, adminPage, "waiting-for-approval");

      for (const page of [adminPage, joinerPage]) {
        await expect
          .poll(() => page.evaluate(() => window.ghostIdPairingHarness.selectedCandidatePair()))
          .toEqual({ localCandidateType: "relay", remoteCandidateType: "relay" });
      }

      await adminPage.evaluate(() => window.ghostIdPairingHarness.transfer());
      await expect.poll(async () => (await harnessSnapshot(joinerPage)).importStarted).toBe(true);
      expect((await harnessSnapshot(joinerPage)).importCommitted).toBe(false);
      expect((await harnessSnapshot(adminPage)).state).toBe("transferring");
      await expect(
        joinerPage.evaluate(() => window.ghostIdPairingHarness.hasDurableIdentity())
      ).resolves.toBe(false);

      await joinerPage.evaluate(() => window.ghostIdPairingHarness.allowImport());
      await waitForPairingState(joinerPage, adminPage, "saved-locked");
      await waitForPairingState(adminPage, joinerPage, "success");
      expect((await harnessSnapshot(joinerPage)).importCommitted).toBe(true);
      await expect(
        joinerPage.evaluate(() => window.ghostIdPairingHarness.hasDurableIdentity())
      ).resolves.toBe(true);
    } finally {
      await Promise.allSettled([
        adminPage.evaluate(() => window.ghostIdPairingHarness.dispose()),
        joinerPage.evaluate(() => window.ghostIdPairingHarness.dispose())
      ]);
      await Promise.all([adminContext.close(), joinerContext.close()]);
    }
  });

  test("drives the packaged two-device Tauri workbench through a real linked import", async ({
    page,
    request,
    browserName
  }) => {
    test.skip(
      browserName !== "chromium",
      "The v0.1 native acceptance browser is Chromium/WebView."
    );
    test.setTimeout(180_000);

    const health = await request.get("http://127.0.0.1:8787/healthz");
    expect(health.ok(), "The forced-relay signaling stack must be running.").toBe(true);

    await page.goto("/");
    await page.evaluate(async () => {
      const remove = (name: string) =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.deleteDatabase(name);
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
          request.onblocked = () => reject(new Error(`Database ${name} is blocked.`));
        });
      await Promise.all([
        remove("GhostIDDB:dev.ghostid.workbench:device-a"),
        remove("GhostIDDB:dev.ghostid.workbench:device-b")
      ]);
    });
    await page.getByLabel("Pairing lab").check();
    await page.getByText("App configuration").click();
    await page.getByLabel("Endpoint preset").selectOption("local-forced-turn");
    await page.getByLabel("Type", { exact: true }).check();
    const opened = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Open pairing lab" }).click();
    page = await opened;
    await page.waitForLoadState("domcontentloaded");

    const devices = page.locator(".device-preview");
    const sharing = devices.nth(0);
    const joining = devices.nth(1);
    const password = "Rugged cobalt galaxies orbit softly! 4829";

    await expect(sharing.locator('[data-ghostid-screen="welcome"]')).toBeVisible({
      timeout: 30_000
    });
    await sharing.locator('[data-ghostid-part="continue-button"]').click();
    await sharing.locator('[data-ghostid-part="create-action"]').click();
    await sharing.locator('[data-ghostid-part="reveal-toggle"]').click();
    const words = await sharing.locator('[data-ghostid-part="seed-word-value"]').allTextContents();
    expect(words).toHaveLength(12);
    await sharing.locator('[data-ghostid-part="continue-button"]').click();
    await sharing.locator('[data-ghostid-part="offline-backup-confirmation"] input').check();
    await sharing.locator('[data-ghostid-part="continue-button"]').click();
    const verification = sharing.locator('[data-ghostid-part="seed-word-input"]');
    for (const [index, word] of words.entries()) await verification.nth(index).fill(word!);
    await sharing.locator('[data-ghostid-part="verify-button"]').click();
    await sharing.locator('[data-ghostid-part="identity-name-input"]').fill("Pairing acceptance");
    await sharing.locator('[data-ghostid-part="continue-button"]').click();
    const passwords = sharing.locator('[data-ghostid-part="password-input"]');
    await passwords.nth(0).fill(password);
    await passwords.nth(1).fill(password);
    await sharing.locator('[data-ghostid-part="continue-button"]').click();
    await expect(sharing.locator('[data-ghostid-part="setup-complete"]')).toBeVisible({
      timeout: 60_000
    });
    await sharing.locator('[data-ghostid-part="complete-button"]').click();
    await expect(sharing.locator('[data-app-screen="authenticated"]')).toBeVisible();

    await sharing.getByRole("button", { name: "Link another device" }).click();
    await sharing.locator('[data-ghostid-part="begin-share-button"]').click();
    await expect(sharing.locator('[data-ghostid-part="share-code"]')).toBeVisible({
      timeout: 30_000
    });
    await sharing.locator('[data-ghostid-part="copy-button"]').click();

    // Copy handoff opens a fresh join request; connecting remains a user action.
    await expect(joining.locator('[data-ghostid-part="join-enter-key"]')).toBeVisible();
    await expect(joining.locator('[data-ghostid-part="join-value-input"]')).not.toHaveValue("");
    await joining.locator('[data-ghostid-part="continue-button"]').click();
    await expect(sharing.locator('[data-ghostid-part="review-device"]')).toBeVisible({
      timeout: 30_000
    });
    await expect(joining.locator('[data-ghostid-part="join-compare-words"]')).toBeVisible({
      timeout: 30_000
    });
    await expect(sharing.locator('[data-ghostid-part="sas-word"]')).toHaveText(
      await joining.locator('[data-ghostid-part="sas-word"]').allTextContents()
    );

    await joining.locator('[data-ghostid-part="confirm-button"]').click();
    await expect(joining.locator('[data-ghostid-part="confirm-button"]')).toContainText(
      "waiting for approval"
    );
    await sharing.locator('[data-ghostid-part="sas-confirmation"] input').check();
    await sharing.locator('[data-ghostid-part="approve-button"]').click();

    await expect(
      sharing.locator('[data-ghostid-part="share-result"][data-state="success"]')
    ).toBeVisible({
      timeout: 60_000
    });
    await expect(joining.locator('[data-ghostid-part="join-unlock"]')).toBeVisible({
      timeout: 60_000
    });
    await joining.locator('[data-ghostid-part="password-input"]').fill(password);
    await joining.locator('[data-ghostid-part="unlock-button"]').click();
    await expect(
      joining.locator('[data-ghostid-part="join-result"][data-state="success"]')
    ).toBeVisible({
      timeout: 60_000
    });
    await joining.locator('[data-ghostid-part="complete-button"]').click();
    await expect(joining.locator('[data-app-screen="authenticated"]')).toBeVisible();

    const importedLabel = await page.evaluate(async () => {
      const request = indexedDB.open("GhostIDDB:dev.ghostid.workbench:device-b", 1);
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const recordsRequest = database
          .transaction("identities", "readonly")
          .objectStore("identities")
          .getAll();
        const records = await new Promise<Array<{ label?: string }>>((resolve, reject) => {
          recordsRequest.onsuccess = () => resolve(recordsRequest.result);
          recordsRequest.onerror = () => reject(recordsRequest.error);
        });
        return records[0]?.label;
      } finally {
        database.close();
      }
    });
    expect(importedLabel).toBe("Pairing acceptance");
  });
});
