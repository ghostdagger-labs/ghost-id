import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("reference theme", () => {
  const css = readFileSync(new URL("../src/theme.css", import.meta.url), "utf8");

  it("is explicitly scoped and includes accessibility affordances", () => {
    expect(css).toContain("[data-ghostid-theme]");
    expect(css).toContain(":focus-visible");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("contains no remote assets", () => {
    expect(css).not.toMatch(/url\(\s*["']?https?:/u);
    expect(css).not.toContain("@import");
  });

  it("keeps text and action pairs at WCAG AA contrast in every reference palette", () => {
    const base = variablesFor((selector) => selector === "[data-ghostid-theme]");
    const dark = {
      ...base,
      ...variablesFor((selector) => selector.startsWith('[data-ghostid-theme="dark"],'))
    };
    const palettes = [base, dark];
    for (const accent of ["blue", "violet", "rust"] as const) {
      palettes.push({
        ...base,
        ...variablesFor((selector) => selector === `[data-ghostid-theme][data-accent="${accent}"]`)
      });
      palettes.push({
        ...dark,
        ...variablesFor((selector) =>
          selector.startsWith(`[data-ghostid-theme="dark"][data-accent="${accent}"]`)
        )
      });
    }

    for (const palette of palettes) {
      const pairs = [
        [required(palette, "ink"), required(palette, "surface")],
        [required(palette, "slate"), required(palette, "surface")],
        [required(palette, "muted"), required(palette, "paper")],
        [required(palette, "on-accent"), required(palette, "spruce")]
      ] as const;
      for (const [foreground, background] of pairs) {
        expect(
          contrast(foreground, background),
          `${foreground} on ${background}`
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  function variablesFor(matchesSelector: (selector: string) => boolean): Record<string, string> {
    const parseableCss = css.replace(/\/\*[\s\S]*?\*\//gu, "");
    const block = [...parseableCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].find((match) =>
      matchesSelector(match[1]!.trim())
    );
    expect(block, "Expected reference-theme variable block").toBeDefined();
    return Object.fromEntries(
      [...block![2]!.matchAll(/--ghostid-([a-z-]+):\s*(#[0-9a-f]{6})\s*;/giu)].map((match) => [
        match[1]!,
        match[2]!.toLowerCase()
      ])
    );
  }

  function required(variables: Readonly<Record<string, string>>, name: string): string {
    const value = variables[name];
    expect(value, `Expected --ghostid-${name} in the shipped CSS`).toBeDefined();
    return value!;
  }
});

function contrast(first: string, second: string): number {
  const luminance = (hex: string) => {
    const channels = hex
      .slice(1)
      .match(/.{2}/gu)!
      .map((value) => Number.parseInt(value, 16) / 255);
    const [red, green, blue] = channels.map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    );
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const light = Math.max(luminance(first), luminance(second));
  const dark = Math.min(luminance(first), luminance(second));
  return (light + 0.05) / (dark + 0.05);
}
