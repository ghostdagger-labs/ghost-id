import type {
  BlockchainAdapter,
  DerivationOptions,
  DerivedPublicData,
  SecretInput
} from "@ghostdagger/ghostid-core";
import { entropyToMnemonic, mnemonicToSeedSync } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import type * as KaspaSdk from "../vendor/kaspa.js";

export const KASPA_MAINNET = "kaspa:mainnet" as const;
export const KASPA_TESTNET_10 = "kaspa:testnet-10" as const;
export type KaspaChainId = typeof KASPA_MAINNET | typeof KASPA_TESTNET_10;

export interface InitializeKaspaOptions {
  wasmUrl?: string | URL;
  wasmModule?: ArrayBuffer | Uint8Array | WebAssembly.Module | Response;
  validateClassNames?: boolean;
}

let sdkPromise: Promise<typeof KaspaSdk> | undefined;

export async function initializeKaspa(options: InitializeKaspaOptions = {}): Promise<void> {
  await loadKaspa(options);
}

function loadKaspa(options: InitializeKaspaOptions = {}): Promise<typeof KaspaSdk> {
  if (sdkPromise) return sdkPromise;

  sdkPromise = (async () => {
    const sdk = await import("../vendor/kaspa.js");
    const source =
      options.wasmModule ?? options.wasmUrl ?? new URL("../vendor/kaspa_bg.wasm", import.meta.url);
    await sdk.default({ module_or_path: source as KaspaSdk.InitInput });
    sdk.initWASM32Bindings({ validateClassNames: options.validateClassNames ?? true });
    return sdk;
  })().catch((error: unknown) => {
    sdkPromise = undefined;
    throw error;
  });

  return sdkPromise;
}

export class KaspaAdapter implements BlockchainAdapter {
  readonly chainId: KaspaChainId;

  constructor(chainId: KaspaChainId = KASPA_MAINNET) {
    this.chainId = chainId;
  }

  async derivePublic(
    secret: SecretInput,
    options: DerivationOptions = {}
  ): Promise<DerivedPublicData> {
    const sdk = await loadKaspa();
    return withDerivedKey(sdk, secret.bytes, options, (privateKey, path) => {
      const publicKey = privateKey.toPublicKey();
      const address = privateKey.toAddress(networkName(this.chainId));
      try {
        return {
          publicKey: fromHex(publicKey.toString()),
          address: address.toString(),
          path
        };
      } finally {
        address.free();
        publicKey.free();
      }
    });
  }

  async deriveAddress(secret: SecretInput, options: DerivationOptions = {}): Promise<string> {
    return (await this.derivePublic(secret, options)).address;
  }

  async signMessage(
    secret: SecretInput,
    message: Uint8Array,
    options: DerivationOptions = {}
  ): Promise<string> {
    const sdk = await loadKaspa();
    return withDerivedKey(sdk, secret.bytes, options, (privateKey) =>
      // Rusty Kaspa defaults this to false today. Keep it explicit so a future
      // upstream default cannot silently disable BIP-340 auxiliary randomness.
      sdk.signMessage({ privateKey, message: decodeMessage(message), noAuxRand: false })
    );
  }

  async verifyMessage(
    publicKey: Uint8Array,
    message: Uint8Array,
    signature: string
  ): Promise<boolean> {
    const sdk = await loadKaspa();
    try {
      return sdk.verifyMessage({
        publicKey: toHex(publicKey),
        message: decodeMessage(message),
        signature
      });
    } catch {
      return false;
    }
  }
}

function networkName(chainId: KaspaChainId): "mainnet" | "testnet-10" {
  return chainId === KASPA_MAINNET ? "mainnet" : "testnet-10";
}

function derivationPath(options: DerivationOptions): string {
  const account = checkedIndex(options.account ?? 0, "account");
  const index = checkedIndex(options.index ?? 0, "index");
  return `m/44'/111111'/${account}'/0/${index}`;
}

function checkedIndex(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0x7fffffff) {
    throw new RangeError(`${field} must be a non-negative BIP-32 child index`);
  }
  return value;
}

function toHex(bytes: Uint8Array): string {
  let output = "";
  for (const byte of bytes) output += byte.toString(16).padStart(2, "0");
  return output;
}

function fromHex(value: string): Uint8Array {
  if (value.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(value)) throw new TypeError("Invalid hex");
  return Uint8Array.from({ length: value.length / 2 }, (_, index) =>
    Number.parseInt(value.slice(index * 2, index * 2 + 2), 16)
  );
}

function decodeMessage(message: Uint8Array): string {
  const binaryDomain = "\u0000GhostID-KIP5-v1:";
  try {
    // A leading BOM is message data, not an encoding header. Stripping it would
    // make distinct byte messages accept the same signature.
    const decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(message);
    // Preserve ordinary KIP-5 text byte-for-byte. Escape the private binary domain
    // itself so the mapping remains injective for every possible Uint8Array.
    return decoded.startsWith(binaryDomain) ? `${binaryDomain}text:${toHex(message)}` : decoded;
  } catch {
    return `${binaryDomain}bytes:${toHex(message)}`;
  }
}

function withDerivedKey<T>(
  sdk: typeof KaspaSdk,
  entropy: Uint8Array,
  options: DerivationOptions,
  use: (privateKey: KaspaSdk.PrivateKey, path: string) => T
): T {
  if (entropy.byteLength !== 16 && entropy.byteLength !== 32) {
    throw new RangeError("KaspaAdapter requires 16 or 32 bytes of BIP-39 entropy");
  }
  const seed = mnemonicToSeedSync(entropyToMnemonic(entropy, wordlist));
  try {
    const path = derivationPath(options);
    const root = new sdk.XPrv(toHex(seed));
    try {
      const child = root.derivePath(path);
      try {
        const privateKey = child.toPrivateKey();
        try {
          return use(privateKey, path);
        } finally {
          privateKey.free();
        }
      } finally {
        child.free();
      }
    } finally {
      root.free();
    }
  } finally {
    seed.fill(0);
  }
}
