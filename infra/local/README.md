# Local signaling and TURN

This stack runs the untrusted Bun introduction relay and a coturn 4.18.0 image pinned by its
multi-platform manifest digest on loopback. The
committed shared value is development-only and never belongs in client code or a deployed environment.

For a complete interactive native session from the repository root, use:

```sh
bun run dev:stack
```

The launcher builds and starts this stack, waits for both services to become healthy, opens the Tauri
workbench, and runs `docker compose down` when Tauri exits or the launcher receives `SIGINT`/`SIGTERM`.
It refuses to replace an existing `ghostid-local` Compose project so it cannot remove containers that
were started separately. The workbench opens with Live packages selected; choose Local direct before
opening Ledger Desk. Use `bun run dev:stack:forced-turn` and choose Local forced TURN for the relay-only
path.

To manage the infrastructure separately, run:

```sh
docker compose -f infra/local/docker-compose.yml up --build
```

For the forced-TURN acceptance path, overlay the relay-only configuration:

```sh
docker compose \
  -f infra/local/docker-compose.yml \
  -f infra/local/docker-compose.forced-relay.yml \
  up --build
```

The workbench should apply the returned `iceTransportPolicy` and `iceServers` from the
capability-authenticated session ICE endpoint. In forced-relay mode, assert through
`RTCPeerConnection.getStats()` that the selected local and remote candidate types are `relay`. Relay
and coturn logs may contain operational connection data but must never contain a seed, password,
plaintext keystore, identity transfer record, application-layer symmetric key, or transfer envelope.

Ports are bound to `127.0.0.1`: signaling `8787`, STUN/TURN `3478` TCP/UDP, and TURN relay UDP
`49160–49200`. Set `GHOSTID_LOCAL_TURN_SECRET` in an untracked `.env` to override the local default.
Coturn intentionally advertises its Docker-network relay address rather than rewriting candidates to
`127.0.0.1`; both browser allocations still enter through loopback, while coturn can grant the
peer-to-peer permissions internally for this same-host test topology.

Run the complete opt-in two-context Chromium acceptance gate (it builds, starts, verifies, scans,
and tears down the local stack):

```sh
bun run test:integration
```

The separate `/pairing-harness.html` Vite entry uses only public package exports. It creates a valid,
password-encrypted transfer fixture from the published BIP-39 zero-entropy vector, gates the joiner's
real IndexedDB/Vault import, and exposes only state plus selected candidate types to Playwright. The
test proves the admin cannot observe a valid import acknowledgement before that durable transaction
commits. It also inspects the selected candidate pair and rejects sensitive relay/coturn log output.
The pairing case is excluded from ordinary browser runs unless `GHOSTID_RUN_FORCED_TURN=1` is set.
