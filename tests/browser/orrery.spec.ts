import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function waitForRendering(page: Page): Promise<void> {
  await expect(page.locator(".preview-frame")).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("margin", "0px");
  await page.evaluate(async () => document.fonts.ready);
}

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

test.describe("Orrery theme", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Visual baselines use Chromium.");
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-09-13T18:00:00.000Z"));
    await page.emulateMedia({ reducedMotion: "reduce" });
  });
  for (const theme of ["light", "dark"]) {
    for (const preview of ["desktop", "mobile"]) {
      test(`all screens ${theme} ${preview}`, async ({ page }, info) => {
        test.setTimeout(300_000);
        await page.setViewportSize(
          preview === "desktop" ? { width: 980, height: 660 } : { width: 438, height: 788 }
        );
        const failedAssets: string[] = [];
        const contrastFindings: Record<string, unknown> = {};
        page.on("response", (response) => {
          if (response.status() >= 400) failedAssets.push(response.url());
        });
        for (const screenName of galleryScreens) {
          await page.goto(
            `/?surface=gallery&themeName=orrery&theme=${theme}&preview=${preview}&screenName=${screenName}`
          );
          await waitForRendering(page);
          const provider = page.locator('[data-ghostid-part="provider"]');
          await expect(provider).toHaveAttribute("data-ghostid-theme", "orrery");
          expect(await provider.evaluate((el) => getComputedStyle(el).fontFamily)).toContain(
            "Geist"
          );
          if (preview === "desktop") {
            const a11y = await new AxeBuilder({ page })
              .include('[data-ghostid-part="provider"]')
              .analyze();
            expect(
              a11y.violations.filter((v) => v.id !== "color-contrast"),
              screenName
            ).toEqual([]);
            contrastFindings[screenName] = a11y.violations
              .filter((v) => v.id === "color-contrast")
              .flatMap((v) =>
                v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
              );
          }
          const viewport = page.locator(".preview-viewport");
          expect(
            await viewport.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            screenName
          ).toBe(true);
          await expect
            .soft(page.locator(".preview-frame"), screenName)
            .toHaveScreenshot(`orrery-${theme}-${preview}-${screenName}.png`, {
              animations: "disabled",
              caret: "hide",
              scale: "css"
            });
        }
        expect(failedAssets).toEqual([]);
        await info.attach(`orrery-${theme}-${preview}-contrast`, {
          body: JSON.stringify(contrastFindings, null, 2),
          contentType: "application/json"
        });
      });
    }
  }

  test("changes appearance without losing input and keeps recovery words concealed", async ({
    page
  }) => {
    await page.goto("/?surface=gallery&screenName=NameIdentity");
    const input = page.locator('[data-ghostid-part="screen-content"] input');
    await waitForRendering(page);
    await input.fill("Travel");
    await page.keyboard.press("Alt+t");
    const controls = page.getByRole("region", { name: "Preview appearance" });
    await controls.getByRole("combobox", { name: "Theme", exact: true }).selectOption("orrery");
    await controls.getByRole("combobox", { name: "Appearance", exact: true }).selectOption("dark");
    await expect(input).toHaveValue("Travel");
    expect(await input.evaluate((el) => Math.round(el.getBoundingClientRect().height))).toBe(42);
    expect(
      await page
        .locator('[data-ghostid-part="continue-button"]')
        .evaluate((el) => getComputedStyle(el).fontWeight)
    ).toBe("600");
    await expect(page.locator('[data-ghostid-part="screen-description"]')).toContainText("wallets");
    await expect(page).toHaveURL(/themeName=orrery/);
    await controls.getByRole("button").click();
    await page.goto("/?surface=gallery&screenName=GenerateSeed&themeName=orrery");
    await expect(page.locator('[data-ghostid-part="seed-word"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Reveal recovery phrase", exact: true }).click();
    await expect(page.locator('[data-ghostid-part="seed-word"]')).toHaveCount(12);
  });

  test("preserves the exact palette and records its contrast limitations", async ({
    page
  }, info) => {
    const report: Record<string, unknown> = {};
    for (const scheme of ["light", "dark"]) {
      await page.goto(`/?surface=gallery&screenName=Welcome&themeName=orrery&theme=${scheme}`);
      await waitForRendering(page);
      const measured = await page.locator('[data-ghostid-part="provider"]').evaluate((el) => {
        const style = getComputedStyle(el);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d")!;
        const rgb = (value: string, backdrop: string) => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = backdrop;
          ctx.fillRect(0, 0, 1, 1);
          ctx.fillStyle = value;
          ctx.fillRect(0, 0, 1, 1);
          return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
        };
        const luminance = (values: number[]) =>
          values
            .map((v) => v / 255)
            .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
            .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i]!, 0);
        const token = (name: string) => style.getPropertyValue(`--ghostid-color-${name}`).trim();
        const pairs = [
          ["text-muted", "shell"],
          ["text", "surface"],
          ["text-secondary", "surface"],
          ["text-muted", "surface"],
          ["text-muted", "paper"],
          ["on-accent", "accent"],
          ["danger", "danger-subtle"],
          ["consequence", "consequence-subtle"]
        ];
        return {
          surface: rgb(token("surface"), "#000"),
          accent: token("accent").replace(/0\./g, "."),
          ratios: Object.fromEntries(
            pairs.map(([fg, bg]) => {
              const background = rgb(token(bg!), token("surface"));
              const foreground = rgb(token(fg!), `rgb(${background.join(",")})`);
              const a = luminance(background),
                b = luminance(foreground);
              return [
                `${fg} / ${bg}`,
                Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100
              ];
            })
          )
        };
      });
      expect(measured.surface).toEqual(scheme === "light" ? [255, 255, 255] : [20, 20, 24]);
      expect(measured.accent).toBe(
        scheme === "light" ? "oklch(.52 .18 300)" : "oklch(.74 .15 300)"
      );
      report[scheme] = measured;
      const accessibility = await new AxeBuilder({ page })
        .include('[data-ghostid-part="provider"]')
        .analyze();
      // Contrast is measured separately because the requested brand values are exact.
      expect(accessibility.violations.filter((v) => v.id !== "color-contrast")).toEqual([]);
      report[`${scheme}ContrastNodes`] = accessibility.violations
        .filter((v) => v.id === "color-contrast")
        .flatMap((v) => v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })));
    }
    await info.attach("orrery-contrast", {
      body: JSON.stringify(report, null, 2),
      contentType: "application/json"
    });
    console.log(JSON.stringify(report));
  });

  test("matches the guide's cards, choice rows, and field focus treatments", async ({ page }) => {
    for (const scheme of ["light", "dark"] as const) {
      const ground = scheme === "light" ? "rgb(243, 241, 236)" : "rgb(10, 10, 12)";
      const card = scheme === "light" ? "rgb(255, 255, 255)" : "rgb(20, 20, 24)";
      const inset = scheme === "light" ? "rgb(248, 246, 241)" : "rgb(27, 27, 33)";
      const violet = scheme === "light" ? "oklch(0.52 0.18 300)" : "oklch(0.74 0.15 300)";
      const ring =
        scheme === "light" ? "oklch(0.52 0.18 300 / 0.09)" : "oklch(0.74 0.15 300 / 0.13)";
      const line = scheme === "light" ? "rgba(20, 18, 12, 0.08)" : "rgba(255, 255, 255, 0.07)";
      const visit = async (screen: string, extra = "") => {
        await page.goto(
          `/?surface=gallery&themeName=orrery&theme=${scheme}&screenName=${screen}&${extra}`
        );
        await waitForRendering(page);
      };
      await visit("SelectIdentity");
      await expect(page.locator('[data-ghostid-part="provider"]')).toHaveCSS(
        "background-color",
        ground
      );
      const wallet = page.locator('[data-ghostid-part="identity-card"]').first();
      await expect(wallet).toHaveCSS("background-color", card);
      await expect(wallet).toHaveCSS("border-color", line);
      await expect(wallet).toHaveCSS("border-radius", "12px");
      await expect(wallet).toHaveCSS("padding", "16px");
      await expect(wallet).toHaveCSS("box-shadow", "none");
      await wallet.hover();
      await expect(wallet).toHaveCSS("background-color", inset);
      await expect(wallet).toHaveCSS("border-color", violet);
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `orrery-${scheme}-card-hover.png`
      );

      await visit("ChooseAction");
      const choice = page.locator('[data-ghostid-part="action-list"] button').first();
      await expect(choice).toHaveCSS("background-color", card);
      await expect(choice).toHaveCSS("border-radius", "12px");
      await expect(choice.locator('[data-ghostid-part="action-icon"]')).toHaveCSS("width", "34px");
      await expect(choice.locator('[data-ghostid-part="action-title"]')).toHaveCSS(
        "font-size",
        "14px"
      );
      await expect(choice.locator('[data-ghostid-part="action-description"]')).toHaveCSS(
        "font-size",
        "12.5px"
      );
      await expect(choice.locator("[data-orrery-choice-chevron]")).toBeVisible();
      await choice.hover();
      await expect(choice).toHaveCSS("background-color", inset);
      await expect(choice).toHaveCSS("border-color", violet);

      await visit("AutoLockSettings");
      const selected = page.locator(
        '[data-ghostid-part="auto-lock-option"][data-state="selected"]'
      );
      await expect(selected).toHaveCSS("background-color", inset);
      await expect(selected).toHaveCSS("border-color", violet);
      await expect(page.locator('[data-ghostid-part="cancel-button"]')).toHaveCSS(
        "border-width",
        "0px"
      );
      await expect(page.locator('[data-ghostid-part="cancel-button"]')).toHaveCSS(
        "min-height",
        "34px"
      );
      await selected.locator("input").focus();
      await expect(selected).toHaveCSS("outline-style", "solid");
      await page.keyboard.press("ArrowDown");
      await expect(selected).toHaveCSS("background-color", inset);
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `orrery-${scheme}-choice-keyboard.png`
      );

      for (const [screen, extra] of [
        ["NameIdentity", ""],
        ["EnterPassword", "unlock=card"],
        ["EnterPassword", "unlock=split"],
        ["EnterPassword", "unlock=focus"],
        ["CreatePassword", ""],
        ["JoinUnlock", ""],
        ["ChangePassword", ""],
        ["RevealSeedGate", ""]
      ]) {
        await visit(screen!, extra);
        const input = page
          .locator(
            '[data-ghostid-part="provider"] input:not([type="checkbox"]):not([type="radio"])'
          )
          .first();
        await input.click();
        await expect(input).toBeFocused();
        await expect(input).toHaveCSS("height", "42px");
        await expect(input).toHaveCSS("border-radius", "10px");
        await expect(input).toHaveCSS("border-color", violet);
        await expect(input).toHaveCSS("box-shadow", `${ring} 0px 0px 0px 3px`);
        await expect(input).toHaveCSS("outline-style", "none");
        await expect(page.locator(".preview-frame")).toHaveScreenshot(
          `orrery-${scheme}-${screen}-${extra || "default"}-input-focus.png`,
          { caret: "hide" }
        );
      }
      await visit("RestoreSeed");
      const word = page.locator('[data-ghostid-part="seed-word-input"]').first();
      await word.click();
      const control = page.locator('[data-ghostid-part="seed-input-control"]').first();
      await expect(control).toHaveCSS("height", "42px");
      await expect(control).toHaveCSS("border-color", violet);
      await expect(control).toHaveCSS("box-shadow", `${ring} 0px 0px 0px 3px`);
      await expect(word).toHaveCSS("border-width", "0px");
      await expect(word).toHaveCSS("box-shadow", "none");
      await expect(word).toHaveCSS("font-size", "13.5px");
      await word.fill("invalidword");
      await expect(control).toHaveCSS(
        "border-color",
        scheme === "light" ? "oklch(0.55 0.19 25)" : "oklch(0.7 0.17 25)"
      );
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `orrery-${scheme}-invalid-word-focus.png`,
        { caret: "hide" }
      );
      await visit("GenerateSeed");
      await page.getByRole("button", { name: "Reveal recovery phrase", exact: true }).click();
      const tile = page.locator('[data-ghostid-part="seed-word"]').first();
      await expect(tile).toHaveCSS("height", "38px");
      await expect(tile).toHaveCSS("border-radius", "9px");
      await expect(tile).toHaveCSS("background-color", inset);
      await expect(page.locator(".preview-frame")).toHaveScreenshot(
        `orrery-${scheme}-revealed-word-tiles.png`
      );
    }
  });

  test("covers interactive states and supported layout variants", async ({ page }) => {
    for (const theme of ["light", "dark"]) {
      for (const [screenName, extra] of [
        ["NameIdentity", "visualState=error"],
        ["CreatePassword", "visualState=busy"],
        ["JoinCompareWords", "visualState=busy"],
        ["ShareResult", "visualState=success"],
        ["GenerateSeed", "seedReveal=sheet&wordCount=24"],
        ["GenerateSeed", "seedReveal=one-at-a-time"],
        ["VerifySeed", "verification=type"],
        ["VerifySeed", "verification=place"],
        ["EnterPassword", "unlock=split"],
        ["EnterPassword", "unlock=focus"]
      ]) {
        await page.goto(
          `/?surface=gallery&themeName=orrery&theme=${theme}&screenName=${screenName}&${extra}`
        );
        await waitForRendering(page);
        await expect(page.locator(".preview-frame")).toHaveScreenshot(
          `orrery-${theme}-${screenName}-${extra!.replaceAll(/[=&]/g, "-")}.png`,
          { animations: "disabled", caret: "hide" }
        );
      }
    }
    await page.goto("/?surface=gallery&themeName=orrery&screenName=Welcome");
    await page.getByRole("button", { name: "Get started", exact: true }).focus();
    await expect(page.locator(".preview-frame")).toHaveScreenshot("orrery-keyboard-focus.png", {
      animations: "disabled"
    });
    expect(
      await page
        .locator("[data-ghostid-screen]")
        .evaluate((el) => getComputedStyle(el).animationName)
    ).toBe("orrery-fade");
  });
});
