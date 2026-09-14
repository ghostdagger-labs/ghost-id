import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("reference theme", () => {
  const css = readFileSync(new URL("../src/theme.css", import.meta.url), "utf8");

  it("is explicitly scoped and includes accessibility affordances", () => {
    expect(css).toContain("[data-ghostid-theme]");
    expect(css).toContain(":focus-visible");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain('[data-ghostid-part="screen-title"]:focus-visible');
  });

  it("contains no remote assets", () => {
    expect(css).not.toMatch(/url\(\s*["']?https?:/u);
    expect(css).not.toContain("@import");
    expect(css.match(/@font-face/gu)).toHaveLength(4);
    expect(css).toContain('url("./fonts/source-sans-3-latin-400-700.woff2")');
    expect(css).toContain('url("./fonts/ibm-plex-mono-latin-600.woff2")');
  });

  it("carries the normative prototype palette and layout tokens", () => {
    const base = variablesForSelector("[data-ghostid-theme]");
    expect(base).toMatchObject({
      shell: "#e6e0d4",
      surface: "#ffffff",
      paper: "#f2eee6",
      field: "#faf8f4",
      ink: "#12171a",
      slate: "#39474e",
      spruce: "#0e5a50",
      "spruce-bg": "#e3eeeb",
      brass: "#8a6323",
      "brass-bg": "#f4eada",
      signal: "#a8302f",
      "signal-bg": "#f8e9e7",
      titlebar: "#efeae1",
      chrome: "#f7f4ee"
    });
    expect(css).toContain("--ghostid-shadow:");
    expect(css).toContain("--ghostid-font-sans:");
    expect(css).toContain("--ghostid-font-mono:");
  });

  it("uses a dedicated screen hook and collision-safe legacy fallbacks", () => {
    expect(css).toContain("[data-ghostid-screen]");
    expect(css).toContain('[data-ghostid-part="choose-action"]');
    expect(css).not.toMatch(/\[data-ghostid-part[$*^]=/u);
  });

  it("styles every major screen family and behavioral variant", () => {
    for (const hook of [
      "action-list",
      "action-icon",
      "action-title",
      "action-description",
      "screen-eyebrow",
      "welcome-mark",
      "welcome-warning",
      "step-track",
      "seed-surface",
      "seed-cover",
      "seed-cover-message",
      "seed-grid",
      "seed-stepper",
      "seed-word-progress",
      "seed-sheet",
      "seed-input-grid",
      "seed-input-control",
      "seed-word-suggestions",
      "seed-word-suggestion",
      "seed-word-validity",
      "placement-slots",
      "backup-notices",
      "backup-notice",
      "notice-icon",
      "restore-toolbar",
      "seed-entry-controls",
      "name-suggestions",
      "password-fields",
      "strength-summary",
      "password-warning",
      "identity-card",
      "identity-avatar",
      "identity-copy",
      "identity-chevron",
      "unlock-form",
      "unlock-identity",
      "unlock-controls",
      "unlock-password-control",
      "local-affordance",
      "unlock-secondary-actions",
      "qr-container",
      "qr-code",
      "share-notices",
      "share-notice",
      "share-notice-copy",
      "share-notice-title",
      "share-notice-description",
      "sas-words",
      "sas-security-note",
      "approval-heading",
      "peer-details",
      "sas-confirmation",
      "transfer-gate-note",
      "waiting-indicator",
      "waiting-status",
      "transfer-progress",
      "transfer-progress-track",
      "transfer-progress-fill",
      "result-indicator",
      "result-icon",
      "result-detail",
      "scanner-preview",
      "scanner-video",
      "scanner-overlay",
      "scanner-guide",
      "scanner-preview-label",
      "manual-entry-divider",
      "setup-summary",
      "setup-reminder",
      "identity-public-data",
      "public-data-heading",
      "identity-overview",
      "screen-header-actions",
      "lock-button",
      "lock-icon",
      "management-actions",
      "management-action-leading",
      "management-action-heading",
      "management-action-description",
      "action-chevron",
      "reveal-eyebrow",
      "reveal-warning",
      "reveal-toolbar",
      "reveal-countdown",
      "revealed-seed-surface",
      "reveal-note",
      "auto-lock-choice-group",
      "auto-lock-options",
      "auto-lock-option",
      "auto-lock-option-indicator",
      "flow-loading"
    ]) {
      expect(css, `missing reference styles for ${hook}`).toContain(
        `[data-ghostid-part="${hook}"]`
      );
    }
    for (const variant of ["grid", "sheet", "one-at-a-time", "card", "split", "focus"]) {
      expect(css, `missing behavioral variant ${variant}`).toContain(`[data-variant="${variant}"]`);
    }
    for (const intent of ["primary", "danger", "quiet"]) {
      expect(css, `missing button intent ${intent}`).toContain(`[data-intent="${intent}"]`);
    }
    expect(css).toContain('[data-ghostid-part="action-icon"] svg');
    expect(css).not.toMatch(/\[data-ghostid-part="(?:create|restore|link)-action"\]::before/u);
  });

  it("matches the prototype's linking and management details", () => {
    expect(css).toContain("inline-size: min(100%, 540px)");
    expect(css).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(css).toContain('[data-notice="control"]');
    expect(css).toContain('[data-notice="encryption"]');
    expect(css).toContain('[data-notice="verification"]');
    expect(css).toContain('[data-terminal-state="success"]');
    expect(css).toContain('[data-terminal-state="denied"]');
    expect(css).toContain('[data-terminal-state="cancelled"]');
    expect(css).toContain('[data-terminal-state="timeout"]');
    expect(css).toContain('[data-detail="risk"]');
    expect(css).toContain('[data-state="selected"]');
    expect(css).toContain("@keyframes ghostid-reference-scan");
  });

  it("renders both camera-preview states without hiding the live video", () => {
    expect(css).toContain('[data-ghostid-part="scanner-preview"][data-state="idle"]');
    expect(css).toContain('[data-ghostid-part="scanner-preview"][data-state="scanning"]');
    expect(css).toContain("block-size: 170px");
    expect(css).toContain("object-fit: cover");
    expect(css).toContain('[data-ghostid-part="manual-entry-divider"]::before');
    expect(css).toContain('[data-ghostid-part="scan-button"]:focus-visible');
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*\[data-ghostid-part="scanner-preview"\]::before[\s\S]*animation: none !important;/u
    );
  });

  it("keeps the verified frame-flattening and reveal-control guards", () => {
    expect(css).toMatch(
      /:is\(\[data-ghostid-screen="verify-seed"\],[\s\S]{0,180}\)\s*> \[data-ghostid-part="screen-header"\]/u
    );
    expect(css).toMatch(
      /\[data-ghostid-part="seed-surface"\]:where\([\s\S]{0,120}\[data-variant="one-at-a-time"\][\s\S]{0,120}\)\[data-revealed="true"\][\s\S]{0,100}> \[data-ghostid-part="reveal-toggle"\]\s*\{\s*display: none;/u
    );
  });

  it("preserves prototype geometry through application-owned route wrappers", () => {
    expect(css).toContain(":has(> [data-ghostid-screen])");
    expect(css).toContain("align-self: safe center");
    expect(css).toContain("inline-size: min(100%, 35rem)");
    expect(css).toContain("--ghostid-border: rgb(18 23 26 / 14%)");
    expect(css).toContain("inline-size: min(100%, 600px)");
    expect(css).toContain("padding: 30px 26px 34px");
    expect(css).toContain("min-block-size: 164px");
    expect(css).toContain("grid-template-columns: 38px minmax(0, 1fr) 18px");
    expect(css).toContain("inline-size: min(100%, 460px)");
  });

  it("keeps Lucide slots canonical while retaining an unstyled-library fallback", () => {
    expect(css).toContain('[data-ghostid-part="action-icon"] svg');
    expect(css).toContain('[data-ghostid-part="notice-icon"] svg');
    expect(css).toContain('[data-ghostid-part="result-symbol"]:has(svg)::before');
    expect(css).toContain('[data-ghostid-part="unlock-icon"] svg');
  });

  it("provides the prototype accents and backwards-compatible aliases", () => {
    for (const accent of ["spruce", "teal", "indigo", "plum", "blue", "violet", "rust"]) {
      expect(css).toContain(`[data-accent="${accent}"]`);
    }
  });

  it("keeps text and action pairs at WCAG AA contrast in every reference palette", () => {
    const base = variablesForSelector("[data-ghostid-theme]");
    const dark = { ...base, ...variablesForSelector('[data-ghostid-theme="dark"]') };
    const palettes = [base, dark];

    for (const accent of ["spruce", "teal", "indigo", "plum", "blue", "violet", "rust"]) {
      palettes.push({
        ...base,
        ...variablesForSelector(`[data-ghostid-theme][data-accent="${accent}"]`)
      });
      palettes.push({
        ...dark,
        ...variablesForSelector(`[data-ghostid-theme="dark"][data-accent="${accent}"]`)
      });
    }

    for (const palette of palettes) {
      const pairs = [
        [required(palette, "ink"), required(palette, "surface")],
        [required(palette, "slate"), required(palette, "surface")],
        [required(palette, "muted"), required(palette, "paper")],
        [required(palette, "on-accent"), required(palette, "spruce")],
        [required(palette, "signal"), required(palette, "signal-bg")]
      ] as const;
      for (const [foreground, background] of pairs) {
        expect(
          contrast(foreground, background),
          `${foreground} on ${background}`
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  function variablesForSelector(selector: string): Record<string, string> {
    const parseableCss = css.replace(/\/\*[\s\S]*?\*\//gu, "");
    const block = [...parseableCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].find((match) =>
      match[1]!
        .split(",")
        .map((candidate) => candidate.trim())
        .includes(selector)
    );
    expect(block, `Expected reference-theme variable block for ${selector}`).toBeDefined();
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
