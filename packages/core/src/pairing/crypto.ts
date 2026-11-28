import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { wordlist as englishWordlist } from "@scure/bip39/wordlists/english.js";
import {
  AppIdSchema,
  DtlsFingerprintSchema,
  EncryptedIdentityEnvelopeSchema,
  IdentityTransferDtoSchema,
  MAX_TRANSFER_BYTES,
  PairConfirmedMessageSchema,
  PROTOCOL_VERSION,
  SessionIdSchema,
  TransferFailedMessageSchema,
  TransferIdSchema,
  TransferImportedAckSchema,
  X25519PublicKeySchema,
  canonicalJsonBytes,
  canonicalizeJson,
  decodeBase64Url,
  encodeBase64Url,
  type DtlsFingerprint,
  type EncryptedIdentityEnvelope,
  type PairConfirmedMessage,
  type TransferAad,
  type TransferFailedMessage,
  type TransferImportedAck
} from "@ghostdagger/ghostid-signaling-protocol";

import { GhostIdError } from "../errors.js";
import type { IdentityTransferDto, RandomSource } from "../types.js";
import { copyBytes, zeroBytes } from "../utils.js";

const TRANSCRIPT_DOMAIN = "GhostID-SAS-v1";
const CONTROL_KEY_DOMAIN = "GhostID-control-key-v1";
const TRANSFER_KEY_DOMAIN = "GhostID-transfer-key-v1";
const SAS_CONFIRMATION_DOMAIN = "GhostID-sas-confirmation-v1";
const IMPORT_ACK_DOMAIN = "GhostID-import-ack-v1";
const IMPORT_FAILED_DOMAIN = "GhostID-import-failed-v1";
const DATA_CHANNEL_OVERHEAD_RESERVE = 2 * 1024;
const AES_GCM_TAG_BYTES = 16;

export interface PairingTranscriptInput {
  readonly sessionId: string;
  readonly appId: string;
  /** Developer-defined, non-secret context. Empty means no additional context. */
  readonly appContext?: string;
  readonly adminPublicKey: Uint8Array | string;
  readonly joinerPublicKey: Uint8Array | string;
  readonly adminDtlsFingerprint: DtlsFingerprint;
  readonly joinerDtlsFingerprint: DtlsFingerprint;
}

export interface PairingTranscript {
  readonly bytes: Uint8Array;
  readonly digest: Uint8Array;
  readonly sessionId: string;
  readonly appId: string;
  readonly appContext: string;
  readonly adminPublicKey: Uint8Array;
  readonly joinerPublicKey: Uint8Array;
  readonly adminDtlsFingerprint: DtlsFingerprint;
  readonly joinerDtlsFingerprint: DtlsFingerprint;
}

export interface PairingAeadPort {
  randomBytes(length: number): Uint8Array;
  encryptAes256Gcm(
    key: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
    aad: Uint8Array
  ): Promise<Uint8Array>;
  decryptAes256Gcm(
    key: Uint8Array,
    nonce: Uint8Array,
    ciphertext: Uint8Array,
    aad: Uint8Array
  ): Promise<Uint8Array>;
}

export function normalizePairingAppContext(value?: string): string {
  const appContext = value ?? "";
  if (
    appContext.length > 256 ||
    appContext !== appContext.trim() ||
    (appContext.length > 0 && appContext.trim().length === 0) ||
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(appContext)
  ) {
    throw new GhostIdError("CONFIG_INVALID", { message: "Pairing app context is invalid." });
  }
  return appContext;
}

function webCrypto(): Crypto {
  const implementation = globalThis.crypto;
  if (!implementation?.subtle || typeof implementation.getRandomValues !== "function") {
    throw new GhostIdError("CONFIG_INVALID", {
      message: "Pairing requires a Web Crypto implementation."
    });
  }
  return implementation;
}

function ownedBuffer(value: Uint8Array): Uint8Array<ArrayBuffer> {
  const output = new Uint8Array(value.byteLength);
  output.set(value);
  return output;
}

