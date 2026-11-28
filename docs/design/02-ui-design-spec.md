# GhostID — UI Design Specification (Headless)

> Integration ownership: the framework-neutral core experience coordinator owns standard identity navigation and prerequisite flows; Vue renders it through `GhostIdExperience` / `useGhostIdExperience`. Applications own route/dialog placement and handle typed outcomes. Existing individual flows/screens remain supported. Requests are fixed per instance; one active experience leases a client. Success screens await acknowledgement, explicit targets remain fixed, and closing a surface leaves the client alive. See [the ownership decision](../adr/0004-identity-experience-ownership.md). The design-prototype HTML remains a visual reference.

_Document 2 of 3. Audience: a designer or AI agent building GhostID's user interface. GhostID ships as a **headless UI package** — an npm/bun library a developer installs, configures, and styles to match their brand. This document defines the **behavior, flows, states, accessibility, and security display rules** the package must provide, and the **theming contract** through which a consumer brands it. It specifies component contracts and state machines, not a fixed visual skin. Cryptographic and protocol details live in Document 3. RFC 2119 keywords apply._

_Terminology: the canonical domain term is **identity**. Consumer apps MAY surface it under any word (a reference mockup labels it "wallet"); all user-facing copy is overridable (§8)._

---

## 1. What this package is

GhostID's UI is **headless**, in the spirit of Reka UI / Radix: the package owns interaction logic, state, accessibility, and structure; the consuming application owns all visual styling. This is a hard architectural requirement — GhostID is distributed as a library that many apps brand differently.

- **Framework-agnostic core.** All logic — flow state machines, validation, crypto, protocol, identity management — lives in a plain-TypeScript core with no framework dependency.
- **Vue bindings first.** The initial UI binding is **Vue** (composables + headless components), which MAY be built on **Reka UI** primitives (dialog, popover, focus management) to inherit correct, accessible behavior. React and other bindings come later on the same core.
- **Division of responsibility:**

| The package provides                        | The consuming app provides                             |
| ------------------------------------------- | ------------------------------------------------------ |
| Flow logic and state machines (§5)          | All visual styling (colors, type, spacing, motion)     |
| Validation, guardrails, security gates (§4) | Layout placement within their app                      |
| Accessibility (roles, focus, keyboard, SR)  | Brand voice adjustments to copy (defaults overridable) |
| Sensible default microcopy (§8)             | Theme via the contract in §3                           |
| Official composable Ghost theme and voice   | Configuration (Document 3)                             |

A consumer MUST be able to fully restyle every element without forking the package, and MUST NOT touch logic to change appearance.

## 2. The UX quality bar (non-negotiable)

Creating, verifying, exchanging, importing, and managing seed-phrase identities is unfamiliar and intimidating to most users. The package's job is to make these operations **intuitive and genuinely pleasant** — the interaction design is where GhostID earns trust. Delivered through defaults a consumer can restyle but shouldn't have to re-engineer.

- **Seed entry is forgiving and guided.** `RestoreSeed` and `VerifySeed` MUST offer per-word BIP-39 validation with inline autocomplete, detect and distribute a **pasted full phrase**, tolerate whitespace/case, and support 12- and 24-word phrases. Invalid words flag per-word, not as a wall of error.
- **The seed reveal is calm and deliberate.** Viewing a seed (at creation, or later via the password-gated reveal) is hidden by default with a clear, non-alarming explanation and an easy-to-transcribe numbered grid.
- **Verification is confidence-building, not a gotcha.** Reconstruction is place/type with autocomplete, immediate positive feedback, forgiving retry.
- **Switching and choosing identities is effortless.** The selector reads at a glance — name first, status second — and returning users land on the identity they used last, one action from entering.
- **Progress is always legible; waiting states reassure; nothing dead-ends.** Multi-step flows show step/total; each wait explains what's happening and offers a way out; every error and empty state gives a next action.

The official Ghost theme demonstrates this bar so consumers receive the intended polish by default.

## 3. Theming contract (how consumers style it)

Every component is unstyled (or minimally reset) and exposes a stable styling surface. Consumers style GhostID exclusively through this contract.

