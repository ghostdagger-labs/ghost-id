import { describe, expect, test } from "bun:test";
import { encodeBase64Url } from "@ghostdagger/ghostid-signaling-protocol";

import { GhostIdError } from "../src/errors.js";
import {
  PairingCryptoSession,
  X25519KeyAgreement,
  createPairingTranscript,
  framePairingFields,
  sasWordsFromTranscript,
  verifyAdminCommitment,
  webCryptoPairingAead,
  type PairingAeadPort
} from "../src/pairing/crypto.js";
import type { IdentityTransferDto } from "../src/types.js";

const ALICE_PRIVATE = fromHex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a");
const ALICE_PUBLIC = "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a";
const BOB_PRIVATE = fromHex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb");
const BOB_PUBLIC = "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f";
const SHARED_SECRET = "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742";

function fromHex(value: string): Uint8Array {
  return Uint8Array.from(value.match(/../gu) ?? [], (byte) => Number.parseInt(byte, 16));
}

function toHex(value: Uint8Array): string {
  return [...value].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fingerprint(byte: string) {
  return { algorithm: "sha-256" as const, value: Array.from({ length: 32 }, () => byte).join(":") };
}

function transcriptFor(admin: X25519KeyAgreement, joiner: X25519KeyAgreement) {
  return createPairingTranscript({
    sessionId: encodeBase64Url(Uint8Array.from({ length: 32 }, (_, index) => index)),
    appId: "com.example.ghostid",
    appContext: "desktop:local",
    adminPublicKey: admin.publicKey(),
    joinerPublicKey: joiner.publicKey(),
    adminDtlsFingerprint: fingerprint("AA"),
    joinerDtlsFingerprint: fingerprint("BB")
  });
}

function transferDto(overrides: Partial<IdentityTransferDto> = {}): IdentityTransferDto {
  return {
    v: 1,
    id: `identity_${"A".repeat(64)}`,
    fingerprint: "A1B2C3D4",
    publicKey: `02${"AB".repeat(32)}`,
    label: "Primary",
    metadata: { color: "blue", nested: [1, true, null] },
    createdAt: "2026-09-11T12:00:00.000Z",
    keystore: "{}",
    publicProfile: {
      addresses: [{ chainId: "kaspa:mainnet", address: "kaspa:test", account: 0, index: 0 }]
    },
    ...overrides
  };
}

function sessions() {
  const adminKey = X25519KeyAgreement.fromPrivateKey(ALICE_PRIVATE);
  const joinerKey = X25519KeyAgreement.fromPrivateKey(BOB_PRIVATE);
  const transcript = transcriptFor(adminKey, joinerKey);
  return {
    adminKey,
    joinerKey,
    transcript,
    admin: new PairingCryptoSession({ role: "admin", keyAgreement: adminKey, transcript }),
    joiner: new PairingCryptoSession({ role: "joiner", keyAgreement: joinerKey, transcript })
  };
}

function deferredAead(operation: "encrypt" | "decrypt") {
  let markStarted!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let blocked = true;
  const waitOnce = async (): Promise<void> => {
    if (!blocked) return;
    blocked = false;
    markStarted();
    await gate;
  };
  const aead: PairingAeadPort = {
    randomBytes: (length) => webCryptoPairingAead.randomBytes(length),
    encryptAes256Gcm: async (key, nonce, plaintext, aad) => {
      if (operation === "encrypt") await waitOnce();
      return webCryptoPairingAead.encryptAes256Gcm(key, nonce, plaintext, aad);
    },
    decryptAes256Gcm: async (key, nonce, ciphertext, aad) => {
      if (operation === "decrypt") await waitOnce();
      return webCryptoPairingAead.decryptAes256Gcm(key, nonce, ciphertext, aad);
    }
  };
  return { aead, started, release: () => release() };
}

describe("X25519 pairing key agreement", () => {
  test("matches the RFC 7748 Alice/Bob known-answer vector", () => {
    const alice = X25519KeyAgreement.fromPrivateKey(ALICE_PRIVATE);
    const bob = X25519KeyAgreement.fromPrivateKey(BOB_PRIVATE);
    expect(toHex(alice.publicKey())).toBe(ALICE_PUBLIC);
    expect(toHex(bob.publicKey())).toBe(BOB_PUBLIC);
    expect(toHex(alice.deriveSharedSecret(bob.publicKey()))).toBe(SHARED_SECRET);
    expect(toHex(bob.deriveSharedSecret(alice.publicKey()))).toBe(SHARED_SECRET);
    expect(alice.adminCommitment()).toBe("MAyclgO5Kks57TlYv5JAEUgE20_TcwEsDKR0MtY0Ja4");
    expect(verifyAdminCommitment(alice.publicKey(), alice.adminCommitment())).toBe(true);
    expect(verifyAdminCommitment(bob.publicKey(), alice.adminCommitment())).toBe(false);
  });

  test("rejects low-order/all-zero peers and disposes idempotently", () => {
    const alice = X25519KeyAgreement.fromPrivateKey(ALICE_PRIVATE);
    expect(() => alice.deriveSharedSecret(new Uint8Array(32))).toThrow(
      expect.objectContaining({ code: "PAIR_COMMITMENT_MISMATCH" })
    );
    alice.dispose();
    alice.dispose();
    expect(() => alice.publicKey()).toThrow(expect.objectContaining({ code: "DISPOSED" }));
  });
});

describe("length-framed transcript and SAS", () => {
  test("has a stable transcript digest and sequential 11-bit English words", () => {
    const admin = X25519KeyAgreement.fromPrivateKey(ALICE_PRIVATE);
    const joiner = X25519KeyAgreement.fromPrivateKey(BOB_PRIVATE);
    const transcript = transcriptFor(admin, joiner);
    expect(transcript.bytes.byteLength).toBe(397);
    expect(toHex(transcript.digest)).toBe(
      "fad36bd8b36453a47e4758bc504f8a049bd9eec016298a00a7f419d69e538a5e"
    );
    expect(sasWordsFromTranscript(transcript, 8)).toEqual([
      "width",
      "opera",
      "wage",
      "grocery",
      "early",
      "split",
      "weekend",
      "twelve"
    ]);
  });

  test("frames Unicode by UTF-8 bytes using unsigned big-endian lengths", () => {
    expect(toHex(framePairingFields(["é", Uint8Array.of(1, 2, 3)]))).toBe(
      "00000002c3a900000003010203"
    );
  });

  test("binds app context and both DTLS fingerprints", () => {
    const admin = X25519KeyAgreement.fromPrivateKey(ALICE_PRIVATE);
    const joiner = X25519KeyAgreement.fromPrivateKey(BOB_PRIVATE);
    const original = transcriptFor(admin, joiner);
    const changed = createPairingTranscript({
      ...original,
      appContext: "desktop:forced-turn"
    });
    expect(toHex(changed.digest)).not.toBe(toHex(original.digest));
    expect(sasWordsFromTranscript(changed)).not.toEqual(sasWordsFromTranscript(original));
  });
});

describe("authenticated SAS confirmation", () => {
  test("matches the domain-separated confirmation KAT and consumes each role once", () => {
    const { admin, joiner } = sessions();
    const adminConfirmation = admin.createSasConfirmation();
    const joinerConfirmation = joiner.createSasConfirmation();
    expect(adminConfirmation.authenticator).toBe("hRmjT8dbBtlOU8vTpvLEcJnv87oOM7LluDKHNS0d4sw");
    expect(joinerConfirmation.authenticator).toBe("BCHi0e4_4kwicqu-RIDcySU72kn5QTeDJR0cDMHSRRA");
    expect(admin.verifySasConfirmation(joinerConfirmation)).toBe(true);
    expect(joiner.verifySasConfirmation(adminConfirmation)).toBe(true);
    expect(admin.verifySasConfirmation(joinerConfirmation)).toBe(false);
    expect(() => admin.createSasConfirmation()).toThrow(
      expect.objectContaining({ code: "OPERATION_FAILED" })
    );
  });

  test("rejects forged authenticators, wrong roles, and cross-session assertions", () => {
    const forged = sessions();
    const validJoiner = forged.joiner.createSasConfirmation();
    expect(
      forged.admin.verifySasConfirmation({
        ...validJoiner,
        authenticator: encodeBase64Url(new Uint8Array(32))
      })
    ).toBe(false);

    const wrongRole = sessions();
    const adminConfirmation = wrongRole.admin.createSasConfirmation();
    expect(wrongRole.admin.verifySasConfirmation(adminConfirmation)).toBe(false);
    expect(wrongRole.joiner.verifySasConfirmation(adminConfirmation)).toBe(true);

    const crossSession = sessions();
    const crossSessionConfirmation = crossSession.joiner.createSasConfirmation();
    const otherAdminKey = X25519KeyAgreement.fromPrivateKey(ALICE_PRIVATE);
    const otherJoinerKey = X25519KeyAgreement.fromPrivateKey(BOB_PRIVATE);
    const otherTranscript = createPairingTranscript({
      sessionId: encodeBase64Url(new Uint8Array(32).fill(42)),
      appId: "com.example.ghostid",
      appContext: "desktop:local",
      adminPublicKey: otherAdminKey.publicKey(),
      joinerPublicKey: otherJoinerKey.publicKey(),
      adminDtlsFingerprint: fingerprint("AA"),
      joinerDtlsFingerprint: fingerprint("BB")
    });
    const otherAdmin = new PairingCryptoSession({
      role: "admin",
      keyAgreement: otherAdminKey,
      transcript: otherTranscript
    });
    expect(otherAdmin.verifySasConfirmation(crossSessionConfirmation)).toBe(false);
  });
});

describe("identity envelope and authenticated import acknowledgement", () => {
  test("matches deterministic AES-GCM/digest/HMAC vectors and round-trips", async () => {
    const { admin, joiner } = sessions();
    const envelope = await admin.encryptIdentity(transferDto(), "transfer_vector_0001", {
      nonce: new Uint8Array(12)
    });
    expect(envelope.ciphertext).toBe(
      "E12cnRwx2542iRuiEapUs26N0oykfTTIUxqw5Kzw4Mh7ZX4w9tZeTG2t3c21mhzJyNhwQLge3cqdm45HlHKid4wSlX9jzJQ73TMAfx7GbDsjaFGphWwHj1EUdSENA-xmNCYBRDe6nOiJZlTdMtSMzWWXU83IwpTcshVyLm3YTNZMNguOHX91UGdqKIiFXfjow2a3xhmDjl9iov4m5UDc1phF4vIwmCtjbdOy5Caa_VJBKJgPlzO38RU0KxOg5F2igKmVqDQGigP2YGItVcgF_ZAjLo6xEIYhzD1X-u7FiMd-6U_adFEFR9t0XSa6hVO-x9kOdBrd3gFnxl0Fq5kJih5RdO8t5OiS6rbs4qmS3NKx3GXbwOoPZ0NS7iIXY8VEva7e8eZo313fRrAwLKBtDlCKgniTDCV2QKTGqqtnyy1ifeP62Nwx92qHvKeafHW0kiUcHzfxxRs5i5dl6Sf7OTDv_mezCeTrh3inYC4yRNr4VdwHnkqPlsSE0SolnYYggXmJIqqpEZqX0v5v6AWz2NQdNRluPgpzNfXk8TfjrX2KCr6YRAaLstf6j2ARu800sUDWe2xE_Q"
    );
    await expect(joiner.decryptIdentity(envelope)).resolves.toEqual(transferDto());
    expect(() => joiner.createImportAcknowledgement(envelope)).toThrow(
      expect.objectContaining({ code: "LINK_IMPORT_FAILED" })
    );
    joiner.markIdentityImported(envelope.aad.transferId);
    const acknowledgement = joiner.createImportAcknowledgement(envelope);
    expect(acknowledgement.ciphertextDigest).toBe("uStn3vG9Z3ltYItf1lCVyl9L6AgEaArz6QzLWkTAZOw");
    expect(acknowledgement.authenticator).toBe("RDNbu6lWnUfy3rXRDvfmnexbXCZMX1oovWz69ijc0bU");
    expect(admin.verifyImportAcknowledgement(acknowledgement)).toBe(true);
    expect(admin.verifyImportAcknowledgement(acknowledgement)).toBe(false);
    await expect(
      admin.encryptIdentity(transferDto(), "transfer_after_ack_0001", {
        nonce: new Uint8Array(12).fill(1)
      })
    ).rejects.toEqual(expect.objectContaining({ code: "TRANSFER_INVALID" }));
  });

  test("rejects ciphertext, transcript, recipient, ACK, and replay tampering", async () => {
    const first = sessions();
    const envelope = await first.admin.encryptIdentity(transferDto(), "transfer_tamper_0001", {
      nonce: new Uint8Array(12).fill(7)
    });

    const wrongRecipient = structuredClone(envelope);
    const other = encodeBase64Url(new Uint8Array(32).fill(9));
    wrongRecipient.recipientPublicKey.publicKey = other;
    wrongRecipient.aad.recipientPublicKey = other;
    await expect(first.joiner.decryptIdentity(wrongRecipient)).rejects.toEqual(
      expect.objectContaining({ code: "ENVELOPE_RECIPIENT_MISMATCH" })
    );

    const changedCiphertext = structuredClone(envelope);
    changedCiphertext.ciphertext = `${envelope.ciphertext.slice(0, -1)}${
      envelope.ciphertext.endsWith("A") ? "B" : "A"
    }`;
    await expect(first.joiner.decryptIdentity(changedCiphertext)).rejects.toEqual(
      expect.objectContaining({ code: "ENVELOPE_DECRYPT_FAILED" })
    );

    const changedTranscript = structuredClone(envelope);
    changedTranscript.aad.transcriptDigest = encodeBase64Url(new Uint8Array(32).fill(8));
    await expect(first.joiner.decryptIdentity(changedTranscript)).rejects.toEqual(
      expect.objectContaining({ code: "ENVELOPE_DECRYPT_FAILED" })
    );

    await first.joiner.decryptIdentity(envelope);
    await expect(first.joiner.decryptIdentity(envelope)).rejects.toEqual(
      expect.objectContaining({ code: "ENVELOPE_DECRYPT_FAILED" })
    );
    first.joiner.markIdentityImported(envelope.aad.transferId);
    const ack = first.joiner.createImportAcknowledgement(envelope);
    const tamperedAck = { ...ack, authenticator: encodeBase64Url(new Uint8Array(32)) };
    expect(first.admin.verifyImportAcknowledgement(tamperedAck)).toBe(false);
  });

  test("allows one transfer only and enforces the total 256 KiB envelope cap", async () => {
    const one = sessions();
    await one.admin.encryptIdentity(transferDto(), "transfer_single_0001", {
      nonce: new Uint8Array(12)
    });
    await expect(
      one.admin.encryptIdentity(transferDto(), "transfer_single_0002", {
        nonce: new Uint8Array(12).fill(1)
      })
    ).rejects.toEqual(expect.objectContaining({ code: "TRANSFER_INVALID" }));

    const large = sessions();
    await expect(
      large.admin.encryptIdentity(
        transferDto({ keystore: "x".repeat(192 * 1024) }),
        "transfer_oversize_0001",
        { nonce: new Uint8Array(12) }
      )
    ).rejects.toEqual(expect.objectContaining({ code: "TRANSFER_INVALID" }));
  });

  test("reserves the single send and receive slots before asynchronous AES settles", async () => {
    const sending = sessions();
    const delayedEncrypt = deferredAead("encrypt");
    const admin = new PairingCryptoSession({
      role: "admin",
      keyAgreement: sending.adminKey,
      transcript: sending.transcript,
      aead: delayedEncrypt.aead
    });
    const firstEnvelope = admin.encryptIdentity(transferDto(), "transfer_concurrent_0001", {
      nonce: new Uint8Array(12)
    });
    await delayedEncrypt.started;
    await expect(
      admin.encryptIdentity(transferDto(), "transfer_concurrent_0002", {
        nonce: new Uint8Array(12).fill(1)
      })
    ).rejects.toEqual(expect.objectContaining({ code: "TRANSFER_INVALID" }));
    delayedEncrypt.release();
    await firstEnvelope;

    const receiving = sessions();
    const envelope = await receiving.admin.encryptIdentity(
      transferDto(),
      "transfer_concurrent_0003",
      { nonce: new Uint8Array(12).fill(2) }
    );
    const delayedDecrypt = deferredAead("decrypt");
    const joiner = new PairingCryptoSession({
      role: "joiner",
      keyAgreement: receiving.joinerKey,
      transcript: receiving.transcript,
      aead: delayedDecrypt.aead
    });
    const firstPlaintext = joiner.decryptIdentity(envelope);
    await delayedDecrypt.started;
    await expect(joiner.decryptIdentity(envelope)).rejects.toEqual(
      expect.objectContaining({ code: "ENVELOPE_DECRYPT_FAILED" })
    );
    delayedDecrypt.release();
    await expect(firstPlaintext).resolves.toEqual(transferDto());
  });

  test("copies transcript inputs and clears session use after idempotent disposal", () => {
    const adminKey = X25519KeyAgreement.fromPrivateKey(ALICE_PRIVATE);
    const joinerKey = X25519KeyAgreement.fromPrivateKey(BOB_PRIVATE);
    const transcript = transcriptFor(adminKey, joinerKey);
    const session = new PairingCryptoSession({ role: "admin", keyAgreement: adminKey, transcript });
    const expectedWords = session.sasWords();
    transcript.bytes.fill(0);
    transcript.digest.fill(0);
    transcript.adminPublicKey.fill(0);
    expect(session.sasWords()).toEqual(expectedWords);
    session.dispose();
    session.dispose();
    expect(() => session.generateTransferId()).toThrow(
      expect.objectContaining({ code: "DISPOSED" })
    );
  });

  test("does not leak decrypted content through public errors", async () => {
    const { admin, joiner } = sessions();
    const envelope = await admin.encryptIdentity(transferDto(), "transfer_secret_0001", {
      nonce: new Uint8Array(12).fill(4)
    });
    envelope.ciphertext = `${envelope.ciphertext.slice(0, -1)}A`;
    try {
      await joiner.decryptIdentity(envelope);
      throw new Error("Expected decryption to fail.");
    } catch (error) {
      expect(error).toBeInstanceOf(GhostIdError);
      expect((error as GhostIdError).code).toBe("ENVELOPE_DECRYPT_FAILED");
      expect((error as Error).message).not.toContain("Primary");
      expect(JSON.stringify(error)).not.toContain("Primary");
    }
  });
});
