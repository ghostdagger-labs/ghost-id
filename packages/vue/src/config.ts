import type {
  GhostIdCopy,
  GhostIdTerminology,
  GhostIdUiConfig,
  ResolvedGhostIdUiConfig
} from "./types.js";

const DEFAULT_TERMINOLOGY: GhostIdTerminology = {
  identity: "identity",
  identities: "identities"
};

const DEFAULT_COPY: GhostIdCopy = {
  welcomeTitle: "Your identity, held by you",
  welcomeDescription: "Create, restore, or link your identity on this device.",
  seedWarning:
    "Anyone who sees these words can control this identity. Keep them private and offline.",
  passwordLocal: "Your password never leaves this device.",
  matchPrompt: "Confirm these words match on both devices.",
  mismatchPrompt: "The words do not match. Cancel this connection.",
  importComplete: "The identity is encrypted on this device.",
  waitingForDevice: "Keep this screen open while the other device connects.",
  originalPassword: "Enter the password used on the sharing device.",
  strings: {
    stepIndicator: "Step {step} of {total}",
    actionFailed: "The action could not be completed.",
    passwordLabel: "Password",
    hidePassword: "Hide password",
    showPassword: "Show password",
    seedConcealed: "•••• •••• ••••",
    seedWordsLabel: "Seed phrase words",
    seedSheetLabel: "Seed phrase transcription sheet",
    seedSheetHeading: "Transcription sheet · {count} words",
    seedSheetOrderNote: "Numbers matter. Write every word in its numbered position.",
    seedPlacementLegend: "Reconstruct your seed phrase",
    seedPositionsLabel: "Seed phrase positions",
    seedEmptyPosition: "Position {position}, empty",
    seedFilledPositionRemove: "Position {position}, {word}. Remove word",
    seedEmptySlot: "Empty",
    seedWordBankInstruction: "Choose words in the order written on your backup",
    seedPhraseLabel: "Seed phrase",
    seedWordLabel: "Seed word {position}",
    hideWords: "Hide words",
    revealWords: "Reveal words",
    verificationIdle: "Complete the phrase, then check it.",
    verificationSuccess: "The phrase matches.",
    verificationFailure: "That phrase does not match. Try again.",
    chooseActionTitle: "Add {anIdentity}",
    chooseActionDescription: "Choose how you want to continue.",
    chooseActionAriaLabel: "Ways to add {anIdentity}",
    generateSeedTitle: "Back up your seed phrase",
    previousWord: "Previous word",
    nextWord: "Next word",
    backupAcknowledgement: "I understand this is the only backup and have stored it privately.",
    backupPromptTitle: "Keep your backup offline",
    backupPromptDescription:
      "Before continuing, make sure the complete phrase is stored somewhere private.",
    backupPromptAcknowledgement: "I've stored this offline.",
    verifySeedTitle: "Verify your backup",
    verifySeedPlaceDescription: "Place each word in its original position.",
    verifySeedTypeDescription: "Type the phrase in its original order.",
    checkPhrase: "Check phrase",
    restoreSeedTitle: "Restore {anIdentity}",
    restoreSeedDescription:
      "Enter all 12 or 24 words. You can paste a complete phrase into any field.",
    restoreSeedMalformed: "Check every word and the phrase checksum.",
    nameIdentityTitle: "Name this {identity}",
    nameIdentityDescription: "This name is stored on this device and can be changed later.",
    identityNameLabel: "{Identity} name",
    createPasswordTitle: "Encrypt this {identity}",
    confirmPasswordLabel: "Confirm password",
    passwordStrengthLabel: "Password strength",
    passwordsMismatch: "Passwords do not match.",
    selectIdentityTitle: "Choose {anIdentity}",
    selectIdentityDescription: "Choose one to unlock.",
    selectIdentityEmpty: "No {identities} are stored on this device.",
    encryptedOnDevice: "Encrypted on this device",
    lastUsedBadge: "Last used",
    notUsedYet: "Not used yet",
    recentlyUsed: "Recently used",
    usedJustNow: "Used just now",
    usedMinuteAgo: "Used 1 minute ago",
    usedMinutesAgo: "Used {count} minutes ago",
    usedHourAgo: "Used 1 hour ago",
    usedHoursAgo: "Used {count} hours ago",
    usedDayAgo: "Used 1 day ago",
    usedDaysAgo: "Used {count} days ago",
    unlockIdentityTitle: "Unlock {label}",
    forgotPassword: "Forgot password?",
    setupCompleteTitle: "{label} is ready",
    setupCompleteDefaultLabel: "Your {identity}",
    setupCompleteDescription: "It is encrypted on this device and currently unlocked.",
    shareStartTitle: "Link another device to this {identity}",
    shareStartDescription:
      "The other device will receive a full independent copy. It cannot be revoked remotely later.",
    shareStartWarning: "Only continue for a device you control.",
    beginSharing: "Begin sharing",
    creatingShareTitle: "Creating a private link",
    creatingShareDescription: "Preparing a short-lived session for your other device.",
    shareCodeTitle: "Open this link on your other device",
    deviceLinkValueLabel: "Device link value",
    deviceLinkLabel: "Device link",
    expiresAt: "Expires {expiresAt}",
    copyLink: "Copy link",
    awaitingDeviceTitle: "Waiting for your other device",
    awaitingDeviceDescription:
      "Keep this screen open. The session will end automatically if no device joins.",
    peerDeviceLabel: "Device",
    peerAppLabel: "App",
    peerContextLabel: "Context",
    securityWordsLabel: "Security comparison words",
    sasConfirmation: "These words match on both devices.",
    reviewDeviceTitle: "Verify the other device",
    transferringTitle: "Encrypting and transferring",
    transferringDescription:
      "Keep both devices nearby until the receiving device confirms a durable import.",
    shareResultTitle: "Device linking finished",
    joinEnterTitle: "Link this device",
    joinEnterDescription:
      "Scan the code shown by your other device, or paste the complete device link.",
    cameraScanFailed: "Camera scanning failed.",
    scanning: "Scanning…",
    scanCode: "Scan code",
    joinConnectingTitle: "Connecting securely",
    joinConnectingDescription: "Verifying the sharing device and opening a private connection.",
    joinCompareTitle: "Compare security words",
    sasMismatch: "They do not match",
    sasMatch: "These match",
    joinReceivingTitle: "Receiving encrypted {identity}",
    joinReceivingDescription: "The encrypted record is being validated and saved on this device.",
    importedIdentityLabel: "Imported {identity}",
    joinUnlockTitle: "Unlock {label}",
    originalPasswordLabel: "Original password",
    joinResultTitle: "{Identity} linking finished",
    identityHomeDescription: "Manage this {identity} without exposing its private seed.",
    statusLabel: "Status",
    fingerprintLabel: "Fingerprint",
    createdLabel: "Created",
    lastUsedLabel: "Last used",
    managementAriaLabel: "{Identity} management",
    renameAction: "Rename",
    changePasswordAction: "Change password",
    revealSeedAction: "Reveal seed phrase",
    autoLockAction: "Auto-lock",
    deleteIdentityAction: "Delete {identity}",
    renameIdentityTitle: "Rename {identity}",
    renameIdentityDescription: "Renaming does not decrypt the seed or require a password.",
    changePasswordTitle: "Change password",
    changePasswordDescription: "This changes encryption only on this device.",
    currentPasswordLabel: "Current password",
    newPasswordLabel: "New password",
    confirmNewPasswordLabel: "Confirm new password",
    newPasswordStrengthLabel: "New password strength",
    revealSeedTitle: "Reveal seed phrase",
    freshPasswordRequirement:
      "Enter the password again, even if this {identity} is already unlocked.",
    done: "Done",
    autoLockTitle: "Auto-lock",
    autoLockDescription: "Choose how long this {identity} stays unlocked after activity.",
    lockAfterLabel: "Lock after",
    flowCompleteTitle: "Complete",
    flowCancelledTitle: "Flow cancelled",
    flowStoppedTitle: "This flow stopped",
    flowCompleteDescription: "The operation finished.",
    flowStoppedDescription: "No sensitive input from this flow was retained.",
    returnToIdentities: "Return to {identities}",
    startAgain: "Start again",
    preparingFlow: "Preparing flow…",
    unknownScreen: "Unknown GhostID screen: {screen}",
    persistingTitle: "Encrypting and saving",
    persistingDescription: "Keep this window open until the {identity} is stored.",
    unlockingTitle: "Unlocking",
    unlockingDescription: "Decrypting locally on this device."
  },
  actions: {
    create: "Create",
    restore: "Restore",
    link: "Link a device",
    continue: "Continue",
    cancel: "Cancel",
    back: "Back",
    approve: "Approve",
    deny: "Deny",
    reveal: "Reveal",
    hide: "Hide",
    retry: "Try again",
    save: "Save",
    unlock: "Unlock",
    allIdentities: "All identities"
  }
};

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value && typeof value === "object" && !Object.isFrozen(value) && !seen.has(value)) {
    seen.add(value);
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested, seen);
  }
  return value;
}

