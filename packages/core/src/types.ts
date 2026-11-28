import type { Argon2idDeriver, Argon2idParams } from "./crypto/argon2.js";
import type { GhostIdError } from "./errors.js";
import type { PairingAeadPort } from "./pairing/crypto.js";
import type { PairingRelayPort, PairingRtcPort } from "./pairing/ports.js";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };
export type PublicMetadata = Readonly<Record<string, JsonValue>>;

export interface Identity {
  readonly id: string;
  readonly fingerprint: string;
  readonly publicKey: string;
  readonly label: string;
  readonly metadata: PublicMetadata;
  readonly createdAt: string;
  readonly lastAccess?: string;
}

export interface PublicAddress {
  readonly chainId: string;
  readonly address: string;
  readonly account?: number;
  readonly index?: number;
}

export interface PublicProfile {
  readonly addresses: readonly PublicAddress[];
}

export type AutoLockPolicy =
  | { readonly mode: "never" }
  | {
      readonly mode: "duration";
      readonly durationMs: number;
      readonly resetOnActivity: boolean;
    };

export interface StoredIdentity extends Identity {
  readonly keystore: string;
  readonly publicProfile?: PublicProfile;
  readonly autoLock?: AutoLockPolicy;
}

export interface IdentitySummary extends Pick<
  Identity,
  "id" | "label" | "fingerprint" | "publicKey" | "createdAt" | "lastAccess"
> {
  readonly metadata: PublicMetadata;
  readonly publicProfile?: PublicProfile;
  readonly autoLock?: AutoLockPolicy;
  readonly locked: boolean;
}

/** Identity-owned fields permitted over the device-link transfer. */
export interface IdentityTransferDto {
  readonly v: 1;
  readonly id: string;
  readonly fingerprint: string;
  readonly publicKey: string;
  readonly label: string;
  readonly metadata: PublicMetadata;
  readonly createdAt: string;
  readonly keystore: string;
  readonly publicProfile?: PublicProfile;
}

export interface DerivationOptions {
  readonly account?: number;
  readonly index?: number;
}

export interface SecretInput {
  /** Owned BIP-39 entropy. Adapters MUST NOT retain this view. */
  readonly bytes: Uint8Array;
  dispose(): void;
}

export interface DerivedPublicData {
  readonly publicKey: Uint8Array;
  readonly address: string;
  readonly path: string;
}

/**
 * Adapters receive copies of raw BIP-39 entropy, never mnemonic strings. The
 * caller zeroes its copy after every adapter invocation.
 */
export interface BlockchainAdapter {
  readonly chainId: string;
  derivePublic(secret: SecretInput, options?: DerivationOptions): Promise<DerivedPublicData>;
  signMessage(
    secret: SecretInput,
    message: Uint8Array,
    options?: DerivationOptions
  ): Promise<string>;
  verifyMessage(publicKey: Uint8Array, message: Uint8Array, signature: string): Promise<boolean>;
}

export interface ProfilePath extends DerivationOptions {
  readonly chainId: string;
}

export type SettingMutation =
  | { readonly key: string; readonly value: JsonValue }
  | { readonly key: string; readonly delete: true };

/**
 * Fields which may be updated without replacing the rest of an identity record.
 * Storage adapters apply these changes against the latest durable record in one
 * transaction so a stale same-origin client cannot restore an older keystore.
 */
export interface IdentityRecordPatch {
  /** Optional compare-and-swap guard for operations authorized by a decrypted keystore. */
  readonly expectedKeystore?: string;
  readonly label?: string;
  readonly metadata?: PublicMetadata;
  readonly keystore?: string;
  readonly publicProfile?: PublicProfile;
  readonly lastAccess?: string;
  /** `null` clears a per-identity override; omission leaves it unchanged. */
  readonly autoLock?: AutoLockPolicy | null;
}

export interface PatchIdentityOptions {
  /** Optional setting committed atomically with the identity patch. */
  readonly setting?: { readonly key: string; readonly value: JsonValue };
  readonly signal?: AbortSignal;
}

export type IdentityRecordMerger = (current: StoredIdentity) => StoredIdentity;

