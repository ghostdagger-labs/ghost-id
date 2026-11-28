export type GhostIdColorScheme = "light" | "dark";

export interface GhostIdTerminology {
  readonly identity: string;
  readonly identities: string;
}

const DEFAULT_COPY_SOURCE = {
  strings: {
    welcomeTitle: "{AnIdentity} that nobody can take, freeze, or reset.",
    welcomeDescription:
      "GhostID keeps your {identity} on this device, encrypted, and on {chainName} under your own keys. There is no account, no company in the middle, and no password reset — which is exactly why it is yours.",
    seedWarning:
      "Anyone who sees these words can control this {identity}. Keep them private and offline.",
    passwordLocal: "Your password never leaves this device.",
    matchPrompt: "Confirm these words match on both devices.",
    mismatchPrompt:
      "If even one word differs, someone may be sitting between your devices. Deny, and start over on a network you trust.",
    importComplete: "The {identity} is encrypted on this device.",
    waitingForDevice: "Keep this screen open while the other device connects.",
    originalPassword:
      "The file arrived still locked. It uses the password you already set for “{label}” — not a new one, and it was never sent over the wire.",
    stepIndicator: "Step {step} of {total}",
    createSeedStep: "Step {step} of {total} · Your seed phrase",
    backupStep: "Step {step} of {total} · Backup check",
    verifyStep: "Step {step} of {total} · Verify",
    restoreStep: "Step {step} of {total} · Restore",
    nameStep: "Step {step} of {total} · Name it",
    passwordStep: "Step {step} of {total} · Protect it",
    shareStep: "Sharing device · step {step} of {total}",
    shareReviewStep: "Sharing device · step {step} of {total} · Stop and check",
    joinStep: "New device · step {step} of {total}",
    joinReviewStep: "New device · step {step} of {total} · Stop and check",
    actionFailed: "The action could not be completed.",
    passwordLabel: "Password",
    passwordRequired: "Enter your password.",
    hidePassword: "Hide password",
    showPassword: "Show password",
    seedConcealed: "•••• •••• ••••",
    seedWordsLabel: "Seed phrase words",
    seedSheetLabel: "Seed phrase transcription sheet",
    seedSheetHeading: "Transcription sheet · {count} words",
    seedSheetOrderNote: "Numbers matter. Word 7 written in slot 8 is a different {identity}.",
    seedPlacementLegend: "Reconstruct your seed phrase",
    seedPositionsLabel: "Seed phrase positions",
    seedEmptyPosition: "Position {position}, empty",
    seedFilledPositionRemove: "Position {position}, {word}. Remove word",
    seedEmptySlot: "·",
    seedWordBankInstruction: "Choose words in the order written on your backup",
    seedPhraseLabel: "Seed phrase",
    seedWordLabel: "Seed word {position}",
    hideWords: "Hide words",
    revealWords: "Reveal words",
    verificationIdle: "Complete the phrase, then check it.",
    verificationSuccess: "The phrase matches.",
    verificationFailure: "That phrase does not match. Try again.",
    welcomeWarningTitle: "Read this before you start.",
    welcomeWarningDescription:
      "You will be shown a list of words. That list is your {identity}. Anyone who sees it becomes you, and if you lose it, nobody — not us, not anyone — can give it back.",
    welcomeContinue: "I understand — get started",
    welcomeExistingLink: "I already have {anIdentity} on another device",
    chooseActionTitleWithoutLink: "Two ways in. Both end the same way.",
    manageLinkTitle: "Link device",
    manageLinkDescription: "Securely copy this {identity} to another device.",
    chooseActionEyebrow: "Add {anIdentity}",
    chooseActionTitle: "Three ways in. All of them end the same way.",
    chooseActionDescription:
      "Whichever route you take, the result is identical: your {identity}, encrypted, stored on this device only.",
    chooseActionAriaLabel: "Ways to add {anIdentity}",
    chooseCreateTitle: "Create a new {identity}",
    chooseCreateDescription:
      "Generate a fresh seed phrase here. Takes about two minutes, including writing it down.",
    chooseRestoreTitle: "Restore from a seed phrase",
    chooseRestoreDescription:
      "Type the words you wrote down. Needs no second device and no network at all.",
    chooseLinkTitle: "Link from another device",
    chooseLinkDescription:
      "Scan a code on the device you already have. The seed never gets typed again.",
    generateSeedTitle: "Write these {count} words down, in order, on paper.",
    generateSeedDescription:
      "This is the only backup of your {identity}. Not a screenshot, not a notes app — paper, kept somewhere only you can reach. Reveal the words when nobody is looking over your shoulder.",
    seedCoverMessage:
      "Hidden until you ask. Anyone who reads these words controls this {identity}.",
    generateSeedReveal: "Reveal the words",
    generateSeedRevealRequired: "Reveal the words first",
    generateSeedContinue: "I've written them down",
    seedWordPosition: "Word {position} of {count}",
    oneAtATimeNote:
      "One word at a time keeps the whole phrase off the screen at once — useful in a room you don't fully control.",
    previousWord: "Previous word",
    nextWord: "Next word",
    backupAcknowledgement: "I understand this is the only backup and have stored it privately.",
    backupPromptTitle: "Is that phrase written down, off this device?",
    backupPromptDescription: "",
    backupPromptAcknowledgement:
      "I have written all {count} words on paper, in order, and stored them away from this device.",
    backupLossTitle: "Lose the phrase and the {identity} is gone.",
    backupLossDescription:
      "There is no recovery service, no support ticket, no override. This is the trade you accepted for ownership.",
    backupExposureTitle: "Anyone who reads it becomes you.",
    backupExposureDescription: "Keep it off cloud notes, chats, photos and printers you share.",
    backupPasswordTitle: "The password you pick next is not the backup.",
    backupPasswordDescription:
      "It only unlocks the file on this device. The phrase is the {identity}.",
    backupPromptBack: "Show the words again",
    backupPromptContinue: "Check my backup",
    verifySeedTitle: "Now prove the paper is right.",
    verifySeedPlaceDescription:
      "Read from your paper, not your memory — this is a test of the backup, not of you. Place every word in order; positional correctness is revealed only after you submit the whole phrase.",
    verifySeedTypeDescription:
      "Read from your paper, not your memory — this is a test of the backup, not of you. Wordlist validity appears while typing; positional correctness is revealed only after you submit the whole phrase.",
    seedEnteredCount: "{entered} of {count} entered",
    fillAllSeedWords: "Fill in all {count} words",
    startOver: "Start over",
    checkPhrase: "Check my backup",
    restoreSeedEyebrow: "Restore {anIdentity}",
    restoreSeedTitle: "Type your seed phrase.",
    restoreSeedDescription:
      "Case and spacing don't matter, and you can paste the whole phrase into the first box — we'll spread it out. Do this somewhere private: for the next minute your {identity} is on your screen.",
    restoreSeedMalformed: "Check every word and the phrase checksum.",
    seedWordCount: "{count} words",
    hideWordsWhileTyping: "Hide the words as I type",
    seedPhraseReady: "Valid {count}-word phrase",
    seedPhraseIncomplete: "{entered} of {count} words entered",
    nameIdentityTitle: "Give this {identity} a name.",
    nameIdentityDescription:
      "Just a label for your own eyes, so you can tell your {identities} apart before unlocking any of them. It stays on this device and is never part of the {identity} itself.",
    identityNameLabel: "{Identity} name",
    identityNamePlaceholder: "Main Identity",
    identityNameSuggestionMain: "Main Identity",
    identityNameSuggestionWork: "Work",
    identityNameSuggestionTravel: "Travel",
    createPasswordTitle: "Choose a password for this device.",
    createPasswordDescription:
      "It encrypts the {identity} file here and never leaves this machine — it isn't sent anywhere, not even when you link another device. A short phrase of four or five unrelated words beats a clever short password.",
    confirmPasswordLabel: "Confirm password",
    passwordStrengthLabel: "Password strength",
    passwordStrengthEmpty: "—",
    passwordStrengthTooShort: "Too short",
    passwordStrengthWeak: "Weak",
    passwordStrengthFair: "Fair",
    passwordStrengthGood: "Good",
    passwordStrengthStrong: "Strong",
    passwordNoResetTitle: "No reset exists.",
    passwordNoResetDescription:
      "Forget this password and the only way back in is your seed phrase. That is deliberate: a reset would mean someone else could do it too.",
    passwordsMismatch: "Passwords do not match.",
    selectIdentityTitle: "Choose {anIdentity}",
    selectIdentityDescription:
      "Names and addresses are readable without unlocking. Everything sensitive stays encrypted until you type a password.",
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
    unlockAssurance:
      "Your password is checked here, on this device. Nothing is sent anywhere to log you in.",
    onThisDevice: "On this device",
    switchIdentity: "Switch {identity}",
    forgotPassword: "Forgot password?",
    setupCompleteTitle: "“{label}” is yours, and it's on this device only.",
    setupCompleteDefaultLabel: "Your {identity}",
    setupCompleteDescription: "",
    setupAddressLabel: "{addressLabel}",
    setupIdentityIdLabel: "{Identity} ID",
    setupKeystoreLabel: "Keystore",
    setupKeystoreValue: "Encrypted · Argon2id + AES-256-GCM",
    setupCompleteReminder:
      "One last thing worth doing today: put the paper somewhere you'd still find it in five years, and check that you can read your own handwriting.",
    openIdentity: "Open my {identity}",
    shareStartTitle: "Linking copies this {identity} — completely.",
    shareStartDescription:
      "The other device becomes a full, independent holder of “{label}”. It can act as you on its own, forever, without asking this device again.",
    shareStartDefaultIdentityLabel: "this {identity}",
    shareStartWarning: "Only link devices you physically control.",
    shareControlDescription:
      "Every linked device is one more place this {identity} could be stolen from.",
    shareEncryptionTitle: "The transfer is encrypted end to end",
    shareEncryptionDescription:
      "and travels device-to-device. The introduction service sees only scrambled bytes — never your seed or password.",
    shareVerificationTitle: "You’ll compare four words",
    shareVerificationDescription:
      "on both screens before anything moves. That check is what stops an impostor in the middle.",
    shareStartCancel: "Not now",
    beginSharing: "I understand — start linking",
    creatingShareTitle: "Creating a private link",
    creatingShareDescription: "Preparing a short-lived session for your other device.",
    shareCodeTitle: "Open this link on your other device",
    deviceLinkValueLabel: "Device link value",
    deviceLinkLabel: "Device link",
    expiresAt: "Expires {expiresAt}",
    sessionRemaining: "{seconds} seconds remaining",
    copyLink: "Copy link",
    awaitingDeviceTitle: "Waiting for your other device",
    awaitingDeviceDescription:
      "Keep this screen open. The session will end automatically if no device joins.",
    peerDeviceLabel: "Device",
    peerAppLabel: "App",
    peerContextLabel: "Context",
    peerReceivesLabel: "Receives",
    fullCopyValue: "{label} — full copy",
    securityWordsLabel: "Security comparison words",
    sasConfirmation:
      "I checked all four words on the other device and they are identical, in the same order.",
    reviewDeviceTitle: "Do these four words match the other screen?",
    reviewApprovalHeading: "You are approving",
    approveAndSend: "Approve and send",
    joinSasInstruction:
      "Say them out loud in this order. All four must be identical on the other device before anyone approves.",
    joinMismatchWarning: "If any word differs, stop. Someone may be sitting between your devices.",
    joinTransferGate:
      "Nothing moves until the other device approves. You can stop here at no cost.",
    transferringTitle: "Opening a direct channel…",
    transferringDescription:
      "Two layers of encryption, sent straight to your other device. Your password is not part of this — the file arrives still locked with the password you already chose.",
    transferringProgressLabel: "Sending encrypted {identity}",
    shareResultTitle: "{device} now holds this {identity}.",
    linkedDeviceFallback: "The other device",
    shareResultDescription:
      "It durably imported and validated the locked keystore — this confirms the real transfer, not just a connection. Unlocking is a separate local step on that device. The link session is closed and both devices have forgotten the pairing keys.",
    shareResultWarning:
      "Two devices can now act as you. If you ever lose one, restore your {identity} somewhere safe and move your funds before anyone finds it.",
    shareDeniedTitle: "Linking stopped before the transfer.",
    shareDeniedDescription:
      "The other device was not approved, so no {identity} record was imported.",
    joinEnterTitle: "Point this device at the code on your other one.",
    joinEnterDescription:
      "Scan the code shown by your other device, or paste the complete device link.",
    cameraPreviewIdle: "Camera preview — hold the QR code steady",
    cameraPreviewScanning: "Scanning for the QR code…",
    joinManualEntryDivider: "Or type it",
    joinConnect: "Connect",
    cameraScanFailed: "Camera scanning failed.",
    scanning: "Scanning…",
    scanCode: "Scan code",
    joinConnectingTitle: "Connecting securely",
    joinConnectingDescription: "Verifying the sharing device and opening a private connection.",
    joinCompareTitle: "Read these words out to your other device.",
    sasMismatch: "The words differ",
    sasMatch: "These match",
    sasWaitingApproval: "They match — waiting for approval",
    joinReceivingTitle: "Receiving encrypted {identity}",
    joinReceivingDescription:
      "Your other device approved. The {identity} is arriving encrypted; it will still need your original password to open.",
    joinReceivingProgressLabel: "Receiving",
    importedIdentityLabel: "Imported {identity}",
    joinUnlockTitle: "Enter the password from your other device.",
    originalPasswordLabel: "Original password",
    joinUnlockAction: "Unlock and finish",
    joinResultTitle: "{label} is ready on this device.",
    joinResultDescription:
      "The encrypted {identity} is saved here and unlocked locally. It no longer depends on the sharing device or the linking session.",
    joinDeniedTitle: "Linking stopped — the words didn't match.",
    joinDeniedDescription:
      "Nothing was transferred and both devices have discarded the session. Mismatched words usually mean a stale code or two link attempts at once — but they can also mean someone is intercepting the introduction.",
    joinDeniedGuidance:
      "Try again like this: close the code on the other device, make sure no other link is running, then generate a fresh code — ideally on a network you control.",
    linkingCancelledTitle: "Device linking cancelled.",
    linkingCancelledDescription: "Nothing was transferred and the temporary session was closed.",
    linkingTimeoutTitle: "The link timed out before the devices met.",
    linkingTimeoutDescription:
      "Nothing was transferred. Start over to create a fresh five-minute session.",
    linkingErrorTitle: "Device linking could not finish.",
    linkingErrorDescription:
      "The temporary session was closed without importing {anIdentity}. You can safely start over.",
    linkStartOver: "Start over",
    typeSeedInstead: "Type my seed instead",
    identityHomeDescription: "",
    identityLockedStatus: "Locked",
    identityUnlockedStatus: "Unlocked · auto-locks after {duration}",
    identityUnlockedUntilQuitStatus: "Unlocked · stays unlocked until the app closes",
    identityPublicDataTitle: "Readable without unlocking",
    identityAddressLabel: "{chain} address",
    lockNowAction: "Lock now",
    statusLabel: "Status",
    fingerprintLabel: "Fingerprint",
    createdLabel: "Created",
    lastUsedLabel: "Last used",
    managementAriaLabel: "{Identity} management",
    renameAction: "Rename",
    renameActionDescription: "No password needed — the name isn't a secret.",
    changePasswordAction: "Change password",
    changePasswordActionDescription: "Re-encrypts the file on this device only.",
    revealSeedAction: "Reveal seed phrase",
    revealSeedActionDescription: "Always asks for your password, even now.",
    autoLockAction: "Auto-lock",
    autoLockActionDescription: "Currently {duration} of inactivity.",
    autoLockNeverDescription: "Currently never — it locks when the app closes.",
    deleteIdentityAction: "Delete {identity}",
    deleteIdentityActionDescription: "Permanently removes the encrypted file from this device.",
    renameIdentityTitle: "Rename this {identity}",
    renameIdentityDescription:
      "Changing the label doesn't touch the keystore, the seed, or the address. Nothing is decrypted to do this.",
    saveIdentityName: "Save name",
    changePasswordTitle: "Change password",
    changePasswordDescription:
      "This re-locks the same {identity} with a new password. Your seed phrase does not change — the paper you wrote stays valid forever.",
    currentPasswordLabel: "Current password",
    newPasswordLabel: "New password",
    confirmNewPasswordLabel: "Confirm new password",
    newPasswordStrengthLabel: "New password strength",
    changePasswordSubmit: "Re-encrypt with new password",
    revealSeedEyebrow: "Highest consequence",
    revealSeedTitle: "Confirm it's you before the words appear.",
    revealSeedDescription:
      "This {identity} is already unlocked, and we're asking anyway. Your password is the last gate in front of the phrase that is your {identity}.",
    revealSeedWarning:
      "Before you continue: is anyone able to see this screen — a person, a shared monitor, a recording or screen-share? The phrase will be visible in plain text.",
    freshPasswordRequirement:
      "Enter the password again, even if this {identity} is already unlocked.",
    showSeedPhrase: "Show my seed phrase",
    revealVisibleFor: "Visible for {seconds}",
    revealSecondDuration: "{count} second",
    revealSecondsDuration: "{count} seconds",
    revealShownTitle: "Your seed phrase for “{label}”",
    revealShownDefaultLabel: "this {identity}",
    revealHideNow: "Hide now",
    revealShownNote:
      "This clears itself when you leave this screen, and it was never written anywhere outside this window. Copy it by hand.",
    done: "Done",
    autoLockTitle: "Auto-lock",
    autoLockDescription:
      "After this much inactivity, the {identity} locks itself and everything sensitive is cleared from memory. You'll need your password again.",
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
    allIdentities: "All {identities}"
  }
} as const;

export type GhostIdStringCopy = {
  readonly [Key in keyof typeof DEFAULT_COPY_SOURCE.strings]: string;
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
