import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("GhostID Tauri/Vue workbench", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Configure Ledger Desk" })).toBeVisible();
  });

  test("matches the prototype welcome and acquisition surfaces without simulated window chrome", async ({
    page
  }) => {
    await page.setViewportSize({ width: 980, height: 660 });
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.deleteDatabase("GhostIDDB:dev.ghostid.workbench");
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
          request.onblocked = () => reject(new Error("GhostID acceptance database is blocked."));
        })
    );

    await page.getByRole("button", { name: "Open Ledger Desk" }).click();
    const welcome = page.locator('[data-ghostid-screen="welcome"]');
    await expect(welcome).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".app-titlebar, .preview-titlebar, .preferences-button")).toHaveCount(
      0
    );
    await expect(page.locator("[data-workbench-flow-navigation]")).toHaveCount(0);
    await expect(page.locator('[data-ghostid-part="screen-title"]')).toHaveText(
      "An identity that nobody can take, freeze, or reset."
    );
    await expect(page.locator('[data-ghostid-part="welcome-warning-description"]')).toContainText(
      "Anyone who sees it becomes you"
    );

    const welcomeGeometry = await welcome.evaluate((screen) => {
      const button = screen.querySelector<HTMLElement>('[data-ghostid-part="continue-button"]');
      const screenBox = screen.getBoundingClientRect();
      const buttonBox = button?.getBoundingClientRect();
      return {
        screenWidth: screenBox.width,
        screenCenter: screenBox.top + screenBox.height / 2,
        buttonWidth: buttonBox?.width ?? 0
      };
    });
    expect(welcomeGeometry.screenWidth).toBeCloseTo(560, 0);
    expect(Math.abs(welcomeGeometry.screenCenter - 330)).toBeLessThanOrEqual(2);
    expect(welcomeGeometry.buttonWidth).toBeCloseTo(508, 0);

    await page.locator('[data-ghostid-part="continue-button"]').click();
    const choose = page.locator('[data-ghostid-screen="choose-action"]');
    await expect(choose).toBeVisible();
    await expect(page.locator('[data-ghostid-part="screen-eyebrow"]')).toHaveText(
      "Add an identity"
    );
    await expect(page.locator('[data-ghostid-part="screen-title"]')).toHaveText(
      "Three ways in. All of them end the same way."
    );
    await expect(page.locator('[data-ghostid-part="action-description"]')).toHaveCount(3);
    await expect(page.locator('[data-ghostid-part="action-icon"] svg')).toHaveCount(3);
    const actionCards = page.locator('[data-ghostid-part="action-list"] button');
    await expect(actionCards).toHaveCount(3);
    const cardGeometry = await actionCards.first().evaluate((card) => {
      const box = card.getBoundingClientRect();
      return { width: box.width, height: box.height };
    });
    expect(cardGeometry.width).toBeCloseTo(508, 0);
    expect(cardGeometry.height).toBeGreaterThanOrEqual(96);
  });

  test("renders semantic, configurable, headless gallery states without accessibility violations", async ({
    page
  }) => {
    await page.getByLabel("Gallery").check();
    await page.getByRole("combobox", { name: "Screen", exact: true }).selectOption("GenerateSeed");
    await page.locator(".workbench-controls").getByLabel("One word").check();
    await page.locator(".workbench-controls").getByLabel("Dark").check();
    await page.locator(".workbench-controls").getByLabel("Plum").check();
    await page.locator(".workbench-controls").getByLabel("Mobile").check();
    await page.getByRole("button", { name: "Open gallery" }).click();
    await page.locator('[data-ghostid-part="reveal-toggle"]').click();

    const seedGrid = page.locator('[data-ghostid-part="seed-grid"]');
    await expect(seedGrid).toHaveAttribute("data-variant", "one-at-a-time");
    await expect(page.locator('[data-ghostid-part="seed-word-value"]')).toHaveCount(1);
    await expect(page.locator('[data-ghostid-part="generate-seed"]')).toHaveAttribute(
      "data-state",
      "active"
    );

    await expect(page.locator(".preview-frame")).toHaveAttribute("data-ghostid-theme", "dark");
    await expect(page.locator(".preview-frame")).toHaveAttribute("data-accent", "plum");
    await expect(page.locator(".workbench-stage")).toHaveAttribute("data-preview", "mobile");

    const accessibility = await new AxeBuilder({ page })
      .include(".preview-frame")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test("keeps every gallery screen and behavioral variant axe-clean", async ({ page }) => {
    test.setTimeout(180_000);
    await page.getByLabel("Gallery").check();
    const screenSelect = page.getByRole("combobox", { name: "Screen", exact: true });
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
    const openGallery = async () => {
      await page.getByRole("button", { name: "Open gallery" }).click();
    };
    const openPreferences = async () => {
      await page.keyboard.press("Control+,");
      await expect(page.getByRole("heading", { name: "Configure Ledger Desk" })).toBeVisible();
    };

    for (const screen of screens) {
      await screenSelect.selectOption(screen);
      await stateSelect.selectOption("normal");
      await openGallery();
      await assertAxeClean(`${screen} normal state`);
      await openPreferences();
      await stateSelect.selectOption("error");
      await openGallery();
      await assertAxeClean(`${screen} error state`);
      await openPreferences();
    }

    await stateSelect.selectOption("normal");
    await screenSelect.selectOption("GenerateSeed");
    for (const variant of ["Grid", "Sheet", "One word"] as const) {
      await page.locator(".workbench-controls").getByLabel(variant).check();
      await openGallery();
      const reveal = page.locator('[data-ghostid-part="reveal-toggle"]');
      if ((await reveal.getAttribute("aria-pressed")) !== "true") await reveal.click();
      await assertAxeClean(`GenerateSeed ${variant} variant`);
      await openPreferences();
    }

    await screenSelect.selectOption("VerifySeed");
    for (const variant of ["Type", "Place"] as const) {
      await page.locator(".workbench-controls").getByLabel(variant).check();
      await openGallery();
      await assertAxeClean(`VerifySeed ${variant} variant`);
      await openPreferences();
    }

    await screenSelect.selectOption("EnterPassword");
    for (const variant of ["Card", "Split", "Focus"] as const) {
      await page.locator(".workbench-controls").getByLabel(variant).check();
      await openGallery();
      await assertAxeClean(`EnterPassword ${variant} variant`);
      if (variant !== "Focus") await openPreferences();
    }
  });

  test("supports keyboard operation for restore length and split unlock navigation", async ({
    page
  }) => {
    await page.getByLabel("Gallery", { exact: true }).check();
    const screenSelect = page.locator('[data-workbench-part="gallery-screen"]');

    await screenSelect.selectOption("RestoreSeed");
    await page.getByRole("button", { name: "Open gallery", exact: true }).click();
    const twentyFour = page.locator(
      '[data-ghostid-part="word-count-option"][data-word-count="24"]'
    );
    await twentyFour.focus();
    await page.keyboard.press("Enter");
    await expect(twentyFour).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-ghostid-part="seed-word-input"]')).toHaveCount(24);

    await page.keyboard.press("Control+,");
    await screenSelect.selectOption("EnterPassword");
    await page.getByLabel("Split", { exact: true }).check();
    await page.getByRole("button", { name: "Open gallery", exact: true }).click();
    const secondIdentity = page.locator('[data-ghostid-part="unlock-identity-option"]').nth(1);
    await secondIdentity.focus();
    await page.keyboard.press("Enter");
    await page.locator('[data-ghostid-part="link-action"]').focus();
    await page.keyboard.press("Enter");

    await page.keyboard.press("Control+,");
    await expect(page.locator(".event-log li", { hasText: "select" })).toHaveCount(1);
    await expect(page.locator(".event-log li", { hasText: "link" })).toHaveCount(1);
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

    await page.getByRole("button", { name: "Open Ledger Desk" }).click();
    await expect(page.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });

    const names = await page.evaluate(async () => {
      if (!("databases" in indexedDB)) return [];
      return (await indexedDB.databases()).map((database) => database.name);
    });
    expect(names).toContain("GhostIDDB:dev.ghostid.workbench");

    await page.keyboard.press("Control+,");
    await expect(page.getByRole("heading", { name: "Configure Ledger Desk" })).toBeVisible();
    await page.getByRole("button", { name: "Open Ledger Desk" }).click();
    await expect(page.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });
    await page.keyboard.press("Control+,");
    await expect(page.getByRole("heading", { name: "Configure Ledger Desk" })).toBeVisible();
    await page.getByText("Sanitized event log").click();
    await expect(
      page.getByText("Interactions appear here; secret payloads are never shown.")
    ).toBeVisible();
  });

  test("creates, persists, unlocks, and manages a real IndexedDB identity across reload", async ({
    page
  }) => {
    test.setTimeout(120_000);
    const password = "Rugged cobalt galaxies orbit softly! 4829";

    await page.getByRole("button", { name: "Open Ledger Desk" }).click();
    await expect(page.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });
    await page.locator('[data-ghostid-part="continue-button"]').click();
    await page.locator('[data-ghostid-part="create-action"]').click();
    await expect(page.locator('[data-ghostid-part="generate-seed"]')).toBeVisible();

    await page.locator('[data-ghostid-part="reveal-toggle"]').click();
    const words = await page.locator('[data-ghostid-part="seed-word-value"]').allTextContents();
    expect(words).toHaveLength(12);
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
    await page.getByRole("button", { name: "Open Ledger Desk" }).click();
    await expect(page.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });
    await expect(page.locator('[data-ghostid-part="enter-password"]')).toBeVisible();
    await page.locator('[data-ghostid-part="password-input"]').fill(password);
    await page.locator('[data-ghostid-part="unlock-button"]').click();
    await expect(page.locator('[data-app-screen="authenticated"]')).toBeVisible({
      timeout: 60_000
    });

    await page.getByRole("button", { name: "Manage identity" }).click();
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
