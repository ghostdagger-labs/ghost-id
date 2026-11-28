# GhostID — Implementation Specification

> Integration ownership: the framework-neutral core experience coordinator owns standard identity navigation and prerequisite flows; Vue renders it through `GhostIdExperience` / `useGhostIdExperience`. Applications own route/dialog placement and handle typed outcomes. Existing individual flows/screens remain supported. Requests are fixed per instance; one active experience leases a client. Success screens await acknowledgement, explicit targets remain fixed, and closing a surface leaves the client alive. See [the ownership decision](adr/0004-identity-experience-ownership.md). The design-prototype HTML remains a visual reference.

_Document 3 of 3. Audience: an engineer or AI agent implementing GhostID in TypeScript against Kaspa. Normative. Defines package architecture, cryptographic contracts, the peer-to-peer wire protocol, identity management, lifecycle rules, and the test plan. RFC 2119 keywords apply._

---

## 1. Constraints and resolved decisions

### 1.1 Constraints

- **Environment:** browser / client only, distributed as an installable **npm/bun package**. No trusted backend. Uses Web Crypto, WebRTC, and IndexedDB plus a small set of audited libraries (§12).
- **As peer-to-peer as possible.** The device-to-device data path is **WebRTC**; only a **minimal, untrusted signaling step** introduces the peers (§7).
- **Standards:** identities are **BIP-39** mnemonics (English, 12/24 words), derived via **BIP-32**, with a **BIP-44** path for Kaspa.
- **Layering (load-bearing):** the identity vault is **chain-agnostic**; all Kaspa specifics sit behind a `BlockchainAdapter`.
- **Headless UI:** all logic is framework-agnostic; UI bindings are thin (Document 2). Vue first, React later.
- **Threat boundary:** `docs/security-threat-model.md` and `docs/protocol-v1.md` are normative v1 companions. Signaling, STUN, and TURN are untrusted infrastructure.

### 1.2 Resolved decisions (normative)

| #   | Decision                                                                                     | Rationale                                                                                       |
| --- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | Pairing key agreement uses **X25519** (`@noble/curves`).                                     | Misuse-resistant; identical in browser and Bun. Distinct from Kaspa's secp256k1 identity keys.  |
| 2   | **No PIN.** The word-SAS is the sole pairing authenticator.                                  | The out-of-band share key already scopes the session; a relay-checked PIN gave false assurance. |
| 3   | The keystore encrypts **raw BIP-39 entropy**, reconstructing the mnemonic on demand.         | Less long-lived secret-string handling.                                                         |
| 4   | Single keystore format: **GhostID keystore v1** (Argon2id + AES-256-GCM). No legacy decoder. | New package.                                                                                    |
| 5   | Linking **clones** the full identity. Session-scoped "limited device" mode deferred.         | Matches sovereignty goal.                                                                       |
| 6   | SAS = **4 words** from the BIP-39 English wordlist (~44 bits), from the pairing transcript.  | Words compare more accurately than digits.                                                      |

---

## 2. Package architecture

```mermaid
graph TB
  subgraph core["@ghostdagger/ghostid-core (framework-agnostic TS)"]
    VAULT[Identity vault: model, keystore v1, IndexedDB, management, lock lifecycle]
    SM[Flow state machines]
    PAIR[Authenticated pairing: X25519 commitment + word-SAS]
    ENV[Identity transfer envelope]
    XPORT[Transport: WebRTC + signaling client]
    ADP[BlockchainAdapter interface]
  end
  KAS["@ghostdagger/ghostid-kaspa (Kaspa adapter, WASM SDK)"]
  UI["@ghostdagger/ghostid-ui-contract (theme + content contract)"]
  PROTO["@ghostdagger/ghostid-signaling-protocol (wire schemas + pairing-link codec)"]
  VUE["@ghostdagger/ghostid-vue (headless composables + components, may use Reka UI)"]
  THEME["@ghostdagger/ghostid-theme-ghost (official preset + opt-in CSS)"]
  SIGNAL["services/signaling (untrusted Bun WebSocket relay)"]
  KAS -. implements .-> ADP
  XPORT --> PROTO
  SIGNAL --> PROTO
  VUE --> core
  VUE --> UI
  KAS -. presentation .-> UI
  THEME --> UI
  THEME -. styles .-> VUE
```

