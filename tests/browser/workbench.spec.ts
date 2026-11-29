import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const requestFailures = new WeakMap<Page, string[]>();

async function waitForGalleryLayout(page: Page): Promise<void> {
  await expect(page.locator(".preview-frame")).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("margin", "0px");
  await page.evaluate(async () => document.fonts.ready);
}

async function openExampleWindow(configuration: Page, name: string): Promise<Page> {
  const opened = configuration.waitForEvent("popup");
  await configuration.getByRole("button", { name, exact: true }).click();
  const page = await opened;
  const failures: string[] = [];
  requestFailures.set(page, failures);
  page.on("requestfailed", (request) =>
    failures.push(`${request.url()} (${request.failure()?.errorText ?? "unknown error"})`)
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForLoadState("domcontentloaded");
  await page.bringToFront();
  return page;
}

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

    const ledger = await openExampleWindow(page, "Open Ledger Desk");
    const welcome = ledger.locator('[data-ghostid-screen="welcome"]');
    await expect(welcome).toBeVisible({ timeout: 30_000 });
    await expect(ledger.locator(".workbench-controls")).toBeHidden();
    await expect(
      ledger.locator(".app-titlebar, .preview-titlebar, .ledger-home__preferences")
    ).toHaveCount(0);
    await expect(ledger.locator("[data-workbench-flow-navigation]")).toHaveCount(0);
    await expect(ledger.locator('[data-ghostid-part="screen-title"]')).toHaveText(
      "An identity only you control."
    );
    await expect(ledger.locator('[data-ghostid-part="welcome-warning-description"]')).toContainText(
      "Anyone who sees it can use it"
    );

    const welcomeGeometry = await welcome.evaluate((screen) => {
      const button = screen.querySelector<HTMLElement>('[data-ghostid-part="continue-button"]');
      const screenBox = screen.getBoundingClientRect();
      const buttonBox = button?.getBoundingClientRect();
      return {
        screenWidth: screenBox.width,
        screenCenter: screenBox.top + screenBox.height / 2,
        viewportCenter: window.innerHeight / 2,
        buttonWidth: buttonBox?.width ?? 0
      };
    });
    expect(welcomeGeometry.screenWidth).toBeCloseTo(560, 0);
    expect(
      Math.abs(welcomeGeometry.screenCenter - welcomeGeometry.viewportCenter)
    ).toBeLessThanOrEqual(8);
    expect(welcomeGeometry.buttonWidth).toBeCloseTo(508, 0);

    await ledger.locator('[data-ghostid-part="continue-button"]').click();
    const choose = ledger.locator('[data-ghostid-screen="choose-action"]');
    await expect(choose).toBeVisible();
    await expect(ledger.locator('[data-ghostid-part="screen-eyebrow"]')).toHaveText(
      "Add an identity"
    );
    await expect(ledger.locator('[data-ghostid-part="screen-title"]')).toHaveText(
      "How do you want to start?"
    );
    await expect(ledger.locator('[data-ghostid-part="action-description"]')).toHaveCount(3);
    await expect(ledger.locator('[data-ghostid-part="action-icon"] svg')).toHaveCount(3);
    const actionCards = ledger.locator('[data-ghostid-part="action-list"] button');
    await expect(actionCards).toHaveCount(3);
    const cardGeometry = await actionCards.first().evaluate((card) => {
      const box = card.getBoundingClientRect();
      return { width: box.width, height: box.height };
    });
    expect(cardGeometry.width).toBeCloseTo(508, 0);
    expect(cardGeometry.height).toBeCloseTo(79.4, 0);
  });

  test("keeps v2 field typography and seed selection styling through the app shell", async ({
    page
  }) => {
    for (const theme of ["light", "dark"]) {
      await page.goto(`/?surface=gallery&screenName=VerifySeed&theme=${theme}`);
      await waitForGalleryLayout(page);
      const tiles = page.locator('[data-ghostid-part="word-tile"]');
      const positions = page.locator('[data-ghostid-part="placement-slot"]');
      await expect(tiles.first()).toHaveCSS("font-family", /IBM Plex Mono/);
      await expect(tiles.first()).toHaveCSS("font-size", "13.5px");
      await expect(tiles.first()).toHaveCSS("font-weight", "500");
      await expect(positions.first()).toHaveCSS("opacity", "1");
      await expect(page.locator('[data-ghostid-part="placement-number"]').first()).toHaveCSS(
        "font-size",
        "11px"
      );
      await expect(page.locator('[data-ghostid-part="placement-word"]').first()).toHaveCSS(
        "font-size",
        "14.5px"
      );
      await tiles.nth(0).click();
      await tiles.nth(1).click();
      await expect(positions.first()).toHaveAttribute("data-match", "unknown");
      await expect(positions.first()).toHaveCSS(
        "border-top-color",
        theme === "dark" ? "rgb(127, 176, 255)" : "rgb(31, 95, 191)"
      );
      await expect(positions.first()).toHaveCSS(
        "background-color",
        theme === "dark" ? "rgb(22, 36, 61)" : "rgb(228, 237, 250)"
      );
      await expect(tiles.first()).toBeDisabled();
      await expect(tiles.first()).toHaveCSS("opacity", "0.32");
      await expect(page.locator('[data-ghostid-part="seed-entry-progress"]')).toHaveText(
        "2 of 12 entered"
      );
      const verify = page.locator('[data-ghostid-part="verify-button"]');
      await expect(verify).toBeDisabled();
      await expect(verify).toHaveCSS("font-size", "15px");
      await expect(verify).toHaveCSS("font-weight", "600");
      await expect(verify).toHaveCSS("opacity", "1");
      await expect(verify).toHaveCSS(
        "background-color",
        theme === "dark" ? "rgba(238, 236, 245, 0.07)" : "rgba(20, 21, 31, 0.06)"
      );
      await positions.first().click();
      await expect(tiles.first()).toBeEnabled();
      await expect(page.locator('[data-ghostid-part="seed-entry-progress"]')).toHaveText(
        "1 of 12 entered"
      );

      await page.goto(`/?surface=gallery&screenName=NameIdentity&theme=${theme}`);
      const name = page.locator('[data-ghostid-part="identity-name-input"]');
      await expect(name).toHaveCSS("font-size", "17px");
      await expect(name).toHaveCSS("height", "52px");
      await page.goto(`/?surface=gallery&screenName=CreatePassword&theme=${theme}`);
      const password = page.locator('[data-ghostid-part="password-input"]').first();
      await expect(password).toHaveCSS("font-size", "16px");
      await expect(password).toHaveCSS("font-weight", "500");
      await expect(password).toHaveCSS("height", "50px");
    }
  });

  test("centers short mobile flows without clipping tall ones", async ({ page }) => {
    await page.setViewportSize({ width: 438, height: 788 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(
      "/?surface=gallery&screenName=EnterPassword&theme=light&accent=ocean&preview=mobile&unlock=card"
    );
    await waitForGalleryLayout(page);

    const viewport = page.locator(".preview-viewport");
    const unlock = page.locator('[data-ghostid-part="enter-password"]');
    const centeredGeometry = await Promise.all([viewport.boundingBox(), unlock.boundingBox()]).then(
      ([viewportBox, screenBox]) => {
        if (!viewportBox || !screenBox) throw new Error("Mobile unlock geometry is missing");
        return Math.abs(
          screenBox.y + screenBox.height / 2 - (viewportBox.y + viewportBox.height / 2)
        );
      }
    );
    expect(centeredGeometry).toBeLessThanOrEqual(1);

    for (const screenName of ["ShareStart", "ShareCode", "ShareResult"] as const) {
      await page.goto(
        `/?surface=gallery&screenName=${screenName}&theme=light&accent=ocean&preview=mobile`
      );
      await waitForGalleryLayout(page);
      const screen = page.locator(
        `[data-ghostid-part="${
          screenName === "ShareStart"
            ? "share-start"
            : screenName === "ShareCode"
              ? "share-code"
              : "share-result"
        }"]`
      );
      const geometry = await Promise.all([viewport.boundingBox(), screen.boundingBox()]).then(
        ([viewportBox, screenBox]) => {
          if (!viewportBox || !screenBox) {
            throw new Error(`Mobile ${screenName} geometry is missing`);
          }
          return {
            fits: screenBox.height <= viewportBox.height,
            centerDelta: Math.abs(
              screenBox.y + screenBox.height / 2 - (viewportBox.y + viewportBox.height / 2)
            ),
            topDelta: Math.abs(screenBox.y - viewportBox.y)
          };
        }
      );
      if (geometry.fits) {
        expect(
          geometry.centerDelta,
          `${screenName} should be vertically centered when it fits`
        ).toBeLessThanOrEqual(1);
      } else {
        expect(
          geometry.topDelta,
          `${screenName} should top-align rather than clip when it overflows`
        ).toBeLessThanOrEqual(1);
      }
    }

    await page.setViewportSize({ width: 438, height: 500 });
    await page.goto(
      "/?surface=gallery&screenName=ShareCode&theme=light&accent=ocean&preview=mobile"
    );
    await waitForGalleryLayout(page);
    const shareCode = page.locator('[data-ghostid-part="share-code"]');
    const shareCodeOverflow = await Promise.all([
      viewport.boundingBox(),
      shareCode.boundingBox(),
      viewport.evaluate((element) => ({
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight
      }))
    ]).then(([viewportBox, screenBox, scroll]) => {
      if (!viewportBox || !screenBox) throw new Error("Mobile share-code geometry is missing");
      return {
        topDelta: Math.abs(screenBox.y - viewportBox.y),
        ...scroll
      };
    });
    expect(shareCodeOverflow.scrollHeight).toBeGreaterThan(shareCodeOverflow.clientHeight);
    expect(shareCodeOverflow.topDelta).toBeLessThanOrEqual(1);
    await viewport.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(shareCode.locator('[data-ghostid-part="cancel-button"]')).toBeInViewport();

    await page.goto(
      "/?surface=gallery&screenName=RestoreSeed&theme=light&accent=ocean&preview=mobile&wordCount=24"
    );
    await waitForGalleryLayout(page);
    const restore = page.locator('[data-ghostid-part="restore-seed"]');
    const overflowGeometry = await Promise.all([
      viewport.boundingBox(),
      restore.boundingBox(),
      viewport.evaluate((element) => ({
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight
      }))
    ]).then(([viewportBox, screenBox, scroll]) => {
      if (!viewportBox || !screenBox) throw new Error("Mobile restore geometry is missing");
      return {
        topDelta: Math.abs(screenBox.y - viewportBox.y),
        ...scroll
      };
    });
    expect(overflowGeometry.scrollHeight).toBeGreaterThan(overflowGeometry.clientHeight);
    expect(overflowGeometry.topDelta).toBeLessThanOrEqual(1);

    await viewport.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(restore.locator('[data-ghostid-part="continue-button"]')).toBeInViewport();
  });

  test("renders semantic, configurable, headless gallery states without accessibility violations", async ({
    page
  }) => {
    await page.getByLabel("Gallery").check();
    await page.getByRole("combobox", { name: "Screen", exact: true }).selectOption("GenerateSeed");
    await page.locator(".workbench-controls").getByLabel("One word").check();
    await page.locator(".workbench-controls").getByLabel("Dark").check();
    await page.locator(".workbench-controls").getByLabel("Aqua").check();
    await page.locator(".workbench-controls").getByLabel("Mobile").check();
    const gallery = await openExampleWindow(page, "Open gallery");
    await gallery.locator('[data-ghostid-part="reveal-toggle"]').click();

    const seedGrid = gallery.locator('[data-ghostid-part="seed-grid"]');
    await expect(seedGrid).toHaveAttribute("data-variant", "one-at-a-time");
    await expect(gallery.locator('[data-ghostid-part="seed-word-value"]')).toHaveCount(1);
    await expect(gallery.locator('[data-ghostid-part="generate-seed"]')).toHaveAttribute(
      "data-state",
      "active"
    );

    await expect(gallery.locator(".preview-frame")).toHaveAttribute("data-ghostid-theme", "ghost");
    await expect(gallery.locator(".preview-frame")).toHaveAttribute(
      "data-ghostid-color-scheme",
      "dark"
    );
    await expect(gallery.locator(".preview-frame")).toHaveAttribute("data-ghostid-accent", "aqua");
    await expect(gallery.locator(".workbench-stage")).toHaveAttribute("data-preview", "mobile");

    const accessibility = await new AxeBuilder({ page: gallery })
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
    const assertAxeClean = async (gallery: Page, context: string) => {
      const result = await new AxeBuilder({ page: gallery })
        .include(".preview-frame")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(result.violations, context).toEqual([]);
    };
    for (const screen of screens) {
      await screenSelect.selectOption(screen);
      await stateSelect.selectOption("normal");
      let gallery = await openExampleWindow(page, "Open gallery");
      await assertAxeClean(gallery, `${screen} normal state`);
      await gallery.close();
      await stateSelect.selectOption("error");
      gallery = await openExampleWindow(page, "Open gallery");
      await assertAxeClean(gallery, `${screen} error state`);
      await gallery.close();
    }

    await stateSelect.selectOption("normal");
    await screenSelect.selectOption("GenerateSeed");
    for (const variant of ["Grid", "Sheet", "One word"] as const) {
      await page.locator(".workbench-controls").getByLabel(variant).check();
      const gallery = await openExampleWindow(page, "Open gallery");
      const reveal = gallery.locator('[data-ghostid-part="reveal-toggle"]');
      if ((await reveal.getAttribute("aria-pressed")) !== "true") await reveal.click();
      await assertAxeClean(gallery, `GenerateSeed ${variant} variant`);
      await gallery.close();
    }

    await screenSelect.selectOption("VerifySeed");
    for (const variant of ["Type", "Place"] as const) {
      await page.locator(".workbench-controls").getByLabel(variant).check();
      const gallery = await openExampleWindow(page, "Open gallery");
      await assertAxeClean(gallery, `VerifySeed ${variant} variant`);
      await gallery.close();
    }

    await screenSelect.selectOption("EnterPassword");
    for (const variant of ["Card", "Split", "Focus"] as const) {
      await page.locator(".workbench-controls").getByLabel(variant).check();
      const gallery = await openExampleWindow(page, "Open gallery");
      await assertAxeClean(gallery, `EnterPassword ${variant} variant`);
      await gallery.close();
    }
  });

  test("supports keyboard operation for restore length and split unlock navigation", async ({
    page
  }) => {
    await page.getByLabel("Gallery", { exact: true }).check();
    const screenSelect = page.locator('[data-workbench-part="gallery-screen"]');

    await screenSelect.selectOption("RestoreSeed");
    let gallery = await openExampleWindow(page, "Open gallery");
    const twentyFour = gallery.locator(
      '[data-ghostid-part="word-count-option"][data-word-count="24"]'
    );
    await twentyFour.focus();
    await gallery.keyboard.press("Enter");
    await expect(twentyFour).toHaveAttribute("aria-pressed", "true");
    await expect(gallery.locator('[data-ghostid-part="seed-word-input"]')).toHaveCount(24);
    await gallery.close();

    await screenSelect.selectOption("EnterPassword");
    await page.getByLabel("Split", { exact: true }).check();
    gallery = await openExampleWindow(page, "Open gallery");
    const secondIdentity = gallery.locator('[data-ghostid-part="unlock-identity-option"]').nth(1);
    await secondIdentity.focus();
    await gallery.keyboard.press("Enter");
    await gallery.locator('[data-ghostid-part="link-action"]').focus();
    await gallery.keyboard.press("Enter");

    await expect(gallery.locator(".event-log li", { hasText: "select" })).toHaveCount(1);
    await expect(gallery.locator(".event-log li", { hasText: "link" })).toHaveCount(1);
  });

  test("reports required capabilities and launches independent live providers", async ({
    page
  }) => {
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

    let ledger = await openExampleWindow(page, "Open Ledger Desk");
    await expect(ledger.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });

    const names = await ledger.evaluate(async () => {
      if (!("databases" in indexedDB)) return [];
      return (await indexedDB.databases()).map((database) => database.name);
    });
    expect(names).toContain("GhostIDDB:dev.ghostid.workbench");

    await ledger.close();
    ledger = await openExampleWindow(page, "Open Ledger Desk");
    await expect(ledger.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });
    await ledger.close();
    await expect(page.getByRole("heading", { name: "Configure Ledger Desk" })).toBeVisible();
  });

  test("checks password strength inside the isolated pairing lab", async ({ page }) => {
    test.setTimeout(120_000);
    const password = "Rugged cobalt galaxies orbit softly! 4829";
    const failures: string[] = [];
    page.on("requestfailed", (request) =>
      failures.push(`${request.url()} (${request.failure()?.errorText ?? "unknown error"})`)
    );

    await page.goto("/?surface=pairing&verification=type");
    await page.emulateMedia({ reducedMotion: "reduce" });
    const devices = page.locator(".device-preview");
    const sharing = devices.first();
    await expect(devices).toHaveCount(2);
    await expect(sharing).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(sharing.locator('[data-ghostid-screen="welcome"]')).toBeVisible({
      timeout: 30_000
    });

    await sharing.locator('[data-ghostid-part="continue-button"]').click();
    await sharing.locator('[data-ghostid-part="create-action"]').click();
    await sharing.locator('[data-ghostid-part="reveal-toggle"]').click();
    const words = await sharing.locator('[data-ghostid-part="seed-word-value"]').allTextContents();
    await sharing.locator('[data-ghostid-part="continue-button"]').click();
    await sharing.locator('[data-ghostid-part="offline-backup-confirmation"] input').check();
    await sharing.locator('[data-ghostid-part="continue-button"]').click();
    const seedInputs = sharing.locator('[data-ghostid-part="seed-word-input"]');
    for (const [index, word] of words.entries()) await seedInputs.nth(index).fill(word!);
    await sharing.locator('[data-ghostid-part="verify-button"]').click();
    await sharing
      .locator('[data-ghostid-part="identity-name-input"]')
      .fill("Pairing password test");
    await sharing.locator('[data-ghostid-part="continue-button"]').click();

    const passwordInputs = sharing.locator('[data-ghostid-part="password-input"]');
    await passwordInputs.nth(0).fill(password);
    await passwordInputs.nth(1).fill(password);
    await expect(sharing.locator('[data-ghostid-part="password-guidance"]')).toHaveText(
      "Strong enough.",
      { timeout: 20_000 }
    );
    await expect(sharing.locator('[data-ghostid-part="strength-summary"]')).toHaveAttribute(
      "data-valid",
      "true"
    );
    await expect(sharing.locator('[data-ghostid-part="continue-button"]')).toBeEnabled();
    expect(failures).toEqual([]);
  });

  test("creates, persists, unlocks, and manages a real IndexedDB identity across reload", async ({
    page
  }) => {
    test.setTimeout(180_000);
    const password = "Rugged cobalt galaxies orbit softly! 4829";
    const renamedLabel = `Family recovery ${"identity".repeat(14)}`;

    await expect(page.getByLabel("Place", { exact: true })).toBeChecked();
    await page.getByLabel("Type", { exact: true }).check();
    const ledger = await openExampleWindow(page, "Open Ledger Desk");
    await expect(ledger.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });
    await ledger.locator('[data-ghostid-part="continue-button"]').click();
    await ledger.locator('[data-ghostid-part="create-action"]').click();
    await expect(ledger.locator('[data-ghostid-part="generate-seed"]')).toBeVisible();

    await ledger.locator('[data-ghostid-part="reveal-toggle"]').click();
    const words = await ledger.locator('[data-ghostid-part="seed-word-value"]').allTextContents();
    expect(words).toHaveLength(12);
    await ledger.locator('[data-ghostid-part="continue-button"]').click();
    await ledger.locator('[data-ghostid-part="offline-backup-confirmation"] input').check();
    await ledger.locator('[data-ghostid-part="continue-button"]').click();

    const seedInputs = ledger.locator('[data-ghostid-part="seed-word-input"]');
    await expect(seedInputs).toHaveCount(12);
    for (const [index, word] of words.entries()) await seedInputs.nth(index).fill(word!);
    await ledger.locator('[data-ghostid-part="verify-button"]').click();

    await expect(ledger.locator('[data-ghostid-part="name-identity"]')).toBeVisible();
    await ledger.locator('[data-ghostid-part="identity-name-input"]').fill("Persistent acceptance");
    await ledger.locator('[data-ghostid-part="continue-button"]').click();
    const passwordInputs = ledger.locator('[data-ghostid-part="password-input"]');
    await passwordInputs.nth(0).fill(password);
    await passwordInputs.nth(1).fill(password);
    await expect(passwordInputs.nth(0)).toHaveValue(password);
    await expect(passwordInputs.nth(1)).toHaveValue(password);
    await ledger.waitForTimeout(1_000);
    expect(requestFailures.get(ledger)).toEqual([]);
    await expect(ledger.locator('[data-ghostid-part="password-guidance"]')).toHaveText(
      "Strong enough.",
      { timeout: 20_000 }
    );
    await expect(ledger.locator('[data-ghostid-part="strength-summary"]')).toHaveAttribute(
      "data-valid",
      "true",
      { timeout: 20_000 }
    );
    const createButton = ledger.locator('[data-ghostid-part="continue-button"]');
    await expect(createButton).toBeEnabled();
    await createButton.click();
    await expect(ledger.locator('[data-ghostid-part="setup-complete"]')).toBeVisible({
      timeout: 60_000
    });
    await ledger.locator('[data-ghostid-part="complete-button"]').click();
    await expect(ledger.getByText("Persistent acceptance", { exact: true }).first()).toBeVisible();

    await ledger.reload();
    await expect(ledger.locator('[data-ghostid-part="live-workbench"]')).toBeVisible({
      timeout: 30_000
    });
    await expect(ledger.locator('[data-ghostid-part="enter-password"]')).toBeVisible();
    await ledger.locator('[data-ghostid-part="password-input"]').fill(password);
    await ledger.locator('[data-ghostid-part="unlock-button"]').click();
    await expect(ledger.locator('[data-app-screen="authenticated"]')).toBeVisible({
      timeout: 60_000
    });

    const settingsButton = ledger.locator(".ledger-home__preferences");
    await expect(settingsButton).toHaveAttribute("aria-expanded", "false");
    await expect
      .poll(() =>
        ledger
          .locator(".ledger-home__bar > *")
          .evaluateAll((elements) => elements.map((element) => element.className))
      )
      .toEqual(["ledger-home__preferences", "ledger-home__wordmark", "ledger-home__session"]);
    await settingsButton.click();
    const managementModal = ledger.getByRole("dialog", { name: "Manage identity" });
    await expect(managementModal).toBeVisible();
    await expect(managementModal).toHaveAttribute("aria-modal", "true");
    await expect(managementModal.locator('[data-ghostid-part="identity-home"]')).toBeVisible();
    const modalGeometry = await ledger.evaluate(() => {
      const layer = document.querySelector<HTMLElement>(".ledger-home__modal-layer");
      const modal = document.querySelector<HTMLElement>(".ledger-home__management-modal");
      if (!layer || !modal) throw new Error("Management modal is missing");
      const layerBox = layer.getBoundingClientRect();
      return {
        layer: {
          top: layerBox.top,
          right: layerBox.right,
          bottom: layerBox.bottom,
          left: layerBox.left
        },
        modalWidth: modal.offsetWidth,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight
      };
    });
    expect(modalGeometry.layer).toEqual({
      top: 0,
      right: modalGeometry.viewportWidth,
      bottom: modalGeometry.viewportHeight,
      left: 0
    });
    expect(modalGeometry.modalWidth).toBe(580);
    await expect(ledger.locator('[data-app-screen="authenticated"]')).toBeVisible();
    await expect(settingsButton).toHaveAttribute("aria-expanded", "true");
    await ledger.keyboard.press("Escape");
    await expect(managementModal).toBeHidden();
    await expect(settingsButton).toBeFocused();

    await settingsButton.click();
    await expect(managementModal).toBeVisible();
    await expect(managementModal.locator('[data-ghostid-part="identity-home"]')).toBeVisible();
    await expect(
      managementModal.locator('[data-ghostid-part="management-actions"] > button').first()
    ).toHaveAttribute("data-ghostid-part", "link-device-action");
    await managementModal.locator('[data-ghostid-part="link-device-action"]').click();
    await expect(managementModal).toBeVisible();
    await expect(managementModal.locator('[data-ghostid-part="share-start"]')).toBeVisible();
    await managementModal.locator('[data-ghostid-part="cancel-button"]').click();
    await expect(managementModal.locator('[data-ghostid-part="identity-home"]')).toBeVisible();
    await ledger.keyboard.press("Escape");
    await expect(settingsButton).toBeFocused();

    // Opening and cancelling the picker preserves the unlocked application session.
    await ledger.getByRole("button", { name: "Switch identity" }).click();
    await expect(ledger.locator('[data-ghostid-part="select-identity"]')).toBeVisible();
    await ledger.locator('[data-ghostid-part="back-button"]').click();
    await expect(ledger.locator('[data-app-screen="authenticated"]')).toBeVisible();

    await settingsButton.click();
    await expect(managementModal).toBeVisible();
    await ledger.locator('[data-ghostid-part="rename-action"]').click();
    const identityNameInput = ledger.locator('[data-ghostid-part="identity-name-input"]');
    const saveIdentityName = ledger.locator('[data-ghostid-part="save-button"]');
    await identityNameInput.selectText();
    await identityNameInput.pressSequentially(renamedLabel);
    await expect(identityNameInput).toHaveValue(renamedLabel);
    await expect(saveIdentityName).toBeEnabled();
    await saveIdentityName.click();
    await expect(managementModal.locator('[data-ghostid-part="screen-title"]')).toContainText(
      renamedLabel
    );

    const storedLabel = await ledger.evaluate(async () => {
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
    expect(storedLabel).toBe(renamedLabel);

    // A valid maximum-length name must remain usable in the narrow management dialog.
    const desktopViewport = ledger.viewportSize()!;
    await ledger.setViewportSize({ width: 438, height: 788 });
    await expect(managementModal.locator('[data-ghostid-part="identity-name"]')).toHaveText(
      renamedLabel
    );
    expect(
      await managementModal.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)
    ).toBe(true);
    await ledger.setViewportSize(desktopViewport);

    await ledger.locator('[data-ghostid-part="lock-button"]').click();
    await expect(ledger.locator('[data-ghostid-part="enter-password"]')).toBeVisible();
    await expect(ledger.locator('[data-ghostid-part="password-input"]')).toHaveValue("");

    // Restore another identity through the same access journey, then switch back.
    await ledger.locator('[data-ghostid-part="all-identities-button"]').click();
    await ledger.locator('[data-ghostid-part="restore-action"]').click();
    const restoredWords =
      "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about".split(
        " "
      );
    const restoreInputs = ledger.locator('[data-ghostid-part="seed-word-input"]');
    await expect(restoreInputs).toHaveCount(12);
    for (const [index, word] of restoredWords.entries()) await restoreInputs.nth(index).fill(word);
    await ledger.locator('[data-ghostid-part="continue-button"]').click();
    await ledger.locator('[data-ghostid-part="identity-name-input"]').fill("Restored acceptance");
    await ledger.locator('[data-ghostid-part="continue-button"]').click();
    await ledger.locator('[data-ghostid-part="password-input"]').nth(0).fill(password);
    await ledger.locator('[data-ghostid-part="password-input"]').nth(1).fill(password);
    await ledger.locator('[data-ghostid-part="continue-button"]').click();
    await expect(ledger.locator('[data-ghostid-part="setup-complete"]')).toBeVisible({
      timeout: 60_000
    });
    await ledger.locator('[data-ghostid-part="complete-button"]').click();
    await expect(
      ledger.getByRole("heading", { name: "Welcome, Restored acceptance" })
    ).toBeVisible();
    await ledger.getByRole("button", { name: "Switch identity" }).click();
    await ledger
      .locator('[data-ghostid-part="identity-card"]')
      .filter({ hasText: renamedLabel })
      .click();
    await expect(ledger.locator('[data-ghostid-part="enter-password"]')).toBeVisible();
    await ledger.locator('[data-ghostid-part="password-input"]').fill(password);
    await ledger.locator('[data-ghostid-part="unlock-button"]').click();
    await expect(ledger.getByRole("heading", { name: `Welcome, ${renamedLabel}` })).toBeVisible({
      timeout: 60_000
    });
  });
});
