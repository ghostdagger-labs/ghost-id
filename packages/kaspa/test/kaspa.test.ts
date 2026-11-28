import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mnemonicToEntropy } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { initializeKaspa, KaspaAdapter, KASPA_MAINNET, KASPA_TESTNET_10 } from "../src/index.js";
import type { SecretInput } from "@ghostdagger/ghostid-core";

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const MESSAGE = "GhostID KIP-5 test";
const MAINNET_ADDRESS = "kaspa:qqd6e65yefepe9wk0m9vuxdufxd80sphy67gwwd0vdaumzdt4tc9s3qt0lqeh";
const TESTNET_ADDRESS = "kaspatest:qqd6e65yefepe9wk0m9vuxdufxd80sphy67gwwd0vdaumzdt4tc9ssxd5s7gn";

let entropy: Uint8Array;

beforeAll(async () => {
  const wasm = await Bun.file(new URL("../vendor/kaspa_bg.wasm", import.meta.url)).arrayBuffer();
  await initializeKaspa({ wasmModule: wasm });
  entropy = mnemonicToEntropy(MNEMONIC, wordlist);
});

afterAll(() => entropy.fill(0));

describe("KaspaAdapter", () => {
  test("derives the known mainnet BIP-44 address", async () => {
    const secret = ownedSecret(entropy);
    try {
      const result = await new KaspaAdapter(KASPA_MAINNET).derivePublic(secret);
      expect(result.path).toBe("m/44'/111111'/0'/0/0");
      expect(result.address).toBe(MAINNET_ADDRESS);
      expect(toHex(result.publicKey)).toBe(
        "031bacea84ca721c95d67ecace19bc499a77c03726bc8739af637bcd89abaaf058"
      );
      expect(result).not.toHaveProperty("privateKey");
    } finally {
      secret.dispose();
    }
  });

  test("derives the known testnet-10 address", async () => {
    const secret = ownedSecret(entropy);
    try {
      const result = await new KaspaAdapter(KASPA_TESTNET_10).derivePublic(secret);
      expect(result.address).toBe(TESTNET_ADDRESS);
    } finally {
      secret.dispose();
    }
  });

  test("signs and verifies KIP-5 messages", async () => {
    const adapter = new KaspaAdapter();
    const deriveSecret = ownedSecret(entropy);
    const keys = await adapter.derivePublic(deriveSecret);
    deriveSecret.dispose();
    const message = new TextEncoder().encode(MESSAGE);
    const signingSecret = ownedSecret(entropy);
    const signature = await adapter.signMessage(signingSecret, message);
    signingSecret.dispose();
    const secondSigningSecret = ownedSecret(entropy);
    const secondSignature = await adapter.signMessage(secondSigningSecret, message);
    secondSigningSecret.dispose();
    expect(await adapter.verifyMessage(keys.publicKey, message, signature)).toBe(true);
    expect(await adapter.verifyMessage(keys.publicKey, message, secondSignature)).toBe(true);
    // Rusty Kaspa's production KIP-5 path uses BIP-340 auxiliary randomness.
    expect(secondSignature).not.toBe(signature);
    expect(
      await adapter.verifyMessage(
        keys.publicKey,
        new TextEncoder().encode(`${MESSAGE}!`),
        signature
      )
    ).toBe(false);
    expect(
      await adapter.verifyMessage(keys.publicKey, message, `${signature.slice(0, -2)}00`)
    ).toBe(false);
    const tamperedKey = keys.publicKey.slice();
    tamperedKey[tamperedKey.length - 1]! ^= 1;
    expect(await adapter.verifyMessage(tamperedKey, message, signature)).toBe(false);
    tamperedKey.fill(0);
  });

  test("losslessly signs arbitrary byte messages through the KIP-5 string API", async () => {
    const adapter = new KaspaAdapter();
    const deriveSecret = ownedSecret(entropy);
    const keys = await adapter.derivePublic(deriveSecret);
    deriveSecret.dispose();
    const message = Uint8Array.of(0xff, 0xfe, 0x00, 0x80, 0x41);
    const signingSecret = ownedSecret(entropy);
    const signature = await adapter.signMessage(signingSecret, message);
    signingSecret.dispose();

    expect(await adapter.verifyMessage(keys.publicKey, message, signature)).toBe(true);
    const tampered = message.slice();
    tampered[0] = tampered[0]! ^ 1;
    expect(await adapter.verifyMessage(keys.publicKey, tampered, signature)).toBe(false);
    tampered.fill(0);
  });

  test("does not accept signatures for messages with a different leading UTF-8 BOM", async () => {
    const adapter = new KaspaAdapter();
    const secret = ownedSecret(entropy);
    try {
      const keys = await adapter.derivePublic(secret);
      for (const text of ["", MESSAGE, "\u0000GhostID-KIP5-v1:bytes:ff"]) {
        const plain = new TextEncoder().encode(text);
        const prefixed = new Uint8Array([0xef, 0xbb, 0xbf, ...plain]);
        const signature = await adapter.signMessage(secret, prefixed);
        expect(await adapter.verifyMessage(keys.publicKey, prefixed, signature)).toBe(true);
        expect(await adapter.verifyMessage(keys.publicKey, plain, signature)).toBe(false);
        const plainSignature = await adapter.signMessage(secret, plain);
        expect(await adapter.verifyMessage(keys.publicKey, prefixed, plainSignature)).toBe(false);
      }
    } finally {
      secret.dispose();
    }
  });

  test("rejects invalid derivation input before calling WASM", async () => {
    const valid = ownedSecret(entropy);
    await expect(new KaspaAdapter().derivePublic(valid, { index: -1 })).rejects.toBeInstanceOf(
      RangeError
    );
    valid.dispose();
    const invalid = ownedSecret(entropy.subarray(0, 8));
    await expect(new KaspaAdapter().derivePublic(invalid)).rejects.toBeInstanceOf(RangeError);
    invalid.dispose();
  });
});

function ownedSecret(value: Uint8Array): SecretInput {
  const bytes = value.slice();
  return { bytes, dispose: () => bytes.fill(0) };
}

function toHex(value: Uint8Array): string {
  return Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
