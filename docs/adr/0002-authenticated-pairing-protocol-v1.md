# ADR 0002: Authenticated device-pairing protocol v1

- **Status:** Accepted
- **Date:** 2026-09-11

## Context

Two GhostID clients need to copy a password-encrypted identity record through an untrusted
introduction service. WebRTC signaling, ICE candidates, and TURN routing are observable and
modifiable by that service, so DTLS alone does not authenticate the human-intended peer. A
successful administrative flow must also mean that the joining client durably stored a validated
record, not merely that bytes reached a DataChannel.

## Decision

Version 1 uses a self-contained, five-minute `ghostid://link/v1/` value for both QR and clipboard.
It carries a 256-bit session identifier, a join-role capability, the relay URL, application ID,
expiry, SAS length, and SHA-256 commitment to the administrator's ephemeral X25519 public key.
Production relays use `wss:`; plaintext WebSockets are accepted only on loopback.

Each side creates a fresh X25519 key and an ordered, reliable WebRTC DataChannel. The displayed SAS
is derived from a domain-separated, four-byte-length-framed transcript binding the session,
application and app context, both X25519 public keys, and both canonical DTLS fingerprints. Four
BIP-39 English words are shown by default. Both users must explicitly affirm the whole list before
transfer, and all-zero shared secrets are rejected.

HKDF-SHA256 derives independent control and transfer keys. The identity-owned DTO is encrypted with
AES-256-GCM; RFC 8785 canonical AAD binds the version, session, application, transcript digest,
transfer ID, sender, recipient, both DTLS fingerprints, and payload type. Transfers are single-use
and capped at 256 KiB. The joiner validates and durably imports the record while locked, then returns
a control-key-authenticated acknowledgement over the transfer and ciphertext digest. Only that ACK
completes the administrator flow. Local unlock on the joiner happens after network teardown.

The relay has independent 256-bit role capabilities, admits at most one admin and one joiner, keeps
only bounded in-memory session state, validates every frame, rate-limits requests, and logs no
message bodies, SDP, ICE candidates, capabilities, or public keys. Optional TURN credentials are
short-lived HMAC credentials derived server-side from a coturn REST secret. Ciphertext-over-signaling
fallback is not part of v1.

The exact encodings and executable known-answer vector are normative in
[`../protocol-v1.md`](../protocol-v1.md).

## Consequences

- Compromise of the relay or TURN service cannot silently substitute a peer when users compare the
  SAS correctly.
- A pairing link is a temporary bearer capability and must be protected until it expires or is used.
- Device linking requires WebRTC DataChannel support in v0.1; unavailable or failed WebRTC exits
  honestly and tears down the session.
- Admin success has durable meaning, while joiner password retries cannot keep the admin session
  alive.
- Protocol evolution requires a new URI/protocol version and new test vectors rather than silent
  changes to the v1 transcript or AAD.
