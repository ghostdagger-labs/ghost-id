# GhostID themes and content

GhostID keeps the tested stock screen composition, interaction and security behavior in its framework bindings, with identity navigation in the shared core coordinator. Themes change presentation: CSS tokens, visual styling, terminology, template values, and copy. They do not replace the stock flows.

## The three adoption paths

Dev A can use the official package unchanged. Start with the runnable [Vue integration](../packages/vue/README.md#standard-integration), including its real client setup. The presentation imports and placement are:

```ts
import { GhostIdProvider, GhostIdExperience } from "@ghostdagger/ghostid-vue";
import { client } from "./identity";
import { ghostTheme } from "@ghostdagger/ghostid-theme-ghost";
import "@ghostdagger/ghostid-theme-ghost/theme.css";
```

```vue
<GhostIdProvider :client="client" :theme="ghostTheme">
  <GhostIdExperience />
</GhostIdProvider>
```

When a theme is supplied, the provider defaults to the light scheme.

Dev B uses the same preset and stylesheet, then places unlayered application CSS after the import to change semantic tokens. Copy can be changed independently through `content` presets or final `config.copy` overrides.

Dev C publishes another theme package with the same two entry points. The package reuses the stock foundation rather than reimplementing thousands of lines of screen CSS.

## Authoring a theme package

A web theme package exposes exactly a typed root and `./theme.css`:

```json
{
  "name": "@example/theme-midnight-fury",
  "type": "module",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    },
    "./theme.css": "./dist/theme.css"
  },
  "sideEffects": ["**/*.css"],
  "dependencies": {
    "@ghostdagger/ghostid-theme-ghost": "^0.1.0",
    "@ghostdagger/ghostid-ui-contract": "^0.1.0"
  }
}
```

```ts
// src/index.ts
import { defineGhostIdTheme } from "@ghostdagger/ghostid-ui-contract";

export const midnightFuryTheme = defineGhostIdTheme({
  id: "midnight-fury",
  content: {
    copy: {
      strings: { welcomeTitle: "Your keys. Your identity." },
      actions: { continue: "Enter" }
    }
  }
});
```

```css
/* src/theme.css */
@import "@ghostdagger/ghostid-theme-ghost/theme.css";

@layer ghostid.theme {
  [data-ghostid-theme="midnight-fury"] {
    color-scheme: light;
    /* Define the complete semantic token set; excerpted here. */
    --ghostid-color-surface: #f7f7fb;
    --ghostid-color-text: #15121c;
    --ghostid-color-accent: #5b21b6;
    --ghostid-color-accent-subtle: #ede9fe;
  }

  [data-ghostid-theme="midnight-fury"][data-ghostid-color-scheme="dark"] {
    color-scheme: dark;
    --ghostid-color-surface: #100d17;
    --ghostid-color-text: #f7f3ff;
    --ghostid-color-accent: #c4b5fd;
    --ghostid-color-accent-subtle: #2e2150;
  }
}
```

Bundle the imports so the published `theme.css` is complete. Both explicit light and dark variants are part of the web-theme expectation. GhostID documents accessible contrast, focus, and clear security copy as strong guidance, but the shared contract deliberately performs no semantic validation or conformance enforcement.

## Content composition and precedence

Copy has two partial override groups: `copy.strings` and `copy.actions`. Terminology and global template values are separate, so one preset can change `{identity}` to “wallet” while another supplies `{chainName}` and `{addressLabel}`. Unknown placeholders remain intact for a component to fill later.

The deterministic order is:

1. framework defaults;
2. the selected theme's content;
3. `content` presets in array order;
4. application `config.terminology`, `config.copyValues`, and `config.copy`.

Each group merges per key, so a later action override does not erase strings or terminology. A broad `create`, `restore`, `link`, or `continue` action also supplies its matching entry-screen label unless that same layer provides the specific string.

```ts
import { kaspaContent } from "@ghostdagger/ghostid-kaspa/presentation";

const brandContent = defineGhostIdContent({
  id: "brand",
  content: {
    terminology: { identity: "wallet", identities: "wallets" },
    copy: { actions: { continue: "Let's go" } }
  }
});
```

```vue
<GhostIdProvider
  :client="client"
  :theme="selectedTheme"
  :content="[kaspaContent, brandContent]"
  :color-scheme="selectedScheme"
  :config="{ copy: { strings: { welcomeTitle: campaignHeadline } } }"
/>
```

Theme, content, application copy, and color-scheme prop replacements update live without disposing the GhostID client or current flow. Behavioral configuration such as seed reveal, verification, unlock, adapters, and auto-lock options is fixed for the provider lifetime; remount to change behavior safely.

`@ghostdagger/ghostid-ui-contract` is canonical. `@ghostdagger/ghostid-vue` re-exports the same helpers and types for application convenience. Future React and Solid bindings must preserve the same web parts and states so web themes remain portable. Blockchain packages may expose framework-free presentation presets such as `@ghostdagger/ghostid-kaspa/presentation`. Native Swift implementations will mirror the documented contract in their ecosystem rather than consume npm CSS.

## Orrery brand theme

`@ghostdagger/ghostid-theme-orrery` implements the supplied Orrery Style Guide v1 using this contract.
Import `orreryTheme` and `@ghostdagger/ghostid-theme-orrery/theme.css`, then bind the provider's
`color-scheme` to the host application's resolved light/dark state. Its single violet accent,
local Geist fonts, and calm wallet/recovery-phrase copy are isolated from the Ghost preset.
See the [Orrery package guide](../packages/theme-orrery/README.md) for icon slots, token mapping,
font provenance, exact-palette contrast measurements, and workbench preview instructions.

The standard experience forwards existing screen/icon slots and adds capability-aware linking entry points. Its `experience` root exposes `data-state`; initialization failures use `experience-error` with retry/cancel actions. Themes style these surfaces without owning routing, controller lifetimes, or dialog focus. Unmounting an experience leaves its provider/client available.