- **`@ghostdagger/ghostid-core`** — all logic; no framework, no brand styling; browser APIs only (Web Crypto, WebRTC, IndexedDB); test under Bun.
- **`@ghostdagger/ghostid-kaspa`** — the Kaspa `BlockchainAdapter`; the only chain-specific code.
- **`@ghostdagger/ghostid-ui-contract`** — framework- and chain-neutral theme/content types, default copy, template formatting, and deterministic content merging.
- **`@ghostdagger/ghostid-vue`** — headless composables (`useIdentities`, `useCreateIdentity`, `useRestoreIdentity`, `useUnlock`, `useShareIdentity`, `useJoinIdentity`, `useIdentity`) and headless components; MAY build on Reka UI. Styling is the consumer's (Document 2 §3).
- **`@ghostdagger/ghostid-theme-ghost`** — the official `ghostTheme` preset and complete layered stylesheet. Community themes share the same two-entry-point shape.
- **`@ghostdagger/ghostid-signaling-protocol`** — strict, versioned link and relay schemas shared by the client and reference relay; no vault or secret logic.
- **`services/signaling`** — separately deployable, in-memory Bun relay. It is replaceable and outside the cryptographic trust boundary.
- The vault never imports chain or transport types; UI never holds authorization logic.

### 2.1 Developer configuration surface

At minimum: required reverse-domain `appId`; signaling relay URL(s); ICE servers (STUN, optional TURN); Kaspa network + adapter; keystore Argon2id params (with floor and ceiling enforcement); **default auto-lock policy** (§9) and optional auto-lock **triggers** (`lockOnHidden`, `lockOnNavigateAway`); default mnemonic length (12/24); SAS word count (default 4, range 4–8); which **public addresses** to surface in the public profile (which accounts/indices). Linking configuration is optional at client construction, but starting a linking flow without it fails explicitly. Other fields have safe defaults.

---

## 3. Identity model

Chain-agnostic, derived from the BIP-39 mnemonic's BIP-32 master node. **What is cleartext vs. encrypted is a deliberate contract:** only the entropy is encrypted; everything needed to _identify and display_ an identity is cleartext, so the selector, unlock, and overview screens work **without unlocking**.

```ts
type Identity = {
  id: string; // "identity_" + full uppercase SHA-256(compressed BIP-32 master public key)
  fingerprint: string; // 8-hex BIP-32 root fingerprint, uppercase; DISPLAY ONLY
  publicKey: string; // 33-byte compressed master public key, hex (chain-neutral)
  label: string; // user-set name, e.g. "Main Wallet" — cleartext, set at creation/restore
  metadata: JsonObject; // cleartext, JSON-safe, canonical serialized size <= 16 KiB
  createdAt: string; // ISO-8601 UTC
  lastAccess?: string; // ISO-8601 UTC — drives "last used" ordering and default boot target
};

type PublicProfile = {
  // cleartext, non-sensitive, shown pre-unlock
  addresses: { chainId: string; address: string }[]; // SPECIFIC derived addresses only — never an xpub (§8.5)
};

type AutoLockPolicy = {
  mode: "duration" | "never";
  durationMs?: number;
  resetOnActivity?: boolean;
};

type StoredIdentity = Identity & {
  keystore: string; // GhostID keystore v1 — encrypts BIP-39 ENTROPY only (§4)
  publicProfile?: PublicProfile;
  autoLock?: AutoLockPolicy; // optional per-identity override of the app default (§9)
};

type DerivedPublicData = { publicKey: Uint8Array; address: string; path: string };
```

- **Cleartext (in the record):** `id`, `fingerprint`, `publicKey`, `label`, timestamps, `publicProfile`, `autoLock`, `metadata`.
- **Encrypted (inside `keystore`):** the BIP-39 entropy only. Decrypted entropy/seed and adapter-private key bytes live only in bounded memory and are cleared on lock (§10.4); private keys are never part of a public return value.
- **IndexedDB:** app-scoped database `GhostIDDB:<appId>`, version 1, stores `identities` (key path `id`) and `settings`. Link import uses add/reject semantics and MUST NOT overwrite. Same-seed restore verifies the full master public key and deliberately replaces only the keystore plus explicitly edited identity-owned fields (§8.4).
- **Boot selection:** an explicitly selected identity is stored in `settings` and wins on the next boot. If that setting is absent or stale, fall back to the identity with the greatest `lastAccess`; when neither exists, present the selection list.

