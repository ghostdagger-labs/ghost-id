import type { Argon2idDeriver, Argon2idParams } from "./crypto/argon2.js";
import {
  assertArgon2idParams,
  createDefaultArgon2idDeriver,
  resolveArgon2idParams
} from "./crypto/argon2.js";
import { GhostIdError, isGhostIdError } from "./errors.js";
import {
  CryptoRandomSource,
  deriveIdentityMaterialFromEntropy,
  mnemonicFromEntropy
} from "./mnemonic.js";
import { assertStrongPassword, normalizeExistingPassword } from "./password.js";
import type { JsonValue, RandomSource } from "./types.js";
import {
  IDENTITY_ID_PATTERN,
  MASTER_PUBLIC_KEY_PATTERN,
  base64UrlDecode,
  base64UrlEncode,
  canonicalizeJson,
  isPlainRecord,
  utf8,
  zeroBytes
} from "./utils.js";

export interface KeystoreV1 {
  readonly version: 1;
  readonly id: string;
  readonly publicKey: string;
  readonly kdf: {
    readonly fn: "argon2id";
    readonly memKiB: number;
    readonly iterations: number;
    readonly parallelism: number;
    readonly salt: string;
  };
  readonly cipher: {
    readonly fn: "aes-256-gcm";
    readonly nonce: string;
    readonly ciphertext: string;
  };
}

export interface KeystoreBinding {
  readonly id: string;
  readonly publicKey: string;
}

export interface KeystoreCryptoOptions {
  readonly argon2?: Partial<Argon2idParams>;
  readonly deriver?: Argon2idDeriver;
  readonly random?: RandomSource;
  readonly subtle?: SubtleCrypto;
  readonly signal?: AbortSignal;
}

const exactKeys = (value: Record<string, unknown>, expected: readonly string[]): boolean => {
  const actual = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return (
    actual.length === sortedExpected.length &&
    actual.every((key, index) => key === sortedExpected[index])
  );
};

function malformed(cause?: unknown): GhostIdError {
  return new GhostIdError("KEYSTORE_MALFORMED", { cause });
}

function aborted(): GhostIdError {
  return new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw aborted();
}

export function parseKeystoreV1(serialized: string): KeystoreV1 {
  if (utf8(serialized).byteLength > 64 * 1024) throw malformed();
  let value: unknown;
  try {
    value = JSON.parse(serialized) as unknown;
  } catch (error) {
    throw malformed(error);
  }
  if (!isPlainRecord(value) || !exactKeys(value, ["version", "id", "publicKey", "kdf", "cipher"])) {
    throw malformed();
  }
  if (
    value.version !== 1 ||
    typeof value.id !== "string" ||
    !IDENTITY_ID_PATTERN.test(value.id) ||
    typeof value.publicKey !== "string" ||
    !MASTER_PUBLIC_KEY_PATTERN.test(value.publicKey) ||
    !isPlainRecord(value.kdf) ||
    !isPlainRecord(value.cipher) ||
    !exactKeys(value.kdf, ["fn", "memKiB", "iterations", "parallelism", "salt"]) ||
    !exactKeys(value.cipher, ["fn", "nonce", "ciphertext"]) ||
    value.kdf.fn !== "argon2id" ||
    value.cipher.fn !== "aes-256-gcm" ||
    typeof value.kdf.memKiB !== "number" ||
    typeof value.kdf.iterations !== "number" ||
    typeof value.kdf.parallelism !== "number" ||
    typeof value.kdf.salt !== "string" ||
    typeof value.cipher.nonce !== "string" ||
    typeof value.cipher.ciphertext !== "string"
  ) {
    throw malformed();
  }
  const params = {
    memKiB: value.kdf.memKiB,
    iterations: value.kdf.iterations,
    parallelism: value.kdf.parallelism
  };
  assertArgon2idParams(params);
  const salt = base64UrlDecode(value.kdf.salt);
  const nonce = base64UrlDecode(value.cipher.nonce);
  const ciphertext = base64UrlDecode(value.cipher.ciphertext);
  if (
    salt.byteLength !== 16 ||
    nonce.byteLength !== 12 ||
    (ciphertext.byteLength !== 32 && ciphertext.byteLength !== 48)
  ) {
    throw malformed();
  }
  const material = deriveIdentityMaterialFromPublicKeyHex(value.publicKey);
  if (material !== value.id) throw new GhostIdError("IDENTITY_BINDING_MISMATCH");
  return Object.freeze({
    version: 1,
    id: value.id,
    publicKey: value.publicKey,
    kdf: Object.freeze({
      fn: "argon2id",
      ...params,
      salt: value.kdf.salt
    }),
    cipher: Object.freeze({
      fn: "aes-256-gcm",
      nonce: value.cipher.nonce,
      ciphertext: value.cipher.ciphertext
    })
  });
}

