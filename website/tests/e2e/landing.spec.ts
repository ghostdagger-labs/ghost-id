import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function waitForLanding(page: Page): Promise<void> {
  await page.goto("/");
  await page.evaluate(async () => document.fonts.ready);
  await expect(
    page.getByRole("heading", { name: "Your keys. Your device. No one in the middle." })
  ).toBeVisible();
}

test.describe("GhostID landing page", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
    await waitForLanding(page);
  });

  test("exposes the complete content and base-aware prototype route", async ({ page }) => {
    await expect(
      page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link")
    ).toHaveCount(5);
    await expect(page.locator("main section")).toHaveCount(7);
    await expect(page.getByText("@ghostdagger/ghostid-theme-ghost", { exact: true })).toBeVisible();

    const response = await page.goto("/prototype/");
    expect(response?.status()).toBe(200);
    await expect(page.locator('script[src="./support.js"]')).toHaveCount(1);
    await expect(page.locator("x-dc, #dc-root")).toHaveCount(1);
  });

  test("keeps the navigation sticky and every viewport free of horizontal overflow", async ({
    page
  }) => {
    const header = page.locator(".site-header");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(async () => (await header.boundingBox())?.y).toBe(0);
    const dimensions = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth
    }));
    expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  });

  test("uses native hashes and animated scrolling with a sticky-header offset", async ({
    page
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.reload();
    await page.evaluate(async () => document.fonts.ready);
    expect(
      await page.locator("html").evaluate((element) => getComputedStyle(element).scrollBehavior)
    ).toBe("smooth");

    await page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", {
        name: "Security"
      })
      .click();
    await expect(page).toHaveURL(/#security$/);
    await expect
      .poll(async () => {
        const target = await page.locator("#security").boundingBox();
        const header = await page.locator(".site-header").boundingBox();
        if (!target || !header) return Number.POSITIVE_INFINITY;
        return Math.abs(target.y - (header.height + 12));
      })
      .toBeLessThanOrEqual(2);
  });

  test("copies the install command and switches code tabs", async ({ page }) => {
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (value: string) => localStorage.setItem("copied-command", value)
        }
      });
    });
    const copyButtons = page.locator("[data-copy-install]");
    await copyButtons.first().click();
    await expect(copyButtons.first()).toHaveText("Copied");
    await expect(copyButtons.last()).toHaveText("Copied install command");
    expect(await page.evaluate(() => localStorage.getItem("copied-command"))).toBe(
      "bun add @ghostdagger/ghostid-core@beta @ghostdagger/ghostid-kaspa@beta @ghostdagger/ghostid-vue@beta @ghostdagger/ghostid-theme-ghost@beta vue"
    );

    await page.getByRole("tab", { name: "@ghostdagger/ghostid-core" }).click();
    await expect(page.getByRole("tabpanel")).toContainText("createGhostId");
    await page.getByRole("tab", { name: "@ghostdagger/ghostid-core" }).press("ArrowLeft");
    await expect(page.getByRole("tab", { name: "@ghostdagger/ghostid-vue" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  });

  test("has no detectable accessibility violations", async ({ page }) => {
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});

test.describe("motion", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Canvas motion checks use Chromium.");

  test("animates the hero and reveals sections when motion is enabled", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await waitForLanding(page);
    const canvas = page.locator(".seed-lattice canvas");
    await expect(canvas).toBeVisible();
    const firstFrame = await canvas.screenshot();
    await page.waitForTimeout(120);
    const secondFrame = await canvas.screenshot();
    expect(secondFrame.equals(firstFrame)).toBe(false);

    const security = page.locator("#security [data-reveal]").first();
    await expect(security).toHaveAttribute("data-reveal", "out");
    await security.scrollIntoViewIfNeeded();
    await expect(security).toHaveAttribute("data-reveal", "in");
  });

  test("renders a static hero and suppresses CSS motion when reduced motion is requested", async ({
    page
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await waitForLanding(page);
    const canvas = page.locator(".seed-lattice canvas");
    await expect(canvas).toBeVisible();
    const firstFrame = await canvas.screenshot();
    await page.waitForTimeout(120);
    const secondFrame = await canvas.screenshot();
    expect(secondFrame.equals(firstFrame)).toBe(true);
    await expect(page.locator(".seed-card")).toHaveCSS("animation-name", "none");
    await expect(page.locator(".transfer-track__dot")).toHaveCSS("animation-name", "none");
    await expect(page.locator("#security [data-reveal]").first()).toHaveCSS("opacity", "1");
  });
});

test.describe("visual parity", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Visual baselines use Chromium.");
  test.describe.configure({ mode: "serial" });

  for (const viewport of [
    { name: "desktop", width: 1440, height: 900 },
    { name: "tablet", width: 820, height: 1180 },
    { name: "mobile", width: 390, height: 844 }
  ] as const) {
    test(`matches the ${viewport.name} landing page`, async ({ page }) => {
      await page.addInitScript(() => {
        let seed = 0x12345678;
        Math.random = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 0x100000000;
        };
      });
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
      await waitForLanding(page);
      await expect(page.locator(".seed-lattice canvas")).toBeVisible();
      await expect(page).toHaveScreenshot(`${viewport.name}.png`, {
        animations: "disabled",
        caret: "hide",
        fullPage: true,
        scale: "css",
        maxDiffPixelRatio: 0.005
      });
    });
  }
});