- **Named parts** via `data-ghostid-part="…"` — e.g. `identity-card`, `identity-name`, `identity-status`, `last-used-badge`, `seed-word`, `reveal-toggle`, `sas-word`, `approve-button`, `step-indicator`, `password-input`, `strength-meter`, `auto-lock-select`. Documented and versioned.
- **State via data-attributes** — `data-state="idle|active|success|error"`, `data-invalid`, `data-revealed`, `data-match="true|false|unknown"`, `data-last-used`, `data-locked`, `data-step="n"`.
- **CSS custom properties** — semantic `--ghostid-*` hooks for color roles, type, geometry, spacing, and motion.
- **Slots / render props** — every component accepts slots to override rendered content (labels, icons, the QR renderer, word chips) while keeping behavior and a11y wiring.
- **Headless composables** — `useIdentities`, `useCreateIdentity`, `useRestoreIdentity`, `useUnlock`, `useShareIdentity`, `useJoinIdentity`, and `useIdentity` (view/rename/change-password/reveal-seed/auto-lock) return state + actions for fully bespoke markup against the same logic and guarantees.

The package MUST NOT ship hard-coded brand colors, fonts, or opinionated spacing in components.

### 3.1 Behavioral configuration

Behavioral alternatives shown in the prototype are supported developer configuration, not competing skins. `GhostIdUiConfig` is scoped to a `GhostIdProvider`, is immutable for that provider lifetime, and accepts per-component overrides with precedence `component prop > provider config > package default`.

- `seedReveal`: `grid | sheet | one-at-a-time`
- `verification`: `type | place`
- `unlock`: `card | split | focus`
- auto-lock option descriptors and optional QR renderer/scanner adapters

Behavioral configuration is immutable for the provider lifetime. Presentation configuration (`theme`, `content`, `colorScheme`, terminology, template values, and copy) is reactive and MUST NOT dispose the client or current flow when it changes. Appearance, accent, fonts, spacing, motion, and preview frame are CSS concerns and MUST NOT enter `GhostIdUiConfig`. Multiple differently configured providers may coexist without module-global state.

### 3.2 Composable web themes

`@ghostdagger/ghostid-theme-ghost` ships the official `ghostTheme` preset at its root and a complete `./theme.css`. The stylesheet separates framework-neutral stock geometry/state rules in `ghostid.base` from Ghost tokens in `ghostid.theme`. Themes identify themselves through `data-ghostid-theme`; light and dark use the explicit `data-ghostid-color-scheme`. Web themes SHOULD provide both schemes. Future Vue, React, and Solid bindings MUST preserve the same stock parts and states so themes remain portable.

Community themes MAY import and bundle the Ghost stylesheet to reuse its foundation, then define a new theme ID and semantic tokens in `ghostid.theme`. Application CSS outside a cascade layer remains able to override a theme. Colors and copy are permissive: accessibility and copy guidance is advice, not a contract-level validator or certification mechanism. The official Ghost theme is nevertheless tested for contrast, focus, reduced motion, local assets, responsiveness, and stock-screen coverage.

Theme and blockchain presentation packages depend on the framework-neutral `@ghostdagger/ghostid-ui-contract`. Content merges in this order: defaults, theme content, content presets in array order, then application config. Terminology, template values, `copy.strings`, and `copy.actions` merge independently by key. See `docs/theme-authoring.md`.

## 4. Global security-critical display rules

Headless behavioral guarantees the package MUST enforce regardless of styling.

