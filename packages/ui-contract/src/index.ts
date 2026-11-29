export type GhostIdColorScheme = "light" | "dark";

export interface GhostIdTerminology {
  readonly identity: string;
  readonly identities: string;
}

const DEFAULT_COPY_SOURCE = {
  strings: {
    welcomeTitle: "{AnIdentity} only you control.",
    welcomeDescription: "No account and no password reset. Your keys stay on this device.",
    seedWarning:
      "Anyone who sees these words can control this {identity}. Keep them private and offline.",
    passwordLocal: "Your password never leaves this device.",
    matchPrompt: "",
    mismatchPrompt: "If any word differs, deny.",
    importComplete: "The {identity} is encrypted on this device.",
    waitingForDevice: "Keep this window open.",
    originalPassword: "Use the password you set for “{label}”.",
    stepIndicator: "Step {step} of {total}",
    createSeedStep: "Step {step} of {total} · Your seed phrase",
    backupStep: "Step {step} of {total} · Backup check",
    verifyStep: "Step {step} of {total} · Verify",
    restoreStep: "Step {step} of {total} · Restore",
    nameStep: "Step {step} of {total} · Name it",
    passwordStep: "Step {step} of {total} · Lock it",
    shareStep: "Sharing device · step {step} of {total}",
    shareReviewStep: "Sharing device · step {step} of {total}",
    joinStep: "New device · step {step} of {total}",
    joinReviewStep: "New device · step {step} of {total}",
    actionFailed: "The action could not be completed.",
    passwordLabel: "Password",
    passwordRequired: "Enter your password.",
    hidePassword: "Hide password",
    showPassword: "Show password",
    seedConcealed: "•••• •••• ••••",
    seedWordsLabel: "Seed phrase words",
    seedSheetLabel: "Seed phrase transcription sheet",
    seedSheetHeading: "Transcription sheet · {count} words",
    seedSheetOrderNote: "Order matters.",
    seedPlacementLegend: "Reconstruct your seed phrase",
    seedPositionsLabel: "Seed phrase positions",
    seedEmptyPosition: "Position {position}, empty",
    seedFilledPositionRemove: "Position {position}, {word}. Remove word",
    seedEmptySlot: "·",
    seedWordBankInstruction: "Tap the words in order",
    seedPhraseLabel: "Seed phrase",
    seedWordLabel: "Seed word {position}",
    hideWords: "Hide words",
    revealWords: "Reveal words",
    verificationIdle: "Complete the phrase, then check it.",
    verificationSuccess: "The phrase matches.",
    verificationFailure: "That phrase does not match. Try again.",
    welcomeWarningTitle: "Your seed phrase is your {identity}.",
    welcomeWarningDescription: "Anyone who sees it can use it. Lose it and it can't be recovered.",
    welcomeContinue: "Get started",
    welcomeExistingLink: "Link an existing {identity}",
    chooseActionTitleWithoutLink: "How do you want to start?",
    manageLinkTitle: "Link a device",
    manageLinkDescription: "Copy this {identity} to another device",
    chooseActionEyebrow: "Add {anIdentity}",
    chooseActionTitle: "How do you want to start?",
    chooseActionDescription: "",
    chooseActionAriaLabel: "Ways to add {anIdentity}",
    chooseCreateTitle: "Create a new {identity}",
    chooseCreateDescription: "Generate a new seed phrase.",
    chooseRestoreTitle: "Restore from a seed phrase",
    chooseRestoreDescription: "Type the words you wrote down.",
    chooseLinkTitle: "Link from another device",
    chooseLinkDescription: "Scan a code from a device you already use.",
    generateSeedTitle: "Write down these {count} words, in order",
    generateSeedDescription: "Use paper, not a screenshot. It's your only backup.",
    seedCoverMessage: "Make sure no one can see your screen.",
    generateSeedReveal: "Reveal the words",
    generateSeedRevealRequired: "Reveal the words first",
    generateSeedContinue: "I've written them down",
    seedWordPosition: "Word {position} of {count}",
    oneAtATimeNote: "",
    previousWord: "Previous word",
    nextWord: "Next word",
    backupAcknowledgement: "I understand this is the only backup and have stored it privately.",
    backupPromptTitle: "Before you continue",
    backupPromptDescription: "",
    backupPromptAcknowledgement: "I've written down all {count} words, in order.",
    backupLossTitle: "Lose the phrase, lose the {identity}.",
    backupLossDescription: "No one can recover it.",
    backupExposureTitle: "Anyone with the phrase is you.",
    backupExposureDescription: "Keep it offline.",
    backupPasswordTitle: "Your password is not a backup.",
    backupPasswordDescription: "It only unlocks this device.",
    backupPromptBack: "Show the words again",
    backupPromptContinue: "Check my backup",
    verifySeedTitle: "Check your backup",
    verifySeedPlaceDescription: "Use your paper, not your memory.",
    verifySeedTypeDescription: "Use your paper, not your memory.",
    seedEnteredCount: "{entered} of {count} entered",
    fillAllSeedWords: "Fill in all {count} words",
    startOver: "Start over",
    checkPhrase: "Check my backup",
    restoreSeedEyebrow: "Restore {anIdentity}",
    restoreSeedTitle: "Enter your seed phrase",
    restoreSeedDescription: "Paste the whole phrase into the first box, or type it word by word.",
    restoreSeedMalformed: "That phrase isn't valid. Check the spelling and order.",
    seedWordCount: "{count} words",
    hideWordsWhileTyping: "Hide the words as I type",
    seedPhraseReady: "Valid {count}-word phrase",
    seedPhraseIncomplete: "{entered} of {count} words entered",
    nameIdentityTitle: "Name this {identity}",
    nameIdentityDescription: "Only you see this name.",
    identityNameLabel: "{Identity} name",
    identityNamePlaceholder: "Main Identity",
    identityNameSuggestionMain: "Main Identity",
    identityNameSuggestionWork: "Everyday",
    identityNameSuggestionTravel: "Cold Storage",
    createPasswordTitle: "Set a password",
    createPasswordDescription: "It unlocks this {identity} on this device, and never leaves it.",
    createPasswordContinue: "Encrypt and finish",
    createPasswordStrengthRequired: "Choose a stronger password",
    confirmPasswordLabel: "Confirm password",
    passwordStrengthLabel: "Password strength",
    passwordStrengthEmpty: "—",
    passwordStrengthTooShort: "Too short",
    passwordStrengthWeak: "Weak",
    passwordStrengthFair: "Fair",
    passwordStrengthGood: "Good",
    passwordStrengthStrong: "Strong",
    passwordNoResetTitle: "There's no reset.",
    passwordNoResetDescription: "If you forget it, restore with your seed phrase.",
    passwordsMismatch: "Passwords do not match.",
    selectIdentityTitle: "Choose {anIdentity}",
    selectIdentityDescription: "",
    selectIdentityEmpty: "No {identities} are stored on this device.",
    createNewIdentity: "Create new",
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
    passwordForIdentity: "Password for this {identity}",
    localOnly: "local only",
    unlockAssurance: "",
    onThisDevice: "On this device",
    switchIdentity: "Switch {identity}",
    forgotPassword: "Forgot password?",
    setupCompleteTitle: "“{label}” is ready",
    setupCompleteDefaultLabel: "Your {identity}",
    setupCompleteDescription: "",
    setupAddressLabel: "{addressLabel}",
    setupIdentityIdLabel: "{Identity} ID",
    setupKeystoreLabel: "Keystore",
    setupKeystoreValue: "Encrypted",
    setupCompleteReminder: "",
    openIdentity: "Open my {identity}",
    shareStartTitle: "Link another device",
    shareStartDescription: "It will get a full copy of “{label}”.",
    shareStartDefaultIdentityLabel: "this {identity}",
    shareStartWarning: "Only link devices you own.",
    shareControlDescription: "",
    shareEncryptionTitle: "Encrypted end to end,",
    shareEncryptionDescription: "device to device.",
    shareVerificationTitle: "You'll match four words",
    shareVerificationDescription: "before anything is sent.",
    shareStartCancel: "Not now",
    beginSharing: "Start linking",
    creatingShareTitle: "Creating a private link",
    creatingShareDescription: "Preparing a short-lived session for your other device.",
    shareCodeTitle: "Scan with your other device",
    deviceLinkValueLabel: "Device link value",
    deviceLinkLabel: "Device link",
    expiresAt: "Expires {expiresAt}",
    sessionRemaining: "{seconds} seconds remaining",
    copyLink: "Copy link",
    awaitingDeviceTitle: "Connecting…",
    awaitingDeviceDescription: "Keep this window open.",
    peerDeviceLabel: "Device",
    peerAppLabel: "App",
    peerContextLabel: "Context",
    peerReceivesLabel: "Receives",
    fullCopyValue: "{label} — full copy",
    securityWordsLabel: "Security comparison words",
    sasConfirmation: "All four words match, in order.",
    reviewDeviceTitle: "Do these words match?",
    reviewApprovalHeading: "You are approving",
    approveAndSend: "Approve and send",
    joinSasInstruction: "",
    joinMismatchWarning: "Check they match your other device.",
    joinTransferGate: "",
    transferringTitle: "Sending your encrypted {identity}",
    transferringDescription: "",
    transferringProgressLabel: "Sending encrypted {identity}",
    shareResultTitle: "Linked to {device}",
    linkedDeviceFallback: "The other device",
    shareResultDescription: "",
    shareResultWarning: "Both devices can now use this {identity}.",
    shareDeniedTitle: "Linking stopped",
    shareDeniedDescription: "The other device was not approved. Nothing was sent.",
    joinEnterTitle: "Scan the code on your other device",
    joinEnterDescription: "",
    cameraPreviewIdle: "Point your camera at the code",
    cameraPreviewScanning: "Scanning for the QR code…",
    joinManualEntryDivider: "Or paste the link",
    joinConnect: "Connect",
    cameraScanFailed: "Camera scanning failed.",
    scanning: "Scanning…",
    scanCode: "Scan code",
    joinConnectingTitle: "Connecting securely",
    joinConnectingDescription: "",
    joinCompareTitle: "Match these words",
    sasMismatch: "The words differ",
    sasMatch: "They match",
    sasWaitingApproval: "Waiting for approval",
    joinReceivingTitle: "Receiving encrypted {identity}",
    joinReceivingDescription: "",
    joinReceivingProgressLabel: "Receiving",
    importedIdentityLabel: "Imported {identity}",
    joinUnlockTitle: "Enter your password",
    originalPasswordLabel: "Original password",
    joinUnlockAction: "Unlock and finish",
    joinResultTitle: "“{label}” is ready on this device",
    joinResultDescription: "Your {identity} is saved and unlocked here.",
    joinDeniedTitle: "Linking stopped",
    joinDeniedDescription: "The words didn't match, so nothing was sent.",
    joinDeniedGuidance: "",
    linkingCancelledTitle: "Linking cancelled",
    linkingCancelledDescription:
      "The linking session was closed. Check your {identities} before trying again.",
    linkingTimeoutTitle: "Link timed out",
    linkingTimeoutDescription:
      "The session expired. Check your {identities} before creating a new link.",
    linkingErrorTitle: "Linking couldn't finish",
    linkingErrorDescription: "The session was closed. Check your {identities} before trying again.",
    linkStartOver: "Start over",
    typeSeedInstead: "Use seed phrase",
    identityHomeDescription: "",
    identityLockedStatus: "Locked",
    identityUnlockedStatus: "Unlocked · auto-locks after {duration}",
    identityUnlockedUntilQuitStatus: "Unlocked · stays unlocked until the app closes",
    identityPublicDataTitle: "Details",
    identityAddressLabel: "{chain} address",
    lockNowAction: "Lock now",
    statusLabel: "Status",
    fingerprintLabel: "Fingerprint",
    createdLabel: "Created",
    lastUsedLabel: "Last used",
    managementAriaLabel: "{Identity} management",
    renameAction: "Rename",
    renameActionDescription: "Change the label",
    changePasswordAction: "Change password",
    changePasswordActionDescription: "Only affects this device",
    revealSeedAction: "Reveal seed phrase",
    revealSeedActionDescription: "Requires your password",
    autoLockAction: "Auto-lock",
    autoLockActionDescription: "After {duration}",
    autoLockNeverDescription: "When the app closes",
    deleteIdentityAction: "Delete {identity}",
    deleteIdentityActionDescription: "Permanently removes the encrypted file from this device.",
    renameIdentityTitle: "Rename this {identity}",
    renameIdentityDescription: "",
    saveIdentityName: "Save name",
    changePasswordTitle: "Change password",
    changePasswordDescription: "Your seed phrase stays the same.",
    currentPasswordLabel: "Current password",
    newPasswordLabel: "New password",
    confirmNewPasswordLabel: "Confirm new password",
    newPasswordStrengthLabel: "New password strength",
    changePasswordSubmit: "Change password",
    revealSeedEyebrow: "Seed phrase",
    revealSeedTitle: "Enter your password",
    revealSeedDescription: "",
    revealSeedWarning: "Make sure no one can see your screen.",
    freshPasswordRequirement: "",
    showSeedPhrase: "Show my seed phrase",
    revealVisibleFor: "Visible for {seconds}",
    revealSecondDuration: "{count} second",
    revealSecondsDuration: "{count} seconds",
    revealShownTitle: "Seed phrase",
    revealShownDefaultLabel: "this {identity}",
    revealHideNow: "Hide now",
    revealShownNote: "",
    done: "Done",
    autoLockTitle: "Auto-lock",
    autoLockDescription: "Lock after a period of inactivity.",
    lockAfterLabel: "Lock after",
    autoLockAppDefaultDuration: "the app default interval",
    autoLockMinuteDuration: "{count} minute",
    autoLockMinutesDuration: "{count} minutes",
    flowCompleteTitle: "Complete",
    flowCancelledTitle: "Flow cancelled",
    restoreCancelledTitle: "Restore cancelled",
    flowStoppedTitle: "This flow stopped",
    flowCompleteDescription: "The operation finished.",
    flowStoppedDescription: "No sensitive input from this flow was retained.",
    returnToIdentities: "Return to {identities}",
    startAgain: "Start again",
    preparingFlow: "Getting ready…",
    unknownScreen: "Unknown GhostID screen: {screen}",
    persistingTitle: "Encrypting and saving",
    persistingDescription: "Keep this window open until the {identity} is stored.",
    unlockingTitle: "Unlocking",
    unlockingDescription: "Unlocking on this device."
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
    allIdentities: "All {identities}"
  }
} as const;

