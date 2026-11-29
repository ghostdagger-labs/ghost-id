# GhostID — Overview

**A self-sovereign identity you fully own, on Kaspa.**

_Document 1 of 3. Audience: anyone. No technical background needed. Its companions are the UI Design Spec (Document 2) and the Implementation Spec (Document 3)._

---

## What this is

GhostID lets a person create a digital identity that lives entirely on their own devices. There is no account on someone else's server, no username handed to a company, and no password-reset email — because there is no company in the middle. The identity is yours in the strongest sense: you hold the keys, and only you can use it.

Under the hood, that identity is a **seed phrase** — a list of ordinary words (a BIP-39 mnemonic, the same standard Kaspa and most cryptocurrencies use) that stands in for a cryptographic key. From it, GhostID can act on the **Kaspa** network on your behalf. Kaspa was chosen deliberately: a fast, proof-of-work network in the original Bitcoin spirit.

Everything in GhostID runs in the browser or a client app, and connects **peer-to-peer** wherever possible. Nothing about your identity is stored on a server you don't control.

## Integrate GhostID

In a Vue/Vite application:

```sh
bun add @ghostdagger/ghostid-core@beta @ghostdagger/ghostid-kaspa@beta @ghostdagger/ghostid-vue@beta @ghostdagger/ghostid-theme-ghost@beta vue
```

