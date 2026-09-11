import { describe, expect, spyOn, test } from "bun:test";

import {
  AppIdSchema,
  CanonicalJsonError,
  IdentityTransferDtoSchema,
  JoinMetadataMessageSchema,
  MAX_PAIRING_LINK_PAYLOAD_ENCODED_CHARACTERS,
  PAIRING_LINK_PREFIX,
  PairingLinkError,
  PairingLinkPayloadSchema,
  PairConfirmedMessageSchema,
  PublicMetadataSchema,
  RelayClientMessageSchema,
  RelayServerMessageSchema,
  TransferImportedAckSchema,
  canonicalizeJson,
  decodeCanonicalJson,
  decodeBase64Url,
  decodePairingLink,
  encodeBase64Url,
  encodePairingLink,
  type PairingLinkPayload
} from "../src/index.js";

const bytes = (length: number, value: number): Uint8Array => new Uint8Array(length).fill(value);

const validPairingPayload = (expiresAt: number): PairingLinkPayload => ({
  v: 1,
  signalingUrl: "wss://relay.example.test/v1/ws",
  sessionId: encodeBase64Url(bytes(32, 1)),
  joinCapability: encodeBase64Url(bytes(32, 2)),
  expiresAt,
  appId: "com.example.ghostid",
  sasWords: 4,
  adminCommitment: encodeBase64Url(bytes(32, 3))
});

const validTransferDto = () => ({
  v: 1 as const,
  id: `identity_${"A".repeat(64)}`,
  fingerprint: "A1B2C3D4",
  publicKey: `02${"AB".repeat(32)}`,
  label: "Primary",
  metadata: {},
  createdAt: "2026-09-11T12:00:00.000Z",
  keystore: "{}",
  publicProfile: {
    addresses: [{ chainId: "kaspa:mainnet", address: "kaspa:test", account: 0, index: 0 }]
  }
});

describe("application identifiers", () => {
  test("accepts one shared lowercase reverse-domain DNS-label grammar", () => {
    for (const appId of ["com.example.ghostid", "7com.a1-b2.app9", "a.b"]) {
      expect(AppIdSchema.safeParse(appId).success).toBe(true);
    }
  });

  test("rejects invalid label boundaries, case, lengths, and non-domain values", () => {
    for (const appId of [
      "localhost",
      "com..ghostid",
      "com.-ghostid.app",
      "com.ghostid-.app",
      "com.Example.app",
      `${"a".repeat(64)}.app`,
      `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(62)}`
    ]) {
      expect(AppIdSchema.safeParse(appId).success).toBe(false);
    }
  });
});

describe("RFC 8785 canonical JSON", () => {
  test("sorts object keys recursively and uses ECMAScript number serialization", () => {
    expect(canonicalizeJson({ z: -0, a: { d: 1e30, c: "value" }, b: [true, null] })).toBe(
      '{"a":{"c":"value","d":1e+30},"b":[true,null],"z":0}'
    );
  });

  test("rejects cycles, non-finite numbers, accessors, and lone surrogates", () => {
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(() => canonicalizeJson(cyclic)).toThrow(CanonicalJsonError);
    expect(() => canonicalizeJson(Number.POSITIVE_INFINITY)).toThrow(CanonicalJsonError);
    expect(() => canonicalizeJson("\ud800")).toThrow(CanonicalJsonError);

    const accessor = Object.defineProperty({}, "secret", { enumerable: true, get: () => "no" });
    expect(() => canonicalizeJson(accessor)).toThrow(CanonicalJsonError);
  });

  test("rejects a valid JSON value when its encoded text is not canonical", () => {
    const nonCanonical = encodeBase64Url(new TextEncoder().encode('{"z":1,"a":2}'));
    expect(() => decodeCanonicalJson(nonCanonical, 1024)).toThrow();
  });
});

describe("base64url", () => {
  test("round-trips bytes without padding", () => {
    const original = Uint8Array.from([0, 1, 2, 253, 254, 255]);
    const encoded = encodeBase64Url(original);
    expect(encoded).toBe("AAEC_f7_");
    expect(decodeBase64Url(encoded)).toEqual(original);
  });

  test("rejects padding and non-canonical trailing bits", () => {
    expect(() => decodeBase64Url("AQ==")).toThrow();
    expect(() => decodeBase64Url("Af")).toThrow();
  });
});