- **R1 — Seed exposure is deliberate.** The seed on `GenerateSeed`, the inputs on `RestoreSeed`, and any reveal on `RevealSeed` MUST be hidden behind an explicit reveal, MUST warn that anyone seeing it controls the identity, and MUST clear from view and flow-owned memory on leaving the overall create/restore/reveal flow by any path. A create-flow controller may retain the secret across its reveal and verification screens but MUST render it only where required. Never logged, sent to analytics, default-autofilled, or placed in persistent framework state.
- **R2 — The SAS comparison is a stop-and-verify gate.** Both the sharing review step and the joiner compare step MUST show the matching **words** prominently and require explicit "These match" confirmation before proceeding; MUST NOT auto-advance; Approve stays disabled until affirmed.
- **R3 — Approval shows what is being approved.** The sharing review step MUST display the joining device's name, app, and context alongside the SAS words.
- **R4 — Password never transmits.** It is masked by default and may display only after an explicit local reveal action; it is never included in a network payload, including linking transfer.
- **R5 — Transient secrets cleared on every exit.** Seed, password inputs, and pairing state cleared on success, cancel, back, error, teardown. No screen inherits another flow's leftover secret or prompt.
- **R6 — Distinct, honest errors.** Distinguish structurally malformed keystore, missing chain adapter, and derivation failure. An AES-GCM authentication failure MUST use generic wrong-password-or-damaged-file copy because those causes are not cryptographically distinguishable.
- **R7 — Revealing the seed is always freshly password-gated.** `RevealSeed` MUST require a fresh password entry **even when the identity is already unlocked**, and applies all R1 rules to the displayed phrase. Renaming and viewing non-sensitive info (name, address) MUST NOT require unlocking — those read from the cleartext record (§5.5).

## 5. Screens / components and state machines

Entry points and management, cleanly separated. No PIN step exists (the SAS is the authenticator).

**Setup & login**
`Welcome` · `ChooseAction` (Create / Restore / Link) · `GenerateSeed` · `BackupPrompt` · `VerifySeed` · `RestoreSeed` · `NameIdentity` · `CreatePassword` · `SelectIdentity` · `EnterPassword` · `SetupComplete`

**Device linking — sharing device:** `ShareStart` · `ShareCode` · `AwaitingDevice` · `ReviewDevice` · `Transferring` · `ShareResult`
**Device linking — joining device:** `JoinEnterKey` · `JoinConnecting` · `JoinCompareWords` · `JoinReceiving` · `JoinUnlock` · `JoinResult`

**Identity management** (from the app, once an identity is selected): `IdentityHome` (overview + actions) · `RenameIdentity` · `ChangePassword` · `RevealSeed` · `AutoLockSettings`

### 5.1 Boot & login (multiple identities)

Returning users land on the **last-used** identity, ready to unlock, with one step to the full list. This matches the reference mockups.

```mermaid
stateDiagram-v2
  [*] --> Boot
  Boot --> Welcome: zero identities
  Boot --> EnterPassword: last-used identity (default when >=1)
  Boot --> SelectIdentity: no last-used recorded

  Welcome --> ChooseAction
  ChooseAction --> GenerateSeed: Create new
  ChooseAction --> RestoreSeed: Restore from seed
  ChooseAction --> JoinEnterKey: Link a device

  GenerateSeed --> BackupPrompt: reveal + acknowledge
  BackupPrompt --> VerifySeed
  VerifySeed --> NameIdentity: exact match
  VerifySeed --> VerifySeed: mismatch (guided retry)
  RestoreSeed --> NameIdentity: valid mnemonic
  RestoreSeed --> RestoreSeed: invalid (per-word feedback)
  NameIdentity --> CreatePassword
  CreatePassword --> Persisting: policy met + confirmed
  Persisting --> SetupComplete: saved + unlocked
  SetupComplete --> Root

  SelectIdentity --> EnterPassword: pick identity
  SelectIdentity --> GenerateSeed: Create new
  SelectIdentity --> RestoreSeed: Restore
  SelectIdentity --> JoinEnterKey: Link a device
  EnterPassword --> Root: unlock success
  EnterPassword --> EnterPassword: distinct failure
  EnterPassword --> SelectIdentity: All identities
  EnterPassword --> RestoreSeed: Forgot password
  Root --> [*]
```

- **`Boot` MUST await identity resolution** before showing `EnterPassword` (no unawaited switch racing password entry).
- **Last-used** is the identity with the most recent access; when none is recorded, show the list.

### 5.2 Device linking — sharing device