---

## 4. GhostID keystore v1

Argon2id (memory-hard KDF) + AES-256-GCM (AEAD). No separate HMAC, no key reuse, constant-time tag verification.

```ts
type KeystoreV1 = {
  version: 1;
  id: string; // strong identity ID
  publicKey: string; // compressed BIP-32 master public key, uppercase hex
  kdf: {
    fn: "argon2id";
    memKiB: number;
    iterations: number;
    parallelism: number;
    salt: string; /*b64url*/
  };
  cipher: {
    fn: "aes-256-gcm";
    nonce: string /*b64url,12B*/;
    ciphertext: string; /*b64url, tag appended*/
  };
};
```

**Encrypt:** NFC-normalize the password without trimming; Argon2id(password UTF-8, random 16-byte salt, params) → 32-byte key → AES-256-GCM key (non-extractable) → encrypt the **raw BIP-39 entropy** with a random 12-byte nonce. AAD MUST authenticate RFC-8785 canonical JSON of the complete public header: `version` + `id` + `publicKey` + `kdf` + `cipher.fn` + `cipher.nonce`; only `cipher.ciphertext` is omitted. Base64url is unpadded.
**Decrypt (strict):** validate the complete bounded header, canonical encodings, exact salt/nonce/ciphertext sizes, algorithm names, and parameter range **before** deriving; re-derive; AES-GCM decrypt with identical AAD; reconstruct and checksum-validate the mnemonic; then re-derive and compare both the strong identity ID and full master public key before exposing an unlocked session.
**Parameters:** `19456 ≤ memKiB ≤ 262144`, `2 ≤ iterations ≤ 10`, `1 ≤ parallelism ≤ 4`. Default `memKiB = 65536`, `iterations = 3`, `parallelism = 1`, tuned to ~250–500 ms; stored in the header. Argon2 runs in a dedicated, one-operation worker which is terminated after use.

---

## 5. Password policy

NFC-normalize without trimming; allow spaces; reject control characters; require at least 12 Unicode code points, at most 256 UTF-8 bytes, and an offline zxcvbn score ≥ 3. Confirm-match compares normalized values. No network breach matcher is permitted. Submits are idempotent.

---

## 6. Kaspa chain adapter (`@ghostdagger/ghostid-kaspa`)

```ts
interface SecretInput {
  readonly bytes: Uint8Array; // owned copy of raw BIP-39 entropy
  dispose(): void; // idempotently zero the owned bytes
}
interface DerivedPublicData {
  readonly publicKey: Uint8Array;
  readonly address: string;
  readonly path: string;
}
interface BlockchainAdapter {
  readonly chainId: string; // "kaspa:mainnet" | "kaspa:testnet-10"
  derivePublic(
    secret: SecretInput,
    opts?: { account?: number; index?: number }
  ): Promise<DerivedPublicData>;
  signMessage(
    secret: SecretInput,
    message: Uint8Array,
    opts?: { account?: number; index?: number }
  ): Promise<string>; // KIP-5
  verifyMessage(publicKey: Uint8Array, message: Uint8Array, signature: string): Promise<boolean>;
}
```

- **Path:** BIP-44, Kaspa coin type `111111` → `m/44'/111111'/0'/0/<index>`.
- **Scheme:** Schnorr over secp256k1; Kaspa bech32-style addresses (`kaspa:` / `kaspatest:`), version-0 address encoding the x-only public key.
- **Implementation:** pinned official Rusty Kaspa v2.0.1 `web/kaspa-core` artifact, lazy-loaded as a separate WASM asset. Its tag, license, provenance, and SHA-256 digest are shipped with the package. Do not hand-roll KIP-5.
- The vault creates and disposes an owned entropy input for every adapter call. The adapter derives chain private keys internally as `Uint8Array` values, zeroes them where the upstream SDK permits, and never returns them.
- Keep all Kaspa-specific types inside this module.

