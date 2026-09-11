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
});