Follow the runnable [client setup](packages/core/README.md) and [Vue integration](packages/vue/README.md#standard-integration). Mount `GhostIdExperience` inside `GhostIdProvider`, request `access`, `switch`, `manage`, `share`, `create`, `restore`, or `join`, and handle its typed completion/cancellation events. Your app controls routes and dialogs; GhostID coordinates its identity screens, prerequisite unlocks, and result acknowledgement. `useGhostIdExperience` provides the same coordinator for custom markup.

Linking is optional and requires relay/ICE configuration. Each client supports one active experience; closing a surface clears its flows while keeping the provider's client available. Standalone controllers and screens remain supported.

## Getting your identity onto a device — three ways

There are exactly three ways to have your identity present on a device, and keeping them cleanly separated is a design goal. The first makes a brand-new identity; the other two bring an identity you already have onto a new device — and they reach the **same end result** (your identity, encrypted, stored locally), differing only in trust and convenience.

```mermaid
flowchart TB
  START([I want my identity on this device]) --> Q{New or existing?}
  Q -->|Brand new| CREATE[Create a new identity]
  Q -->|I already have one| HOW{How do I bring it?}
  HOW -->|Type my seed phrase| RESTORE[Restore from seed]
  HOW -->|From my other device| LINK[Link a device]
  CREATE --> RESULT[(Identity saved,<br/>encrypted, on this device)]
  RESTORE --> RESULT
  LINK --> RESULT
```

### 1. Create a new identity

GhostID generates a seed phrase and asks you to write it down and confirm it — because that phrase is the only true backup. Then you choose a password, which never leaves your device; it locks an encrypted file (the **keystore**) holding the identity.

The key idea: **the password protects the file on this device; the seed phrase is the identity itself.** Lose the password, restore from the seed. Lose the seed, and the identity is gone for good — no one can return it. That is the price of true ownership, and GhostID is honest about it.

### 2. Restore from your seed phrase (type it)

If you already have a seed phrase written down, you can simply type it in. GhostID checks it, you set a password, and your identity is re-created locally. This path needs **no second device and no network at all** — it is the most self-reliant route. Its only cost: you must have the seed to hand, and it is briefly on your keyboard and screen, so do it somewhere private.

### 3. Link from another device

If your identity is already on one device, you can bring it to a second one without retyping the seed.

```mermaid
flowchart LR
  subgraph Old["Device you already have"]
    O1[Show a QR code] --> O2[See the new device<br/>and matching words]
    O2 --> O3[Confirm words match<br/>and approve]
  end
  subgraph New["Device you're adding"]
    N1[Scan the QR code] --> N2[See the same words]
    N2 --> N3[Receive the identity,<br/>unlock with your password]
  end
  O1 -.QR.-> N1
  N2 -.same words shown.-> O2
  O3 =="encrypted, peer-to-peer"==> N3
```

The old device shows a QR code; the new device scans it. Both screens then display the **same short list of words**. You check with your own eyes that they match, and approve on the old device. Only then does the identity travel — encrypted the whole way, and directly between your devices wherever the network allows — to the new one. This path never re-exposes your seed to typing; its cost is needing your other device and a brief, untrusted introduction step.

That "do the words match?" check is not busywork. It is the security step that keeps the transfer safe even though the two devices are introduced through something in the middle (below).

## What keeps it safe (in plain language)

- **Your seed never travels as plain text.** During linking it is wrapped in two independent layers of encryption, and sent directly between your devices when possible. Nothing in the middle can read it.
- **Your password never leaves your device.** It locks and unlocks the keystore locally. It is not sent anywhere — not even during linking, where the transferred file stays locked with the password you already chose.
- **The introduction point is untrusted and minimal.** Two browsers can't find each other unaided, so a small signaling step introduces them, then they connect **directly, peer-to-peer**. Whatever handles that introduction sees only scrambled data and brief connection details — never your seed, password, or keys. You can run it yourself.
- **The matching-words check stops impostors.** If someone tried to secretly sit between your devices, the words on the two screens would not match, and you'd stop — the same idea your phone uses when pairing over Bluetooth.
- **Strong, modern locking.** The keystore turns your password into a key with a deliberately slow, memory-heavy method (making guessing attacks enormously expensive) and seals it with a modern authenticated cipher that detects any tampering.

## The honest trade-offs

Full ownership means full responsibility. GhostID states these plainly:

- **No recovery service.** Your seed phrase is the only backup. Write it down and keep it offline.
- **Linking a device copies the whole identity.** Each linked device becomes a full, independent holder — able to act as you on its own. Convenient and truly sovereign, but every linked device is one more place the identity could be stolen from. Link only devices you trust and control. (A future "limited device" mode that grants access without copying the identity is possible and noted for later.)
- **A minimal introduction step is still needed to link two devices.** "No server you must trust" is the goal and is achievable. "No server at all" between two browsers is not — some meeting point is always required. It just never holds anything secret, and the actual data goes device-to-device.

## Keeping more than one identity

You can hold several identities on one device — a personal one, a shared one, one for a specific purpose — each with its own name and its own password, and only one unlocked at a time. When you open GhostID it shows the identity you used last, ready to unlock; from there you can jump to the full list to switch, unlock another, or add one (create, restore, or link).

Naming is part of setup: when you create an identity you give it a label like "Main Wallet" or "John Smith" so you can tell your identities apart at a glance. The name is a local label kept in plain form — you can read it without unlocking — while everything sensitive stays encrypted until you enter your password.

## Managing an identity

Once an identity is unlocked, you can see its non-sensitive details (its name and its address), rename it, or change its password. If you ever need it, you can reveal its seed phrase — and that always asks for your password first, no matter what. You can also set an identity to lock itself after a period of inactivity (say 30 minutes), or leave it unlocked until you close the app — whichever the app you're using offers.

If you forget a password there is no reset — but if you have your seed phrase written down, restoring the identity lets you choose a new password. That is why the "Forgot password?" option simply takes you to the restore-from-seed screen.

## What this covers, and what comes later

This overview and its two companions cover the fully sovereign core: creating, restoring, or linking an identity, entirely under your own control. A separate capability — logging in to apps using an external wallet provider over a standard protocol — is deliberately left out of this set and will be addressed on its own, so the sovereign core stays clean.

## Glossary

| Term                     | Plain meaning                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| **Seed phrase**          | A list of words (BIP-39) that is your identity. Whoever has it, is you. Back it up offline.                             |
| **Keystore**             | The encrypted file on your device that holds the identity, locked by your password.                                     |
| **Password**             | A local secret that unlocks the keystore. Never leaves your device.                                                     |
| **Identity**             | Your seed and everything derived from it; what acts on Kaspa as you.                                                    |
| **Kaspa**                | The blockchain GhostID uses — fast, proof-of-work, Bitcoin-spirited.                                                    |
| **Peer-to-peer**         | Your devices connecting directly to each other, rather than through a central server.                                   |
| **Matching words (SAS)** | The short word list shown on both devices during linking. You confirm they match to prove no impostor is in the middle. |
| **Restore**              | Re-creating your identity on a device by typing your seed phrase.                                                       |
| **Linking**              | Copying your identity onto another device you own, safely and peer-to-peer.                                             |
| **Label**                | The name you give an identity (e.g. "Main Wallet"). Readable without unlocking.                                         |
| **Auto-lock**            | Locking an identity automatically after a set idle time, when the app enables it.                                       |

---

## Repository and development

This repository is the GhostID v0.1 reference implementation. The product overview above is normative together with [the UI design specification](docs/design/v1/02-ui-design-spec.md), [the implementation specification](docs/03-implementation-spec.md), [the protocol specification](docs/protocol-v1.md), and [the threat model](docs/security-threat-model.md). Architectural boundaries are recorded under [`docs/adr`](docs/adr).

The workspace is intentionally split by ownership:

```text
packages/                 Packable public libraries
  core/                   Framework-agnostic vault and flow controllers
  ui-contract/            Framework- and chain-neutral theme/content contract
  kaspa/                  Official-WASM-backed Kaspa adapter + presentation preset
  signaling-protocol/     Shared link and relay wire contracts
  vue/                    Headless Vue 3 bindings and components
  theme-ghost/            Official preset and separately imported layered CSS
  theme-orrery/           Orrery light/dark brand theme, Geist fonts, and voice
services/signaling/       Self-hostable Bun WebSocket introduction relay
examples/tauri-vue/       Private Tauri 2/Vue 3 test workbench
website/                  Public Vue 3 landing page and bundled UI prototype
infra/local/              Local relay and coturn integration stack
docs/                     Normative design, security, and protocol material
```

Use the exact Bun and Rust releases in [`.bun-version`](.bun-version) and [`rust-toolchain.toml`](rust-toolchain.toml). The usual local gates are:

```sh
bun install --frozen-lockfile
bunx playwright install
bun run check
bun run check:packages
bun run test:browser
bun run test:integration
```

The Tauri example is a deliberately thin host: GhostID logic remains in the TypeScript packages, and the Rust shell has no filesystem, shell, HTTP, keychain, or crypto plugin. Start its browser workbench with `bun run dev`, or its native macOS host with `bun run dev:tauri`. For a complete interactive native session, `bun run dev:stack` starts the local relay and coturn, waits for health, opens Tauri, and removes the containers when Tauri exits; use `bun run dev:stack:forced-turn` to require relay candidates. The workbench starts in a dedicated configuration window with Live packages and Place verification selected. Open Ledger Desk launches a separate, production-style app window containing the real GhostID flows; Pairing Lab and Gallery also launch independently. Choose the matching Local endpoint preset before device-link testing, or select Gallery for deterministic component states. The launcher refuses to replace an existing `ghostid-local` Compose project so it cannot tear down separately managed containers. `bun run test:tauri:smoke` builds the macOS bundle, runs real Argon2/Kaspa/IndexedDB, restore, child-window launch/settings, camera-denial, sanitized-log, and loopback-DataChannel checks inside WKWebView, then relaunches it to prove persistence and unlock. Manual relay/TURN instructions live in [`infra/local`](infra/local).

The public landing page is an independent static Vue application under [`website`](website). Run it with `bun run dev:website`, produce its deployable `website/dist` output with `bun run build:website`, and exercise its cross-browser, accessibility, motion, and visual-parity suite with `bun run test:website:browser`. The landing page follows v2 Home, with local fonts and assets, an interactive seed demo, a persistent light/dark toggle, and Ocean as the default accent. Its `/prototype/` and `/brand/` routes publish the v2 design previews directly from `docs/design/v2`; the design files remain immutable source material and are not modified by the website build.

For Vercel, select the Vite framework preset, set Root Directory to `website`, Build Command to `bun run build`, and Output Directory to `dist`. Enable **Include source files outside of the Root Directory in the Build Step** so the build can access the workspace packages and design previews. Use `bun install --frozen-lockfile` as the Install Command. The website build first builds `ui-contract` and then `theme-ghost`, producing the theme's exported CSS and local fonts before Vite bundles the site; no prebuilt package artifacts are needed in a fresh checkout. CI exercises this website build before building the other workspaces.

Packages are MIT-licensed and published under `@ghostdagger/ghostid-*`. Independent versions remain managed by Changesets in beta mode; install with `@beta` to receive each package's current beta. Package checks exercise isolated Bun, npm, pnpm, TypeScript and Vite consumers, with native Tauri acceptance on macOS. The manual release workflow defaults to verification only and publishes exact verified archives only when explicitly enabled from a release tag. See [release preparation and publishing](docs/releases.md).