export const webCryptoPairingAead: PairingAeadPort = Object.freeze({
  randomBytes(length: number): Uint8Array {
    if (!Number.isSafeInteger(length) || length < 1 || length > 65_536) {
      throw new GhostIdError("CONFIG_INVALID");
    }
    return webCrypto().getRandomValues(new Uint8Array(length));
  },
  async encryptAes256Gcm(
    key: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
    aad: Uint8Array
  ): Promise<Uint8Array> {
    const subtle = webCrypto().subtle;
    const keyBuffer = ownedBuffer(key);
    const nonceBuffer = ownedBuffer(nonce);
    const plaintextBuffer = ownedBuffer(plaintext);
    const aadBuffer = ownedBuffer(aad);
    try {
      const cryptoKey = await subtle.importKey("raw", keyBuffer, "AES-GCM", false, ["encrypt"]);
      return new Uint8Array(
        await subtle.encrypt(
          { name: "AES-GCM", iv: nonceBuffer, additionalData: aadBuffer, tagLength: 128 },
          cryptoKey,
          plaintextBuffer
        )
      );
    } finally {
      zeroBytes(keyBuffer);
      zeroBytes(nonceBuffer);
      zeroBytes(plaintextBuffer);
      zeroBytes(aadBuffer);
    }
  },
  async decryptAes256Gcm(
    key: Uint8Array,
    nonce: Uint8Array,
    ciphertext: Uint8Array,
    aad: Uint8Array
  ): Promise<Uint8Array> {
    const subtle = webCrypto().subtle;
    const keyBuffer = ownedBuffer(key);
    const nonceBuffer = ownedBuffer(nonce);
    const ciphertextBuffer = ownedBuffer(ciphertext);
    const aadBuffer = ownedBuffer(aad);
    try {
      const cryptoKey = await subtle.importKey("raw", keyBuffer, "AES-GCM", false, ["decrypt"]);
      return new Uint8Array(
        await subtle.decrypt(
          { name: "AES-GCM", iv: nonceBuffer, additionalData: aadBuffer, tagLength: 128 },
          cryptoKey,
          ciphertextBuffer
        )
      );
    } finally {
      zeroBytes(keyBuffer);
      zeroBytes(nonceBuffer);
      zeroBytes(ciphertextBuffer);
      zeroBytes(aadBuffer);
    }
  }
});

function uint32be(value: number): Uint8Array {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new GhostIdError("CONFIG_INVALID");
  }
  const output = new Uint8Array(4);
  new DataView(output.buffer).setUint32(0, value, false);
  return output;
}

/** Concatenates fields as uint32-big-endian UTF-8/byte lengths followed by bytes. */
export function framePairingFields(fields: readonly (string | Uint8Array)[]): Uint8Array {
  const encoder = new TextEncoder();
  const encoded = fields.map((field) =>
    typeof field === "string" ? encoder.encode(field) : copyBytes(field)
  );
  const byteLength = encoded.reduce((total, field) => total + 4 + field.byteLength, 0);
  const output = new Uint8Array(byteLength);
  let offset = 0;
  for (const field of encoded) {
    output.set(uint32be(field.byteLength), offset);
    offset += 4;
    output.set(field, offset);
    offset += field.byteLength;
  }
  return output;
}

function normalizeFingerprint(value: DtlsFingerprint): DtlsFingerprint {
  const parsed = DtlsFingerprintSchema.parse(value);
  return Object.freeze({ algorithm: "sha-256", value: parsed.value.toUpperCase() });
}

