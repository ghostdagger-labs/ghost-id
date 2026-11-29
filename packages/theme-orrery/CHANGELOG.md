# @ghostdagger/ghostid-theme-orrery

## 0.1.0-beta.3

### Patch Changes

- 2b966ce: Refresh the shared UI copy and official Ghost theme to match Prototype v2, with Ocean as the default accent and Kaspa, Emerald, and Aqua as the other accent choices. Replace the previous accent palette; unrecognized values use Ocean. Keep content overrides, component APIs, and identity flow behavior compatible. Orrery retains its visual styling and explicit copy overrides.

  Match v2 typography, field metrics, seed-placement details, and disabled controls. Keep seed position numbers and words independently styleable without changing custom slots or verification behavior.

- Updated dependencies [2b966ce]
  - @ghostdagger/ghostid-ui-contract@0.1.0-beta.3
  - @ghostdagger/ghostid-theme-ghost@0.1.0-beta.3

## 0.1.0-beta.2

### Patch Changes

- Release all seven packages through GitHub Actions trusted publishing with npm provenance. This release validates the configured OIDC publishers; public APIs and runtime behavior are unchanged from beta.1.
- Updated dependencies
  - @ghostdagger/ghostid-ui-contract@0.1.0-beta.2
  - @ghostdagger/ghostid-theme-ghost@0.1.0-beta.2

## 0.1.0-beta.1

Initial public beta under the MIT license.

- Orrery light/dark theme, content, complete stylesheet, and locally bundled fonts. Existing exact-palette contrast limitations are documented in the README.
- Pin patched dependencies and include package metadata, licenses, and asset provenance.
