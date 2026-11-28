# `@ghostdagger/ghostid-theme-orrery`

Orrery Style Guide v1 for GhostID’s stock web screens: exact light/dark palettes, violet actions, local Geist typography, and calm recovery-phrase copy. Layouts, verification, navigation, and security gates stay owned by the framework binding.

## Installation and appearance

```sh
bun add @ghostdagger/ghostid-theme-orrery @ghostdagger/ghostid-vue
```

Create `identity.ts` using the [core setup](../core/README.md).

```vue
<script setup lang="ts">
import { ref } from "vue";
import { client } from "./identity";
import { GhostIdProvider, GhostIdExperience } from "@ghostdagger/ghostid-vue";
import { orreryTheme } from "@ghostdagger/ghostid-theme-orrery";
import "@ghostdagger/ghostid-theme-orrery/theme.css";

const open = ref(true);
defineProps<{ appScheme: "light" | "dark" }>();
</script>

<template>
  <GhostIdProvider :client="client" :theme="orreryTheme" :color-scheme="appScheme">
    <GhostIdExperience v-if="open" @complete="open = false" @cancel="open = false" />
  </GhostIdProvider>
</template>
```

Bind `color-scheme` to the host application’s resolved light/dark choice, including its system preference resolution if applicable. The theme does not read local storage or choose a system preference itself. The provider defaults to light when no scheme is supplied. Changing `theme`, `color-scheme`, and content does not replace the client or restart a flow.

The two public entries are the typed root (`orreryTheme`) and `./theme.css`. Importing the JavaScript preset alone does not load styles. CSS includes the stock Ghost foundation and its font assets, plus the Orrery layer and Geist fonts; consumers need only the one CSS import. The package is framework-neutral, with no Vue or icon runtime dependency. All font URLs are local.

## Tokens and voice

Orrery supplies the complete `--ghostid-*` semantic token set, scoped to `[data-ghostid-theme="orrery"]`. It has a single violet accent. Ghost’s `data-ghostid-accent` options do not affect Orrery. Application CSS outside a cascade layer can override the theme:

```css
[data-ghostid-theme="orrery"] {
  --ghostid-screen-width: 36rem;
}
```

The guide’s `bg/card/card2/fg/fg2/fg3` map to shell/surface/paper/text/text-secondary/text-muted. Inputs use `bg`; titlebar uses `bg2`; violet is accent/focus; warn and neg supply consequence/danger; the theme’s scoped `--orrery-positive` and `--orrery-positive-soft` supply success treatments. Exact OKLCH and alpha values are retained. Screen composition and widths follow the shared foundation.

The screen ground uses `bg`, with `card` surfaces and 1px `line` borders for wallet cards. Choice rows use 12px corners, 14px padding, 34px icon tiles, and the guide’s 1.5px `line2` border (rounded to device pixels by the browser). Selected choices use `card2` with a violet border; last-used metadata does not imply selection. Fields have a violet border and a single 3px soft ring on both pointer and keyboard focus, including compound recovery-word fields. A narrowly scoped rule in `ghostid.base` overrides the foundation’s important recovery-entry font size; all other component styling stays in `ghostid.theme`.

Content uses wallet/wallets and “recovery phrase,” with GhostID retained as the product name. Defaults merge first, followed by theme content, application content presets in array order, and final application copy/terminology overrides. Chain presets such as `kaspaContent` can be composed independently.

The guide’s example of confirming three words is adapted to GhostID’s actual full-phrase verification. Hidden recovery words are not placed in the DOM or merely blurred. The theme does not change the stock address formatter; applications may display 6+4 abbreviations in their own markup while retaining the full canonical value for copying and accessible labels.

## Application-owned icons

For the guide’s complete icon treatment, supply the existing component/flow-host slots using `lucide-vue-next@0.460.0`. Decorative icons use `aria-hidden="true"`, `focusable="false"`, stroke 1.75, and normally 15–17px sizing. The solid hero ghost tile uses a 30px ghost at stroke 2. Keep action labels in the stock controls.

