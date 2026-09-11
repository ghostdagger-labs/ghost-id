import { decodeCanonicalJson, encodeCanonicalJson } from "./encoding.js";
import {
  MAX_SESSION_TTL_MS,
  PairingLinkPayloadSchema,
  type PairingLinkPayload
} from "./schemas.js";

export const PAIRING_LINK_PREFIX = "ghostid://link/v1/";
export const MAX_PAIRING_LINK_PAYLOAD_BYTES = 4096;
/** Maximum unpadded base64url characters capable of encoding the byte limit. */
export const MAX_PAIRING_LINK_PAYLOAD_ENCODED_CHARACTERS = Math.ceil(
  (MAX_PAIRING_LINK_PAYLOAD_BYTES * 4) / 3
);

export type PairingLinkErrorCode =
  "PAIRING_LINK_MALFORMED" | "PAIRING_LINK_UNSUPPORTED" | "PAIRING_LINK_EXPIRED";

export class PairingLinkError extends Error {
  public readonly code: PairingLinkErrorCode;

  public constructor(code: PairingLinkErrorCode, message: string) {
    super(message);
    this.name = "PairingLinkError";
    this.code = code;
  }
}

export function encodePairingLink(payload: PairingLinkPayload): string {
  const parsed = PairingLinkPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new PairingLinkError("PAIRING_LINK_MALFORMED", "Pairing-link fields are invalid.");
  }
  return `${PAIRING_LINK_PREFIX}${encodeCanonicalJson(parsed.data)}`;
}

export interface DecodePairingLinkOptions {
  now?: number;
  allowExpired?: boolean;
}

export function decodePairingLink(
  value: string,
  options: DecodePairingLinkOptions = {}
): PairingLinkPayload {
  if (!value.startsWith("ghostid://")) {
    throw new PairingLinkError("PAIRING_LINK_MALFORMED", "This is not a GhostID pairing link.");
  }
  if (!value.startsWith(PAIRING_LINK_PREFIX)) {
    throw new PairingLinkError(
      "PAIRING_LINK_UNSUPPORTED",
      "This GhostID pairing-link version is not supported."
    );
  }

  const encoded = value.slice(PAIRING_LINK_PREFIX.length);
  if (
    encoded.length === 0 ||
    encoded.length > MAX_PAIRING_LINK_PAYLOAD_ENCODED_CHARACTERS ||
    encoded.includes("/") ||
    encoded.includes("?") ||
    encoded.includes("#")
  ) {
    throw new PairingLinkError("PAIRING_LINK_MALFORMED", "The pairing link is malformed.");
  }

  let decoded: unknown;
  try {
    decoded = decodeCanonicalJson(encoded, MAX_PAIRING_LINK_PAYLOAD_BYTES);
  } catch {
    throw new PairingLinkError("PAIRING_LINK_MALFORMED", "The pairing link payload is malformed.");
  }

  const parsed = PairingLinkPayloadSchema.safeParse(decoded);
  if (!parsed.success) {
    throw new PairingLinkError("PAIRING_LINK_MALFORMED", "The pairing link payload is invalid.");
  }

  const now = options.now ?? Date.now();
  if (parsed.data.expiresAt > now + MAX_SESSION_TTL_MS) {
    throw new PairingLinkError(
      "PAIRING_LINK_MALFORMED",
      "The pairing link expiration exceeds the v1 session lifetime."
    );
  }
  if (!options.allowExpired && parsed.data.expiresAt <= now) {
    throw new PairingLinkError("PAIRING_LINK_EXPIRED", "This pairing link has expired.");
  }
  return parsed.data;
}