function deriveIdentityMaterialFromPublicKeyHex(publicKey: string): string {
  // SHA-256 is synchronous in the identity module; import lazily avoided here by using
  // the already deterministic helper through a local static import would be clearer.
  // This implementation is replaced below at module evaluation by the noble helper.
  return identityIdFromPublicKey(publicKey);
}

import { sha256 } from "@noble/hashes/sha2.js";
import { fromHex, toHex } from "./utils.js";

function identityIdFromPublicKey(publicKey: string): string {
  return `identity_${toHex(sha256(fromHex(publicKey)))}`;
}

function aadFor(
  keystore: Omit<KeystoreV1, "cipher"> & {
    readonly cipher: Omit<KeystoreV1["cipher"], "ciphertext">;
  }
): Uint8Array {
  const aad: JsonValue = {
    cipher: { fn: keystore.cipher.fn, nonce: keystore.cipher.nonce },
    id: keystore.id,
    kdf: {
      fn: keystore.kdf.fn,
      iterations: keystore.kdf.iterations,
      memKiB: keystore.kdf.memKiB,
      parallelism: keystore.kdf.parallelism,
      salt: keystore.kdf.salt
    },
    publicKey: keystore.publicKey,
    version: keystore.version
  };
  return utf8(canonicalizeJson(aad));
}

function subtleCrypto(options: KeystoreCryptoOptions): SubtleCrypto {
  const subtle = options.subtle ?? globalThis.crypto?.subtle;
  if (!subtle) throw new GhostIdError("OPERATION_FAILED");
  return subtle;
}

function bufferSource(value: Uint8Array): BufferSource {
  return value as unknown as BufferSource;
}

export async function encryptKeystoreV1(
  entropy: Uint8Array,
  password: string,
  binding: KeystoreBinding,
  options: KeystoreCryptoOptions = {}
): Promise<string> {
  throwIfAborted(options.signal);
  if (entropy.byteLength !== 16 && entropy.byteLength !== 32)
    throw new GhostIdError("MNEMONIC_INVALID");
  const actual = deriveIdentityMaterialFromEntropy(entropy);
  if (actual.id !== binding.id || actual.publicKey !== binding.publicKey) {
    throw new GhostIdError("IDENTITY_BINDING_MISMATCH");
  }
  const normalized = await assertStrongPassword(password);
  throwIfAborted(options.signal);
  const params = resolveArgon2idParams(options.argon2);
  const random = options.random ?? new CryptoRandomSource();
  const salt = random.bytes(16);
  const nonce = random.bytes(12);
  const passwordBytes = utf8(normalized);
  const deriver = options.deriver ?? createDefaultArgon2idDeriver();
  let rawKey: Uint8Array | undefined;
  try {
    rawKey = await deriver.deriveKey(passwordBytes, salt, params, options.signal);
    throwIfAborted(options.signal);
    if (rawKey.byteLength !== 32) throw new GhostIdError("OPERATION_FAILED");
    const header = {
      version: 1 as const,
      id: binding.id,
      publicKey: binding.publicKey,
      kdf: {
        fn: "argon2id" as const,
        ...params,
        salt: base64UrlEncode(salt)
      },
      cipher: {
        fn: "aes-256-gcm" as const,
        nonce: base64UrlEncode(nonce)
      }
    };
    const key = await subtleCrypto(options).importKey(
      "raw",
      bufferSource(rawKey),
      "AES-GCM",
      false,
      ["encrypt"]
    );
    throwIfAborted(options.signal);
    const ciphertext = await subtleCrypto(options).encrypt(
      {
        name: "AES-GCM",
        iv: bufferSource(nonce),
        additionalData: bufferSource(aadFor(header)),
        tagLength: 128
      },
      key,
      bufferSource(entropy)
    );
    throwIfAborted(options.signal);
    const keystore: KeystoreV1 = {
      ...header,
      cipher: { ...header.cipher, ciphertext: base64UrlEncode(new Uint8Array(ciphertext)) }
    };
    return canonicalizeJson(keystore as unknown as JsonValue);
  } finally {
    zeroBytes(rawKey);
    zeroBytes(passwordBytes);
    zeroBytes(salt);
    zeroBytes(nonce);
  }
}

