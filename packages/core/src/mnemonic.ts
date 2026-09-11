import { sha256 } from "@noble/hashes/sha2.js";
import { HDKey } from "@scure/bip32";
import {
  entropyToMnemonic,
  mnemonicToEntropy,
  mnemonicToSeedSync,
  validateMnemonic as scureValidateMnemonic
} from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";

import { GhostIdError } from "./errors.js";
import type { RandomSource } from "./types.js";
import { copyBytes, toHex, zeroBytes } from "./utils.js";

export type MnemonicWordCount = 12 | 24;

export interface IdentityMaterial {
  readonly id: string;
  readonly fingerprint: string;
  readonly publicKey: string;
}

export class CryptoRandomSource implements RandomSource {
  bytes(length: number): Uint8Array {
    if (!Number.isSafeInteger(length) || length <= 0)
      throw new RangeError("Invalid random byte length");
    const output = new Uint8Array(length);
    globalThis.crypto.getRandomValues(output);
    return output;
  }
}

export function normalizeMnemonic(mnemonic: string): string {
  return mnemonic.normalize("NFKD").trim().toLowerCase().split(/\s+/u).join(" ");
}

export function validateMnemonic(mnemonic: string): boolean {
  const normalized = normalizeMnemonic(mnemonic);
  const count = normalized.length === 0 ? 0 : normalized.split(" ").length;
  return (count === 12 || count === 24) && scureValidateMnemonic(normalized, wordlist);
}

export function assertValidMnemonic(mnemonic: string): string {
  const normalized = normalizeMnemonic(mnemonic);
  if (!validateMnemonic(normalized)) {
    throw new GhostIdError("MNEMONIC_INVALID", { retryable: true });
  }
  return normalized;
}

export function entropyFromMnemonic(mnemonic: string): Uint8Array {
  const normalized = assertValidMnemonic(mnemonic);
  try {
    return mnemonicToEntropy(normalized, wordlist);
  } catch (error) {
    throw new GhostIdError("MNEMONIC_INVALID", { retryable: true, cause: error });
  }
}

export function mnemonicFromEntropy(entropy: Uint8Array): string {
  if (entropy.byteLength !== 16 && entropy.byteLength !== 32) {
    throw new GhostIdError("MNEMONIC_INVALID");
  }
  try {
    return entropyToMnemonic(entropy, wordlist);
  } catch (error) {
    throw new GhostIdError("MNEMONIC_INVALID", { cause: error });
  }
}

export function generateMnemonic(
  wordCount: MnemonicWordCount = 12,
  random: RandomSource = new CryptoRandomSource()
): string {
  const entropy = random.bytes(wordCount === 12 ? 16 : 32);
  try {
    return mnemonicFromEntropy(entropy);
  } finally {
    zeroBytes(entropy);
  }
}

export function deriveIdentityMaterial(mnemonic: string): IdentityMaterial {
  const normalized = assertValidMnemonic(mnemonic);
  const seed = mnemonicToSeedSync(normalized, "");
  const root = HDKey.fromMasterSeed(seed);
  try {
    const publicKey = root.publicKey;
    if (!publicKey || publicKey.byteLength !== 33) throw new GhostIdError("DERIVATION_FAILED");
    const fingerprint = (root.fingerprint >>> 0).toString(16).padStart(8, "0").toUpperCase();
    return Object.freeze({
      id: `identity_${toHex(sha256(publicKey))}`,
      fingerprint,
      publicKey: toHex(publicKey)
    });
  } catch (error) {
    if (error instanceof GhostIdError) throw error;
    throw new GhostIdError("DERIVATION_FAILED", { cause: error });
  } finally {
    root.wipePrivateData();
    zeroBytes(seed);
  }
}

export function deriveIdentityMaterialFromEntropy(entropy: Uint8Array): IdentityMaterial {
  const local = copyBytes(entropy);
  try {
    return deriveIdentityMaterial(mnemonicFromEntropy(local));
  } finally {
    zeroBytes(local);
  }
}

export { wordlist as englishWordlist };