```mermaid
stateDiagram-v2
  [*] --> ShareStart
  ShareStart --> ShareCode: begin sharing
  ShareCode --> AwaitingDevice
  AwaitingDevice --> ReviewDevice: joiner connected (name, app, SAS words)
  ReviewDevice --> Transferring: words-match affirmed + Approve
  ReviewDevice --> ShareResult: Deny
  ReviewDevice --> AwaitingDevice: joiner cancelled
  Transferring --> ShareResult: complete or error
  ShareResult --> [*]
```

### 5.3 Device linking — joining device

```mermaid
stateDiagram-v2
  [*] --> JoinEnterKey
  JoinEnterKey --> JoinConnecting: valid key scanned/pasted
  JoinEnterKey --> JoinEnterKey: invalid key (inline error)
  JoinConnecting --> JoinCompareWords: peer connected + admin key verified
  JoinConnecting --> JoinResult: connection/verify failure
  JoinCompareWords --> JoinReceiving: words-match affirmed + admin approved
  JoinCompareWords --> JoinResult: denied
  JoinReceiving --> JoinUnlock: identity imported
  JoinReceiving --> JoinResult: import/decrypt failure
  JoinUnlock --> JoinResult: unlock success
  JoinUnlock --> JoinUnlock: wrong original password
  JoinResult --> [*]
```

### 5.4 Identity management

Reached from the app (e.g. an identity menu) while an identity is selected. Viewing and renaming need no unlock; changing the password and revealing the seed are password operations.

```mermaid
stateDiagram-v2
  [*] --> IdentityHome
  IdentityHome --> RenameIdentity: Rename
  IdentityHome --> ChangePassword: Change password
  IdentityHome --> RevealSeed: Reveal seed phrase
  IdentityHome --> AutoLockSettings: Auto-lock
  RenameIdentity --> IdentityHome: saved (no unlock needed)
  ChangePassword --> IdentityHome: current ok + re-encrypted
  ChangePassword --> ChangePassword: current password wrong
  RevealSeed --> RevealSeed: authentication failure
  RevealSeed --> IdentityHome: shown then cleared
  AutoLockSettings --> IdentityHome: saved
```

### 5.5 Per-screen contracts (essentials)

- **`ChooseAction`** — three equal-weight routes (Create / Restore / Link); no steering.
- **`GenerateSeed`** — fresh BIP-39 mnemonic (12 default, 24 optional), numbered mono grid behind a reveal (R1); "only backup, cannot recover" copy; acknowledgement is an assertion only.
- **`BackupPrompt`** — deliberate friction; explicit "I've stored this offline" before verification.
- **`VerifySeed`** — reconstruct exactly via place/type with autocomplete; forgiving retry. Per-field feedback may confirm wordlist membership but MUST NOT reveal positional correctness; compare the complete reconstruction on submit.
- **`RestoreSeed`** — first-class alternative to linking, and the destination of "Forgot password?". Inputs are masked until explicitly revealed. It provides 12/24-word entry with per-word validation, paste-distribution, whitespace/case tolerance and validates the whole mnemonic before advancing. Same end state as creation: a local encrypted keystore selected and unlocked. When the entered seed matches an existing identity (strong derived ID plus full master public-key check), the flow offers to keep that identity's existing name and simply sets a new password (effective password reset — Document 3 §8.4).
- **`NameIdentity`** — the initial label step of creation/restore. Non-empty trimmed label; Enter MUST NOT bypass the check. Prefilled with the existing name when restoring a known identity.
- **`CreatePassword`** — password + confirm with reveal; explicit policy + live offline strength meter; idempotent submit.
- **`SelectIdentity`** — lists identities by most-recent access: **name first**, then status ("Encrypted on this device", relative last-used, a "last used" marker on the top one), an address preview when available (§5.6). Row → `EnterPassword`. Footer actions: Create / Restore / Link. (Mirrors the reference "Choose a wallet" mockup.)
- **`EnterPassword`** — shows the identity's name and non-sensitive info (address if available) initialized from current state; masked field with "never leaves this device" affordance; a generic unlock failure that does not distinguish a wrong password from valid-looking ciphertext corruption (R6). **"All identities"** → `SelectIdentity`; **"Forgot password?"** → `RestoreSeed`. (Mirrors the reference unlock mockup.)
- **`ShareStart` / `ShareCode` / `ReviewDevice` / `Transferring` / `JoinEnterKey` / `JoinCompareWords` / `JoinReceiving` / `JoinUnlock` / results** — as in §5.2–5.3; `ReviewDevice` and `JoinCompareWords` enforce R2/R3. Admin success means the locked identity was durably imported and acknowledged, not that the joiner unlocked it. `JoinUnlock` is the subsequent local prompt for the **original** password.
- **`IdentityHome`** — non-sensitive overview: name, address(es), created/last-used, "encrypted on this device". Actions: Rename, Change password, Reveal seed, Auto-lock. Reading this MUST NOT require unlock (§5.6).
- **`RenameIdentity`** — edit the label; saves to the cleartext record without decrypting the keystore (R7); non-empty trimmed.
- **`ChangePassword`** — current password + new password + confirm (policy + meter). On success the keystore is re-encrypted under the new password; the identity's address/name are unchanged. Wrong current password → distinct error, stay.
- **`RevealSeed`** — **always** prompts for the password, even if unlocked (R7); on success shows the phrase under R1 rules with a manual hide and auto-clear on leave; any authentication failure → generic reveal-denied error, stay.
- **`AutoLockSettings`** — choose this identity's auto-lock: an app-provided set of options (e.g. 5/15/30 min, or "Never"), defaulting to the app's policy. Persists a per-identity override (Document 3 §8).