// New screen-specific actions stay optional for consumers supplying a complete copy object.
type OptionalStringCopyKey = "createPasswordContinue" | "createPasswordStrengthRequired";
export type GhostIdStringCopy = {
  readonly [
    Key in Exclude<keyof typeof DEFAULT_COPY_SOURCE.strings, OptionalStringCopyKey>
  ]: string;
} & {
  readonly [Key in OptionalStringCopyKey]?: string;
};

export type GhostIdActionCopy = {
  readonly [Key in keyof typeof DEFAULT_COPY_SOURCE.actions]: string;
};

export interface GhostIdCopy {
  readonly strings: Readonly<GhostIdStringCopy>;
  readonly actions: Readonly<GhostIdActionCopy>;
}

export interface GhostIdCopyOverrides {
  readonly strings?: Partial<GhostIdStringCopy>;
  readonly actions?: Partial<GhostIdActionCopy>;
}

export interface GhostIdContentOverrides {
  readonly terminology?: Partial<GhostIdTerminology>;
  readonly values?: Readonly<Record<string, string | number>>;
  readonly copy?: GhostIdCopyOverrides;
}

export interface GhostIdContentPreset {
  readonly id: string;
  readonly content: GhostIdContentOverrides;
}

export interface GhostIdThemePreset {
  readonly id: string;
  readonly content?: GhostIdContentOverrides;
}

