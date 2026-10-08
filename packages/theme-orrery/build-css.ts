import { readFileSync, writeFileSync } from "node:fs";

// Ghost's public CSS is already bundled. Reprocessing it can change selector
// normalization and browser behavior; preserve that foundation byte-for-byte.
const entry = readFileSync(new URL("./src/theme.css", import.meta.url), "utf8");
const css = entry.replace(
  /^@import "([^"]+)"(?: layer\(([\w.]+)\))?;/gm,
  (_statement, path: string, layer: string | undefined) => {
    const url = path.startsWith("@")
      ? new URL(import.meta.resolve(path))
      : new URL(`./src/${path}`, import.meta.url);
    const content = readFileSync(url, "utf8");
    return layer ? `@layer ${layer} {\n${content}\n}` : content;
  }
);
writeFileSync(new URL("./dist/theme.css", import.meta.url), css);
