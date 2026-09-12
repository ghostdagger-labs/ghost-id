# @ghostid/vue

Headless Vue 3 bindings for GhostID. The package owns provider-scoped flow subscriptions, semantic structure, accessibility wiring, security gates, and stable `data-ghostid-part` / state attributes. It ships no CSS.

Pass a `GhostIdClient` to `GhostIdProvider`. Developer behavior choices (`seedReveal`, `verification`, `unlock`, copy/terminology, auto-lock choices, QR, and scanner adapters) resolve once per provider. Remounting the provider applies a new configuration and tears down its client, subscriptions, flow controllers, camera work, timers, and transient values.

Use the seven composables for custom markup or the exported flow hosts and individual screen components. Import `@ghostid/theme-reference/theme.css` separately only if the illustrative theme is desired.

## Styling contract

`@ghostid/vue` deliberately has no visual defaults. Consumers can build a skin against the semantic anatomy without relying on component implementation details:

- Every `ScreenFrame` root has both `data-ghostid-screen="<screen>"` and its existing `data-ghostid-part`, plus `data-state`.
- Behavior-dependent screens expose `data-variant`; seed and SAS collections expose `data-word-count` where the count is known.
- `GhostIdButton` accepts an `intent` of `primary`, `secondary`, `danger`, or `quiet` and renders it as `data-intent`. Stock screens assign intents to their actions.
- Progress uses `step-indicator`, `step-track`, and one `step-segment` per step. Segments expose `data-index` and a `data-state` of `complete`, `active`, or `upcoming`. `ScreenFrame.stepLabel` can replace the visible progress copy; stock flow hosts provide route-aware labels and step counts when snapshots omit presentation metadata, while explicit `screenProps` still win.
- Linking always provides a `qr-container` around either the configured QR renderer or the text fallback. Waiting and terminal views expose `waiting-indicator` / `waiting-pulse` and `result-indicator` / `result-symbol` anatomy.
- `Welcome` exposes `welcome-mark` and a semantic `welcome-warning`; its `mark`, `warning`, `warningTitle`, `warningDescription`, and `continue` slots replace stock content without removing the surrounding accessibility structure.
- `ChooseAction` renders three equal-intent action cards with `action-icon`, `action-copy`, `action-title`, and `action-description` parts. Use the `createIcon`, `restoreIcon`, and `linkIcon` slots (and their matching `Title` / `Description` slots) to supply an icon system such as Lucide without coupling this package to it.
- Setup screens expose skinning groups without changing security behavior: `seed-surface` / `seed-cover`, `backup-notices` / `backup-notice`, `seed-input-control` / `seed-word-validity`, `restore-toolbar`, `name-suggestions`, `strength-summary`, `password-warning`, `identity-avatar` / `identity-copy` / `identity-chevron`, `unlock-identity` / `unlock-controls` / `unlock-secondary-actions`, and `setup-summary`. Generated seed words still do not enter the DOM until the user deliberately reveals them.
- Prototype-style icons remain app-owned. Relevant named slots include `revealIcon`; `lossIcon`, `exposureIcon`, and `passwordIcon`; `identityAvatar` and `identityChevron`; unlock `localIcon` and `unlockIcon`; completion/result `resultIcon`; scanner `scanIcon`; management action icon slots plus `actionChevron`; and reveal-seed `revealIcon` / `hideIcon`. Empty semantic icon containers remain available when a slot is omitted.
- Linking presentation can be populated without global state: `ShareStart.identityLabel`, `ReviewDevice.receives`, waiting-screen `status` / `progress` / `remainingSeconds` / `expiresAt`, and `ShareCode.remainingSeconds` / `expiresAt` are optional. `JoinCompareWords.awaitingApproval` represents the post-confirmation wait for the administrator. The stock share host derives its identity label and full-copy review value from the provider client snapshot.
- Management screens expose prototype-ready, style-free groups for the identity heading/status, public addresses and metadata, descriptive action rows, current/new password sections, the reveal warning and time-limited revealed surface, and auto-lock card radios. Identity home provides a working `lock-button` / `lockIcon` header action (`showLock` can disable it); the destructive row is omitted by default and can be enabled per screen with `showDelete` or provider-wide with `GhostIdUiConfig.showDelete`. Apps may provide `IdentityHome.status` / `autoLockLabel` / `effectivePolicy`, `AutoLockSettings.effectivePolicy`, `RevealSeed.identityLabel` / `remainingSeconds` / `revealDurationSeconds`, and optional `AutoLockOption.description` values. The effective policy selects an inherited timeout without turning it into a per-identity override. Named slots cover identity/overview/action icons, independent password toggles, reveal warnings, and reveal/hide icons.
- Flow-host `screenProps` are final presentation overrides. The join host safely seeds its editable `modelValue` from a supplied public device link without reapplying it over user edits, and the share host projects the validated `appContext` into `ReviewDevice` rather than reading app-global state.

All hooks are attributes only: they add no inline styles, classes, remote assets, or global state. The optional `@ghostid/theme-reference` package uses the same public contract and can be imported as a one-line starting point, then overridden or replaced by an application theme.

Every stock UI string is typed and provider-scoped. Override action labels with
`config.copy.actions` and screen, seed, accessibility, status, and management text with
`config.copy.strings`. Templates support `{identity}`, `{identities}`, `{Identity}`,
`{Identities}`, `{anIdentity}`, and `{AnIdentity}` plus value placeholders used by the default
(for example `{label}`, `{count}`, `{position}`, `{step}`, and `{total}`).
`config.terminology` supplies the domain-term forms consistently without module-global state.
