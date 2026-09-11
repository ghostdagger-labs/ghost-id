import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("GhostID Tauri/Vue workbench", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Tauri + Vue workbench" })).toBeVisible();
  });

  test("renders semantic, configurable, headless gallery states without accessibility violations", async ({
    page
  }) => {
    await page.getByLabel("Screen").selectOption("GenerateSeed");
    await page.getByLabel("Seed reveal").selectOption("one-at-a-time");
    await page.locator('[data-ghostid-part="reveal-toggle"]').click();

    const seedGrid = page.locator('[data-ghostid-part="seed-grid"]');
    await expect(seedGrid).toHaveAttribute("data-variant", "one-at-a-time");
    await expect(page.locator('[data-ghostid-part="seed-word-value"]')).toHaveCount(1);
    await expect(page.locator('[data-ghostid-part="generate-seed"]')).toHaveAttribute(
      "data-state",
      "active"
    );

    await page.getByLabel("Theme").selectOption("dark");
    await page.getByLabel("Accent").selectOption("violet");
    await page.getByLabel("Preview").selectOption("mobile");
    await expect(page.locator(".preview-frame")).toHaveAttribute("data-ghostid-theme", "dark");
    await expect(page.locator(".preview-frame")).toHaveAttribute("data-accent", "violet");
    await expect(page.locator(".workbench-stage")).toHaveAttribute("data-preview", "mobile");

    const accessibility = await new AxeBuilder({ page })
      .include(".preview-frame")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test("keeps every gallery screen and behavioral variant axe-clean", async ({ page }) => {
    test.setTimeout(180_000);
    const screenSelect = page.getByLabel("Screen");
    const stateSelect = page.getByLabel("State");
    const screens = await screenSelect
      .locator("option")
      .evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
    const assertAxeClean = async (context: string) => {
      const result = await new AxeBuilder({ page })
        .include(".preview-frame")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(result.violations, context).toEqual([]);
    };

    for (const screen of screens) {
      await screenSelect.selectOption(screen);
      await stateSelect.selectOption("normal");
      await assertAxeClean(`${screen} normal state`);
      await stateSelect.selectOption("error");
      await assertAxeClean(`${screen} error state`);
    }

    await stateSelect.selectOption("normal");
    await screenSelect.selectOption("GenerateSeed");
    for (const variant of ["grid", "sheet", "one-at-a-time"] as const) {
      await page.getByLabel("Seed reveal").selectOption(variant);
      const reveal = page.locator('[data-ghostid-part="reveal-toggle"]');
      if ((await reveal.getAttribute("aria-pressed")) !== "true") await reveal.click();
      await assertAxeClean(`GenerateSeed ${variant} variant`);
    }

    await screenSelect.selectOption("VerifySeed");
    for (const variant of ["type", "place"] as const) {
      await page.getByLabel("Verification").selectOption(variant);
      await assertAxeClean(`VerifySeed ${variant} variant`);
    }

    await screenSelect.selectOption("EnterPassword");
    for (const variant of ["card", "split", "focus"] as const) {
      await page.getByLabel("Unlock layout").selectOption(variant);
      await assertAxeClean(`EnterPassword ${variant} variant`);
    }
  });

  test("reports required browser capabilities and remounts the live provider", async ({ page }) => {
    for (const capability of [
      "IndexedDB",
      "Web Crypto",
      "WebSocket",
      "Web Worker",
      "WebAssembly"
    ]) {
      const item = page.locator(".capabilities li", { hasText: capability });
      await expect(item).toHaveAttribute("data-supported", "true");
    }

    await page.getByLabel("Live packages").check();
    await expect(page.getByText("Initializing real GhostID and Kaspa packages…")).toBeVisible();
    await expect(page.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });

    const names = await page.evaluate(async () => {
      if (!("databases" in indexedDB)) return [];
      return (await indexedDB.databases()).map((database) => database.name);
    });
    expect(names).toContain("GhostIDDB:dev.ghostid.workbench");

    await page.getByRole("button", { name: "Apply configuration and remount" }).click();
    await expect(page.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });
    await expect(
      page.getByText("Interactions appear here; secret-bearing payloads are never shown.")
    ).toBeVisible();
  });

  test("creates, persists, unlocks, and manages a real IndexedDB identity across reload", async ({
    page
  }) => {
    test.setTimeout(120_000);
    const password = "Rugged cobalt galaxies orbit softly! 4829";

    await page.getByLabel("Live packages").check();
    await expect(page.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });
    await page.locator('[data-ghostid-part="continue-button"]').click();
    await expect(page.locator('[data-ghostid-part="generate-seed"]')).toBeVisible();

    await page.locator('[data-ghostid-part="reveal-toggle"]').click();
    const words = await page.locator('[data-ghostid-part="seed-word-value"]').allTextContents();
    expect(words).toHaveLength(12);
    await page.locator('[data-ghostid-part="backup-acknowledgement"] input').check();
    await page.locator('[data-ghostid-part="continue-button"]').click();
    await page.locator('[data-ghostid-part="offline-backup-confirmation"] input').check();
    await page.locator('[data-ghostid-part="continue-button"]').click();

    const seedInputs = page.locator('[data-ghostid-part="seed-word-input"]');
    await expect(seedInputs).toHaveCount(12);
    for (const [index, word] of words.entries()) await seedInputs.nth(index).fill(word!);
    await page.locator('[data-ghostid-part="verify-button"]').click();

    await expect(page.locator('[data-ghostid-part="name-identity"]')).toBeVisible();
    await page.locator('[data-ghostid-part="identity-name-input"]').fill("Persistent acceptance");
    await page.locator('[data-ghostid-part="continue-button"]').click();
    const passwordInputs = page.locator('[data-ghostid-part="password-input"]');
    await passwordInputs.nth(0).fill(password);
    await passwordInputs.nth(1).fill(password);
    await page.locator('[data-ghostid-part="continue-button"]').click();
    await expect(page.locator('[data-ghostid-part="setup-complete"]')).toBeVisible({
      timeout: 60_000
    });
    await page.locator('[data-ghostid-part="complete-button"]').click();
    await expect(page.getByText("Persistent acceptance", { exact: true }).first()).toBeVisible();

    await page.reload();
    await page.getByLabel("Live packages").check();
    await expect(page.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });
    await page
      .locator('[data-ghostid-part="identity-card"]', { hasText: "Persistent acceptance" })
      .click();
    await expect(page.locator('[data-ghostid-part="enter-password"]')).toBeVisible();
    await page.locator('[data-ghostid-part="password-input"]').fill(password);
    await page.locator('[data-ghostid-part="unlock-button"]').click();
    await expect(page.locator('[data-ghostid-part="setup-complete"]')).toBeVisible({
      timeout: 60_000
    });
    await page.locator('[data-ghostid-part="complete-button"]').click();

    await page.getByRole("button", { name: "Manage Persistent acceptance" }).click();
    await page.locator('[data-ghostid-part="rename-action"]').click();
    await page.locator('[data-ghostid-part="identity-name-input"]').fill("Persistent renamed");
    await page.locator('[data-ghostid-part="save-button"]').click();
    await expect(page.getByRole("heading", { name: "Persistent renamed" })).toBeVisible();

    const storedLabel = await page.evaluate(async () => {
      const request = indexedDB.open("GhostIDDB:dev.ghostid.workbench", 1);
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const recordRequest = database
          .transaction("identities", "readonly")
          .objectStore("identities")
          .getAll();
        const records = await new Promise<Array<{ label?: string }>>((resolve, reject) => {
          recordRequest.onsuccess = () => resolve(recordRequest.result);
          recordRequest.onerror = () => reject(recordRequest.error);
        });
        return records[0]?.label;
      } finally {
        database.close();
      }
    });
    expect(storedLabel).toBe("Persistent renamed");
  });
});