describe("pairing links", () => {
  test("uses one canonical value for QR and clipboard round trips", () => {
    const now = Date.UTC(2026, 8, 11, 12);
    const payload = validPairingPayload(now + 300_000);
    const link = encodePairingLink(payload);
    expect(link.startsWith("ghostid://link/v1/")).toBe(true);
    expect(decodePairingLink(link, { now })).toEqual(payload);
    expect(encodePairingLink(decodePairingLink(link, { now }))).toBe(link);
  });

  test("distinguishes unsupported, malformed, and expired links", () => {
    const now = Date.UTC(2026, 8, 11, 12);
    expect(() => decodePairingLink("ghostid://link/v2/abc", { now })).toThrow(
      expect.objectContaining({ code: "PAIRING_LINK_UNSUPPORTED" })
    );
    expect(() => decodePairingLink("https://example.test", { now })).toThrow(
      expect.objectContaining({ code: "PAIRING_LINK_MALFORMED" })
    );

    const expired = encodePairingLink(validPairingPayload(now - 1));
    expect(() => decodePairingLink(expired, { now })).toThrow(
      expect.objectContaining({ code: "PAIRING_LINK_EXPIRED" })
    );
    expect(decodePairingLink(expired, { now, allowExpired: true }).expiresAt).toBe(now - 1);

    const excessiveLifetime = encodePairingLink(validPairingPayload(now + 300_001));
    expect(() => decodePairingLink(excessiveLifetime, { now })).toThrow(
      expect.objectContaining({ code: "PAIRING_LINK_MALFORMED" })
    );
  });

  test("rejects an oversized encoded payload before base64 decoding", () => {
    const atob = spyOn(globalThis, "atob");
    try {
      const oversized = `${PAIRING_LINK_PREFIX}${"A".repeat(
        MAX_PAIRING_LINK_PAYLOAD_ENCODED_CHARACTERS + 1
      )}`;
      expect(() => decodePairingLink(oversized)).toThrow(
        expect.objectContaining({ code: "PAIRING_LINK_MALFORMED" })
      );
      expect(atob).not.toHaveBeenCalled();
    } finally {
      atob.mockRestore();
    }
  });

  test("rejects non-WebSocket relays and unknown fields", () => {
    const now = Date.UTC(2026, 8, 11, 12);
    expect(
      PairingLinkPayloadSchema.safeParse({
        ...validPairingPayload(now + 1),
        signalingUrl: "https://relay.example.test"
      }).success
    ).toBe(false);
    expect(
      PairingLinkPayloadSchema.safeParse({
        ...validPairingPayload(now + 1),
        signalingUrl: "ws://relay.example.test/v1/ws"
      }).success
    ).toBe(false);
    expect(
      PairingLinkPayloadSchema.safeParse({
        ...validPairingPayload(now + 1),
        signalingUrl: "ws://127.0.0.1:8787/v1/ws"
      }).success
    ).toBe(true);
    expect(
      PairingLinkPayloadSchema.safeParse({
        ...validPairingPayload(now + 1),
        signalingUrl: "wss://relay.example.test/v1/ws?capability=must-not-be-here"
      }).success
    ).toBe(false);
    expect(
      PairingLinkPayloadSchema.safeParse({ ...validPairingPayload(now + 1), unexpected: true })
        .success
    ).toBe(false);
  });
});