export interface ResolvedGhostIdContent {
  readonly terminology: GhostIdTerminology;
  readonly values: Readonly<Record<string, string | number>>;
  readonly copy: GhostIdCopy;
}

export const DEFAULT_GHOSTID_TERMINOLOGY: GhostIdTerminology = Object.freeze({
  identity: "identity",
  identities: "identities"
});

export const DEFAULT_GHOSTID_TEMPLATE_VALUES: Readonly<Record<string, string | number>> =
  Object.freeze({
    chainName: "the configured network",
    addressLabel: "Address"
  });

export const DEFAULT_GHOSTID_COPY: GhostIdCopy = Object.freeze({
  strings: Object.freeze({ ...DEFAULT_COPY_SOURCE.strings }),
  actions: Object.freeze({ ...DEFAULT_COPY_SOURCE.actions })
});

export const defaultGhostIdContent: GhostIdContentPreset = Object.freeze({
  id: "ghostid-defaults",
  content: Object.freeze({
    terminology: DEFAULT_GHOSTID_TERMINOLOGY,
    values: DEFAULT_GHOSTID_TEMPLATE_VALUES,
    copy: DEFAULT_GHOSTID_COPY
  })
});

export function defineGhostIdTheme<const Preset extends GhostIdThemePreset>(
  preset: Preset
): Preset {
  return preset;
}

