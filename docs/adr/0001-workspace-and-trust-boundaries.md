# ADR 0001: Workspace and trust boundaries

- **Status:** Accepted
- **Date:** 2026-09-11
- **Superseded in part by:** [ADR 0003](0003-public-website-workspace.md)

## Decision

GhostID is one Bun workspace containing independently packable browser libraries, a separately deployable signaling service, a private Tauri/Vue workbench, and local network infrastructure.

- `packages/core` owns framework- and chain-neutral identity, vault, crypto, lifecycle, and flow logic.
- `packages/ui-contract` owns framework- and chain-neutral theme, content, copy, and template contracts.
- `packages/kaspa` is the only package that knows Kaspa SDK types and derivation/signing details; its `/presentation` subpath is a framework-free content preset.
- `packages/vue` owns provider-scoped Vue bindings and accessible unstyled structure.
- `packages/theme-ghost` owns the official typed theme/content preset and layered web CSS. It depends only on `ui-contract`.
- `packages/signaling-protocol` owns the versioned public relay/link schemas shared by clients and the relay.
- `services/signaling` is an untrusted, stateless introduction service. It never receives identity plaintext or passwords.
- `infra/local` owns coturn and local deployment topology.
- `examples/tauri-vue` is a private integration workbench and consumes packages only through their public exports.

The empty `website` directory is not part of v0.1. React, Solid, Swift, Ethereum, Bitcoin, external-wallet login, limited-device grants, mobile targets, and ciphertext-over-signaling fallback are deferred. Future web bindings preserve the stock parts/states contract; native ecosystems mirror the contract without consuming npm CSS.

## Consequences

- Browser packages remain usable without Tauri or the reference service.
- Custom relay implementations can share one strict protocol without importing the vault.
- TURN and signaling can be self-hosted and replaced independently.
- Package tarballs and service containers have separate build and security checks.
