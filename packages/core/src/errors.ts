export const GHOST_ID_ERROR_CODES = [
  "CONFIG_INVALID",
  "EXPERIENCE_BUSY",
  "DISPOSED",
  "MNEMONIC_INVALID",
  "PASSWORD_WEAK",
  "PASSWORD_MISMATCH",
  "UNLOCK_FAILED",
  "KEYSTORE_MALFORMED",
  "ADAPTER_MISSING",
  "DERIVATION_FAILED",
  "IDENTITY_NOT_FOUND",
  "IDENTITY_EXISTS",
  "IDENTITY_LOCKED",
  "IDENTITY_NOT_ACTIVE",
  "IDENTITY_BINDING_MISMATCH",
  "LABEL_INVALID",
  "METADATA_INVALID",
  "TRANSFER_INVALID",
  "PAIR_COMMITMENT_MISMATCH",
  "PAIR_SAS_REJECTED",
  "LINKING_NOT_CONFIGURED",
  "SIGNALING_FAILED",
  "WEBRTC_FAILED",
  "ENVELOPE_RECIPIENT_MISMATCH",
  "ENVELOPE_DECRYPT_FAILED",
  "LINK_IMPORT_FAILED",
  "TIMEOUT",
  "STORAGE_FAILED",
  "OPERATION_FAILED"
] as const;

export type GhostIdErrorCode = (typeof GHOST_ID_ERROR_CODES)[number];

export interface GhostIdErrorContext {
  readonly identityId?: string;
  readonly sessionId?: string;
  readonly operation?: string;
}

const DEFAULT_MESSAGES: Readonly<Record<GhostIdErrorCode, string>> = {
  CONFIG_INVALID: "GhostID is not configured correctly.",
  EXPERIENCE_BUSY: "Another identity experience is already active for this client.",
  DISPOSED: "This GhostID client has been disposed.",
  MNEMONIC_INVALID: "The recovery phrase is invalid.",
  PASSWORD_WEAK: "Choose a stronger password.",
  PASSWORD_MISMATCH: "The passwords do not match.",
  UNLOCK_FAILED: "The identity could not be unlocked.",
  KEYSTORE_MALFORMED: "This identity file could not be read.",
  ADAPTER_MISSING: "The requested blockchain adapter is not configured.",
  DERIVATION_FAILED: "Public identity details could not be derived.",
  IDENTITY_NOT_FOUND: "The identity was not found.",
  IDENTITY_EXISTS: "This identity is already stored on this device.",
  IDENTITY_LOCKED: "The identity is locked.",
  IDENTITY_NOT_ACTIVE: "The requested identity is not active.",
  IDENTITY_BINDING_MISMATCH: "The identity record does not match its encrypted contents.",
  LABEL_INVALID: "Enter a valid identity name.",
  METADATA_INVALID: "Identity metadata is invalid.",
  TRANSFER_INVALID: "The linked identity record is invalid.",
  PAIR_COMMITMENT_MISMATCH: "The pairing commitment did not match.",
  PAIR_SAS_REJECTED: "The pairing words were rejected.",
  LINKING_NOT_CONFIGURED: "Device linking is not configured.",
  SIGNALING_FAILED: "The devices could not be introduced.",
  WEBRTC_FAILED: "The private device connection failed.",
  ENVELOPE_RECIPIENT_MISMATCH: "The transfer was intended for another device.",
  ENVELOPE_DECRYPT_FAILED: "The identity transfer could not be authenticated.",
  LINK_IMPORT_FAILED: "The linked identity could not be saved.",
  TIMEOUT: "The operation timed out.",
  STORAGE_FAILED: "Local identity storage failed.",
  OPERATION_FAILED: "The operation could not be completed."
};

export class GhostIdError extends Error {
  readonly code: GhostIdErrorCode;
  readonly retryable: boolean;
  readonly context?: Readonly<GhostIdErrorContext>;

  constructor(
    code: GhostIdErrorCode,
    options: {
      readonly message?: string;
      readonly retryable?: boolean;
      readonly context?: GhostIdErrorContext;
      readonly cause?: unknown;
    } = {}
  ) {
    // Raw causes are deliberately not attached: adapter/browser errors are untrusted
    // and may accidentally contain secret inputs or implementation-specific details.
    super(options.message ?? DEFAULT_MESSAGES[code]);
    this.name = "GhostIdError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.context = options.context ? Object.freeze({ ...options.context }) : undefined;
  }
}

export function isGhostIdError(error: unknown, code?: GhostIdErrorCode): error is GhostIdError {
  return error instanceof GhostIdError && (code === undefined || error.code === code);
}

export function operationError(error: unknown, context?: GhostIdErrorContext): GhostIdError {
  if (error instanceof GhostIdError) return error;
  return new GhostIdError("OPERATION_FAILED", { cause: error, context });
}