export function defineGhostIdContent<const Preset extends GhostIdContentPreset>(
  preset: Preset
): Preset {
  return preset;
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

function normalizeCopyOverrides(copy: GhostIdCopyOverrides | undefined): GhostIdCopyOverrides {
  if (!copy) return {};
  const strings: Partial<Record<keyof GhostIdStringCopy, string>> = { ...copy.strings };
  if (copy.actions?.continue !== undefined && strings.welcomeContinue === undefined) {
    strings.welcomeContinue = copy.actions.continue;
  }
  if (copy.actions?.continue !== undefined) {
    strings.createPasswordContinue ??= copy.actions.continue;
    strings.createPasswordStrengthRequired ??= copy.actions.continue;
  }
  if (copy.actions?.create !== undefined && strings.chooseCreateTitle === undefined) {
    strings.chooseCreateTitle = copy.actions.create;
  }
  if (copy.actions?.restore !== undefined && strings.chooseRestoreTitle === undefined) {
    strings.chooseRestoreTitle = copy.actions.restore;
  }
  if (copy.actions?.link !== undefined && strings.chooseLinkTitle === undefined) {
    strings.chooseLinkTitle = copy.actions.link;
  }
  return { strings, ...(copy.actions ? { actions: copy.actions } : {}) };
}

/**
 * Resolves the framework defaults followed by each supplied content layer.
 * Every group is merged independently and unknown placeholders are preserved.
 */
export function mergeGhostIdContent(
  layers: readonly (GhostIdContentOverrides | undefined)[] = []
): ResolvedGhostIdContent {
  let terminology: GhostIdTerminology = { ...DEFAULT_GHOSTID_TERMINOLOGY };
  let values: Record<string, string | number> = { ...DEFAULT_GHOSTID_TEMPLATE_VALUES };
  let strings: GhostIdStringCopy = { ...DEFAULT_GHOSTID_COPY.strings };
  let actions: GhostIdActionCopy = { ...DEFAULT_GHOSTID_COPY.actions };

  for (const layer of layers) {
    if (!layer) continue;
    terminology = { ...terminology, ...layer.terminology };
    values = { ...values, ...layer.values };
    const copy = normalizeCopyOverrides(layer.copy);
    strings = { ...strings, ...copy.strings };
    actions = { ...actions, ...copy.actions };
  }

  const formattedStrings = Object.fromEntries(
    Object.entries(strings).map(([key, value]) => [
      key,
      formatGhostIdCopy(value, terminology, values)
    ])
  ) as GhostIdStringCopy;
  const formattedActions = Object.fromEntries(
    Object.entries(actions).map(([key, value]) => [
      key,
      formatGhostIdCopy(value, terminology, values)
    ])
  ) as GhostIdActionCopy;

  return Object.freeze({
    terminology: Object.freeze(terminology),
    values: Object.freeze(values),
    copy: Object.freeze({
      strings: Object.freeze(formattedStrings),
      actions: Object.freeze(formattedActions)
    })
  });
}
