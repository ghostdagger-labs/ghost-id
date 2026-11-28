# GhostID signaling service

A minimal Bun relay that introduces one admin and one joiner for a short-lived GhostID device-link
session. It is not a trusted identity backend and cannot accept identity transfer envelopes.

## Endpoints

- `GET /healthz` — process health without session counts or identifiers.
- `POST /v1/sessions` — creates a five-minute session and independent 256-bit role capabilities.
- `GET /v1/ws` — WebSocket endpoint. The first frame must be `relay.bind`; capabilities never enter
  the URL or common reverse-proxy access logs.
- `POST /v1/sessions/:sessionId/ice` — returns STUN configuration and, when enabled,
  session-bounded coturn REST credentials after role-capability authentication.

Request and response shapes are exported by `@ghostdagger/ghostid-signaling-protocol`. The relay accepts only
schema-valid introduction messages. It does not persist or log request bodies, SDP, ICE candidates,
capabilities, public keys, ciphertext, IP addresses, or transfer data.

## Configuration

| Variable                              | Default                  | Purpose                                                      |
| ------------------------------------- | ------------------------ | ------------------------------------------------------------ |
| `HOST` / `PORT`                       | `0.0.0.0` / `8787`       | Listen address                                               |
| `GHOSTID_ALLOWED_ORIGINS`             | local Tauri/Vite origins | Exact comma-separated browser origins; `*` is explicit       |
| `GHOSTID_ALLOW_MISSING_ORIGIN`        | `false`                  | Allow non-browser requests without an Origin header          |
| `GHOSTID_TRUST_PROXY_HEADERS`         | `false`                  | Use a validated first `X-Forwarded-For` address for limits   |
| `GHOSTID_TRUSTED_PROXY_ADDRESSES`     | empty                    | Exact proxy IPs allowed to supply that header                |
| `GHOSTID_SESSION_TTL_MS`              | `300000`                 | Session TTL; hard maximum is five minutes                    |
| `GHOSTID_MAX_SESSIONS`                | `10000`                  | In-memory session bound                                      |
| `GHOSTID_CREATE_LIMIT_PER_MINUTE`     | `20`                     | Per-address session-create rate                              |
| `GHOSTID_ICE_LIMIT_PER_MINUTE`        | `60`                     | Per-address ICE request rate                                 |
| `GHOSTID_MESSAGES_PER_MINUTE`         | `240`                    | Per-WebSocket frame rate                                     |
| `GHOSTID_DISCONNECT_TIMEOUT_MS`       | `15000`                  | Grace period for capability-authenticated reconnect          |
| `GHOSTID_STUN_URLS`                   | empty                    | Comma-separated `stun:`/`stuns:` URLs                        |
| `GHOSTID_TURN_URLS`                   | empty                    | Comma-separated `turn:`/`turns:` URLs                        |
| `GHOSTID_TURN_SECRET`                 | unset                    | coturn REST shared secret, at least 32 bytes; never returned |
| `GHOSTID_TURN_CREDENTIAL_TTL_SECONDS` | `300`                    | Ephemeral credential TTL, bounded by session expiry          |
| `GHOSTID_ICE_TRANSPORT_POLICY`        | `all`                    | `relay` for forced-TURN verification                         |

Production deployment should terminate TLS in front of the service, expose the WebSocket endpoint as
`wss:`, set an exact origin allowlist, keep the TURN secret in a secret manager, and use distributed
rate limiting if multiple replicas are deployed. Enabling `GHOSTID_TRUST_PROXY_HEADERS` also requires
an exact `GHOSTID_TRUSTED_PROXY_ADDRESSES` allowlist; a request from any other direct peer ignores the
header. The trusted proxy must overwrite `X-Forwarded-For`, and network policy should still block
direct access to this process. All session state is intentionally per-process.
