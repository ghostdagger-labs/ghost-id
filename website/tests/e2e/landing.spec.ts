import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function waitForLanding(page: Page): Promise<void> {
  await page.goto("/");
  await page.evaluate(async () => document.fonts.ready);
  await expect(
    page.getByRole("heading", { name: /Self-sovereign identity,\s*ready to ship\./ })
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
    ).toHaveCount(6);
    await expect(page.locator("main section")).toHaveCount(5);
    await expect(page.getByText("@ghostdagger/ghostid-theme-ghost", { exact: true })).toBeVisible();

    const response = await page.goto("/prototype/");
    expect(response?.status()).toBe(200);
    await expect(page.locator('script[src="./support.js"]')).toHaveCount(1);
    await expect(page.locator("x-dc, #dc-root")).toHaveCount(1);
    expect(await response?.text()).toContain("Check your backup");
    for (const path of [
      "/prototype/assets/ghostid-app-icon.svg",
      "/brand/",
      "/brand/assets/ghostid-mark.svg"
    ]) {
      expect((await page.request.get(path)).status()).toBe(200);
    }
  });

  test("keeps the navigation sticky and every viewport free of horizontal overflow", async ({
    page
  }) => {
    const header = page.locator(".site-header");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(async () => (await header.boundingBox())?.y).toBe(0);
    for (const width of [320, 390, 600, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const dimensions = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth
      }));
      expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
    }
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
        name: "How it works"
      })
      .click();
    await expect(page).toHaveURL(/#how$/);
    await expect
      .poll(async () => {
        const target = await page.locator("#how").boundingBox();
        const header = await page.locator(".site-header").boundingBox();
        if (!target || !header) return Number.POSITIVE_INFINITY;
        return Math.abs(target.y - (header.height + 12));
      })
      .toBeLessThanOrEqual(2);
  });

  test("copies the install command from both controls", async ({ page }) => {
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
    await expect(copyButtons.last()).toHaveText("Copied to clipboard");
    expect(await page.evaluate(() => localStorage.getItem("copied-command"))).toBe(
      "bun add @ghostdagger/ghostid-core@beta @ghostdagger/ghostid-kaspa@beta @ghostdagger/ghostid-vue@beta @ghostdagger/ghostid-theme-ghost@beta vue"
    );

    await expect(page.locator(".code-example")).toContainText("GhostIdExperience");
  });

  test("has no detectable accessibility violations", async ({ page }) => {
    for (const theme of ["light", "dark"]) {
      if (theme === "dark") await page.getByRole("button", { name: "Switch to dark mode" }).click();
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    }
  });

  test("persists the theme toggle across reloads", async ({ page }) => {
    const toggle = page.getByRole("button", { name: "Switch to dark mode" });
    await toggle.focus();
    await toggle.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-gid-theme", "dark");
    expect(await page.evaluate(() => localStorage.getItem("gid-home-theme"))).toBe("dark");
    await page.reload();
    await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeVisible();
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(12, 13, 20)");
  });

  test("reveals the example seed with the keyboard and focuses its words", async ({ page }) => {
    const reveal = page.getByRole("button", { name: "Tap to reveal" });
    await reveal.focus();
    await reveal.press("Enter");
    const words = page.locator("#seed-demo-words");
    await expect(words).toHaveAttribute("aria-hidden", "false");
    await expect(words).toHaveCSS("filter", "none");
    await expect(words).toBeFocused();
    await expect(words.locator("span")).toHaveCount(12);
    await expect(reveal).toHaveCount(0);
  });

  test("uses the v2 accent choices and typography in both color schemes", async ({ page }) => {
    const accents = {
      ocean: ["rgb(31, 95, 191)", "rgb(127, 176, 255)"],
      kaspa: ["rgb(19, 121, 109)", "rgb(112, 199, 186)"],
      emerald: ["rgb(21, 122, 71)", "rgb(91, 208, 143)"],
      aqua: ["rgb(11, 110, 128)", "rgb(95, 211, 230)"]
    };
    for (const [index, scheme] of (["light", "dark"] as const).entries()) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const [accent, colors] of Object.entries(accents)) {
        await page.goto(`/?accent=${accent}`);
        await expect(page.locator("html")).toHaveAttribute("data-gid-theme", scheme);
        await expect(page.locator(".hero-title > span").last()).toHaveCSS("color", colors[index]!);
        await expect(page.locator(".hero-title")).toHaveCSS("font-family", /Source Sans 3/);
        await expect(page.locator(".seed-chip strong").first()).toHaveCSS(
          "font-family",
          /IBM Plex Mono/
        );
        await expect(page.locator(".seed-chip strong").first()).toHaveCSS("font-size", "11.5px");
      }
    }
    await page.goto("/?accent=spruce");
    await expect(page.locator("html")).toHaveAttribute("data-gid-accent", "ocean");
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

    const security = page.locator("#developers [data-reveal]").first();
    await expect(security).toHaveAttribute("data-reveal", "out");
    await security.scrollIntoViewIfNeeded();
    await expect(security).toHaveAttribute("data-reveal", "in");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator(".seed-card")).toHaveCSS("animation-name", "none");
    const staticFrame = await canvas.screenshot();
    await page.waitForTimeout(120);
    expect((await canvas.screenshot()).equals(staticFrame)).toBe(true);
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
    await expect(page.locator("#developers [data-reveal]").first()).toHaveCSS("opacity", "1");
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-gid-theme", "dark");
    const darkFrame = await canvas.screenshot();
    expect(darkFrame.equals(firstFrame)).toBe(false);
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
    for (const theme of ["light", "dark"] as const) {
      test(`matches the ${viewport.name} ${theme} landing page`, async ({ page }) => {
        await page.addInitScript(() => {
          let seed = 0x12345678;
          Math.random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 0x100000000;
          };
        });
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
        await waitForLanding(page);
        await expect(page.locator(".seed-lattice canvas")).toBeVisible();
        await expect(page).toHaveScreenshot(
          `${viewport.name}${theme === "dark" ? "-dark" : ""}.png`,
          {
            animations: "disabled",
            caret: "hide",
            fullPage: true,
            scale: "css",
            maxDiffPixelRatio: 0.005
          }
        );
      });
    }
  }
});