export async function decryptKeystoreV1(
  serialized: string,
  password: string,
  expected?: KeystoreBinding,
  options: KeystoreCryptoOptions = {}
): Promise<Uint8Array> {
  throwIfAborted(options.signal);
  const keystore = parseKeystoreV1(serialized);
  if (expected && (keystore.id !== expected.id || keystore.publicKey !== expected.publicKey)) {
    throw new GhostIdError("IDENTITY_BINDING_MISMATCH");
  }
  const salt = base64UrlDecode(keystore.kdf.salt);
  const nonce = base64UrlDecode(keystore.cipher.nonce);
  const ciphertext = base64UrlDecode(keystore.cipher.ciphertext);
  const passwordBytes = utf8(normalizeExistingPassword(password));
  const deriver = options.deriver ?? createDefaultArgon2idDeriver();
  let rawKey: Uint8Array | undefined;
  try {
    rawKey = await deriver.deriveKey(passwordBytes, salt, keystore.kdf, options.signal);
    throwIfAborted(options.signal);
    if (rawKey.byteLength !== 32) throw new GhostIdError("OPERATION_FAILED");
    const key = await subtleCrypto(options).importKey(
      "raw",
      bufferSource(rawKey),
      "AES-GCM",
      false,
      ["decrypt"]
    );
    throwIfAborted(options.signal);
    let plaintext: ArrayBuffer;
    try {
      plaintext = await subtleCrypto(options).decrypt(
        {
          name: "AES-GCM",
          iv: bufferSource(nonce),
          additionalData: bufferSource(
            aadFor({
              ...keystore,
              cipher: { fn: keystore.cipher.fn, nonce: keystore.cipher.nonce }
            })
          ),
          tagLength: 128
        },
        key,
        bufferSource(ciphertext)
      );
    } catch (error) {
      if (options.signal?.aborted) throw aborted();
      throw new GhostIdError("UNLOCK_FAILED", { retryable: true, cause: error });
    }
    const entropy = new Uint8Array(plaintext);
    try {
      throwIfAborted(options.signal);
      mnemonicFromEntropy(entropy);
      const actual = deriveIdentityMaterialFromEntropy(entropy);
      if (actual.id !== keystore.id || actual.publicKey !== keystore.publicKey) {
        throw new GhostIdError("UNLOCK_FAILED");
      }
      throwIfAborted(options.signal);
      return entropy;
    } catch (error) {
      zeroBytes(entropy);
      if (options.signal?.aborted) throw aborted();
      if (isGhostIdError(error, "UNLOCK_FAILED")) throw error;
      throw new GhostIdError("UNLOCK_FAILED", { retryable: true, cause: error });
    }
  } finally {
    zeroBytes(rawKey);
    zeroBytes(passwordBytes);
    zeroBytes(salt);
    zeroBytes(nonce);
    zeroBytes(ciphertext);
  }
}

export function getKeystoreBinding(serialized: string): KeystoreBinding {
  const value = parseKeystoreV1(serialized);
  return Object.freeze({ id: value.id, publicKey: value.publicKey });
}

export const _keystoreInternals = Object.freeze({ aadFor });
