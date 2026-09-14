import { expect, test, type Page } from "@playwright/test";

const galleryScreens = [
  "Boot",
  "Welcome",
  "ChooseAction",
  "GenerateSeed",
  "BackupPrompt",
  "VerifySeed",
  "NameIdentity",
  "CreatePassword",
  "SetupComplete",
  "RestoreSeed",
  "EnterPassword",
  "SelectIdentity",
  "ShareStart",
  "ShareCode",
  "AwaitingDevice",
  "ReviewDevice",
  "Transferring",
  "ShareResult",
  "JoinEnterKey",
  "JoinConnecting",
  "JoinCompareWords",
  "JoinReceiving",
  "JoinUnlock",
  "JoinResult",
  "IdentityHome",
  "RenameIdentity",
  "ChangePassword",
  "RevealSeedGate",
  "RevealSeedShown",
  "AutoLockSettings",
  "CorruptKeystore",
  "LinkTimeout"
] as const;

const screenshotOptions = {
  animations: "disabled" as const,
  caret: "hide" as const,
  scale: "css" as const
};

async function waitForStableRendering(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await expect(page.locator(".preview-frame")).toBeVisible();
  await page.mouse.move(1, 1);
}

async function openPreferences(page: Page): Promise<void> {
  await page.keyboard.press("Control+,");
  await expect(page.getByRole("heading", { name: "Configure Ledger Desk" })).toBeVisible();
}

async function configureGallery(
  page: Page,
  screen: string,
  options: {
    readonly accent?: "spruce" | "teal" | "indigo" | "plum";
    readonly seedReveal?: "Grid" | "Sheet" | "One word";
    readonly state?: "normal" | "busy" | "error" | "success";
    readonly theme?: "Light" | "Dark";
    readonly unlock?: "Card" | "Split" | "Focus";
    readonly verification?: "Type" | "Place";
    readonly window?: "Desktop" | "Mobile";
    readonly wordCount?: "12" | "24";
  } = {}
): Promise<void> {
  await page.getByLabel("Gallery", { exact: true }).check();
  const screenSelect = page.locator('[data-workbench-part="gallery-screen"]');
  const stateSelect = page.locator('[data-workbench-part="gallery-state"]');
  await expect(screenSelect).toBeVisible();
  await screenSelect.selectOption(screen);
  await stateSelect.selectOption(options.state ?? "normal");
  await page.getByLabel(options.theme ?? "Light", { exact: true }).check();
  const accent = options.accent ?? "spruce";
  await page
    .getByLabel(`${accent.charAt(0).toUpperCase()}${accent.slice(1)}`, { exact: true })
    .check();
  await page.getByLabel(options.window ?? "Desktop", { exact: true }).check();
  if (options.seedReveal) await page.getByLabel(options.seedReveal, { exact: true }).check();
  if (options.verification) await page.getByLabel(options.verification, { exact: true }).check();
  if (options.unlock) await page.getByLabel(options.unlock, { exact: true }).check();
  if (options.wordCount) {
    const appConfiguration = page
      .locator("details.workbench-details")
      .filter({ has: page.getByText("App configuration", { exact: true }) });
    await appConfiguration.evaluate((details: HTMLDetailsElement) => {
      details.open = true;
    });
    await page.locator('[data-workbench-part="word-count"]').selectOption(options.wordCount);
  }
  await page.getByRole("button", { name: "Open gallery", exact: true }).click();
  await waitForStableRendering(page);
}