export interface IdentityStore {
  initialize(): Promise<void>;
  listIdentities(): Promise<readonly StoredIdentity[]>;
  getIdentity(id: string): Promise<StoredIdentity | undefined>;
  putIdentity(identity: StoredIdentity): Promise<void>;
  /** Atomically updates an existing record and fails rather than inserting a missing identity. */
  updateIdentity(identity: StoredIdentity, signal?: AbortSignal): Promise<void>;
  /**
   * Applies field-level changes to the latest existing record. Implementations
   * must read, compare `expectedKeystore` when supplied, patch, and write within
   * one serializable transaction.
   */
  patchIdentity(
    id: string,
    patch: IdentityRecordPatch,
    options?: PatchIdentityOptions
  ): Promise<StoredIdentity>;
  /**
   * Inserts `fallback` when absent, or synchronously merges against the latest
   * existing record, while committing the accompanying setting atomically.
   */
  mergeIdentityAndSetting(
    fallback: StoredIdentity,
    merge: IdentityRecordMerger,
    setting: { readonly key: string; readonly value: JsonValue },
    signal?: AbortSignal
  ): Promise<StoredIdentity>;
  /** Atomically inserts and fails with IDENTITY_EXISTS when the key is present. */
  addIdentity(identity: StoredIdentity, signal?: AbortSignal): Promise<void>;
  /**
   * Commits an identity and a setting in one durable transaction. `insert`
   * refuses an existing identity, `update` refuses a missing identity, and
   * `upsert` is reserved for the explicit same-seed restore path.
   */
  commitIdentityAndSetting(
    identity: StoredIdentity,
    setting: { readonly key: string; readonly value: JsonValue },
    mode: "insert" | "update" | "upsert",
    signal?: AbortSignal
  ): Promise<void>;
  deleteIdentity(id: string): Promise<void>;
  /** Atomically deletes an identity and updates or clears one setting. */
  deleteIdentityAndMutateSetting(
    id: string,
    setting: SettingMutation,
    signal?: AbortSignal
  ): Promise<void>;
  getSetting<T extends JsonValue>(key: string): Promise<T | undefined>;
  setSetting(key: string, value: JsonValue): Promise<void>;
  deleteSetting(key: string): Promise<void>;
  close(): void;
}

export interface Clock {
  now(): number;
}

export interface Scheduler {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface RandomSource {
  bytes(length: number): Uint8Array;
}

export interface LifecycleEventSource {
  readonly visibilityState?: string;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: EventListener): void;
  removeEventListener(type: "message", listener: EventListener): void;
  close(): void;
}

export interface LinkingConfig {
  readonly relayUrls: readonly string[];
  /** Optional static diagnostics/fallback configuration; relay ICE responses remain authoritative. */
  readonly iceServers?: readonly RTCIceServer[];
  readonly sasWordCount?: number;
  readonly sessionTtlMs?: number;
  readonly appContext?: string;
  readonly deviceName?: string;
  readonly appName?: string;
  readonly relay?: PairingRelayPort;
  readonly rtc?: PairingRtcPort;
  readonly aead?: PairingAeadPort;
  readonly random?: RandomSource;
}

export interface GhostIdConfig {
  readonly appId: string;
  readonly adapters: readonly BlockchainAdapter[];
  readonly defaultChainId: string;
  readonly profilePaths?: readonly ProfilePath[];
  readonly wordCount?: 12 | 24;
  readonly defaultAutoLock?: AutoLockPolicy;
  readonly lifecycle?: {
    readonly lockOnHidden?: boolean;
    readonly lockOnNavigateAway?: boolean;
    readonly source?: LifecycleEventSource;
  };
  readonly linking?: LinkingConfig;
  readonly keystore?: {
    readonly argon2?: Partial<Argon2idParams>;
    readonly deriver?: Argon2idDeriver;
    readonly random?: RandomSource;
  };
  readonly store?: IdentityStore;
  readonly clock?: Clock;
  readonly scheduler?: Scheduler;
  readonly broadcastChannelFactory?: (name: string) => BroadcastChannelLike | undefined;
}

export interface CreateIdentityInput {
  readonly mnemonic?: string;
  readonly wordCount?: 12 | 24;
  readonly label: string;
  readonly password: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface RestoreIdentityInput {
  readonly mnemonic: string;
  readonly label?: string;
  readonly password: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SignMessageInput extends DerivationOptions {
  readonly identityId?: string;
  readonly chainId?: string;
  readonly message: string | Uint8Array;
}

export interface VerifyMessageInput {
  readonly chainId?: string;
  readonly publicKey: Uint8Array;
  readonly message: string | Uint8Array;
  readonly signature: string;
}

export type ClientStatus = "booting" | "ready" | "error" | "disposed";

export interface GhostIdSnapshot {
  readonly status: ClientStatus;
  readonly identities: readonly IdentitySummary[];
  readonly activeIdentityId?: string;
  readonly unlockedIdentityId?: string;
  readonly lastError?: GhostIdError;
  readonly revision: number;
}
