# ADR 0003: Public website workspace

- **Status:** Accepted
- **Date:** 2026-09-14

## Context

ADR 0001 reserved an empty root `website` directory outside the v0.1 workspace. GhostID now needs
a public landing page that reproduces the approved design and publishes the existing interactive UI
prototype without coupling either surface to vault or signaling runtime behavior.

## Decision

`website` is a private Bun workspace and independently deployable static Vue 3 application. It uses
TypeScript and Vite, consumes the official theme package only through its public stylesheet, and
owns its landing-page implementation and tests. The approved files under `docs/design` remain the
immutable design source; a Vite plugin serves and emits the UI prototype without rewriting it.

The root `website` location is retained because it was already reserved for this named product
surface. It is the sole exception to the otherwise lifecycle-oriented `packages`, `services`, and
`examples` layout.

## Consequences

- The landing page builds to `website/dist` without a server, CMS, account system, or GhostID vault.
- The website participates in root formatting, linting, type checking, tests, builds, audits, and CI.
- `/prototype/` retains the design prototype's external font and runtime dependencies.
- Future website pages belong in this workspace unless they become an independently deployed app.
