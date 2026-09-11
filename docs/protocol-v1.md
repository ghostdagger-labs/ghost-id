# GhostID Pairing and Transfer Protocol v1

This document fixes the byte-level choices used by the v1 implementation. All base64url values are unpadded. JSON used as authenticated data is canonicalized according to RFC 8785 and encoded as UTF-8.

## Pairing link

The QR code and clipboard contain the same URI:

```text
ghostid://link/v1/<base64url(canonical-json)>
```

The payload contains `v`, `sessionId`, `joinCapability`, `signalingUrl`, `expiresAt`, `appId`, `sasWords`, and `adminCommitment`. Session IDs and capabilities are 32 random bytes; `adminCommitment` is SHA-256 of the raw 32-byte admin X25519 public key. `appId` is a reverse-domain string. `sasWords` is 4–8 and defaults to 4. Links expire after five minutes and are single-use.

Production relay URLs MUST use `wss:`. Loopback development may use `ws:`. Parsers reject unknown keys, invalid canonical encodings, credentials, queries, or fragments in URLs, values outside their size bounds, and expired links.

## Transcript and SAS

Each transcript field is encoded as a four-byte unsigned big-endian length followed by its bytes. Literal strings, `sessionId`, `appId`, `appContext`, fingerprint algorithms, and fingerprint values use UTF-8. X25519 public keys use their raw 32-byte representation. Fingerprint values are canonical uppercase colon-separated hex. The transcript is:

```text
"GhostID-SAS-v1" || sessionId || appId || appContext || aPub || jPub || "sha-256" || adminDtlsFingerprint || "sha-256" || joinerDtlsFingerprint
```

SHA-256 of the transcript supplies consecutive 11-bit unsigned indices into the official BIP-39 English wordlist. Both peers display the configured number of words in order. Both humans must affirm the complete list; no automatic confirmation exists. Each affirmation is a `pair.confirmed` message containing the sender's `role`, `sessionId`, `transcriptDigest`, and a control-key HMAC. The HMAC input is the length-framed domain `GhostID-sas-confirmation-v1` followed by the RFC 8785 canonical JSON of those unsigned message fields. A peer accepts exactly one valid confirmation from the opposite role for its current session and transcript. The relay rejects a claimed role that differs from the socket's capability-bound role, but endpoints—not the relay—authenticate the affirmation.

Peers reject malformed public keys and an all-zero X25519 shared secret. HKDF-SHA256 derives independently domain-separated control and transfer keys.

### Executable v1 known-answer vector

`packages/core/test/pairing-crypto.test.ts` pins the complete vector, including both SAS-confirmation authenticators, the canonical DTO, AES-GCM ciphertext, ciphertext digest, and import-ACK authenticator. Its inputs are the RFC 7748 Alice scalar `77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a`, Bob scalar `5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb`, `sessionId = base64url(00..1f)`, `appId = com.example.ghostid`, `appContext = desktop:local`, admin and joiner fingerprints containing 32 `AA` and `BB` bytes respectively, transfer ID `transfer_vector_0001`, and an all-zero 12-byte AES-GCM nonce. The framed transcript is 397 bytes, hashes to `fad36bd8b36453a47e4758bc504f8a049bd9eec016298a00a7f419d69e538a5e`, and yields `width opera wage grocery early split weekend twelve` for eight SAS words. The admin and joiner confirmation authenticators are respectively `hRmjT8dbBtlOU8vTpvLEcJnv87oOM7LluDKHNS0d4sw` and `BCHi0e4_4kwicqu-RIDcySU72kn5QTeDJR0cDMHSRRA`.

## Transfer

The encrypted transfer contains identity-owned fields only: strong identity ID, root fingerprint/public key (canonical uppercase compressed-key hex), label, bounded public metadata, original creation time, public profile, and password-encrypted keystore. It excludes last-access, selected/unlocked state, and auto-lock policy.

The AES-256-GCM AAD binds protocol version, session ID, transfer ID, app ID, the SHA-256 digest of the complete SAS transcript (including app context), sender and recipient X25519 public keys, both DTLS fingerprints, and payload type. The ordered reliable DataChannel accepts at most one transfer of 256 KiB or less.

The joiner verifies the recipient, decrypts, validates all fields, re-derives record binding during unlock, durably imports the record as locked, and sends a control-key-authenticated acknowledgement containing the transfer ID and ciphertext digest. After verifying that acknowledgement, the admin sends `pair.complete` with the approved transfer ID. The relay verifies the capability-bound admin role and that the transfer ID was approved, consumes the session and both capabilities, and sends `relay.session.completed` to each still-connected role before closing their relay sockets. Both roles validate the completed transfer ID before reporting success; an already-disconnected joiner does not prevent the admin from consuming the session. The joiner's password unlock happens after the transfer session is complete.

## Relay behavior

The relay owns no cryptographic trust. It holds one in-memory admin and one joiner per session, checks role capabilities, forwards only schema-valid signaling messages, and removes sessions on authenticated-admin completion, abort, disconnect timeout, or expiry. Completion remains valid if the joiner's socket has already closed after sending its DataChannel acknowledgement, but a joiner or an admin naming an unapproved transfer cannot consume the session. It does not persist or log message bodies, SDP, ICE candidates, capabilities, public keys, or IP addresses beyond operationally necessary in-memory socket state.
