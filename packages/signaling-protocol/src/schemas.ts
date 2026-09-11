import { z } from "zod";

import { canonicalJsonByteLength, decodeBase64Url } from "./encoding.js";

export const PROTOCOL_VERSION = 1 as const;
export const DEFAULT_SESSION_TTL_MS = 5 * 60 * 1000;
export const MAX_SESSION_TTL_MS = 5 * 60 * 1000;
export const MIN_SESSION_TTL_MS = 30 * 1000;
export const DEFAULT_SAS_WORD_COUNT = 4;
export const MAX_PUBLIC_METADATA_BYTES = 16 * 1024;
export const MAX_TRANSFER_BYTES = 256 * 1024;
export const MAX_RELAY_MESSAGE_BYTES = 64 * 1024;

const base64Url = (encodedBytes: number) =>
  z
    .string()
    .length(Math.ceil((encodedBytes * 4) / 3))
    .regex(/^[A-Za-z0-9_-]+$/u, "Expected canonical unpadded base64url.")
    .refine((value) => {
      try {
        return decodeBase64Url(value).byteLength === encodedBytes;
      } catch {
        return false;
      }
    }, `Expected ${encodedBytes} bytes of canonical unpadded base64url.`);

const boundedBase64Url = (minimumBytes: number, maximumBytes: number) =>
  z
    .string()
    .min(Math.ceil((minimumBytes * 4) / 3))
    .max(Math.ceil((maximumBytes * 4) / 3))
    .regex(/^[A-Za-z0-9_-]+$/u, "Expected canonical unpadded base64url.")
    .refine((value) => {
      try {
        const length = decodeBase64Url(value).byteLength;
        return length >= minimumBytes && length <= maximumBytes;
      } catch {
        return false;
      }
    }, "Expected bounded canonical unpadded base64url.");

export const AppIdSchema = z
  .string()
  .min(3)
  .max(253)
  .regex(
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u,
    "Expected a lowercase reverse-domain application identifier with DNS-style labels."
  );

export const SessionIdSchema = base64Url(32);
export const CapabilityTokenSchema = base64Url(32);
export const Sha256Schema = base64Url(32);
export const X25519PublicKeySchema = base64Url(32);
export const AesGcmNonceSchema = base64Url(12);
export const TransferIdSchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9._-]+$/u);
export const IdentityIdSchema = z.string().regex(/^identity_[A-F0-9]{64}$/u);
export const FingerprintSchema = z.string().regex(/^[A-F0-9]{8}$/u);
export const CompressedPublicKeySchema = z.string().regex(/^(?:02|03)[A-F0-9]{64}$/u);

export const RelayUrlSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
      return (
        (url.protocol === "wss:" || (url.protocol === "ws:" && loopbackHosts.has(url.hostname))) &&
        url.username === "" &&
        url.password === "" &&
        url.search === "" &&
        url.hash === ""
      );
    } catch {
      return false;
    }
  }, "Expected wss://, or ws:// on a loopback host, without credentials, query, or fragment.");

export const PairingLinkPayloadSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    signalingUrl: RelayUrlSchema,
    sessionId: SessionIdSchema,
    joinCapability: CapabilityTokenSchema,
    expiresAt: z.number().int().positive(),
    appId: AppIdSchema,
    sasWords: z.number().int().min(4).max(8).default(DEFAULT_SAS_WORD_COUNT),
    adminCommitment: Sha256Schema
  })
  .strict();

export const RelayRoleSchema = z.enum(["admin", "joiner"]);
export const RoleCapabilitySchema = z
  .object({
    role: RelayRoleSchema,
    capability: CapabilityTokenSchema
  })
  .strict();

export const CreateSessionRequestSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("session.create"),
    appId: AppIdSchema,
    ttlMs: z.number().int().min(MIN_SESSION_TTL_MS).max(MAX_SESSION_TTL_MS).optional()
  })
  .strict();

export const CreateSessionResponseSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("session.created"),
    sessionId: SessionIdSchema,
    adminCapability: CapabilityTokenSchema,
    joinCapability: CapabilityTokenSchema,
    expiresAt: z.number().int().positive()
  })
  .strict();

