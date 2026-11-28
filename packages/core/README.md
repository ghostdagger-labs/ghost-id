# `@ghostdagger/ghostid-core`

Framework-neutral GhostID identity vault, lifecycle, and identity experiences for browser applications.

In a Vite application, install `@ghostdagger/ghostid-core` and `@ghostdagger/ghostid-kaspa`, then create `identity.ts`:

```ts
import { createGhostId } from "@ghostdagger/ghostid-core";
import { KaspaAdapter, KASPA_MAINNET, initializeKaspa } from "@ghostdagger/ghostid-kaspa";
import kaspaWasmUrl from "@ghostdagger/ghostid-kaspa/wasm?url";

await initializeKaspa({ wasmUrl: kaspaWasmUrl });
export const client = createGhostId({
  appId: "com.example.ledger",
  adapters: [new KaspaAdapter(KASPA_MAINNET)],
  defaultChainId: KASPA_MAINNET,
  wordCount: 24
});
```

The browser defaults provide IndexedDB persistence, Web Crypto, Argon2 workers, and same-origin invalidation. Use your stable application ID and serve over HTTPS (localhost works for development). `@ghostdagger/ghostid-core/argon2-worker` is available when a bundler requires an explicit worker entry.

Optional `lifecycle.lockOnNavigateAway` cleans up on window `pagehide`, including navigation into the browser's back/forward cache. `lifecycle.lockOnHidden` uses document `visibilitychange`. Custom `lifecycle.source` adapters continue to supply both events through the same port.

## Coordinated journeys

```ts
import { client } from "./identity";

const experience = client.createExperience({ intent: "access" });
const stop = experience.subscribe((state) => {
  if (state.result) console.log(state.result.identityId, state.result.reason);
  if (state.error) console.error(state.error.code);
});
await experience.start();
// A custom renderer follows experience.snapshot().route, renders the active
// controller, and sends typed navigation actions such as { type: "back" }.
// Most Vue applications should render GhostIdExperience instead.
await experience.send({ type: "cancel" });
stop();
await experience.dispose();
// Dispose the client only when the application no longer needs it.
client.dispose();
```

`createExperience(request?, { flowFactories? })` returns `start`, `snapshot`, `subscribe`, `send`, `getActiveFlow`, and idempotent `dispose`. Subscribe immediately receives a snapshot. `getActiveFlow()` is a discriminated `{ id, kind, controller }` handle; its structural controller contract permits presentation decorators. Factories receive the selected identity ID when applicable and may be asynchronous. The coordinator owns their subscriptions and disposal, including late factory results. Do not dispose borrowed controllers in a renderer.

| Intent               | Behavior                                                                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `access` (default)   | Resolve the requested/default identity, acquire or select one if needed, and unlock. Already active and unlocked completes immediately.               |
| `switch`             | Open the picker without locking. Selecting another identity uses normal vault switching; cancellation before selection preserves the current session. |
| `manage`             | Open public management while locked or unlocked. Existing password gates protect sensitive actions. Saves return home; leaving home completes.        |
| `share`              | Select/unlock, then share; success requires the authenticated import acknowledgement.                                                                 |
| `create` / `restore` | Use existing setup and retain its completion screen.                                                                                                  |
| `join`               | Pair, durably import, and locally unlock; retain the success screen.                                                                                  |

Only `access`, `manage`, and `share` accept `identityId`. Explicit targets remain fixed; missing/deleted targets produce an error instead of silently substituting another identity. `join` accepts `pairingLink` for renderers to prefill; it never automatically connects. The link is excluded from snapshots. Request inputs are fixed at construction.

Completion is `{ intent, identityId, reason }`; reasons are `unlocked`, `switched`, `created`, `restored`, `joined`, `shared`, `done`, `locked`, or `deleted`. `intent` remains the original request through prerequisites. Cancellation is `{ intent, reason }`, with `user`, `denied`, `timeout`, `failed`, or `interrupted`. Internal Back returns to the previous GhostID route; controller Back preserves its own step semantics. Nested sharing returns to management. Cancellation cannot undo committed changes. Successful result screens require acknowledgement; unlock completes directly. Hosts report `{ type: "flow-exit", flowId, outcome }`, and the coordinator validates both controller and vault state before completing.

Snapshots expose route, status, intent, selected ID, public identity summaries, capabilities, and sanitized error/result. Controllers, passwords, seed words, keystores, and pairing credentials remain outside them. Treat child controller state and the explicit password-gated `vault.revealMnemonic` result as transient sensitive material. Chain adapters receive owned disposable secrets only for derivation/signing.

## Lifetime and linking

One started experience holds a lease per client. A second start rejects with `EXPERIENCE_BUSY`, publishes an error on that experience, and leaves the first untouched. Completion, cancellation, and disposal release the lease; retryable errors retain it. Separate clients are independent. Standalone controllers retain their existing behavior and are outside this concurrency rule.

Locking, visibility policy, invalidation, and client disposal interrupt affected flows. Retry creates a fresh controller after cleanup; pairing never reuses a terminated transport. `ready()` publishes initialization failures as client status `error`, clears the failed cached promise, and supports explicit retry. Failed initialization never becomes ready.

Closing an experience clears its flows without locking or disposing the client. Keep the client alive for later surfaces; dispose it at application/provider ownership boundaries. Configured auto-lock and lifecycle policies remain authoritative.

Linking is opt-in. Configure `linking.relayUrls` with your deployed GhostID signaling WebSocket endpoint and configure ICE/STUN/TURN using the existing linking options. `client.capabilities.linking` is read-only and reflects this configuration. Unsupported direct share/join requests return `LINKING_NOT_CONFIGURED`; the standard UI hides linking entry points. See the [example guide](../../examples/tauri-vue/README.md) for runnable local direct and forced-TURN services.

Existing vault APIs, controllers, and boot resolution remain supported. No storage or protocol migration is needed.
