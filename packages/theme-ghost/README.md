# `@ghostdagger/ghostid-theme-ghost`

The official batteries-included web theme and voice for GhostID's stock UI. The package has two public entry points:

- `@ghostdagger/ghostid-theme-ghost` exports the typed `ghostTheme` preset.
- `@ghostdagger/ghostid-theme-ghost/theme.css` exports the complete stylesheet.

## Use it

Create `identity.ts` using the [core setup](../core/README.md), then:

```vue
<script setup lang="ts">
import { ref } from "vue";
import { GhostIdProvider, GhostIdExperience } from "@ghostdagger/ghostid-vue";
import { ghostTheme } from "@ghostdagger/ghostid-theme-ghost";
import { kaspaContent } from "@ghostdagger/ghostid-kaspa/presentation";
import "@ghostdagger/ghostid-theme-ghost/theme.css";
import { client } from "./identity";
const open = ref(true);
</script>

<template>
  <GhostIdProvider
    :client="client"
    :theme="ghostTheme"
    :content="kaspaContent"
    color-scheme="light"
    data-ghostid-accent="ocean"
  >
    <GhostIdExperience v-if="open" @complete="open = false" @cancel="open = false" />
  </GhostIdProvider>
</template>
```

The provider emits `data-ghostid-theme="ghost"` and
`data-ghostid-color-scheme="light|dark"`. The optional
`data-ghostid-accent` values are `ocean` (the default), `kaspa`, `emerald`, and `aqua`.
Ocean follows the Prototype v2 palette: `#1F5FBF` in light mode and `#7FB0FF` in dark mode.
The other accents use the supplied v2 design palette. Unrecognized accent values fall back to Ocean.

| Accent  | Light     | Dark      |
| ------- | --------- | --------- |
| Ocean   | `#1F5FBF` | `#7FB0FF` |
| Kaspa   | `#13796D` | `#70C7BA` |
| Emerald | `#157A47` | `#5BD08F` |
| Aqua    | `#0B6E80` | `#5FD3E6` |

The stylesheet contains a framework-neutral `ghostid.base` cascade layer for stock GhostID
geometry, responsive behavior, and component states, followed by a `ghostid.theme` layer for
Ghost fonts, tokens, and Ghost-scoped v2 presentation. Unlayered application CSS therefore overrides both layers normally.

Scope application font resets outside `[data-ghostid-theme]` unless you intend to replace the theme's typography. An unlayered `button { font: inherit }` overrides the monospace seed words and the sizes and weights of themed controls.

## Customize it

Brand-level changes can override semantic tokens without copying the stock screen CSS:

```css
[data-ghostid-theme="ghost"] {
  --ghostid-color-accent: #155e75;
  --ghostid-color-accent-subtle: #e0f2fe;
  --ghostid-font-interface: Inter, system-ui, sans-serif;
  --ghostid-radius-md: 0.75rem;
}

[data-ghostid-theme="ghost"][data-ghostid-color-scheme="dark"] {
  --ghostid-color-accent: #67e8f9;
  --ghostid-color-accent-subtle: #164e63;
}
```

The semantic token families cover shell/surface/paper/field; text and borders; accent,
consequence, danger, subtle and on-color variants; focus; interface/data fonts; radii; shadows;
control sizing; screen widths; spacing; and motion. Palette-named public variables and
`--gid-*` aliases are intentionally not shipped.

The package bundles Source Sans 3 and IBM Plex Mono WOFF2 files and their SIL Open Font License
texts. It contains no network imports or remote assets. The official theme is tested for contrast,
focus visibility, reduced motion, responsive behavior, local assets, and stock screen coverage.
Those checks describe GhostID's own quality bar; the runtime contract does not validate or restrict
community theme colors or copy.

See [theme authoring](../../docs/theme-authoring.md) for Dev A/B/C recipes, copy precedence,
runtime switching, and a composable third-party theme package.
