import { expect, test } from "@playwright/test";

test.describe("seed constellation", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Canvas checks use Chromium.");

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await page.goto("/");
    await page.evaluate(async () => document.fonts.ready);
    await expect(page.locator(".seed-lattice--ready canvas")).toBeVisible();
  });

  test("rotates by drag and keyboard, holds the card still, and resets with Home", async ({
    page
  }) => {
    const sphere = page.getByRole("img", { name: "Seed phrase constellation" });
    const canvas = sphere.locator("canvas");
    const card = page.locator(".seed-card");
    const bounds = (await sphere.boundingBox())!;
    const cardBounds = await card.boundingBox();
    await sphere.focus();
    const initial = await canvas.screenshot({ animations: "disabled" });
    await page.mouse.move(bounds.x + bounds.width * 0.4, bounds.y + bounds.height * 0.2);
    await page.mouse.down();
    await expect(sphere).toHaveCSS("cursor", "grabbing");
    await page.mouse.move(bounds.x + bounds.width * 0.7, bounds.y + bounds.height * 0.3, {
      steps: 8
    });
    expect((await canvas.screenshot({ animations: "disabled" })).equals(initial)).toBe(false);
    expect(await card.boundingBox()).toEqual(cardBounds);
    // Capture must continue outside the canvas, then release without leaving a stuck drag.
    await page.mouse.move(bounds.x - 20, bounds.y + bounds.height * 0.3, { steps: 3 });
    await page.mouse.up();
    await expect(sphere).toHaveCSS("cursor", "grab");
    const released = await canvas.screenshot({ animations: "disabled" });
    await page.waitForTimeout(180);
    expect((await canvas.screenshot({ animations: "disabled" })).equals(released)).toBe(true);
    await sphere.press("Home");
    expect((await canvas.screenshot({ animations: "disabled" })).equals(initial)).toBe(true);
    await sphere.press("ArrowRight");
    expect((await canvas.screenshot({ animations: "disabled" })).equals(initial)).toBe(false);
    await sphere.press("Home");
    expect((await canvas.screenshot({ animations: "disabled" })).equals(initial)).toBe(true);
    await expect(page.getByText("Drag to rotate", { exact: true })).toHaveCount(0);
  });

  test("links the travelling pulse to the words and pauses motion during a drag", async ({
    page
  }) => {
    const sphere = page.locator(".seed-lattice");
    const canvas = sphere.locator("canvas");
    const chips = page.locator(".seed-card .seed-chip");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(chips.nth(0)).toHaveClass(/seed-chip--active/);
    await expect(chips.nth(1)).toHaveClass(/seed-chip--active/, { timeout: 6000 });
    const bounds = (await sphere.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width * 0.4, bounds.y + bounds.height * 0.2);
    await page.mouse.down();
    const held = await canvas.screenshot({ animations: "disabled" });
    await page.waitForTimeout(180);
    expect((await canvas.screenshot({ animations: "disabled" })).equals(held)).toBe(true);
    await page.mouse.move(bounds.x + bounds.width * 0.65, bounds.y + bounds.height * 0.2, {
      steps: 6
    });
    await page.mouse.up();
    await page.mouse.move(0, 0);
    const released = await canvas.screenshot({ animations: "disabled" });
    await page.waitForTimeout(180);
    expect((await canvas.screenshot({ animations: "disabled" })).equals(released)).toBe(false);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator(".seed-chip--active")).toHaveCount(0);
    const still = await canvas.screenshot({ animations: "disabled" });
    await page.waitForTimeout(180);
    expect((await canvas.screenshot({ animations: "disabled" })).equals(still)).toBe(true);
  });

  test("highlights the matching word when hovering a visible node", async ({ page }) => {
    const sphere = page.locator(".seed-lattice");
    const bounds = (await sphere.boundingBox())!;
    const selected = page.locator(".seed-card .seed-chip--active");
    // Sweep the exposed top of the rendered lattice to acquire its first node.
    for (let y = 0.16; y <= 0.3 && (await selected.count()) === 0; y += 0.02) {
      for (let x = 0.48; x <= 0.64 && (await selected.count()) === 0; x += 0.02) {
        await page.mouse.move(bounds.x + bounds.width * x, bounds.y + bounds.height * y);
      }
    }
    await expect(selected).toHaveCount(1);
    await expect(selected).toContainText("ripple");
    await page.mouse.move(0, 0);
    await expect(selected).toHaveCount(0);
  });

  test("allows horizontal touch rotation and vertical page scrolling", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
      colorScheme: "dark"
    });
    const page = await context.newPage();
    try {
      await page.goto("http://127.0.0.1:1431/");
      const sphere = page.locator(".seed-lattice--ready");
      const canvas = sphere.locator("canvas");
      await expect(canvas).toBeVisible();
      await sphere.scrollIntoViewIfNeeded();
      const bounds = (await sphere.boundingBox())!;
      const x = bounds.x + bounds.width * 0.3;
      const y = bounds.y + bounds.height * 0.2;
      const session = await context.newCDPSession(page);
      const initial = await canvas.screenshot({ animations: "disabled" });
      const scrollY = await page.evaluate(() => window.scrollY);
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }]
      });
      for (let offset = 20; offset <= 100; offset += 20) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x + offset, y }]
        });
      }
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect(sphere).not.toHaveClass(/seed-lattice--dragging/);
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
      expect((await canvas.screenshot({ animations: "disabled" })).equals(initial)).toBe(false);

      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }]
      });
      for (let offset = 20; offset <= 120; offset += 20) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y - offset }]
        });
      }
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollY);
      await expect(sphere).not.toHaveClass(/seed-lattice--dragging/);
    } finally {
      await context.close();
    }
  });
});
