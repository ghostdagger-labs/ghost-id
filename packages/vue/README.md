# @ghostid/vue

Headless Vue 3 bindings for GhostID. The package owns provider-scoped flow subscriptions, semantic structure, accessibility wiring, security gates, and stable `data-ghostid-part` / state attributes. It ships no CSS.

Pass a `GhostIdClient` to `GhostIdProvider`. Developer behavior choices (`seedReveal`, `verification`, `unlock`, copy/terminology, auto-lock choices, QR, and scanner adapters) resolve once per provider. Remounting the provider applies a new configuration and tears down its client, subscriptions, flow controllers, camera work, timers, and transient values.

Use the seven composables for custom markup or the exported flow hosts and individual screen components. Import `@ghostid/theme-reference/theme.css` separately only if the illustrative theme is desired.

Every stock UI string is typed and provider-scoped. Override action labels with
`config.copy.actions` and screen, seed, accessibility, status, and management text with
`config.copy.strings`. Templates support `{identity}`, `{identities}`, `{Identity}`,
`{Identities}`, `{anIdentity}`, and `{AnIdentity}` plus value placeholders used by the default
(for example `{label}`, `{count}`, `{position}`, `{step}`, and `{total}`).
`config.terminology` supplies the domain-term forms consistently without module-global state.
