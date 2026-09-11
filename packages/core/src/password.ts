import { GhostIdError } from "./errors.js";
import { utf8 } from "./utils.js";

export const MIN_PASSWORD_CODE_POINTS = 12;
export const MAX_PASSWORD_BYTES = 256;
export const MIN_PASSWORD_SCORE = 3;

export interface PasswordAssessment {
  readonly normalized: string;
  readonly codePoints: number;
  readonly bytes: number;
  readonly score: 0 | 1 | 2 | 3 | 4;
  readonly valid: boolean;
  readonly feedback: {
    readonly warning: string;
    readonly suggestions: readonly string[];
  };
}

export function normalizePassword(password: string): string {
  return password.normalize("NFC");
}

function hasControlCharacters(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0)!;
    return codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f);
  });
}

interface StrengthResult {
  readonly score: 0 | 1 | 2 | 3 | 4;
  readonly feedback: { readonly warning: string | null; readonly suggestions: readonly string[] };
}

interface StrengthEstimator {
  check(password: string): StrengthResult;
}

let estimatorPromise: Promise<StrengthEstimator> | undefined;

async function loadEstimator(): Promise<StrengthEstimator> {
  if (!estimatorPromise) {
    estimatorPromise = Promise.all([
      import("@zxcvbn-ts/core"),
      import("@zxcvbn-ts/language-common"),
      import("@zxcvbn-ts/language-en")
    ]).then(
      ([{ ZxcvbnFactory }, common, english]) =>
        new ZxcvbnFactory({
          translations: english.translations,
          graphs: common.adjacencyGraphs,
          dictionary: { ...common.dictionary, ...english.dictionary }
        })
    );
  }
  return estimatorPromise;
}

/** @internal Test seam for proving resource guards run before the estimator loads. */
export async function assessPasswordWithEstimator(
  password: string,
  estimatorLoader: () => Promise<StrengthEstimator>
): Promise<PasswordAssessment> {
  const normalized = normalizePassword(password);
  const codePoints = [...normalized].length;
  const bytes = utf8(normalized).byteLength;
  const containsControlCharacters = hasControlCharacters(normalized);
  if (
    codePoints < MIN_PASSWORD_CODE_POINTS ||
    bytes > MAX_PASSWORD_BYTES ||
    containsControlCharacters
  ) {
    return Object.freeze({
      normalized,
      codePoints,
      bytes,
      score: 0,
      valid: false,
      feedback: Object.freeze({ warning: "", suggestions: Object.freeze([]) })
    });
  }

  const result = (await estimatorLoader()).check(normalized);
  return Object.freeze({
    normalized,
    codePoints,
    bytes,
    score: result.score,
    valid: result.score >= MIN_PASSWORD_SCORE,
    feedback: Object.freeze({
      warning: result.feedback.warning ?? "",
      suggestions: Object.freeze([...result.feedback.suggestions])
    })
  });
}

export function assessPassword(password: string): Promise<PasswordAssessment> {
  return assessPasswordWithEstimator(password, loadEstimator);
}

export async function assertStrongPassword(
  password: string,
  confirmation?: string
): Promise<string> {
  const assessment = await assessPassword(password);
  if (confirmation !== undefined && assessment.normalized !== normalizePassword(confirmation)) {
    throw new GhostIdError("PASSWORD_MISMATCH", { retryable: true });
  }
  if (!assessment.valid) {
    const message = hasControlCharacters(assessment.normalized)
      ? "Password must not contain control characters."
      : assessment.bytes > MAX_PASSWORD_BYTES
        ? "Password must be no more than 256 UTF-8 bytes."
        : assessment.codePoints < MIN_PASSWORD_CODE_POINTS
          ? "Password must contain at least 12 characters."
          : assessment.feedback.warning || "Choose a less predictable password.";
    throw new GhostIdError("PASSWORD_WEAK", { message, retryable: true });
  }
  return assessment.normalized;
}

/** Normalization and DoS cap for an existing password; does not reapply creation strength rules. */
export function normalizeExistingPassword(password: string): string {
  const normalized = normalizePassword(password);
  if (utf8(normalized).byteLength > MAX_PASSWORD_BYTES || hasControlCharacters(normalized)) {
    throw new GhostIdError("UNLOCK_FAILED", { retryable: true });
  }
  return normalized;
}
