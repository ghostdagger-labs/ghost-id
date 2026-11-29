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
  await expect(page.locator(".preview-frame")).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("margin", "0px");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.mouse.move(1, 1);
}

async function configureGallery(
  page: Page,
  screen: string,
  options: {
    readonly accent?: "ocean" | "kaspa" | "emerald" | "aqua";
    readonly seedReveal?: "Grid" | "Sheet" | "One word";
    readonly state?: "normal" | "busy" | "error" | "success";
    readonly theme?: "Light" | "Dark";
    readonly unlock?: "Card" | "Split" | "Focus";
    readonly verification?: "Type" | "Place";
    readonly window?: "Desktop" | "Mobile";
    readonly wordCount?: "12" | "24";
  } = {}
): Promise<void> {
  const params = new URLSearchParams({
    surface: "gallery",
    screenName: screen,
    visualState: options.state ?? "normal",
    theme: (options.theme ?? "Light").toLowerCase(),
    accent: options.accent ?? "ocean",
    preview: (options.window ?? "Desktop").toLowerCase()
  });
  if (options.seedReveal) {
    params.set(
      "seedReveal",
      options.seedReveal === "One word" ? "one-at-a-time" : options.seedReveal.toLowerCase()
    );
  }
  if (options.verification) params.set("verification", options.verification.toLowerCase());
  if (options.unlock) params.set("unlock", options.unlock.toLowerCase());
  if (options.wordCount) params.set("wordCount", options.wordCount);
  await page.goto(`/?${params}`);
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
    for (const theme of ["Light", "Dark"] as const) {
      test(`matches every ${preview.toLowerCase()} ${theme.toLowerCase()} gallery screen`, async ({
        page
      }) => {
        test.setTimeout(300_000);
        await page.setViewportSize(
          preview === "Desktop" ? { width: 980, height: 660 } : { width: 438, height: 788 }
        );
        await page.goto("/");

        for (const screen of galleryScreens) {
          await configureGallery(page, screen, { window: preview, theme });
          await expect
            .soft(page.locator(".preview-frame"), `${screen} ${preview} ${theme}`)
            .toHaveScreenshot(
              `${preview.toLowerCase()}-${theme === "Dark" ? "dark-" : ""}${screen}.png`,
              screenshotOptions
            );
        }
      });
    }
  }

  test("keeps mobile identity chevrons centered in the card row", async ({ page }) => {
    await page.setViewportSize({ width: 438, height: 788 });
    await configureGallery(page, "SelectIdentity", { window: "Mobile" });

    const cards = page.locator('[data-ghostid-part="identity-card"]');
    await expect(cards).toHaveCount(3);
    const geometry = await cards.evaluateAll((elements) =>
      elements.map((element) => {
        const card = element.getBoundingClientRect();
        const chevron = element
          .querySelector<HTMLElement>('[data-ghostid-part="identity-chevron"]')!
          .getBoundingClientRect();
        const style = getComputedStyle(element);
        const chevronStyle = getComputedStyle(
          element.querySelector<HTMLElement>('[data-ghostid-part="identity-chevron"]')!
        );
        return {
          columns: style.gridTemplateColumns.split(" ").length,
          row: chevronStyle.gridRowStart,
          centerDelta: Math.abs(chevron.top + chevron.height / 2 - (card.top + card.height / 2))
        };
      })
    );
    for (const card of geometry) {
      expect(card.columns).toBe(3);
      expect(card.row).toBe("1");
      expect(card.centerDelta).toBeLessThanOrEqual(1);
    }

    const actions = page.locator(
      '[data-ghostid-part="select-identity"] > [data-ghostid-part="screen-actions"]'
    );
    await expect(actions).toHaveCSS("display", "flex");
    const actionGeometry = await actions.locator("button").evaluateAll((buttons) =>
      buttons.map((button) => {
        const box = button.getBoundingClientRect();
        return { top: box.top, width: box.width };
      })
    );
    expect(actionGeometry).toHaveLength(3);
    expect(new Set(actionGeometry.map(({ top }) => Math.round(top))).size).toBe(1);
    for (const action of actionGeometry) expect(action.width).toBeGreaterThan(80);
  });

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
    }

    for (const variant of ["Type", "Place"] as const) {
      for (const wordCount of ["12", "24"] as const) {
        await configureGallery(page, "VerifySeed", { verification: variant, wordCount });
        await expect(
          page.locator(
            variant === "Place"
              ? '[data-ghostid-part="word-tile"]'
              : '[data-ghostid-part="seed-word-input"]'
          )
        ).toHaveCount(Number(wordCount));
        await expect(page.locator(".preview-frame")).toHaveScreenshot(
          `verify-${variant.toLowerCase()}${wordCount === "24" ? "-24" : ""}.png`,
          screenshotOptions
        );
      }
    }

    for (const variant of ["Card", "Split", "Focus"] as const) {
      await configureGallery(page, "EnterPassword", { unlock: variant });
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `unlock-${variant.toLowerCase()}.png`,
        screenshotOptions
      );
    }
  });

  test("matches partially filled seed placement in v2 layouts", async ({ page }) => {
    for (const preview of ["Desktop", "Mobile"] as const) {
      await page.setViewportSize(
        preview === "Desktop" ? { width: 980, height: 660 } : { width: 438, height: 788 }
      );
      for (const theme of ["Light", "Dark"] as const) {
        for (const wordCount of ["12", "24"] as const) {
          await configureGallery(page, "VerifySeed", {
            window: preview,
            theme,
            wordCount,
            verification: "Place"
          });
          const tiles = page.locator('[data-ghostid-part="word-tile"]');
          for (let index = 0; index < 10; index++) await tiles.nth(index).click();
          await page.locator(".preview-viewport").evaluate((viewport) => {
            viewport.scrollTop = 0;
          });
          await page.mouse.move(1, 1);
          await expect(page.locator(".preview-frame")).toHaveScreenshot(
            `verify-place-partial-${preview.toLowerCase()}-${theme.toLowerCase()}-${wordCount}.png`,
            screenshotOptions
          );
        }
      }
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

    await configureGallery(page, "RestoreSeed");
    await page.locator('[data-ghostid-part="seed-word-input"]').first().fill("");
    await expect(page.locator(".preview-frame")).toHaveScreenshot(
      "state-disabled-incomplete.png",
      screenshotOptions
    );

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
    }
  });

  test("matches themed seed suggestions in restore and type verification", async ({ page }) => {
    await page.setViewportSize({ width: 980, height: 660 });
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });

    for (const [screen, theme, name] of [
      ["RestoreSeed", "Light", "restore-suggestions-light-dark-system"],
      ["VerifySeed", "Dark", "verify-type-suggestions-dark"]
    ] as const) {
      await configureGallery(page, screen, { theme, verification: "Type" });
      await page.locator('[data-ghostid-part="seed-word-input"]').first().fill("bod");
      await expect(page.locator('[data-ghostid-part="seed-word-suggestions"]')).toBeVisible();
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `${name}.png`,
        screenshotOptions
      );
    }
  });

  test("matches light and dark accent representatives", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 980, height: 660 });
    await page.goto("/");

    for (const theme of ["Light", "Dark"] as const) {
      for (const accent of ["ocean", "kaspa", "emerald", "aqua"] as const) {
        await configureGallery(page, "Welcome", { theme, accent });
        await expect(page.locator(".preview-frame")).toHaveScreenshot(
          `theme-${theme.toLowerCase()}-${accent}.png`,
          screenshotOptions
        );
      }
    }
  });
});