```vue
<script setup lang="ts">
import { Welcome, ChooseAction, CreateIdentityFlowHost } from "@ghostdagger/ghostid-vue";
import { Ghost, KeyRound, Download, Smartphone, Eye, EyeOff, CircleCheck } from "lucide-vue-next";
</script>

<template>
  <!-- Render the appropriate screen/host for your application's current route. -->
  <Welcome>
    <template #mark
      ><Ghost :size="30" :stroke-width="2" aria-hidden="true" focusable="false"
    /></template>
  </Welcome>
  <ChooseAction>
    <template #createIcon
      ><KeyRound :size="17" :stroke-width="1.75" aria-hidden="true" focusable="false"
    /></template>
    <template #restoreIcon
      ><Download :size="17" :stroke-width="1.75" aria-hidden="true" focusable="false"
    /></template>
    <template #linkIcon
      ><Smartphone :size="17" :stroke-width="1.75" aria-hidden="true" focusable="false"
    /></template>
  </ChooseAction>
  <CreateIdentityFlowHost>
    <template #revealIcon="{ revealed }">
      <component
        :is="revealed ? EyeOff : Eye"
        :size="17"
        :stroke-width="1.75"
        aria-hidden="true"
        focusable="false"
      />
    </template>
    <template #resultIcon
      ><CircleCheck :size="23" :stroke-width="1.75" aria-hidden="true" focusable="false"
    /></template>
  </CreateIdentityFlowHost>
</template>
```

The workbench’s `orrery-icons.ts`, `prototype-icons.ts`, and `LivePanel.vue` demonstrate the remaining reveal, warning, management, and linking slots. Apps own modal/scrim styling too: 18px panel corners, the theme surface shadow, `rgba(5,5,8,.55)` scrim with 5px blur, and 200ms opacity transitions without scale. The workbench demonstrates these styles.

The workbench choice-icon adapter also supplies a decorative trailing Lucide chevron through the existing icon slot. Its application CSS reserves 41px at the row end and positions the 15px chevron 14px from that edge. This keeps icons application-owned without adding a shared screen API.

## Preview and verification

Choose **Orrery** and **Light** or **Dark** in the workbench configuration, then open the gallery or a live/pairing window. Press **Alt+T** inside a preview to switch appearance without restarting the flow. `themeName=orrery` and the existing `theme=light|dark` parameters travel with detached-window URLs. Terminology defaults to the theme; an explicit application override still wins.

Chromium visual baselines cover every gallery screen in both schemes on desktop and mobile, plus error, busy, success, focus, verification, seed, and unlock variants. Package tests check content composition, complete semantic tokens, and local font references. Browser checks measure the palette, keyboard focus, reduced motion, recovery concealment, and preservation of edited form values.

### Exact-palette contrast limitations

The supplied colors are intentionally unchanged. These representative ratios were measured in Chromium’s sRGB canvas, compositing alpha fills over `surface`. Values are rounded to two decimals; 4.5:1 is the normal-text target. This is not a claim that every screen meets WCAG AA.

| Pair                     |    Light |     Dark |
| ------------------------ | -------: | -------: |
| Primary text / surface   |    18.16 |    15.56 |
| Secondary text / surface |     7.00 |     7.37 |
| Muted text / ground      | **3.84** | **4.49** |
| Muted text / surface     | **4.34** | **4.17** |
| Muted text / paper       | **4.02** | **3.89** |
| On-accent / violet       |     5.32 |     8.15 |
| Danger / danger subtle   |     4.57 |     5.49 |
| Warning / warning subtle | **4.35** |     8.75 |

Bold values are below 4.5:1. Muted labels, hints, and waiting text inherit this limitation; light warning text on its soft fill also falls short. The browser test attaches measured ratios and reported contrast nodes separately from other accessibility failures. Applications needing stronger contrast can override these tokens explicitly.

## Font provenance

Bundled Latin variable WOFF2 assets were retrieved from Google Fonts on 2026-10-08:

- Geist 300–700: `https://fonts.gstatic.com/s/geist/v5/gyByhwUxId8gMEwcGFU.woff2`.
- Geist Mono 400–500: `https://fonts.gstatic.com/s/geistmono/v6/or3nQ6H-1_WfwkMZI_qYFrcdmg.woff2`.

Their SIL Open Font License texts come from `google/fonts`, `ofl/geist/OFL.txt` and `ofl/geistmono/OFL.txt`. The inherited Ghost font licenses are included as well. These provenance URLs are documentation only; shipped CSS makes no network requests. Other scripts use the declared system fallbacks.
