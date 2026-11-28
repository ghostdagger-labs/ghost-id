# `@ghostdagger/ghostid-kaspa`

Kaspa `BlockchainAdapter` for GhostID, backed by the pinned official Rusty Kaspa browser WASM release.

```ts
import { initializeKaspa, KaspaAdapter } from "@ghostdagger/ghostid-kaspa";

await initializeKaspa();
const adapter = new KaspaAdapter("kaspa:mainnet");
```

Bundlers must preserve `kaspa_bg.wasm` as a separate asset. Consumers with a custom asset pipeline can pass `wasmUrl` or a preloaded `wasmModule` to `initializeKaspa` before using the adapter.

KIP-5 natively signs strings. The adapter preserves ordinary UTF-8 messages exactly and uses a
domain-separated, injective hex representation only for non-UTF-8 byte arrays (and escapes that
reserved domain), so the core byte-oriented signing facade remains lossless.

The framework-free `@ghostdagger/ghostid-kaspa/presentation` subpath exports `kaspaContent`. Compose it in a
UI provider to supply “Kaspa” and “Kaspa address” for the chain-neutral copy templates.
