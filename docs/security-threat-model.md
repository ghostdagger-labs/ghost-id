# GhostID v0.1 Threat Model

This document defines the security boundary for GhostID v0.1. It is normative where it narrows or clarifies the implementation specification.

## Assets

- BIP-39 entropy and the mnemonic reconstructed from it.
- BIP-39 seed material, derived private keys, and signing capability.
- Passwords and Argon2-derived AES keys.
- Pairing ephemeral private keys and derived transfer/control keys.
- The integrity of the selected identity, its displayed public profile, and imported records.

## Trusted components

- The consumer application and every same-origin script it executes.
- `@ghostdagger/ghostid-core`, the configured `BlockchainAdapter`, and their audited dependencies.
- The browser or Tauri webview, Web Crypto implementation, operating system, and device while uncompromised.
- The human comparison of all SAS words on the two intended devices.

## Explicitly untrusted components

- Signaling relays, STUN servers, TURN servers, and the network between peers.
- Pairing links after their five-minute lifetime or after first use.
- Imported records and every serialized header until strict validation succeeds.
- Cleartext IndexedDB fields before an unlocked identity has been re-derived and checked.

## Attacks v0.1 must resist

- Offline password guessing using a stolen IndexedDB record.
- Keystore/header tampering, record swapping, malformed input, resource-exhaustion parameters, and identity-ID collisions.
- Signaling MITM, X25519 key substitution, cross-session/cross-recipient replay, transfer tampering, and false completion acknowledgements.
- Accidental secret persistence in events, logs, reactive state, analytics, browser autofill, or a transferred device-local policy.
- Listener, timer, camera, WebRTC, and pairing-secret retention after a flow exits.

## Limits consumers must understand

- Same-origin XSS or a malicious consumer dependency can read live input and invoke unlocked signing operations. Consumers must use a restrictive CSP, bundle trusted scripts locally, and keep analytics away from secret-bearing components.
- A compromised operating system, browser/webview, clipboard, camera, or physical device is outside the cryptographic boundary.
- JavaScript strings cannot be reliably zeroed. GhostID minimizes their lifetime and zeroes byte arrays where possible, but garbage collection is controlled by the runtime.
- Cleartext labels, timestamps, and public addresses provide availability before unlock and may be observed or altered by code with origin-level storage access. Unlock re-derives and validates cryptographic identity fields before private operations.
- Device linking creates an independent full clone. It does not provide revocation or limited-device authorization.

## Security invariants

1. No API or event returns private keys or decrypted entropy.
2. Reveal-seed always requires a fresh password and returns the mnemonic only to the immediate caller.
3. Only one identity is unlocked per client instance; record replacement/deletion invalidates matching sessions in other same-origin instances.
4. The relay cannot cause a successful transfer without the commitment check, matching SAS confirmation, recipient-bound envelope, and authenticated durable-import acknowledgement.
5. Linking never overwrites an existing local identity. Same-seed restore is the only password-reset/keystore-replacement path.
6. Structural validation and bounded resource checks happen before Argon2, JSON canonicalization, WebRTC handling, or persistence.