export function resolveGhostIdUiConfig(config: GhostIdUiConfig = {}): ResolvedGhostIdUiConfig {
  const scanner = config.scanner;
  const terminology = {
    ...DEFAULT_TERMINOLOGY,
    ...config.terminology
  };
  const replaceTerm = (value: string) =>
    value
      .replaceAll("identities", terminology.identities)
      .replaceAll("identity", terminology.identity);
  const copy = {
    ...DEFAULT_COPY,
    ...config.copy,
    actions: { ...DEFAULT_COPY.actions, ...config.copy?.actions },
    strings: { ...DEFAULT_COPY.strings, ...config.copy?.strings }
  };
  for (const key of Object.keys(copy).filter(
    (key) => key !== "actions" && key !== "strings"
  ) as (keyof Omit<GhostIdCopy, "actions" | "strings">)[]) {
    copy[key] = replaceTerm(copy[key]);
  }

  const autoLockOptions = deepFreeze(
    (
      config.autoLockOptions ?? [
        { label: "Use app default", policy: null },
        {
          label: "5 minutes",
          policy: { mode: "duration", durationMs: 300_000, resetOnActivity: true }
        },
        {
          label: "15 minutes",
          policy: { mode: "duration", durationMs: 900_000, resetOnActivity: true }
        },
        {
          label: "30 minutes",
          policy: { mode: "duration", durationMs: 1_800_000, resetOnActivity: true }
        },
        { label: "Never", policy: { mode: "never" } }
      ]
    ).map((option) => ({
      label: option.label,
      policy: option.policy ? { ...option.policy } : null
    }))
  );
  const resolved: ResolvedGhostIdUiConfig = {
    seedReveal: config.seedReveal ?? "grid",
    verification: config.verification ?? "type",
    unlock: config.unlock ?? "card",
    terminology: deepFreeze(terminology),
    copy: deepFreeze(copy),
    autoLockOptions,
    // Adapters/components are opaque consumer objects. Freeze only wrappers so
    // resolving config never mutates a Vue component or adapter owned by the app.
    ...(config.qr
      ? {
          qr: Object.freeze({ ...(config.qr.component ? { component: config.qr.component } : {}) })
        }
      : {}),
    ...(scanner
      ? { scanner: Object.freeze({ scan: (signal: AbortSignal) => scanner.scan(signal) }) }
      : {})
  };
  return Object.freeze(resolved);
}

export function formatGhostIdCopy(
  template: string,
  terminology: GhostIdTerminology,
  values: Readonly<Record<string, string | number>> = {}
): string {
  const capitalize = (value: string) =>
    value.length === 0 ? value : `${value[0]?.toUpperCase()}${value.slice(1)}`;
  const indefinite = (value: string) => `${/^[aeiou]/iu.test(value) ? "an" : "a"} ${value}`;
  const replacements: Readonly<Record<string, string | number>> = {
    identity: terminology.identity,
    identities: terminology.identities,
    Identity: capitalize(terminology.identity),
    Identities: capitalize(terminology.identities),
    anIdentity: indefinite(terminology.identity),
    AnIdentity: capitalize(indefinite(terminology.identity)),
    ...values
  };
  return template.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/gu, (match, key: string) => {
    const replacement = replacements[key];
    return replacement === undefined ? match : String(replacement);
  });
}
