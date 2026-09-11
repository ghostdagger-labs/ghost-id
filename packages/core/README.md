# `@ghostid/core`

Framework-neutral GhostID identity vault, lifecycle, and pairing flows for browser applications.

```ts
import { createGhostId, type BlockchainAdapter } from "@ghostid/core";

const adapter = {} as BlockchainAdapter;
const client = createGhostId({
  appId: "com.example.product",
  adapters: [adapter],
  defaultChainId: adapter.chainId,
  profilePaths: []
});

await client.ready();
```

The public API never returns entropy or private keys. A mnemonic is returned only by the explicit,
password-gated `Vault.revealMnemonic` operation and should be treated as transient. Chain adapters
receive an owned, disposable byte-oriented secret only for the duration of derivation or signing.
Applications should dispose the client when its provider or host surface unmounts so timers, flows,
transports, and unlocked material are cleared.

The `@ghostid/core/argon2-worker` export is a separately addressable worker entry for bundlers that
need an explicit worker URL. Browser defaults use IndexedDB, Web Crypto, Web Workers, lifecycle
events, and same-origin `BroadcastChannel` invalidation.