test.describe("GhostID prototype visual parity", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Stable visual baselines use Chromium."
  );
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-09-13T18:00:00.000Z"));
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  });

  for (const preview of ["Desktop", "Mobile"] as const) {
    test(`matches every ${preview.toLowerCase()} gallery screen`, async ({ page }) => {
      test.setTimeout(300_000);
      await page.setViewportSize(
        preview === "Desktop" ? { width: 980, height: 660 } : { width: 438, height: 788 }
      );
      await page.goto("/");

      for (const screen of galleryScreens) {
        await configureGallery(page, screen, { window: preview });
        await expect
          .soft(page.locator(".preview-frame"), `${screen} ${preview}`)
          .toHaveScreenshot(`${preview.toLowerCase()}-${screen}.png`, screenshotOptions);
        await openPreferences(page);
      }
    });
  }

  test("matches seed, verification, and unlock variants", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 980, height: 660 });
    await page.goto("/");

    for (const [variant, wordCount] of [
      ["Grid", "12"],
      ["Sheet", "12"],
      ["One word", "12"],
      ["Grid", "24"],
      ["Sheet", "24"],
      ["One word", "24"]
    ] as const) {
      await configureGallery(page, "GenerateSeed", { seedReveal: variant, wordCount });
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `seed-${variant.toLowerCase().replaceAll(" ", "-")}-${wordCount}-hidden.png`,
        screenshotOptions
      );
      await page.locator('[data-ghostid-part="reveal-toggle"]').click();
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `seed-${variant.toLowerCase().replaceAll(" ", "-")}-${wordCount}-revealed.png`,
        screenshotOptions
      );
      await openPreferences(page);
    }

    for (const variant of ["Type", "Place"] as const) {
      await configureGallery(page, "VerifySeed", { verification: variant, wordCount: "12" });
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `verify-${variant.toLowerCase()}.png`,
        screenshotOptions
      );
      await openPreferences(page);
    }

    for (const variant of ["Card", "Split", "Focus"] as const) {
      await configureGallery(page, "EnterPassword", { unlock: variant });
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `unlock-${variant.toLowerCase()}.png`,
        screenshotOptions
      );
      await openPreferences(page);
    }
  });

  test("matches interactive and terminal states", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 980, height: 660 });
    await page.goto("/");

    await configureGallery(page, "Welcome");
    const welcomeAction = page.locator('[data-ghostid-part="continue-button"]');
    await welcomeAction.hover();
    await expect(page.locator(".preview-frame")).toHaveScreenshot(
      "state-hover.png",
      screenshotOptions
    );
    await welcomeAction.focus();
    await expect(page.locator(".preview-frame")).toHaveScreenshot(
      "state-keyboard-focus.png",
      screenshotOptions
    );
    const box = await welcomeAction.boundingBox();
    if (!box) throw new Error("Welcome action has no rendered box.");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(page.locator(".preview-frame")).toHaveScreenshot(
      "state-active.png",
      screenshotOptions
    );
    await page.mouse.up();
    await openPreferences(page);

    await configureGallery(page, "RestoreSeed");
    await page.locator('[data-ghostid-part="seed-word-input"]').first().fill("");
    await expect(page.locator(".preview-frame")).toHaveScreenshot(
      "state-disabled-incomplete.png",
      screenshotOptions
    );
    await openPreferences(page);

    for (const [screen, state, name] of [
      ["Transferring", "busy", "state-busy"],
      ["ChangePassword", "error", "state-error"],
      ["ShareResult", "success", "state-success"],
      ["JoinResult", "normal", "state-mismatch"],
      ["LinkTimeout", "normal", "state-timeout"],
      ["JoinCompareWords", "busy", "state-waiting-approval"],
      ["AwaitingDevice", "normal", "state-waiting"]
    ] as const) {
      await configureGallery(page, screen, { state });
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `${name}.png`,
        screenshotOptions
      );
      await openPreferences(page);
    }
  });

  test("matches light and dark accent representatives", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 980, height: 660 });
    await page.goto("/");

    for (const theme of ["Light", "Dark"] as const) {
      for (const accent of ["spruce", "teal", "indigo", "plum"] as const) {
        await configureGallery(page, "JoinCompareWords", { theme, accent });
        await expect(page.locator(".preview-frame")).toHaveScreenshot(
          `theme-${theme.toLowerCase()}-${accent}.png`,
          screenshotOptions
        );
        await openPreferences(page);
      }
    }
  });
});
