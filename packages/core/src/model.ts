import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";

import { GhostIdError } from "./errors.js";
import { getKeystoreBinding } from "./keystore.js";
import type {
  AutoLockPolicy,
  IdentitySummary,
  IdentityTransferDto,
  JsonValue,
  PublicAddress,
  PublicProfile,
  StoredIdentity
} from "./types.js";
import {
  FINGERPRINT_PATTERN,
  IDENTITY_ID_PATTERN,
  MASTER_PUBLIC_KEY_PATTERN,
  MAX_TRANSFER_BYTES,
  assertIsoTimestamp,
  canonicalizeJson,
  deepClone,
  deepFreeze,
  fromHex,
  isWellFormedUnicode,
  isPlainRecord,
  normalizeLabel,
  toHex,
  utf8,
  validateMetadata
} from "./utils.js";

export const DEFAULT_AUTO_LOCK_POLICY: AutoLockPolicy = Object.freeze({
  mode: "duration",
  durationMs: 15 * 60 * 1000,
  resetOnActivity: true
});

function assertDataRecord(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[],
  code: "CONFIG_INVALID" | "TRANSFER_INVALID"
): asserts value is Record<string, unknown> {
  if (!isPlainRecord(value)) throw new GhostIdError(code);
  const allowedKeys = new Set(allowed);
  const keys = Reflect.ownKeys(value);
  for (const key of keys) {
    if (typeof key !== "string" || !allowedKeys.has(key)) throw new GhostIdError(code);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      throw new GhostIdError(code);
    }
  }
  if (required.some((key) => !Object.prototype.hasOwnProperty.call(value, key))) {
    throw new GhostIdError(code);
  }
}

export function validateAutoLockPolicy(policy: AutoLockPolicy): AutoLockPolicy {
  assertDataRecord(policy, ["mode", "durationMs", "resetOnActivity"], ["mode"], "CONFIG_INVALID");
  if (policy.mode === "never") {
    assertDataRecord(policy, ["mode"], ["mode"], "CONFIG_INVALID");
    return Object.freeze({ mode: "never" });
  }
  assertDataRecord(
    policy,
    ["mode", "durationMs", "resetOnActivity"],
    ["mode", "durationMs", "resetOnActivity"],
    "CONFIG_INVALID"
  );
  if (
    policy.mode !== "duration" ||
    !Number.isSafeInteger(policy.durationMs) ||
    policy.durationMs < 1_000 ||
    policy.durationMs > 2_147_483_647 ||
    typeof policy.resetOnActivity !== "boolean"
  ) {
    throw new GhostIdError("CONFIG_INVALID");
  }
  return Object.freeze({
    mode: "duration",
    durationMs: policy.durationMs,
    resetOnActivity: policy.resetOnActivity
  });
}

function validatePublicAddress(value: unknown): PublicAddress {
  assertDataRecord(
    value,
    ["chainId", "address", "account", "index"],
    ["chainId", "address"],
    "TRANSFER_INVALID"
  );
  if (
    typeof value.chainId !== "string" ||
    !isWellFormedUnicode(value.chainId) ||
    value.chainId.length === 0 ||
    value.chainId.length > 128 ||
    typeof value.address !== "string" ||
    !isWellFormedUnicode(value.address) ||
    value.address.length === 0 ||
    value.address.length > 512 ||
    /^(xpub|tpub|ypub|zpub)/iu.test(value.address)
  ) {
    throw new GhostIdError("TRANSFER_INVALID");
  }
  for (const field of ["account", "index"] as const) {
    const item = value[field];
    if (
      item !== undefined &&
      (typeof item !== "number" || !Number.isSafeInteger(item) || item < 0 || item > 0x7fffffff)
    ) {
      throw new GhostIdError("TRANSFER_INVALID");
    }
  }
  return Object.freeze({
    chainId: value.chainId,
    address: value.address,
    ...(value.account === undefined ? {} : { account: value.account as number }),
    ...(value.index === undefined ? {} : { index: value.index as number })
  });
}

export function validatePublicProfile(value: unknown): PublicProfile | undefined {
  if (value === undefined) return undefined;
  assertDataRecord(value, ["addresses"], ["addresses"], "TRANSFER_INVALID");
  if (!Array.isArray(value.addresses) || value.addresses.length > 64) {
    throw new GhostIdError("TRANSFER_INVALID");
  }
  const addresses = value.addresses.map(validatePublicAddress);
  const unique = new Set(
    addresses.map(({ chainId, account = 0, index = 0 }) => `${chainId}:${account}:${index}`)
  );
  if (unique.size !== addresses.length) throw new GhostIdError("TRANSFER_INVALID");
  return deepFreeze({ addresses });
}

function expectedFingerprint(publicKey: string): string {
  return toHex(ripemd160(sha256(fromHex(publicKey))).slice(0, 4));
}

function expectedIdentityId(publicKey: string): string {
  return `identity_${toHex(sha256(fromHex(publicKey)))}`;
}