function publicKeyBytes(value: Uint8Array | string): Uint8Array {
  const bytes =
    typeof value === "string"
      ? decodeBase64Url(X25519PublicKeySchema.parse(value))
      : copyBytes(value);
  if (bytes.byteLength !== 32) throw new GhostIdError("WEBRTC_FAILED");
  return bytes;
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  let difference = left.byteLength ^ right.byteLength;
  const length = Math.max(left.byteLength, right.byteLength);
  for (let index = 0; index < length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
}

function equalPublicValue(left: string, right: string): boolean {
  try {
    return constantTimeEqual(decodeBase64Url(left), decodeBase64Url(right));
  } catch {
    return false;
  }
}

export function createPairingTranscript(input: PairingTranscriptInput): PairingTranscript {
  const sessionId = SessionIdSchema.parse(input.sessionId);
  const appId = AppIdSchema.parse(input.appId);
  const appContext = normalizePairingAppContext(input.appContext);
  const adminPublicKey = publicKeyBytes(input.adminPublicKey);
  const joinerPublicKey = publicKeyBytes(input.joinerPublicKey);
  const adminDtlsFingerprint = normalizeFingerprint(input.adminDtlsFingerprint);
  const joinerDtlsFingerprint = normalizeFingerprint(input.joinerDtlsFingerprint);
  const bytes = framePairingFields([
    TRANSCRIPT_DOMAIN,
    sessionId,
    appId,
    appContext,
    adminPublicKey,
    joinerPublicKey,
    adminDtlsFingerprint.algorithm,
    adminDtlsFingerprint.value,
    joinerDtlsFingerprint.algorithm,
    joinerDtlsFingerprint.value
  ]);
  return Object.freeze({
    bytes,
    digest: sha256(bytes),
    sessionId,
    appId,
    appContext,
    adminPublicKey,
    joinerPublicKey,
    adminDtlsFingerprint,
    joinerDtlsFingerprint
  });
}

export function sasWordsFromTranscript(
  transcript: PairingTranscript | Uint8Array,
  wordCount = 4
): readonly string[] {
  if (!Number.isSafeInteger(wordCount) || wordCount < 4 || wordCount > 8) {
    throw new GhostIdError("CONFIG_INVALID", {
      message: "SAS word count must be between 4 and 8."
    });
  }
  const digest = sha256("digest" in transcript ? transcript.bytes : transcript);
  const words: string[] = [];
  let bitOffset = 0;
  for (let wordIndex = 0; wordIndex < wordCount; wordIndex += 1) {
    let index = 0;
    for (let bit = 0; bit < 11; bit += 1, bitOffset += 1) {
      const byte = digest[Math.floor(bitOffset / 8)]!;
      index = (index << 1) | ((byte >>> (7 - (bitOffset % 8))) & 1);
    }
    words.push(englishWordlist[index]!);
  }
  return Object.freeze(words);
}

export class X25519KeyAgreement {
  readonly #privateKey: Uint8Array;
  readonly #publicKey: Uint8Array;
  #disposed = false;

  private constructor(privateKey: Uint8Array) {
    this.#privateKey = privateKey;
    try {
      this.#publicKey = x25519.getPublicKey(this.#privateKey);
    } catch (error) {
      zeroBytes(this.#privateKey);
      throw new GhostIdError("WEBRTC_FAILED", { cause: error });
    }
  }

  static generate(
    random: RandomSource | PairingAeadPort = webCryptoPairingAead
  ): X25519KeyAgreement {
    const privateKey = "bytes" in random ? random.bytes(32) : random.randomBytes(32);
    try {
      return X25519KeyAgreement.fromPrivateKey(privateKey);
    } finally {
      zeroBytes(privateKey);
    }
  }

  /** Deterministic import hook useful for protocol vectors; the input is copied. */
  static fromPrivateKey(privateKey: Uint8Array): X25519KeyAgreement {
    if (privateKey.byteLength !== 32) throw new GhostIdError("CONFIG_INVALID");
    return new X25519KeyAgreement(copyBytes(privateKey));
  }

  publicKey(): Uint8Array {
    this.#assertUsable();
    return copyBytes(this.#publicKey);
  }

  publicKeyBase64Url(): string {
    return encodeBase64Url(this.publicKey());
  }

  adminCommitment(): string {
    this.#assertUsable();
    return encodeBase64Url(sha256(this.#publicKey));
  }

  deriveSharedSecret(peerPublicKey: Uint8Array | string): Uint8Array {
    this.#assertUsable();
    const peer = publicKeyBytes(peerPublicKey);
    try {
      const shared = x25519.getSharedSecret(this.#privateKey, peer);
      if (shared.byteLength !== 32 || shared.every((byte: number) => byte === 0)) {
        zeroBytes(shared);
        throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
      }
      return shared;
    } catch (error) {
      if (error instanceof GhostIdError) throw error;
      throw new GhostIdError("PAIR_COMMITMENT_MISMATCH", { cause: error });
    } finally {
      zeroBytes(peer);
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    zeroBytes(this.#privateKey);
    zeroBytes(this.#publicKey);
  }

  #assertUsable(): void {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
  }
}

export function verifyAdminCommitment(
  adminPublicKey: Uint8Array | string,
  expectedCommitment: string
): boolean {
  try {
    const publicKey = publicKeyBytes(adminPublicKey);
    const expected = decodeBase64Url(expectedCommitment);
    const actual = sha256(publicKey);
    const matches = expected.byteLength === 32 && constantTimeEqual(actual, expected);
    zeroBytes(publicKey);
    zeroBytes(expected);
    zeroBytes(actual);
    return matches;
  } catch {
    return false;
  }
}

export type PairingRole = "admin" | "joiner";

export interface EstablishPairingSessionOptions {
  readonly role: PairingRole;
  readonly keyAgreement: X25519KeyAgreement;
  readonly transcript: PairingTranscript;
  readonly aead?: PairingAeadPort;
}

function keyInfo(domain: string, transcript: PairingTranscript): Uint8Array {
  return framePairingFields([
    domain,
    transcript.sessionId,
    transcript.appId,
    transcript.appContext,
    transcript.digest
  ]);
}

function transferDigest(envelope: EncryptedIdentityEnvelope): Uint8Array {
  return sha256(decodeBase64Url(envelope.ciphertext));
}

function sasConfirmationPayload(
  confirmation: Omit<PairConfirmedMessage, "authenticator">
): Uint8Array {
  return framePairingFields([SAS_CONFIRMATION_DOMAIN, canonicalJsonBytes(confirmation)]);
}

function importedAckPayload(ack: Omit<TransferImportedAck, "authenticator">): Uint8Array {
  return framePairingFields([IMPORT_ACK_DOMAIN, canonicalJsonBytes(ack)]);
}

function failedAckPayload(ack: Omit<TransferFailedMessage, "authenticator">): Uint8Array {
  return framePairingFields([IMPORT_FAILED_DOMAIN, canonicalJsonBytes(ack)]);
}

/** Session-scoped keys and replay state. This object never exposes raw key bytes. */
export class PairingCryptoSession {
  readonly #role: PairingRole;
  readonly #transcript: PairingTranscript;
  readonly #controlKey: Uint8Array;
  readonly #transferKey: Uint8Array;
  readonly #aead: PairingAeadPort;
  readonly #sentTransfers = new Map<string, string>();
  readonly #receivedTransfers = new Map<string, string>();
  readonly #importedTransfers = new Set<string>();
  #transferSent = false;
  #transferInProgress = false;
  #receiveInProgress = false;
  #sentSasConfirmation = false;
  #verifiedRemoteSasConfirmation = false;
  #disposed = false;

  constructor(options: EstablishPairingSessionOptions) {
    this.#role = options.role;
    this.#transcript = createPairingTranscript({
      sessionId: options.transcript.sessionId,
      appId: options.transcript.appId,
      appContext: options.transcript.appContext,
      adminPublicKey: options.transcript.adminPublicKey,
      joinerPublicKey: options.transcript.joinerPublicKey,
      adminDtlsFingerprint: options.transcript.adminDtlsFingerprint,
      joinerDtlsFingerprint: options.transcript.joinerDtlsFingerprint
    });
    this.#aead = options.aead ?? webCryptoPairingAead;
    const expectedLocal =
      options.role === "admin" ? this.#transcript.adminPublicKey : this.#transcript.joinerPublicKey;
    const local = options.keyAgreement.publicKey();
    if (!constantTimeEqual(local, expectedLocal)) {
      zeroBytes(local);
      throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
    }
    zeroBytes(local);
    const peer =
      options.role === "admin" ? this.#transcript.joinerPublicKey : this.#transcript.adminPublicKey;
    const shared = options.keyAgreement.deriveSharedSecret(peer);
    let controlKey: Uint8Array | undefined;
    let transferKey: Uint8Array | undefined;
    try {
      controlKey = hkdf(
        sha256,
        shared,
        this.#transcript.digest,
        keyInfo(CONTROL_KEY_DOMAIN, this.#transcript),
        32
      );
      transferKey = hkdf(
        sha256,
        shared,
        this.#transcript.digest,
        keyInfo(TRANSFER_KEY_DOMAIN, this.#transcript),
        32
      );
      if (constantTimeEqual(controlKey, transferKey)) {
        throw new GhostIdError("PAIR_COMMITMENT_MISMATCH");
      }
      this.#controlKey = controlKey;
      this.#transferKey = transferKey;
      controlKey = undefined;
      transferKey = undefined;
    } finally {
      zeroBytes(shared);
      zeroBytes(controlKey);
      zeroBytes(transferKey);
    }
  }

  get role(): PairingRole {
    return this.#role;
  }

  transcriptDigest(): string {
    this.#assertUsable();
    return encodeBase64Url(this.#transcript.digest);
  }

  sasWords(wordCount = 4): readonly string[] {
    this.#assertUsable();
    return sasWordsFromTranscript(this.#transcript, wordCount);
  }

  /** Creates the one authenticated assertion that this role explicitly accepted the SAS. */
  createSasConfirmation(): PairConfirmedMessage {
    this.#assertUsable();
    if (this.#sentSasConfirmation) throw new GhostIdError("OPERATION_FAILED");
    const unsigned: Omit<PairConfirmedMessage, "authenticator"> = {
      v: PROTOCOL_VERSION,
      type: "pair.confirmed",
      role: this.#role,
      sessionId: this.#transcript.sessionId,
      transcriptDigest: encodeBase64Url(this.#transcript.digest)
    };
    const tag = hmac(sha256, this.#controlKey, sasConfirmationPayload(unsigned));
    try {
      const confirmation = PairConfirmedMessageSchema.parse({
        ...unsigned,
        authenticator: encodeBase64Url(tag)
      });
      this.#sentSasConfirmation = true;
      return confirmation;
    } finally {
      zeroBytes(tag);
    }
  }

  /** Verifies and consumes the peer role's authenticated SAS assertion. */
  verifySasConfirmation(confirmationInput: unknown): boolean {
    this.#assertUsable();
    if (this.#verifiedRemoteSasConfirmation) return false;
    const result = PairConfirmedMessageSchema.safeParse(confirmationInput);
    if (!result.success) return false;
    const confirmation = result.data;
    const expectedRole: PairingRole = this.#role === "admin" ? "joiner" : "admin";
    if (
      confirmation.role !== expectedRole ||
      confirmation.sessionId !== this.#transcript.sessionId ||
      confirmation.transcriptDigest !== encodeBase64Url(this.#transcript.digest)
    ) {
      return false;
    }
    const { authenticator, ...unsigned } = confirmation;
    const expectedTag = hmac(sha256, this.#controlKey, sasConfirmationPayload(unsigned));
    const actualTag = decodeBase64Url(authenticator);
    const valid = constantTimeEqual(expectedTag, actualTag);
    zeroBytes(expectedTag);
    zeroBytes(actualTag);
    if (valid) this.#verifiedRemoteSasConfirmation = true;
    return valid;
  }

  generateTransferId(): string {
    this.#assertUsable();
    const random = this.#aead.randomBytes(18);
    try {
      if (random.byteLength !== 18) throw new GhostIdError("CONFIG_INVALID");
      return TransferIdSchema.parse(`transfer_${encodeBase64Url(random)}`);
    } finally {
      zeroBytes(random);
    }
  }

  async encryptIdentity(
    dto: IdentityTransferDto,
    transferId: string,
    options: { readonly nonce?: Uint8Array } = {}
  ): Promise<EncryptedIdentityEnvelope> {
    this.#assertUsable();
    if (this.#role !== "admin") throw new GhostIdError("OPERATION_FAILED");
    TransferIdSchema.parse(transferId);
    if (this.#transferSent || this.#transferInProgress || this.#sentTransfers.has(transferId)) {
      throw new GhostIdError("TRANSFER_INVALID", {
        message: "This pairing session already transferred an identity."
      });
    }

    let parsedDto: ReturnType<typeof IdentityTransferDtoSchema.parse>;
    try {
      parsedDto = IdentityTransferDtoSchema.parse(dto);
    } catch (error) {
      throw new GhostIdError("TRANSFER_INVALID", { cause: error });
    }
    const plaintext = canonicalJsonBytes(parsedDto);
    if (
      plaintext.byteLength + AES_GCM_TAG_BYTES + DATA_CHANNEL_OVERHEAD_RESERVE >
      MAX_TRANSFER_BYTES
    ) {
      zeroBytes(plaintext);
      throw new GhostIdError("TRANSFER_INVALID", {
        message: "The encrypted transfer would exceed 256 KiB."
      });
    }
    const nonce = options.nonce ? copyBytes(options.nonce) : this.#aead.randomBytes(12);
    if (nonce.byteLength !== 12) {
      zeroBytes(plaintext);
      zeroBytes(nonce);
      throw new GhostIdError("CONFIG_INVALID");
    }
    const senderPublicKey = encodeBase64Url(this.#transcript.adminPublicKey);
    const recipientPublicKey = encodeBase64Url(this.#transcript.joinerPublicKey);
    const aad: TransferAad = {
      v: PROTOCOL_VERSION,
      sessionId: this.#transcript.sessionId,
      appId: this.#transcript.appId,
      transcriptDigest: encodeBase64Url(this.#transcript.digest),
      transferId,
      senderPublicKey,
      recipientPublicKey,
      adminDtlsFingerprint: this.#transcript.adminDtlsFingerprint,
      joinerDtlsFingerprint: this.#transcript.joinerDtlsFingerprint,
      payloadType: "ghostid.identity.transfer"
    };
    const aadBytes = canonicalJsonBytes(aad);
    let ciphertext: Uint8Array | undefined;
    this.#transferInProgress = true;
    try {
      ciphertext = await this.#aead.encryptAes256Gcm(this.#transferKey, nonce, plaintext, aadBytes);
      this.#assertUsable();
      const envelope = EncryptedIdentityEnvelopeSchema.parse({
        v: PROTOCOL_VERSION,
        type: "ghostid.identity.transfer",
        algorithm: "X25519-HKDF-SHA256-AES-256-GCM",
        senderPublicKey: { encoding: "raw-base64url", publicKey: senderPublicKey },
        recipientPublicKey: { encoding: "raw-base64url", publicKey: recipientPublicKey },
        iv: encodeBase64Url(nonce),
        ciphertext: encodeBase64Url(ciphertext),
        aad
      });
      if (canonicalJsonBytes(envelope).byteLength > MAX_TRANSFER_BYTES) {
        throw new GhostIdError("TRANSFER_INVALID", {
          message: "The encrypted transfer exceeds 256 KiB."
        });
      }
      this.#sentTransfers.set(transferId, encodeBase64Url(transferDigest(envelope)));
      this.#transferSent = true;
      return envelope;
    } catch (error) {
      if (error instanceof GhostIdError) throw error;
      throw new GhostIdError("TRANSFER_INVALID", { cause: error });
    } finally {
      this.#transferInProgress = false;
      zeroBytes(plaintext);
      zeroBytes(aadBytes);
      zeroBytes(nonce);
      zeroBytes(ciphertext);
    }
  }

  async decryptIdentity(envelopeInput: unknown): Promise<IdentityTransferDto> {
    this.#assertUsable();
    if (this.#role !== "joiner") throw new GhostIdError("OPERATION_FAILED");
    let envelope: EncryptedIdentityEnvelope;
    try {
      envelope = EncryptedIdentityEnvelopeSchema.parse(envelopeInput);
    } catch {
      throw new GhostIdError("ENVELOPE_DECRYPT_FAILED");
    }
    const expectedRecipient = encodeBase64Url(this.#transcript.joinerPublicKey);
    if (!equalPublicValue(envelope.recipientPublicKey.publicKey, expectedRecipient)) {
      throw new GhostIdError("ENVELOPE_RECIPIENT_MISMATCH");
    }
    const expectedSender = encodeBase64Url(this.#transcript.adminPublicKey);
    const expectedDigest = encodeBase64Url(this.#transcript.digest);
    const aad = envelope.aad;
    if (
      aad.sessionId !== this.#transcript.sessionId ||
      aad.appId !== this.#transcript.appId ||
      aad.transcriptDigest !== expectedDigest ||
      !equalPublicValue(aad.senderPublicKey, expectedSender) ||
      !equalPublicValue(aad.recipientPublicKey, expectedRecipient) ||
      !equalPublicValue(envelope.senderPublicKey.publicKey, expectedSender) ||
      normalizeFingerprint(aad.adminDtlsFingerprint).value !==
        this.#transcript.adminDtlsFingerprint.value ||
      normalizeFingerprint(aad.joinerDtlsFingerprint).value !==
        this.#transcript.joinerDtlsFingerprint.value ||
      this.#receiveInProgress ||
      this.#receivedTransfers.size > 0 ||
      this.#receivedTransfers.has(aad.transferId)
    ) {
      throw new GhostIdError("ENVELOPE_DECRYPT_FAILED");
    }

    const nonce = decodeBase64Url(envelope.iv);
    const ciphertext = decodeBase64Url(envelope.ciphertext);
    const aadBytes = canonicalJsonBytes(aad);
    let plaintext: Uint8Array | undefined;
    this.#receiveInProgress = true;
    try {
      plaintext = await this.#aead.decryptAes256Gcm(this.#transferKey, nonce, ciphertext, aadBytes);
      this.#assertUsable();
      const text = new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
      const value = JSON.parse(text) as unknown;
      if (canonicalizeJson(value) !== text) throw new Error("Transfer JSON is not canonical.");
      const parsed = IdentityTransferDtoSchema.parse(value);
      this.#receivedTransfers.set(aad.transferId, encodeBase64Url(sha256(ciphertext)));
      return parsed as IdentityTransferDto;
    } catch (error) {
      if (error instanceof GhostIdError && error.code === "DISPOSED") throw error;
      throw new GhostIdError("ENVELOPE_DECRYPT_FAILED");
    } finally {
      this.#receiveInProgress = false;
      zeroBytes(nonce);
      zeroBytes(ciphertext);
      zeroBytes(aadBytes);
      zeroBytes(plaintext);
    }
  }

  /** Records that the caller's durable, validated import transaction has committed. */
  markIdentityImported(transferId: string): void {
    this.#assertUsable();
    if (this.#role !== "joiner" || !this.#receivedTransfers.has(transferId)) {
      throw new GhostIdError("LINK_IMPORT_FAILED");
    }
    this.#importedTransfers.add(transferId);
  }

  createImportAcknowledgement(envelopeInput: unknown): TransferImportedAck {
    this.#assertUsable();
    if (this.#role !== "joiner") throw new GhostIdError("OPERATION_FAILED");
    const envelope = EncryptedIdentityEnvelopeSchema.parse(envelopeInput);
    const ciphertextDigest = encodeBase64Url(transferDigest(envelope));
    if (
      this.#receivedTransfers.get(envelope.aad.transferId) !== ciphertextDigest ||
      !this.#importedTransfers.has(envelope.aad.transferId)
    ) {
      throw new GhostIdError("LINK_IMPORT_FAILED");
    }
    const unsigned: Omit<TransferImportedAck, "authenticator"> = {
      v: PROTOCOL_VERSION,
      type: "ghostid.identity.imported",
      sessionId: this.#transcript.sessionId,
      transferId: envelope.aad.transferId,
      ciphertextDigest
    };
    const tag = hmac(sha256, this.#controlKey, importedAckPayload(unsigned));
    try {
      return TransferImportedAckSchema.parse({ ...unsigned, authenticator: encodeBase64Url(tag) });
    } finally {
      zeroBytes(tag);
    }
  }

  verifyImportAcknowledgement(ackInput: unknown): boolean {
    this.#assertUsable();
    if (this.#role !== "admin") throw new GhostIdError("OPERATION_FAILED");
    const result = TransferImportedAckSchema.safeParse(ackInput);
    if (!result.success) return false;
    const ack = result.data;
    const expectedDigest = this.#sentTransfers.get(ack.transferId);
    if (ack.sessionId !== this.#transcript.sessionId || expectedDigest !== ack.ciphertextDigest)
      return false;
    const { authenticator, ...unsigned } = ack;
    const expectedTag = hmac(sha256, this.#controlKey, importedAckPayload(unsigned));
    const actualTag = decodeBase64Url(authenticator);
    const valid = constantTimeEqual(expectedTag, actualTag);
    zeroBytes(expectedTag);
    zeroBytes(actualTag);
    if (valid) this.#sentTransfers.delete(ack.transferId);
    return valid;
  }

  createImportFailure(
    envelopeInput: unknown,
    code: TransferFailedMessage["code"]
  ): TransferFailedMessage {
    this.#assertUsable();
    if (this.#role !== "joiner") throw new GhostIdError("OPERATION_FAILED");
    const envelope = EncryptedIdentityEnvelopeSchema.parse(envelopeInput);
    const unsigned: Omit<TransferFailedMessage, "authenticator"> = {
      v: PROTOCOL_VERSION,
      type: "ghostid.identity.import-failed",
      sessionId: this.#transcript.sessionId,
      transferId: envelope.aad.transferId,
      code,
      ciphertextDigest: encodeBase64Url(transferDigest(envelope))
    };
    const tag = hmac(sha256, this.#controlKey, failedAckPayload(unsigned));
    try {
      return TransferFailedMessageSchema.parse({
        ...unsigned,
        authenticator: encodeBase64Url(tag)
      });
    } finally {
      zeroBytes(tag);
    }
  }

  verifyImportFailure(messageInput: unknown): TransferFailedMessage | undefined {
    this.#assertUsable();
    if (this.#role !== "admin") throw new GhostIdError("OPERATION_FAILED");
    const result = TransferFailedMessageSchema.safeParse(messageInput);
    if (!result.success) return undefined;
    const message = result.data;
    const expectedDigest = this.#sentTransfers.get(message.transferId);
    if (
      message.sessionId !== this.#transcript.sessionId ||
      expectedDigest !== message.ciphertextDigest
    )
      return undefined;
    const { authenticator, ...unsigned } = message;
    const expectedTag = hmac(sha256, this.#controlKey, failedAckPayload(unsigned));
    const actualTag = decodeBase64Url(authenticator);
    const valid = constantTimeEqual(expectedTag, actualTag);
    zeroBytes(expectedTag);
    zeroBytes(actualTag);
    if (valid) this.#sentTransfers.delete(message.transferId);
    return valid ? message : undefined;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    zeroBytes(this.#controlKey);
    zeroBytes(this.#transferKey);
    this.#sentTransfers.clear();
    this.#receivedTransfers.clear();
    this.#importedTransfers.clear();
    this.#transferInProgress = false;
    this.#receiveInProgress = false;
  }

  #assertUsable(): void {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
  }
}