---

## 7. Device-link protocol (peer-to-peer)

Transports an encrypted identity-owned transfer record from an authenticated **admin** to a **joiner**, peer-to-peer over WebRTC, introduced by an untrusted signaling relay. `docs/protocol-v1.md` defines the exact encodings.

### 7.1 Transport model

- **Data path — WebRTC DataChannel** (DTLS): direct when NAT allows; via **TURN** (still DTLS-encrypted, still carrying our envelope) otherwise.
- **Signaling — untrusted WebSocket relay:** brokers session join and offer/answer/ICE; self-hostable, swappable, holds nothing, sees no secrets; binds each socket to one session/role and enforces role authorization on the relay.
- **NAT traversal — STUN** for discovery; **TURN** optional fallback.
- **Fallback:** ciphertext-over-signaling is reserved but not implemented in v1; WebRTC-unavailable clients fail honestly and tear down.

**Design invariant — transport-independent security:** the authenticated pairing (§7.2) and identity envelope (§7.3) provide confidentiality, integrity, and authentication at the application layer; they do not depend on WebRTC/DTLS or on trusting any signaling/STUN/TURN infrastructure.

### 7.2 Authenticated pairing (X25519 commitment + word-SAS)

```mermaid
sequenceDiagram
    participant Admin
    participant Signal as Signaling (untrusted)
    participant Joiner
    Note over Admin: X25519 ephemeral (aPub/aPriv)
    Admin->>Signal: create session
    Note over Admin: self-contained link = session + join capability + signaling + SHA256(aPub)
    Admin-->>Joiner: QR / text (OUT OF BAND)
    Note over Joiner: X25519 ephemeral (jPub/jPriv)
    Joiner->>Signal: join { jPub, name, app }
    Signal->>Admin: joiner joined { jPub, name, app }
    Admin->>Signal: reveal { aPub } + WebRTC offer
    Signal->>Joiner: { aPub } + offer
    Note over Joiner: verify SHA256(aPub) == aCommit  (else ABORT)
    Joiner->>Signal: answer + ICE
    Note over Admin,Joiner: DataChannel opens (DTLS)
    Note over Admin,Joiner: SAS = BIP-39 words from length-framed transcript including DTLS fingerprints
    Note over Admin,Joiner: human compares SAS words on both screens
```

- `aCommit` rides the QR (out of band), so the relay cannot substitute the admin key undetected.
- The QR and clipboard carry the identical `ghostid://link/v1/<payload>` value. A short relay lookup code is not a v1 format.
- The SAS MUST bind the session, app ID, X25519 keys, and both DTLS fingerprints using the length-framed transcript in `docs/protocol-v1.md`.
- Both users affirm all words. Admin approval and transfer remain disabled until both confirmations are received. Malformed public keys and an all-zero X25519 shared secret abort.

### 7.3 Identity transfer envelope (over the DataChannel)

ECDH(X25519) → independently domain-separated HKDF-SHA256 control and transfer keys → AES-256-GCM over the identity-owned transfer DTO, random 12-byte IV, RFC-8785 canonical AAD.

```ts
type EncryptedIdentityEnvelope = {
  v: 1;
  type: "ghostid.identity.transfer";
  algorithm: "X25519-HKDF-SHA256-AES-256-GCM";
  senderPublicKey: { encoding: "raw-base64url"; publicKey: string }; // aPub
  recipientPublicKey: { encoding: "raw-base64url"; publicKey: string }; // must equal jPub
  iv: string;
  ciphertext: string;
  aad: {
    v: 1;
    sessionId: string;
    appId: string;
    transcriptDigest: string;
    transferId: string;
    senderPublicKey: string;
    recipientPublicKey: string;
    adminDtlsFingerprint: string;
    joinerDtlsFingerprint: string;
    payloadType: "ghostid.identity.transfer";
  };
};
```

Joiner MUST verify `recipientPublicKey === jPub` before decrypting, then decrypt, strictly validate, and durably import as locked. Transfer fields exclude `lastAccess`, selection/unlocked state, and `autoLock`. Existing IDs yield `IDENTITY_EXISTS`, never overwrite.

### 7.4 Two independent encryption layers