describe("strict wire contracts", () => {
  test("accepts bounded join metadata and rejects extra or oversized fields", () => {
    const message = {
      v: 1,
      type: "pair.join",
      joinerPublicKey: encodeBase64Url(bytes(32, 8)),
      deviceName: "Laptop",
      appName: "GhostID workbench"
    } as const;
    expect(JoinMetadataMessageSchema.parse(message)).toEqual(message);
    expect(
      RelayClientMessageSchema.safeParse({ ...message, password: "must-not-pass" }).success
    ).toBe(false);
    expect(
      JoinMetadataMessageSchema.safeParse({ ...message, deviceName: "x".repeat(129) }).success
    ).toBe(false);
  });

  test("requires role, session, transcript, and authenticator on SAS confirmation", () => {
    const confirmation = {
      v: 1,
      type: "pair.confirmed",
      role: "admin",
      sessionId: encodeBase64Url(bytes(32, 1)),
      transcriptDigest: encodeBase64Url(bytes(32, 2)),
      authenticator: encodeBase64Url(bytes(32, 3))
    } as const;
    expect(PairConfirmedMessageSchema.safeParse(confirmation).success).toBe(true);
    expect(PairConfirmedMessageSchema.safeParse({ ...confirmation, confirmed: true }).success).toBe(
      false
    );
    expect(
      PairConfirmedMessageSchema.safeParse({ ...confirmation, role: "observer" }).success
    ).toBe(false);
  });

  test("uses a transfer-bound relay completion handshake", () => {
    const transferId = "transfer_complete_1234";
    expect(
      RelayClientMessageSchema.safeParse({ v: 1, type: "pair.complete", transferId }).success
    ).toBe(true);
    expect(
      RelayServerMessageSchema.safeParse({
        v: 1,
        type: "relay.session.completed",
        transferId
      }).success
    ).toBe(true);
  });

  test("rejects cyclic, unsupported, and over-16-KiB public metadata", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(PublicMetadataSchema.safeParse(cyclic).success).toBe(false);
    expect(PublicMetadataSchema.safeParse({ invalid: undefined }).success).toBe(false);
    expect(PublicMetadataSchema.safeParse({ oversized: "x".repeat(16 * 1024) }).success).toBe(
      false
    );
  });

  test("identity transfer records cannot carry device-owned state", () => {
    const dto = validTransferDto();
    expect(IdentityTransferDtoSchema.safeParse(dto).success).toBe(true);
    expect(IdentityTransferDtoSchema.safeParse({ ...dto, lastAccess: dto.createdAt }).success).toBe(
      false
    );
    expect(
      IdentityTransferDtoSchema.safeParse({ ...dto, autoLock: { mode: "never" } }).success
    ).toBe(false);
    expect(IdentityTransferDtoSchema.safeParse({ ...dto, active: true }).success).toBe(false);
  });

  test("aligns transfer timestamps, keystore bounds, addresses, and unique paths", () => {
    const valid = validTransferDto();
    expect(IdentityTransferDtoSchema.safeParse(valid).success).toBe(true);
    expect(
      IdentityTransferDtoSchema.safeParse({ ...valid, createdAt: "2026-09-11T12:00:00Z" }).success
    ).toBe(false);
    expect(
      IdentityTransferDtoSchema.safeParse({ ...valid, keystore: "é".repeat(32_769) }).success
    ).toBe(false);
    expect(
      IdentityTransferDtoSchema.safeParse({
        ...valid,
        publicProfile: {
          addresses: [{ chainId: "kaspa:mainnet", address: "xpub-not-an-address" }]
        }
      }).success
    ).toBe(false);
    expect(
      IdentityTransferDtoSchema.safeParse({
        ...valid,
        publicProfile: {
          addresses: [
            { chainId: "kaspa:mainnet", address: "kaspa:first" },
            { chainId: "kaspa:mainnet", address: "kaspa:duplicate", account: 0, index: 0 }
          ]
        }
      }).success
    ).toBe(false);
  });

  test("import acknowledgement is explicitly transcript-bound and authenticated", () => {
    expect(
      TransferImportedAckSchema.safeParse({
        v: 1,
        type: "ghostid.identity.imported",
        sessionId: encodeBase64Url(bytes(32, 1)),
        transferId: "transfer_12345678",
        ciphertextDigest: encodeBase64Url(bytes(32, 2)),
        authenticator: encodeBase64Url(bytes(32, 3))
      }).success
    ).toBe(true);
  });

  test("transfer AAD requires the full transcript digest", async () => {
    const { TransferAadSchema } = await import("../src/index.js");
    const aad = {
      v: 1,
      sessionId: encodeBase64Url(bytes(32, 1)),
      appId: "com.example.ghostid",
      transcriptDigest: encodeBase64Url(bytes(32, 9)),
      transferId: "transfer_12345678",
      senderPublicKey: encodeBase64Url(bytes(32, 2)),
      recipientPublicKey: encodeBase64Url(bytes(32, 3)),
      adminDtlsFingerprint: {
        algorithm: "sha-256",
        value: Array.from({ length: 32 }, () => "AA").join(":")
      },
      joinerDtlsFingerprint: {
        algorithm: "sha-256",
        value: Array.from({ length: 32 }, () => "BB").join(":")
      },
      payloadType: "ghostid.identity.transfer"
    } as const;
    expect(TransferAadSchema.safeParse(aad).success).toBe(true);
    const { transcriptDigest, ...withoutTranscript } = aad;
    expect(transcriptDigest).toBe(aad.transcriptDigest);
    expect(TransferAadSchema.safeParse(withoutTranscript).success).toBe(false);
  });

  test("pairing-link errors expose only stable non-secret codes", () => {
    try {
      decodePairingLink("ghostid://link/v1/not-json");
      throw new Error("Expected decode to fail.");
    } catch (error) {
      expect(error).toBeInstanceOf(PairingLinkError);
      expect((error as PairingLinkError).code).toBe("PAIRING_LINK_MALFORMED");
    }
  });
});