### 5.6 Non-sensitive info without unlocking

Name, fingerprint, timestamps, and a stored **public profile** (chain + address) are kept in cleartext in the identity record and are shown by `SelectIdentity`, `EnterPassword`, and `IdentityHome` **without** decrypting the keystore. The seed and derived private keys are never among them. (Document 3 defines exactly what is cleartext vs. encrypted, and how the address is populated without exposing a full extended public key.)

## 6. Timeouts, teardown, lifecycle

- Every waiting state MUST have a timeout routing to a terminal error and tearing down session/pairing state.
- Cancel/back from any linking screen MUST end the session for both peers where possible and clear local secrets.
- Subscription ownership MUST be explicit: subscribe on mount, initialize from a current-state snapshot, unsubscribe reliably on teardown — no listener accumulation.
- **Auto-lock is visible in the UI:** when an unlocked identity auto-locks, the UI returns to a locked state (`EnterPassword` for that identity or `SelectIdentity`) and clears in-memory secrets. (Document 3 owns the timer.)

## 7. Accessibility & responsive floor (non-negotiable)

Responsive to mobile; visible keyboard focus; `prefers-reduced-motion` respected; WCAG AA contrast achievable via the theming contract. Seed grid, SAS comparison, approval, password, and management controls fully operable by keyboard and screen reader, with correct roles/labels from the package (a strong reason to build the Vue binding on Reka UI primitives).

## 8. Default copywriting (overridable)

Ships as per-string overridable defaults. Errors explain what happened and the next action, never vague or apologetic. Actions keep their name across a flow ("Approve" → "Approved"). Empty/waiting states give direction. Structurally malformed files may use a generic "this identity file couldn't be read" message; authentication failures use one generic unlock/reveal message because valid-looking corruption cannot be distinguished safely from a wrong password. Plain verbs, sentence case, no filler. The domain word ("identity" vs "wallet" vs …) is a single override applied consistently.

## 9. What the package must never do (checklist)

- MUST NOT auto-advance past a SAS comparison (R2).
- MUST NOT enable Approve before the user affirms the words match (R2).
- MUST NOT display or transmit the password, or send the seed unencrypted (R4).
- MUST NOT retain seed, password, or pairing secrets after leaving a screen (R5).
- MUST NOT reveal the seed without a fresh password, even when unlocked (R7).
- MUST NOT require unlocking to read a name or address, or to rename (R7, §5.6).
- MUST NOT collapse distinct failures into one misleading message (R6).
- MUST NOT claim a link succeeded when only the introduction point, not the import, completed (§5.2–5.3).
- MUST NOT ship hard-coded brand styling in components (§1, §3).
- MUST NOT steer the user toward linking more devices than intended; state the cost honestly (`ShareStart`).
