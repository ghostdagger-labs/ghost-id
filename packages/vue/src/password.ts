import {
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_CODE_POINTS,
  assessPassword as assessCorePassword
} from "@ghostdagger/ghostid-core";
import { onScopeDispose, readonly, ref, watch, type WatchSource } from "vue";

export interface PasswordAssessment {
  readonly valid: boolean;
  readonly score?: number;
  readonly message?: string;
}

export type PasswordStrengthState = "empty" | "too-short" | "weak" | "fair" | "good" | "strong";

export interface PasswordStrengthPresentation {
  readonly meterValue: number;
  readonly score: number;
  readonly state: PasswordStrengthState;
}

export type PasswordAssessor = (
  password: string
) => PasswordAssessment | Promise<PasswordAssessment>;

export async function defaultPasswordAssessor(password: string): Promise<PasswordAssessment> {
  const result = await assessCorePassword(password);
  let message: string;
  if (result.valid) message = "Password meets the local strength policy.";
  else if (result.codePoints === 0) {
    message = "12 characters minimum. A few unrelated words is the easiest strong choice.";
  } else if (result.codePoints < MIN_PASSWORD_CODE_POINTS) {
    message = `Needs at least ${MIN_PASSWORD_CODE_POINTS} characters. Blocked until it is.`;
  } else if (result.bytes > MAX_PASSWORD_BYTES) {
    message = `Use no more than ${MAX_PASSWORD_BYTES} UTF-8 bytes.`;
  } else {
    message =
      result.feedback.warning ||
      result.feedback.suggestions[0] ||
      "Choose a longer, less predictable password.";
  }
  return Object.freeze({ valid: result.valid, score: result.score, message });
}

/** Converts policy and estimator results into the continuous meter used by the reference UI. */
export function passwordStrengthPresentation(
  password: string,
  assessment: PasswordAssessment
): PasswordStrengthPresentation {
  const codePoints = [...password.normalize("NFC")].length;
  const score = Math.max(0, Math.min(4, assessment.score ?? 0));
  if (codePoints === 0) return Object.freeze({ meterValue: 0, score, state: "empty" });
  if (codePoints < MIN_PASSWORD_CODE_POINTS) {
    return Object.freeze({
      meterValue: Math.min(codePoints * 0.11, 1.12),
      score,
      state: "too-short"
    });
  }
  return Object.freeze({
    meterValue: Math.max(score, 0.5),
    score,
    state: score <= 1 ? "weak" : score === 2 ? "fair" : score === 3 ? "good" : "strong"
  });
}

const checkingAssessment: PasswordAssessment = Object.freeze({
  valid: false,
  score: 0,
  message: "Checking password strength…"
});

/** Resolves synchronous or asynchronous developer assessors without accepting stale results. */
export function usePasswordAssessment(
  password: WatchSource<string>,
  assessor: WatchSource<PasswordAssessor>
) {
  const assessment = ref<PasswordAssessment>(checkingAssessment);
  const pending = ref(true);
  let revision = 0;
  let disposed = false;

  watch(
    [password, assessor],
    ([value, assess]) => {
      const request = ++revision;
      pending.value = true;
      assessment.value = checkingAssessment;
      void Promise.resolve()
        .then(() => assess(value))
        .then(
          (result) => {
            if (disposed || request !== revision) return;
            const score =
              typeof result.score === "number" && Number.isFinite(result.score)
                ? Math.max(0, Math.min(4, result.score))
                : 0;
            assessment.value = Object.freeze({
              valid: result.valid === true,
              score,
              ...(result.message ? { message: result.message } : {})
            });
            pending.value = false;
          },
          () => {
            if (disposed || request !== revision) return;
            assessment.value = Object.freeze({
              valid: false,
              score: 0,
              message: "Password strength could not be checked."
            });
            pending.value = false;
          }
        );
    },
    { immediate: true }
  );

  onScopeDispose(() => {
    disposed = true;
    revision += 1;
  });
  return { assessment: readonly(assessment), pending: readonly(pending) };
}