const IceUrlSchema = z
  .string()
  .min(1)
  .max(2048)
  .regex(/^(?:stun|stuns|turn|turns):[^\s]+$/u);

export const IceServerSchema = z
  .object({
    urls: z.union([IceUrlSchema, z.array(IceUrlSchema).min(1).max(8)]),
    username: z.string().min(1).max(256).optional(),
    credential: z.string().min(1).max(512).optional(),
    credentialType: z.literal("password").optional()
  })
  .strict()
  .superRefine((server, context) => {
    const urls = typeof server.urls === "string" ? [server.urls] : server.urls;
    const hasTurnUrl = urls.some((url) => url.startsWith("turn:") || url.startsWith("turns:"));
    if (hasTurnUrl && (server.username === undefined || server.credential === undefined)) {
      context.addIssue({ code: "custom", message: "TURN servers require ephemeral credentials." });
    }
    if (!hasTurnUrl && (server.username !== undefined || server.credential !== undefined)) {
      context.addIssue({ code: "custom", message: "STUN servers must not include credentials." });
    }
  });

export const IceConfigurationRequestSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("session.ice.request"),
    role: RelayRoleSchema,
    capability: CapabilityTokenSchema
  })
  .strict();

export const IceConfigurationResponseSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("session.ice"),
    iceServers: z.array(IceServerSchema).max(16),
    iceTransportPolicy: z.enum(["all", "relay"]),
    expiresAt: z.number().int().positive()
  })
  .strict();

export const DtlsFingerprintSchema = z
  .object({
    algorithm: z.literal("sha-256"),
    value: z.string().regex(/^[A-Fa-f0-9]{2}(?::[A-Fa-f0-9]{2}){31}$/u)
  })
  .strict();

export const SessionDescriptionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("offer"),
      sdp: z
        .string()
        .min(1)
        .max(32 * 1024)
    })
    .strict(),
  z
    .object({
      type: z.literal("answer"),
      sdp: z
        .string()
        .min(1)
        .max(32 * 1024)
    })
    .strict()
]);

export const IceCandidateSchema = z
  .object({
    candidate: z
      .string()
      .min(1)
      .max(8 * 1024),
    sdpMid: z.string().max(256).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(65_535).nullable().optional(),
    usernameFragment: z.string().max(256).nullable().optional()
  })
  .strict();

export const RelayBindMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("relay.bind"),
    sessionId: SessionIdSchema,
    role: RelayRoleSchema,
    capability: CapabilityTokenSchema
  })
  .strict();

export const JoinMetadataMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("pair.join"),
    joinerPublicKey: X25519PublicKeySchema,
    deviceName: z.string().trim().min(1).max(128),
    appName: z.string().trim().min(1).max(128).optional(),
    appContext: z.string().trim().min(1).max(256).optional()
  })
  .strict();

export const OfferMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("signal.offer"),
    adminPublicKey: X25519PublicKeySchema,
    description: z
      .object({
        type: z.literal("offer"),
        sdp: z
          .string()
          .min(1)
          .max(32 * 1024)
      })
      .strict(),
    dtlsFingerprint: DtlsFingerprintSchema
  })
  .strict();

export const AnswerMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("signal.answer"),
    description: z
      .object({
        type: z.literal("answer"),
        sdp: z
          .string()
          .min(1)
          .max(32 * 1024)
      })
      .strict(),
    dtlsFingerprint: DtlsFingerprintSchema
  })
  .strict();

export const IceMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("signal.ice"),
    candidate: IceCandidateSchema.nullable()
  })
  .strict();

export const PairConfirmedMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("pair.confirmed"),
    role: RelayRoleSchema,
    sessionId: SessionIdSchema,
    transcriptDigest: Sha256Schema,
    authenticator: Sha256Schema
  })
  .strict();

export const TransferApprovedMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("transfer.approved"),
    transferId: TransferIdSchema
  })
  .strict();

export const PairCompleteMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("pair.complete"),
    transferId: TransferIdSchema
  })
  .strict();

export const PairAbortMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("pair.abort"),
    code: z.enum([
      "USER_CANCELLED",
      "PAIR_COMMITMENT_MISMATCH",
      "PAIR_SAS_REJECTED",
      "WEBRTC_FAILED",
      "LINK_IMPORT_FAILED",
      "TIMEOUT",
      "PROTOCOL_ERROR"
    ])
  })
  .strict();