export function validateStoredIdentity(input: StoredIdentity): StoredIdentity {
  assertDataRecord(
    input,
    [
      "id",
      "fingerprint",
      "publicKey",
      "label",
      "metadata",
      "createdAt",
      "lastAccess",
      "keystore",
      "publicProfile",
      "autoLock"
    ],
    ["id", "fingerprint", "publicKey", "label", "metadata", "createdAt", "keystore"],
    "TRANSFER_INVALID"
  );
  if (
    !IDENTITY_ID_PATTERN.test(input.id) ||
    !FINGERPRINT_PATTERN.test(input.fingerprint) ||
    !MASTER_PUBLIC_KEY_PATTERN.test(input.publicKey) ||
    expectedIdentityId(input.publicKey) !== input.id ||
    expectedFingerprint(input.publicKey) !== input.fingerprint
  ) {
    throw new GhostIdError("TRANSFER_INVALID");
  }
  const binding = getKeystoreBinding(input.keystore);
  if (binding.id !== input.id || binding.publicKey !== input.publicKey) {
    throw new GhostIdError("IDENTITY_BINDING_MISMATCH");
  }
  const label = normalizeLabel(input.label);
  if (label !== input.label) throw new GhostIdError("TRANSFER_INVALID");
  assertIsoTimestamp(input.createdAt);
  if (input.lastAccess !== undefined) assertIsoTimestamp(input.lastAccess);
  const metadata = validateMetadata(input.metadata);
  const publicProfile = validatePublicProfile(input.publicProfile);
  const autoLock = input.autoLock ? validateAutoLockPolicy(input.autoLock) : undefined;
  return deepFreeze({
    id: input.id,
    fingerprint: input.fingerprint,
    publicKey: input.publicKey,
    label,
    metadata,
    createdAt: input.createdAt,
    ...(input.lastAccess ? { lastAccess: input.lastAccess } : {}),
    keystore: input.keystore,
    ...(publicProfile ? { publicProfile } : {}),
    ...(autoLock ? { autoLock } : {})
  });
}

export function validateTransferDto(input: IdentityTransferDto): IdentityTransferDto {
  assertDataRecord(
    input,
    [
      "v",
      "id",
      "fingerprint",
      "publicKey",
      "label",
      "metadata",
      "createdAt",
      "keystore",
      "publicProfile"
    ],
    ["v", "id", "fingerprint", "publicKey", "label", "metadata", "createdAt", "keystore"],
    "TRANSFER_INVALID"
  );
  if (input.v !== 1) throw new GhostIdError("TRANSFER_INVALID");
  const stored = validateStoredIdentity({
    id: input.id,
    fingerprint: input.fingerprint,
    publicKey: input.publicKey,
    label: input.label,
    metadata: input.metadata,
    createdAt: input.createdAt,
    keystore: input.keystore,
    ...(input.publicProfile ? { publicProfile: input.publicProfile } : {})
  });
  const dto: IdentityTransferDto = {
    v: 1,
    id: stored.id,
    fingerprint: stored.fingerprint,
    publicKey: stored.publicKey,
    label: stored.label,
    metadata: stored.metadata,
    createdAt: stored.createdAt,
    keystore: stored.keystore,
    ...(stored.publicProfile ? { publicProfile: stored.publicProfile } : {})
  };
  if (utf8(canonicalizeJson(dto as unknown as JsonValue)).byteLength > MAX_TRANSFER_BYTES) {
    throw new GhostIdError("TRANSFER_INVALID");
  }
  return deepFreeze(dto);
}

export function toTransferDto(identity: StoredIdentity): IdentityTransferDto {
  return validateTransferDto({
    v: 1,
    id: identity.id,
    fingerprint: identity.fingerprint,
    publicKey: identity.publicKey,
    label: identity.label,
    metadata: identity.metadata,
    createdAt: identity.createdAt,
    keystore: identity.keystore,
    ...(identity.publicProfile ? { publicProfile: identity.publicProfile } : {})
  });
}

export function toIdentitySummary(
  identity: StoredIdentity,
  unlockedIdentityId?: string
): IdentitySummary {
  return deepFreeze({
    id: identity.id,
    label: identity.label,
    fingerprint: identity.fingerprint,
    publicKey: identity.publicKey,
    metadata: deepClone(identity.metadata),
    createdAt: identity.createdAt,
    ...(identity.lastAccess ? { lastAccess: identity.lastAccess } : {}),
    ...(identity.publicProfile ? { publicProfile: deepClone(identity.publicProfile) } : {}),
    ...(identity.autoLock ? { autoLock: deepClone(identity.autoLock) } : {}),
    locked: identity.id !== unlockedIdentityId
  });
}

export function sortIdentities(identities: readonly StoredIdentity[]): StoredIdentity[] {
  return [...identities].sort((left, right) => {
    if (left.lastAccess && right.lastAccess) return right.lastAccess.localeCompare(left.lastAccess);
    if (left.lastAccess) return -1;
    if (right.lastAccess) return 1;
    const created = right.createdAt.localeCompare(left.createdAt);
    return created === 0 ? left.id.localeCompare(right.id) : created;
  });
}
