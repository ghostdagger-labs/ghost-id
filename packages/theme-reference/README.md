# @ghostid/theme-reference

The optional, prototype-quality reference skin for `@ghostid/vue`. It follows the GhostID design prototype's palette, typography, spacing, controls, identity cards, seed layouts, linking states, and management screens while keeping the Vue package headless.

## Use it

Import the stylesheet explicitly in the application that wants it:

```ts
import "@ghostid/theme-reference/theme.css";
```

Then opt a consumer-owned ancestor into the theme:

```html
<main data-ghostid-theme="light" data-accent="spruce">
  <GhostIdProvider><!-- flow host or screen --></GhostIdProvider>
</main>
```

`data-ghostid-theme` accepts `light` or `dark`. The prototype accents are `spruce`, `teal`, `indigo`, and `plum`. The previous `blue`, `violet`, and `rust` values remain supported; `blue` aliases indigo and `violet` aliases plum.

Nothing in `@ghostid/vue` imports this package. Omitting the CSS and theme attribute leaves the semantic components completely unstyled. The reference rules are scoped below `data-ghostid-theme` and target stable `data-ghostid-part` and `data-ghostid-screen` hooks.

The setup and sign-in screens follow the prototype's per-screen geometry rather than applying one generic card: seed generation is 600 px wide, seed entry is 620 px, backup and password are 540 px, naming and completion are 520 px, and the last-used unlock card is 460 px. Each width is a responsive maximum and collapses safely on small viewports.

Linking uses the prototype's three-tone consequence notice, 168 px QR presentation, centered waiting and transfer stages, brass security-word review card, attached peer-approval details, and terminal-state result treatments. Management uses the 580 px identity summary, compact public-data rows, Lucide-ready action rows, timed seed-reveal surface, and accessible radio-card auto-lock choices. The same components collapse to two-column or single-column layouts at the reference mobile breakpoints.

Prototype icon positions accept real Lucide SVGs through the Vue components' icon slots. The theme normalizes their dimensions, stroke, caps, and joins without importing an icon library. Small text-glyph fallbacks remain for result states when no SVG is supplied and disappear automatically when a slotted SVG is present.

## Customize it

Override tokens after the reference stylesheet or on a more specific theme root:

```css
.my-app[data-ghostid-theme] {
  --ghostid-spruce: #155e75;
  --ghostid-spruce-bg: #e0f2fe;
  --ghostid-font-sans: Inter, system-ui, sans-serif;
  --ghostid-radius: 0.75rem;
}
```

The full color system exposes `--ghostid-shell`, `--ghostid-surface`, `--ghostid-paper`, `--ghostid-field`, `--ghostid-ink`, `--ghostid-slate`, `--ghostid-muted`, `--ghostid-border`, `--ghostid-border-soft`, `--ghostid-spruce`, `--ghostid-spruce-bg`, `--ghostid-brass`, `--ghostid-brass-bg`, `--ghostid-signal`, and `--ghostid-signal-bg`. Geometry, fonts, focus, and shadow tokens use the same `--ghostid-` prefix. Short `--gid-*` aliases are included for parity with the prototype workbench.

The package bundles the prototype's Source Sans 3 variable WOFF2 and IBM Plex Mono 400/500/600 WOFF2 files, registers them with local `@font-face` rules, and includes both SIL Open Font License texts in `licenses/`. It contains no network imports, scripts, images, or other remote assets. The theme also honors `prefers-reduced-motion` and adapts seed, SAS, management, and action layouts for narrow screens.