export const RelayPingMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("relay.ping"),
    nonce: z
      .string()
      .min(8)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/u)
  })
  .strict();

export const RelayRoutableMessageSchema = z.discriminatedUnion("type", [
  JoinMetadataMessageSchema,
  OfferMessageSchema,
  AnswerMessageSchema,
  IceMessageSchema,
  PairConfirmedMessageSchema,
  TransferApprovedMessageSchema,
  PairCompleteMessageSchema,
  PairAbortMessageSchema
]);

export const RelayClientMessageSchema = z.discriminatedUnion("type", [
  RelayBindMessageSchema,
  JoinMetadataMessageSchema,
  OfferMessageSchema,
  AnswerMessageSchema,
  IceMessageSchema,
  PairConfirmedMessageSchema,
  TransferApprovedMessageSchema,
  PairCompleteMessageSchema,
  PairAbortMessageSchema,
  RelayPingMessageSchema
]);

export const RelayErrorCodeSchema = z.enum([
  "INVALID_MESSAGE",
  "NOT_BOUND",
  "SESSION_NOT_FOUND",
  "SESSION_EXPIRED",
  "CAPABILITY_INVALID",
  "ROLE_OCCUPIED",
  "ROLE_FORBIDDEN",
  "PEER_UNAVAILABLE",
  "RATE_LIMITED",
  "MESSAGE_TOO_LARGE",
  "PROTOCOL_VIOLATION",
  "SAS_CONFIRMATION_REQUIRED",
  "TRANSFER_REPLAY",
  "ORIGIN_FORBIDDEN",
  "TURN_UNAVAILABLE",
  "INTERNAL"
]);

export const RelayErrorMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("relay.error"),
    code: RelayErrorCodeSchema,
    message: z.string().min(1).max(160),
    retryable: z.boolean()
  })
  .strict();

export const RelayBoundMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("relay.bound"),
    sessionId: SessionIdSchema,
    role: RelayRoleSchema,
    expiresAt: z.number().int().positive(),
    peerConnected: z.boolean()
  })
  .strict();

export const RelayPeerMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("relay.peer"),
    role: RelayRoleSchema,
    state: z.enum(["connected", "disconnected"])
  })
  .strict();

export const RelayForwardMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("relay.forward"),
    from: RelayRoleSchema,
    message: RelayRoutableMessageSchema
  })
  .strict();

export const RelayPongMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("relay.pong"),
    nonce: z
      .string()
      .min(8)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/u)
  })
  .strict();

export const RelaySessionExpiredMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("relay.session.expired")
  })
  .strict();

export const RelaySessionCompletedMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("relay.session.completed"),
    transferId: TransferIdSchema
  })
  .strict();

export const RelayServerMessageSchema = z.discriminatedUnion("type", [
  RelayErrorMessageSchema,
  RelayBoundMessageSchema,
  RelayPeerMessageSchema,
  RelayForwardMessageSchema,
  RelayPongMessageSchema,
  RelaySessionExpiredMessageSchema,
  RelaySessionCompletedMessageSchema
]);

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

function isJsonValue(value: unknown, ancestors = new Set<object>(), depth = 0): value is JsonValue {
  if (value === null || typeof value === "boolean" || typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || depth > 64 || ancestors.has(value)) return false;

  const prototype = Object.getPrototypeOf(value) as object | null;
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return false;
  if (Object.getOwnPropertySymbols(value).length > 0) return false;

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.hasOwn(value, index) || !isJsonValue(value[index], ancestors, depth + 1))
          return false;
      }
      return true;
    }

    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor?.get !== undefined ||
        descriptor?.set !== undefined ||
        !isJsonValue((value as Record<string, unknown>)[key], ancestors, depth + 1)
      ) {
        return false;
      }
    }
    return true;
  } finally {
    ancestors.delete(value);
  }
}

export const JsonValueSchema = z.custom<JsonValue>(
  isJsonValue,
  "Expected a finite, acyclic JSON value."
);

