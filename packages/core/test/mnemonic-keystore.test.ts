import { describe, expect, test } from "bun:test";

import {
  ARGON2ID_DEFAULTS,
  HashWasmArgon2idDeriver,
  WorkerArgon2idDeriver
} from "../src/crypto/argon2.js";
import { GhostIdError } from "../src/errors.js";
import {
  decryptKeystoreV1,
  encryptKeystoreV1,
  getKeystoreBinding,
  parseKeystoreV1
} from "../src/keystore.js";
import type { KeystoreV1 } from "../src/keystore.js";
import { deriveIdentityMaterial, entropyFromMnemonic, validateMnemonic } from "../src/mnemonic.js";
import { assertStrongPassword, assessPasswordWithEstimator } from "../src/password.js";
import type { JsonValue } from "../src/types.js";
import {
  base64UrlDecode,
  base64UrlEncode,
  canonicalizeJson,
  toHex,
  validateMetadata
} from "../src/utils.js";
import {
  DeterministicRandomSource,
  FastArgon2idDeriver,
  STRONG_PASSWORD,
  VECTOR_MNEMONIC,
  expectGhostError
} from "./helpers.js";

type MutableKeystore = {
  -readonly [Key in keyof KeystoreV1]: KeystoreV1[Key] extends object
    ? { -readonly [Nested in keyof KeystoreV1[Key]]: KeystoreV1[Key][Nested] }
    : KeystoreV1[Key];
};

const binding = {
  id: "identity_B690735F6FA658805D17567D9BF43F6F9EB73EFB52D4B3A87492AA05C08DB511",
  publicKey: "03D902F35F560E0470C63313C7369168D9D7DF2D49BF295FD9FB7CB109CCEE0494"
};

describe("mnemonic and strong identity", () => {
  test("matches the published BIP-39 vector and a stable full-digest identity KAT", () => {
    expect(validateMnemonic(VECTOR_MNEMONIC)).toBe(true);
    expect(deriveIdentityMaterial(VECTOR_MNEMONIC)).toEqual({
      ...binding,
      fingerprint: "73C5DA0A"
    });
    expect(entropyFromMnemonic(VECTOR_MNEMONIC)).toEqual(new Uint8Array(16));
  });

  test("normalizes whitespace/case but rejects a bad checksum", () => {
    expect(validateMnemonic(`  ${VECTOR_MNEMONIC.toUpperCase().replaceAll(" ", "  ")} `)).toBe(
      true
    );
    expect(validateMnemonic(VECTOR_MNEMONIC.replace(/about$/u, "abandon"))).toBe(false);
  });

  test("password policy retains spaces/NFC and rejects controls", async () => {
    expect(await assertStrongPassword(STRONG_PASSWORD)).toBe(STRONG_PASSWORD);
    await expectGhostError(assertStrongPassword(`${STRONG_PASSWORD}\n`), "PASSWORD_WEAK");
    await expectGhostError(assertStrongPassword("password1234"), "PASSWORD_WEAK");
  });

  test("rejects bounded-policy failures before loading the strength estimator", async () => {
    let estimatorLoads = 0;
    const estimatorLoader = async () => {
      estimatorLoads += 1;
      return {
        check: () => ({
          score: 4 as const,
          feedback: { warning: null, suggestions: [] }
        })
      };
    };

    for (const candidate of ["short", `${STRONG_PASSWORD}\n`, "x".repeat(1_000_000)]) {
      const assessment = await assessPasswordWithEstimator(candidate, estimatorLoader);
      expect(assessment.valid).toBe(false);
      expect(assessment.score).toBe(0);
    }
    expect(estimatorLoads).toBe(0);
  });
});

