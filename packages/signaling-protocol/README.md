# `@ghostdagger/ghostid-signaling-protocol`

Strict, framework-neutral GhostID v1 wire contracts for pairing links, the untrusted
signaling relay, ICE configuration, and authenticated DataChannel transfer acknowledgements.

Pairing links use the same canonical `ghostid://link/v1/<base64url>` value for QR and clipboard
transport. All schemas reject unknown fields. `IdentityTransferDtoSchema` deliberately excludes
device-owned state such as last access, active selection, and auto-lock preferences.

The package contains no networking or private-key implementation. Application-layer key agreement,
SAS derivation, envelope encryption, and acknowledgement authentication remain client concerns.