The transferred `StoredIdentity.keystore` is **still password-encrypted**; the transport never sees the password; the joiner unlocks with the **original** password. Compromising the transport key alone yields only a password-locked keystore.

### 7.5 Completion & clone semantics

Relay routing confirmation is **not** proof of import. Admin success requires a control-key-authenticated acknowledgement binding the transfer ID and ciphertext digest after durable validated import. Joiner unlock happens after session completion and is not part of the admin success barrier. A successful link makes the joiner a full independent holder; no built-in revocation (decision 5).

---

## 8. Identity management & vault API

The vault exposes read/lifecycle/management/auto-lock operations. **Reads and rename never decrypt the keystore;** password-bearing operations do.

```ts
interface Vault {
  // reads — cleartext only, no unlock
  listIdentities(): Promise<IdentitySummary[]>; // sorted by lastAccess desc
  getIdentity(id: string): Promise<IdentitySummary>;

  // lifecycle
  createIdentity(i: {
    mnemonic?: string;
    wordCount?: 12 | 24;
    label: string;
    password: string;
  }): Promise<StoredIdentity>;
  restoreIdentity(i: {
    mnemonic: string;
    label?: string;
    password: string;
  }): Promise<StoredIdentity>;
  importIdentity(i: IdentityTransferV1): Promise<StoredIdentity>; // add/reject, imported locked
  selectIdentity(id: string): Promise<void>;
  unlock(id: string, password: string): Promise<void>; // derive keys, update lastAccess, populate publicProfile, arm auto-lock
  lock(id?: string): Promise<void>;

  // management
  renameIdentity(id: string, label: string): Promise<void>; // cleartext put; NO decrypt
  changePassword(id: string, current: string, next: string): Promise<void>;
  revealMnemonic(id: string, password: string): Promise<string>; // ALWAYS requires password; transient
  deleteIdentity(id: string): Promise<void>; // explicit removal

  // auto-lock
  setAutoLockPolicy(policy: AutoLockPolicy, id?: string): Promise<void>; // id omitted => app default
  clearAutoLockOverride(id: string): Promise<void>;
  getEffectiveAutoLock(id: string): AutoLockPolicy;
}

type IdentitySummary = Pick<
  Identity,
  "id" | "label" | "fingerprint" | "publicKey" | "createdAt" | "lastAccess"
> & { publicProfile?: PublicProfile; autoLock?: AutoLockPolicy; locked: boolean };
```

### 8.1 Create / restore

- `createIdentity` generates (or accepts) a BIP-39 mnemonic, derives entropy, writes keystore v1 under `password`, populates `publicProfile`, persists, selects, and finishes unlocked. A generated duplicate fails rather than overwriting.
- `restoreIdentity` reaches the same saved-and-unlocked end state. All derivation and validation complete before an existing record is replaced.

### 8.2 Rename

`renameIdentity` updates the cleartext `label` and `put`s the record. It MUST NOT decrypt the keystore and MUST NOT require the password. Emits `IDENTITY_RENAMED`.

### 8.3 Change password

`changePassword` decrypts the entropy with `current`, re-encrypts it under `next` into a new keystore v1, and `put`s the record. The identity `id`, `publicProfile`, and `label` are unchanged. Any AEAD authentication failure yields the same `UNLOCK_FAILED` result used by ordinary unlock. Emits `PASSWORD_CHANGED`. Linked devices are independent — each keeps its own keystore/password; changing one does not affect another.

### 8.4 Reveal seed, and forgot-password reset

- `revealMnemonic` decrypts the entropy with the supplied `password` and reconstructs the mnemonic. It **MUST require a fresh password every time, even when the identity is currently unlocked** (highest-consequence read). The returned phrase is transient: the caller MUST clear it after display; the vault MUST NOT log or persist it and MUST NOT emit any event carrying it (it MAY emit a value-free `SEED_REVEALED` audit signal). Wrong passwords and valid-looking ciphertext corruption both yield `UNLOCK_FAILED`.
- **Forgot-password = restore.** There is no password reset without the seed. When `restoreIdentity` derives an existing ID, it MUST also compare the full master public key, then replace only the keystore and an explicitly supplied label. It preserves `createdAt`, metadata, public profile, and local auto-lock override. Document 2 wires "Forgot password?" → `RestoreSeed`.