describe("GhostID keystore v1", () => {
  test("matches the pinned Argon2id implementation KAT at the accepted floor", async () => {
    const key = await new HashWasmArgon2idDeriver().deriveKey(
      new TextEncoder().encode("GhostID Argon2id KAT"),
      Uint8Array.from({ length: 16 }, (_, index) => index),
      { memKiB: 19_456, iterations: 2, parallelism: 1 }
    );
    expect(toHex(key)).toBe("D295E96F54F826FD99EC790A2019BA45EBD188FBC91D7FD1BF99941AF87413D6");
    key.fill(0);
  });

  test("round-trips entropy with strict canonical headers and unpadded base64url", async () => {
    const entropy = entropyFromMnemonic(VECTOR_MNEMONIC);
    const deriver = new FastArgon2idDeriver();
    const serialized = await encryptKeystoreV1(entropy, STRONG_PASSWORD, binding, {
      deriver,
      random: new DeterministicRandomSource()
    });
    expect(serialized).toBe(canonicalizeJson(parseKeystoreV1(serialized) as unknown as JsonValue));
    const parsed = parseKeystoreV1(serialized);
    expect(parsed.kdf).toMatchObject({ fn: "argon2id", ...ARGON2ID_DEFAULTS });
    expect(base64UrlDecode(parsed.kdf.salt)).toHaveLength(16);
    expect(base64UrlDecode(parsed.cipher.nonce)).toHaveLength(12);
    expect(parsed.kdf.salt).not.toContain("=");
    expect(getKeystoreBinding(serialized)).toEqual(binding);
    expect(await decryptKeystoreV1(serialized, STRONG_PASSWORD, binding, { deriver })).toEqual(
      entropy
    );
  });

  test("uses one generic UNLOCK_FAILED oracle for wrong passwords and authenticated tampering", async () => {
    const entropy = entropyFromMnemonic(VECTOR_MNEMONIC);
    const deriver = new FastArgon2idDeriver();
    const serialized = await encryptKeystoreV1(entropy, STRONG_PASSWORD, binding, {
      deriver,
      random: new DeterministicRandomSource()
    });
    await expectGhostError(
      decryptKeystoreV1(serialized, "another very strong password! 993", binding, { deriver }),
      "UNLOCK_FAILED"
    );

    const value = structuredClone(parseKeystoreV1(serialized)) as MutableKeystore;
    const nonce = base64UrlDecode(value.cipher.nonce);
    nonce[0] = nonce[0]! ^ 1;
    value.cipher.nonce = base64UrlEncode(nonce);
    await expectGhostError(
      decryptKeystoreV1(JSON.stringify(value), STRONG_PASSWORD, binding, { deriver }),
      "UNLOCK_FAILED"
    );
  });

  test("maps authenticated but identity-mismatched plaintext to generic UNLOCK_FAILED", async () => {
    const entropy = entropyFromMnemonic(VECTOR_MNEMONIC);
    const deriver = new FastArgon2idDeriver();
    const serialized = await encryptKeystoreV1(entropy, STRONG_PASSWORD, binding, {
      deriver,
      random: new DeterministicRandomSource()
    });
    const subtle = {
      importKey: () => Promise.resolve({} as CryptoKey),
      decrypt: () => Promise.resolve(new Uint8Array(16).fill(1).buffer)
    } as unknown as SubtleCrypto;
    await expectGhostError(
      decryptKeystoreV1(serialized, STRONG_PASSWORD, binding, { deriver, subtle }),
      "UNLOCK_FAILED"
    );
  });

  test("terminates an Argon2 worker exactly once when aborted and ignores late completion", async () => {
    let terminateCalls = 0;
    let postedPassword: Uint8Array | undefined;
    const worker = {
      onmessage: null,
      onerror: null,
      postMessage(message: { readonly password: ArrayBuffer }): void {
        postedPassword = new Uint8Array(message.password);
      },
      terminate(): void {
        terminateCalls += 1;
      }
    } as unknown as Worker;
    const deriver = new WorkerArgon2idDeriver(() => worker);
    const controller = new AbortController();
    const pending = deriver.deriveKey(
      new TextEncoder().encode("password"),
      new Uint8Array(16),
      ARGON2ID_DEFAULTS,
      controller.signal
    );
    const lateMessage = worker.onmessage;
    controller.abort();
    await expectGhostError(pending, "OPERATION_FAILED");
    expect(terminateCalls).toBe(1);
    expect(worker.onmessage).toBeNull();
    expect(worker.onerror).toBeNull();
    expect(postedPassword?.every((byte) => byte === 0)).toBe(true);

    const lateKey = new Uint8Array(32).fill(7);
    lateMessage?.call(worker, {
      data: { ok: true, key: lateKey.buffer }
    } as MessageEvent<{ readonly ok: boolean; readonly key: ArrayBuffer }>);
    expect(lateKey.every((byte) => byte === 0)).toBe(true);
    expect(terminateCalls).toBe(1);
  });

  test("settles after real transfer semantics detach the worker input views", async () => {
    let terminateCalls = 0;
    let transferredPassword: ArrayBuffer | undefined;
    let transferredSalt: ArrayBuffer | undefined;
    const workerHolder: { current?: Worker } = {};
    const implementation = {
      onmessage: null,
      onerror: null,
      postMessage(
        message: { readonly password: ArrayBuffer; readonly salt: ArrayBuffer },
        transfer: Transferable[]
      ): void {
        transferredPassword = message.password;
        transferredSalt = message.salt;
        structuredClone(message, { transfer });
        queueMicrotask(() => {
          const key = new Uint8Array(32).fill(9);
          const activeWorker = workerHolder.current!;
          activeWorker.onmessage?.call(activeWorker, {
            data: { ok: true, key: key.buffer }
          } as MessageEvent);
        });
      },
      terminate(): void {
        terminateCalls += 1;
      }
    };
    const worker = implementation as unknown as Worker;
    workerHolder.current = worker;
    const deriver = new WorkerArgon2idDeriver(() => worker);

    const key = await deriver.deriveKey(
      new TextEncoder().encode("password"),
      new Uint8Array(16),
      ARGON2ID_DEFAULTS
    );

    expect(key).toEqual(new Uint8Array(32).fill(9));
    expect(transferredPassword?.byteLength).toBe(0);
    expect(transferredSalt?.byteLength).toBe(0);
    expect(terminateCalls).toBe(1);
    key.fill(0);
  });

  test("rejects hostile KDF bounds and algorithms before invoking Argon2", async () => {
    const entropy = entropyFromMnemonic(VECTOR_MNEMONIC);
    const deriver = new FastArgon2idDeriver();
    const serialized = await encryptKeystoreV1(entropy, STRONG_PASSWORD, binding, {
      deriver,
      random: new DeterministicRandomSource()
    });
    const calls = deriver.calls;
    const belowFloor = structuredClone(parseKeystoreV1(serialized)) as MutableKeystore;
    belowFloor.kdf.memKiB = 1024;
    await expectGhostError(
      decryptKeystoreV1(JSON.stringify(belowFloor), STRONG_PASSWORD, binding, { deriver }),
      "KEYSTORE_MALFORMED"
    );
    expect(deriver.calls).toBe(calls);

    const unknown = structuredClone(parseKeystoreV1(serialized)) as MutableKeystore;
    unknown.cipher.fn = "aes-gcm" as "aes-256-gcm";
    expect(() => parseKeystoreV1(JSON.stringify(unknown))).toThrow(GhostIdError);
    expect(deriver.calls).toBe(calls);
  });

  test("distinguishes identity binding mismatch from malformed structure", async () => {
    const entropy = entropyFromMnemonic(VECTOR_MNEMONIC);
    await expectGhostError(
      encryptKeystoreV1(
        entropy,
        STRONG_PASSWORD,
        { ...binding, id: `identity_${"A".repeat(64)}` },
        {
          deriver: new FastArgon2idDeriver(),
          random: new DeterministicRandomSource()
        }
      ),
      "IDENTITY_BINDING_MISMATCH"
    );
    expect(() => parseKeystoreV1("{not-json")).toThrow(GhostIdError);
  });

  test("rejects deeply nested public metadata before recursive resource exhaustion", () => {
    const metadata: Record<string, unknown> = {};
    let cursor = metadata;
    for (let depth = 0; depth < 80; depth += 1) {
      const child: Record<string, unknown> = {};
      cursor.child = child;
      cursor = child;
    }
    let failure: unknown;
    try {
      validateMetadata(metadata);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(GhostIdError);
    expect(failure).toHaveProperty("code", "METADATA_INVALID");
  });
});
