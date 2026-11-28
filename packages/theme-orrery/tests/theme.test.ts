import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_GHOSTID_COPY, mergeGhostIdContent } from "@ghostdagger/ghostid-ui-contract";
import { orreryTheme } from "../src/index.js";

const css = readFileSync(resolve("dist/theme.css"), "utf8");
describe("Orrery package", () => {
  it("composes its voice and terminology without losing app overrides or dynamic values", () => {
    const content = mergeGhostIdContent([orreryTheme.content]);
    expect(content.copy.strings.welcomeTitle).toBe("Set up your GhostID.");
    expect(content.copy.strings.generateSeedDescription).toContain("{count}");
    expect(content.terminology).toEqual({ identity: "wallet", identities: "wallets" });
    expect(Object.values(content.copy.strings).join(" ")).not.toMatch(
      /seed phrase|mnemonic|exclamation/iu
    );
    const final = mergeGhostIdContent([
      orreryTheme.content,
      {
        values: { count: 24 },
        terminology: { identity: "profile" },
        copy: { strings: { welcomeTitle: "Hello" } }
      }
    ]);
    expect(final.copy.strings.generateSeedDescription).toContain("24 words");
    expect(final.copy.strings.generateSeedDescription).toContain("profile");
    expect(final.copy.strings.welcomeTitle).toBe("Hello");
    expect(final.copy.actions.restore).toBe("Import");
    expect(DEFAULT_GHOSTID_COPY.strings.welcomeTitle).not.toBe("Hello");
  });
  it("ships a complete layered stylesheet and valid local font assets", () => {
    expect(css.startsWith(readFileSync(resolve("../theme-ghost/dist/theme.css"), "utf8"))).toBe(
      true
    );
    expect(css).toContain("ghostid.base");
    expect(css).toContain("ghostid.theme");
    expect(css).toContain('[data-ghostid-theme="orrery"]');
    expect(css).toContain('[data-ghostid-color-scheme="dark"]');
    expect(css).not.toMatch(/https?:\/\/|@import\s/u);
    for (const match of css.matchAll(/url\("([^")]+)"\)/gu)) {
      const font = readFileSync(resolve("dist", match[1]!));
      expect(font.subarray(0, 4).toString()).toBe("wOF2");
    }
    expect(readdirSync("licenses")).toHaveLength(4);
  });
  it("defines every semantic variable provided by Ghost, with no missing foundation defaults", () => {
    const ghost = readFileSync(resolve("../theme-ghost/src/ghost.css"), "utf8");
    const orrery = readFileSync(resolve("src/orrery.css"), "utf8");
    for (const name of new Set([...ghost.matchAll(/(--ghostid-[\w-]+):/gu)].map((m) => m[1]))) {
      expect(orrery, name).toContain(`${name}:`);
    }
  });
});