### 8.5 Public profile (address without unlocking)

`publicProfile` is populated whenever keys are derived (create/restore/unlock) by asking the adapter for the receive address at the configured path(s). It MUST store **specific derived addresses only, never an account xpub** — an xpub at rest would let anyone reading the device enumerate the entire address tree. If the app surfaces multiple accounts/indices, store those specific addresses.

---

## 9. Auto-lock

- **Policy** is `AutoLockPolicy` (§3). The **app config** supplies a default; each identity MAY store an override in its cleartext record.
- **Effective policy** = identity override ?? app default. `getEffectiveAutoLock(id)` resolves it.
- **Behavior:** on `unlock`, if `mode === "duration"`, the **core** arms a timer for `durationMs` (owned by core, not the UI — this fixes a prior bug where expiry metadata was set but no timer ran). If `resetOnActivity`, the timer resets on registered activity signals. On expiry, the core calls `lock(id)` — clearing entropy and `Keys` and emitting `LOCKED`. `mode === "never"` arms no timer.
- **Optional triggers** (app config flags): `lockOnHidden` locks on `document.visibilitychange` → hidden; `lockOnNavigateAway` locks on app navigation away. Both call `lock()`.
- **API:** `setAutoLockPolicy(policy, id?)` persists the app default in `settings` (id omitted) or a per-identity override (cleartext `put`); `clearAutoLockOverride(id)` restores inheritance. `recordActivity()` resets an eligible active timer. The UI surfaces this via `AutoLockSettings` (Document 2 §5.4).

---

## 10. Lifecycle and hygiene

- **10.1** Deterministic state machines (Document 2 §5); no state leak across re-mounts.
- **10.2** Identity switch awaited before password entry.
- **10.3** Distinct errors (§11), subject to the non-oracle rule.
- **10.4** Clear entropy/mnemonic, password inputs, and pairing secrets on every success/cancel/back/error/teardown. Auto-lock (§9) clears in-memory secrets on expiry. Prefer `Uint8Array` for raw key/entropy material and zero it; never log secrets; keep them out of reactive/persistent state.
- **10.5** Explicit listener ownership: subscribe on mount, initialize from a current-state snapshot, unsubscribe on teardown.

---

## 11. Events & error taxonomy

**Events:** `IDENTITY_CREATED`, `IDENTITY_IMPORTED` (via link), `IDENTITY_RENAMED`, `IDENTITY_SWITCHED`, `PASSWORD_CHANGED`, `UNLOCKED`, `LOCKED`, and an optional value-free `SEED_REVEALED`. No event ever carries the seed, entropy, password, or private keys.

| Code                                                       | Meaning                                                       | Non-oracle note                    |
| ---------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------- |
| `MNEMONIC_INVALID` / `PASSWORD_WEAK` / `PASSWORD_MISMATCH` | Input validation.                                             | safe                               |
| `UNLOCK_FAILED`                                            | Wrong password or keystore integrity failure (local login).   | single generic message             |
| `KEYSTORE_MALFORMED`                                       | Bad header / params below floor / unknown algorithm.          | generic "can't read identity file" |
| `IDENTITY_EXISTS` / `IDENTITY_BINDING_MISMATCH`            | Link collision or decrypted material not bound to its record. | never overwrite; abort             |
| `LINKING_NOT_CONFIGURED`                                   | Relay or ICE configuration absent.                            | safe configuration error           |
| `ADAPTER_MISSING` / `DERIVATION_FAILED`                    | No adapter / derivation failed.                               | distinct from password             |
| `PAIR_COMMITMENT_MISMATCH` / `PAIR_SAS_REJECTED`           | Pairing authentication failed.                                | abort; possible signaling MITM     |
| `SIGNALING_FAILED` / `WEBRTC_FAILED`                       | Session join / peer connection failure.                       | tear down                          |
| `ENVELOPE_RECIPIENT_MISMATCH` / `ENVELOPE_DECRYPT_FAILED`  | Envelope binding / auth failure.                              | abort                              |
| `LINK_IMPORT_FAILED`                                       | Local import after decrypt failed.                            | failure, not success               |
| `TIMEOUT`                                                  | Any waiting state expired.                                    | tear down                          |