export const PublicMetadataSchema = z
  .custom<Record<string, JsonValue>>((value) => {
    if (!isJsonValue(value) || value === null || Array.isArray(value)) return false;
    return Object.keys(value).every((key) => key.length >= 1 && key.length <= 256);
  }, "Expected a JSON-safe metadata object with valid keys.")
  .superRefine((metadata, context) => {
    try {
      if (canonicalJsonByteLength(metadata) > MAX_PUBLIC_METADATA_BYTES) {
        context.addIssue({ code: "custom", message: "Public metadata exceeds 16 KiB." });
      }
    } catch {
      context.addIssue({ code: "custom", message: "Public metadata is not JSON-safe." });
    }
  });

export const PublicProfileSchema = z
  .object({
    addresses: z
      .array(
        z
          .object({
            chainId: z.string().min(1).max(128),
            address: z
              .string()
              .min(1)
              .max(512)
              .refine((value) => !/^(?:xpub|tpub|ypub|zpub)/iu.test(value), {
                message: "Extended public keys are not public profile addresses."
              }),
            account: z.number().int().min(0).max(2_147_483_647).optional(),
            index: z.number().int().min(0).max(2_147_483_647).optional()
          })
          .strict()
      )
      .max(64)
  })
  .strict()
  .superRefine((profile, context) => {
    const paths = new Set<string>();
    for (const [position, address] of profile.addresses.entries()) {
      const key = `${address.chainId}:${address.account ?? 0}:${address.index ?? 0}`;
      if (paths.has(key)) {
        context.addIssue({
          code: "custom",
          path: ["addresses", position],
          message: "Public profile derivation paths must be unique."
        });
      }
      paths.add(key);
    }
  });

const IdentityLabelSchema = z
  .string()
  .min(1)
  .refine((value) => value === value.trim(), "Identity labels must already be trimmed.")
  .refine((value) => [...value].length <= 128, "Identity labels exceed 128 code points.")
  .refine(
    (value) => new TextEncoder().encode(value).byteLength <= 512,
    "Identity labels exceed 512 UTF-8 bytes."
  );

const CanonicalIsoTimestampSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u)
  .refine((value) => {
    const milliseconds = Date.parse(value);
    return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value;
  }, "Expected a canonical ISO-8601 UTC timestamp.");

const KeystoreStringSchema = z
  .string()
  .min(2)
  .max(64 * 1024)
  .refine(
    (value) => new TextEncoder().encode(value).byteLength <= 64 * 1024,
    "Keystore exceeds 64 KiB."
  );

/** Identity-owned transfer DTO. Device-local lastAccess, selection, and auto-lock are forbidden. */
export const IdentityTransferDtoSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    id: IdentityIdSchema,
    fingerprint: FingerprintSchema,
    publicKey: CompressedPublicKeySchema,
    label: IdentityLabelSchema,
    metadata: PublicMetadataSchema,
    createdAt: CanonicalIsoTimestampSchema,
    keystore: KeystoreStringSchema,
    publicProfile: PublicProfileSchema.optional()
  })
  .strict()
  .superRefine((record, context) => {
    try {
      if (canonicalJsonByteLength(record) > MAX_TRANSFER_BYTES) {
        context.addIssue({ code: "custom", message: "Identity transfer record exceeds 256 KiB." });
      }
    } catch {
      context.addIssue({ code: "custom", message: "Identity transfer record is not JSON-safe." });
    }
  });

export const TransferAadSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    sessionId: SessionIdSchema,
    appId: AppIdSchema,
    /** SHA-256 of the complete, length-framed SAS transcript (including app context). */
    transcriptDigest: Sha256Schema,
    transferId: TransferIdSchema,
    senderPublicKey: X25519PublicKeySchema,
    recipientPublicKey: X25519PublicKeySchema,
    adminDtlsFingerprint: DtlsFingerprintSchema,
    joinerDtlsFingerprint: DtlsFingerprintSchema,
    payloadType: z.literal("ghostid.identity.transfer")
  })
  .strict();

export const EncryptedIdentityEnvelopeSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("ghostid.identity.transfer"),
    algorithm: z.literal("X25519-HKDF-SHA256-AES-256-GCM"),
    senderPublicKey: z
      .object({ encoding: z.literal("raw-base64url"), publicKey: X25519PublicKeySchema })
      .strict(),
    recipientPublicKey: z
      .object({ encoding: z.literal("raw-base64url"), publicKey: X25519PublicKeySchema })
      .strict(),
    iv: AesGcmNonceSchema,
    ciphertext: boundedBase64Url(16, MAX_TRANSFER_BYTES),
    aad: TransferAadSchema
  })
  .strict()
  .superRefine((envelope, context) => {
    if (envelope.senderPublicKey.publicKey !== envelope.aad.senderPublicKey) {
      context.addIssue({
        code: "custom",
        message: "Envelope sender must match the authenticated sender."
      });
    }
    if (envelope.recipientPublicKey.publicKey !== envelope.aad.recipientPublicKey) {
      context.addIssue({
        code: "custom",
        message: "Envelope recipient must match the authenticated recipient."
      });
    }
    try {
      if (canonicalJsonByteLength(envelope) > MAX_TRANSFER_BYTES) {
        context.addIssue({ code: "custom", message: "Encrypted transfer exceeds 256 KiB." });
      }
    } catch {
      context.addIssue({ code: "custom", message: "Encrypted transfer is not JSON-safe." });
    }
  });

export const TransferImportedAckSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("ghostid.identity.imported"),
    sessionId: SessionIdSchema,
    transferId: TransferIdSchema,
    ciphertextDigest: Sha256Schema,
    authenticator: Sha256Schema
  })
  .strict();

export const TransferFailedMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("ghostid.identity.import-failed"),
    sessionId: SessionIdSchema,
    transferId: TransferIdSchema,
    code: z.enum(["IDENTITY_EXISTS", "LINK_IMPORT_FAILED", "INVALID_TRANSFER"]),
    ciphertextDigest: Sha256Schema,
    authenticator: Sha256Schema
  })
  .strict();

export const DataChannelControlMessageSchema = z.discriminatedUnion("type", [
  EncryptedIdentityEnvelopeSchema,
  TransferImportedAckSchema,
  TransferFailedMessageSchema
]);

export type AppId = z.infer<typeof AppIdSchema>;
export type PairingLinkPayload = z.infer<typeof PairingLinkPayloadSchema>;
export type RelayRole = z.infer<typeof RelayRoleSchema>;
export type RoleCapability = z.infer<typeof RoleCapabilitySchema>;
export type CreateSessionRequest = z.infer<typeof CreateSessionRequestSchema>;
export type CreateSessionResponse = z.infer<typeof CreateSessionResponseSchema>;
export type IceServer = z.infer<typeof IceServerSchema>;
export type IceConfigurationRequest = z.infer<typeof IceConfigurationRequestSchema>;
export type IceConfigurationResponse = z.infer<typeof IceConfigurationResponseSchema>;
export type DtlsFingerprint = z.infer<typeof DtlsFingerprintSchema>;
export type SessionDescription = z.infer<typeof SessionDescriptionSchema>;
export type IceCandidate = z.infer<typeof IceCandidateSchema>;
export type RelayBindMessage = z.infer<typeof RelayBindMessageSchema>;
export type PairConfirmedMessage = z.infer<typeof PairConfirmedMessageSchema>;
export type PairCompleteMessage = z.infer<typeof PairCompleteMessageSchema>;
export type RelayRoutableMessage = z.infer<typeof RelayRoutableMessageSchema>;
export type RelayClientMessage = z.infer<typeof RelayClientMessageSchema>;
export type RelayErrorCode = z.infer<typeof RelayErrorCodeSchema>;
export type RelayErrorMessage = z.infer<typeof RelayErrorMessageSchema>;
export type RelayServerMessage = z.infer<typeof RelayServerMessageSchema>;
export type IdentityTransferDto = z.infer<typeof IdentityTransferDtoSchema>;
export type TransferAad = z.infer<typeof TransferAadSchema>;
export type EncryptedIdentityEnvelope = z.infer<typeof EncryptedIdentityEnvelopeSchema>;
export type TransferImportedAck = z.infer<typeof TransferImportedAckSchema>;
export type TransferFailedMessage = z.infer<typeof TransferFailedMessageSchema>;
export type DataChannelControlMessage = z.infer<typeof DataChannelControlMessageSchema>;