---

## 12. Dependencies (audited, minimal)

`@scure/bip39` + `@scure/bip32` (BIP-39/32, wordlist for SAS); `@noble/curves` (X25519); `@noble/hashes` (SHA-256, HKDF); `hash-wasm` (Argon2id worker); `@zxcvbn-ts/*` (offline strength); Web Crypto (AES-GCM); the pinned official Kaspa WASM artifact; native WebRTC + WebSocket; strict shared signaling schemas. Do not hand-roll AEAD, HKDF, or curve math.

---

## 13. Test plan (security negatives are release-gating)

**Keystore (KAT):** `KV-1` entropy round-trips, mnemonic reconstructs and validates; `KV-2` wrong password → `UNLOCK_FAILED`, no leak; `KV-3` header/identity-binding tamper → AAD/auth failure; `KV-4` params outside the allowed range reject before derivation; `KV-5` record/keystore swap → `IDENTITY_BINDING_MISMATCH`.

**Kaspa adapter (KAT):** `KAS-1` fixed mnemonic → fixed `m/44'/111111'/0'/0/0` address; `KAS-2` KIP-5 sign→verify succeeds, fails on tampered message/signature/key.

**Pairing & transfer:** `PT-1` full WebRTC link (both SAS confirmations → approve → decrypt → durable locked import → authenticated ACK; subsequent local unlock uses original password); `PT-2` two layers (transport-key intercept yields only a password-locked keystore); `PT-3` forced-TURN path succeeds identically and proves a relay candidate was selected while TURN sees only ciphertext.

**Pairing & transfer — security negatives (release-gating):**

- `SEC-1` **Signaling MITM, admin key swapped:** joiner → `PAIR_COMMITMENT_MISMATCH`, aborts. _(headline)_
- `SEC-2` **Signaling MITM, uncommitted joiner key or transcript view substituted:** both peers reach comparison with different SAS words; rejection → `PAIR_SAS_REJECTED`. The honest out-of-band link and its admin-key commitment are not modified. _(headline)_
- `SEC-3` Envelope tamper → `ENVELOPE_DECRYPT_FAILED`. `SEC-4` replay to different joiner → `ENVELOPE_RECIPIENT_MISMATCH`. `SEC-5` cross-session replay → decrypt fails.
- `SEC-6` Intermediary-visibility: assert only public keys, connection metadata, and ciphertext ever appear to signaling/TURN — never seed, entropy, password, keystore plaintext, or symmetric keys.

**Identity management:**

- `MG-1` `renameIdentity` updates the cleartext label with **no keystore decryption and no password** (assert keystore bytes unchanged).
- `MG-2` `changePassword`: after change, old password fails, new works, `id`/`publicProfile`/`label` unchanged; a separately-linked copy still opens with its own (old) password.
- `MG-3` `revealMnemonic` requires a password **even when unlocked**; wrong password or valid-looking ciphertext corruption → `UNLOCK_FAILED`; returned mnemonic matches; value is not logged/persisted and no event carries it.
- `MG-4` `publicProfile` exposes an address pre-unlock and stores a **specific address, not an xpub** (assert format/shape).
- `MG-5` Auto-lock: `duration` fires → `LOCKED` and secrets cleared; `never` arms no timer; per-identity override beats app default; `resetOnActivity` resets; optional `lockOnHidden`/`lockOnNavigateAway` trigger lock.
- `MG-6` Forgot-password/restore: same seed + new password overwrites the keystore (old password no longer unlocks), `id` unchanged, existing `label` preserved unless changed.

**Boot & selection:** `BS-1` last-used identity is the default unlock target; `BS-2` "All identities" reaches the list with Create/Restore/Link; `BS-3` zero identities → Welcome.

**Lifecycle & robustness:** `LC-1` switch awaited before password entry; `LC-2` every exit clears secrets; `LC-4` no listener accumulation; `RB-1` malformed keystore/non-UTF-8/unknown version → clean rejection; `RB-2` malformed share key/envelope/SDP → inline error, torn down.

**Release gate:** all `SEC-*` MUST pass; `SEC-1`/`SEC-2` failing open is release-blocking.
