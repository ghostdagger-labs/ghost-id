import type { Component, Ref, ShallowRef } from "vue";
import type {
  CreateFlowSnapshot,
  JoinFlowSnapshot,
  ManagementFlowSnapshot,
  RestoreFlowSnapshot,
  ShareFlowSnapshot,
  UnlockFlowSnapshot
} from "@ghostid/core";

export type SeedRevealVariant = "grid" | "sheet" | "one-at-a-time";
export type VerificationVariant = "type" | "place";
export type UnlockVariant = "card" | "split" | "focus";
export type FlowKind = "create" | "restore" | "unlock" | "share" | "join" | "identity";

export interface IdentityAddress {
  readonly chainId: string;
  readonly address: string;
}

export interface IdentitySummaryLike {
  readonly id: string;
  readonly label: string;
  readonly fingerprint?: string;
  readonly createdAt?: string;
  readonly lastAccess?: string;
  readonly locked?: boolean;
  readonly publicProfile?: { readonly addresses: readonly IdentityAddress[] };
  readonly autoLock?: AutoLockPolicyLike;
}

export type AutoLockPolicyLike =
  | { readonly mode: "never" }
  | { readonly mode: "duration"; readonly durationMs: number; readonly resetOnActivity?: boolean };

export interface AutoLockOption {
  readonly label: string;
  /** Optional supporting copy rendered by the reference card-radio anatomy. */
  readonly description?: string;
  readonly policy: AutoLockPolicyLike | null;
}

export interface QrAdapter {
  readonly component?: Component;
}

export interface ScannerContext {
  /** Visible preview element owned by the headless screen. */
  readonly video?: HTMLVideoElement;
}

export interface ScannerAdapter {
  scan(signal: AbortSignal, context?: ScannerContext): Promise<string>;
}

export interface GhostIdTerminology {
  readonly identity: string;
  readonly identities: string;
}

/**
 * Every stock string rendered by the headless components. Values may use
 * `{identity}`, `{identities}`, `{Identity}`, `{Identities}`, `{anIdentity}`,
 * and `{AnIdentity}` plus the component-specific placeholders documented by
 * the default value.
 */
export interface GhostIdStringCopy {
  readonly stepIndicator: string;
  readonly createSeedStep: string;
  readonly backupStep: string;
  readonly verifyStep: string;
  readonly restoreStep: string;
  readonly nameStep: string;
  readonly passwordStep: string;
  readonly shareStep: string;
  readonly shareReviewStep: string;
  readonly joinStep: string;
  readonly joinReviewStep: string;
  readonly actionFailed: string;
  readonly passwordLabel: string;
  readonly passwordRequired: string;
  readonly hidePassword: string;
  readonly showPassword: string;
  readonly seedConcealed: string;
  readonly seedWordsLabel: string;
  readonly seedSheetLabel: string;
  readonly seedSheetHeading: string;
  readonly seedSheetOrderNote: string;
  readonly seedPlacementLegend: string;
  readonly seedPositionsLabel: string;
  readonly seedEmptyPosition: string;
  readonly seedFilledPositionRemove: string;
  readonly seedEmptySlot: string;
  readonly seedWordBankInstruction: string;
  readonly seedPhraseLabel: string;
  readonly seedWordLabel: string;
  readonly hideWords: string;
  readonly revealWords: string;
  readonly verificationIdle: string;
  readonly verificationSuccess: string;
  readonly verificationFailure: string;
  readonly welcomeWarningTitle: string;
  readonly welcomeWarningDescription: string;
  readonly welcomeContinue: string;
  readonly chooseActionEyebrow: string;
  readonly chooseActionTitle: string;
  readonly chooseActionDescription: string;
  readonly chooseActionAriaLabel: string;
  readonly chooseCreateTitle: string;
  readonly chooseCreateDescription: string;
  readonly chooseRestoreTitle: string;
  readonly chooseRestoreDescription: string;
  readonly chooseLinkTitle: string;
  readonly chooseLinkDescription: string;
  readonly generateSeedTitle: string;
  readonly generateSeedDescription: string;
  readonly seedCoverMessage: string;
  readonly generateSeedReveal: string;
  readonly generateSeedRevealRequired: string;
  readonly generateSeedContinue: string;
  readonly seedWordPosition: string;
  readonly oneAtATimeNote: string;
  readonly previousWord: string;
  readonly nextWord: string;
  readonly backupAcknowledgement: string;
  readonly backupPromptTitle: string;
  readonly backupPromptDescription: string;
  readonly backupPromptAcknowledgement: string;
  readonly backupLossTitle: string;
  readonly backupLossDescription: string;
  readonly backupExposureTitle: string;
  readonly backupExposureDescription: string;
  readonly backupPasswordTitle: string;
  readonly backupPasswordDescription: string;
  readonly backupPromptBack: string;
  readonly backupPromptContinue: string;
  readonly verifySeedTitle: string;
  readonly verifySeedPlaceDescription: string;
  readonly verifySeedTypeDescription: string;
  readonly seedEnteredCount: string;
  readonly fillAllSeedWords: string;
  readonly startOver: string;
  readonly checkPhrase: string;
  readonly restoreSeedEyebrow: string;
  readonly restoreSeedTitle: string;
  readonly restoreSeedDescription: string;
  readonly restoreSeedMalformed: string;
  readonly seedWordCount: string;
  readonly hideWordsWhileTyping: string;
  readonly seedPhraseReady: string;
  readonly seedPhraseIncomplete: string;
  readonly nameIdentityTitle: string;
  readonly nameIdentityDescription: string;
  readonly identityNameLabel: string;
  readonly identityNamePlaceholder: string;
  readonly identityNameSuggestionMain: string;
  readonly identityNameSuggestionWork: string;
  readonly identityNameSuggestionTravel: string;
  readonly createPasswordTitle: string;
  readonly createPasswordDescription: string;
  readonly confirmPasswordLabel: string;
  readonly passwordStrengthLabel: string;
  readonly passwordStrengthEmpty: string;
  readonly passwordStrengthTooShort: string;
  readonly passwordStrengthWeak: string;
  readonly passwordStrengthFair: string;
  readonly passwordStrengthGood: string;
  readonly passwordStrengthStrong: string;
  readonly passwordNoResetTitle: string;
  readonly passwordNoResetDescription: string;
  readonly passwordsMismatch: string;
  readonly selectIdentityTitle: string;
  readonly selectIdentityDescription: string;
  readonly selectIdentityEmpty: string;
  readonly createNewIdentity: string;
  readonly encryptedOnDevice: string;
  readonly lastUsedBadge: string;
  readonly notUsedYet: string;
  readonly recentlyUsed: string;
  readonly usedJustNow: string;
  readonly usedMinuteAgo: string;
  readonly usedMinutesAgo: string;
  readonly usedHourAgo: string;
  readonly usedHoursAgo: string;
  readonly usedDayAgo: string;
  readonly usedDaysAgo: string;
  readonly unlockIdentityTitle: string;
  readonly passwordForIdentity: string;
  readonly localOnly: string;
  readonly unlockAssurance: string;
  readonly onThisDevice: string;
  readonly switchIdentity: string;
  readonly forgotPassword: string;
  readonly setupCompleteTitle: string;
  readonly setupCompleteDefaultLabel: string;
  readonly setupCompleteDescription: string;
  readonly setupAddressLabel: string;
  readonly setupIdentityIdLabel: string;
  readonly setupKeystoreLabel: string;
  readonly setupKeystoreValue: string;
  readonly setupCompleteReminder: string;
  readonly openIdentity: string;
  readonly shareStartTitle: string;
  readonly shareStartDescription: string;
  readonly shareStartDefaultIdentityLabel: string;
  readonly shareStartWarning: string;
  readonly shareControlDescription: string;
  readonly shareEncryptionTitle: string;
  readonly shareEncryptionDescription: string;
  readonly shareVerificationTitle: string;
  readonly shareVerificationDescription: string;
  readonly shareStartCancel: string;
  readonly beginSharing: string;
  readonly creatingShareTitle: string;
  readonly creatingShareDescription: string;
  readonly shareCodeTitle: string;
  readonly deviceLinkValueLabel: string;
  readonly deviceLinkLabel: string;
  readonly expiresAt: string;
  readonly sessionRemaining: string;
  readonly copyLink: string;
  readonly awaitingDeviceTitle: string;
  readonly awaitingDeviceDescription: string;
  readonly peerDeviceLabel: string;
  readonly peerAppLabel: string;
  readonly peerContextLabel: string;
  readonly peerReceivesLabel: string;
  readonly fullCopyValue: string;
  readonly securityWordsLabel: string;
  readonly sasConfirmation: string;
  readonly reviewDeviceTitle: string;
  readonly reviewApprovalHeading: string;
  readonly approveAndSend: string;
  readonly joinSasInstruction: string;
  readonly joinMismatchWarning: string;
  readonly joinTransferGate: string;
  readonly transferringTitle: string;
  readonly transferringDescription: string;
  readonly transferringProgressLabel: string;
  readonly shareResultTitle: string;
  readonly linkedDeviceFallback: string;
  readonly shareResultDescription: string;
  readonly shareResultWarning: string;
  readonly shareDeniedTitle: string;
  readonly shareDeniedDescription: string;
  readonly joinEnterTitle: string;
  readonly joinEnterDescription: string;
  readonly cameraPreviewIdle: string;
  readonly cameraPreviewScanning: string;
  readonly joinManualEntryDivider: string;
  readonly joinConnect: string;
  readonly cameraScanFailed: string;
  readonly scanning: string;
  readonly scanCode: string;
  readonly joinConnectingTitle: string;
  readonly joinConnectingDescription: string;
  readonly joinCompareTitle: string;
  readonly sasMismatch: string;
  readonly sasMatch: string;
  readonly sasWaitingApproval: string;
  readonly joinReceivingTitle: string;
  readonly joinReceivingDescription: string;
  readonly joinReceivingProgressLabel: string;
  readonly importedIdentityLabel: string;
  readonly joinUnlockTitle: string;
  readonly originalPasswordLabel: string;
  readonly joinUnlockAction: string;
  readonly joinResultTitle: string;
  readonly joinResultDescription: string;
  readonly joinDeniedTitle: string;
  readonly joinDeniedDescription: string;
  readonly joinDeniedGuidance: string;
  readonly linkingCancelledTitle: string;
  readonly linkingCancelledDescription: string;
  readonly linkingTimeoutTitle: string;
  readonly linkingTimeoutDescription: string;
  readonly linkingErrorTitle: string;
  readonly linkingErrorDescription: string;
  readonly linkStartOver: string;
  readonly typeSeedInstead: string;
  readonly identityHomeDescription: string;
  readonly identityLockedStatus: string;
  readonly identityUnlockedStatus: string;
  readonly identityUnlockedUntilQuitStatus: string;
  readonly identityPublicDataTitle: string;
  readonly identityAddressLabel: string;
  readonly lockNowAction: string;
  readonly statusLabel: string;
  readonly fingerprintLabel: string;
  readonly createdLabel: string;
  readonly lastUsedLabel: string;
  readonly managementAriaLabel: string;
  readonly renameAction: string;
  readonly renameActionDescription: string;
  readonly changePasswordAction: string;
  readonly changePasswordActionDescription: string;
  readonly revealSeedAction: string;
  readonly revealSeedActionDescription: string;
  readonly autoLockAction: string;
  readonly autoLockActionDescription: string;
  readonly autoLockNeverDescription: string;
  readonly deleteIdentityAction: string;
  readonly deleteIdentityActionDescription: string;
  readonly renameIdentityTitle: string;
  readonly renameIdentityDescription: string;
  readonly saveIdentityName: string;
  readonly changePasswordTitle: string;
  readonly changePasswordDescription: string;
  readonly currentPasswordLabel: string;
  readonly newPasswordLabel: string;
  readonly confirmNewPasswordLabel: string;
  readonly newPasswordStrengthLabel: string;
  readonly changePasswordSubmit: string;
  readonly revealSeedEyebrow: string;
  readonly revealSeedTitle: string;
  readonly revealSeedDescription: string;
  readonly revealSeedWarning: string;
  readonly freshPasswordRequirement: string;
  readonly showSeedPhrase: string;
  readonly revealVisibleFor: string;
  readonly revealSecondDuration: string;
  readonly revealSecondsDuration: string;
  readonly revealShownTitle: string;
  readonly revealShownDefaultLabel: string;
  readonly revealHideNow: string;
  readonly revealShownNote: string;
  readonly done: string;
  readonly autoLockTitle: string;
  readonly autoLockDescription: string;
  readonly lockAfterLabel: string;
  readonly autoLockAppDefaultDuration: string;
  readonly autoLockMinuteDuration: string;
  readonly autoLockMinutesDuration: string;
  readonly flowCompleteTitle: string;
  readonly flowCancelledTitle: string;
  readonly restoreCancelledTitle: string;
  readonly flowStoppedTitle: string;
  readonly flowCompleteDescription: string;
  readonly flowStoppedDescription: string;
  readonly returnToIdentities: string;
  readonly startAgain: string;
  readonly preparingFlow: string;
  readonly unknownScreen: string;
  readonly persistingTitle: string;
  readonly persistingDescription: string;
  readonly unlockingTitle: string;
  readonly unlockingDescription: string;
}

export interface GhostIdCopy {
  readonly welcomeTitle: string;
  readonly welcomeDescription: string;
  readonly seedWarning: string;
  readonly passwordLocal: string;
  readonly matchPrompt: string;
  readonly mismatchPrompt: string;
  readonly importComplete: string;
  readonly waitingForDevice: string;
  readonly originalPassword: string;
  readonly strings: Readonly<GhostIdStringCopy>;
  readonly actions: Readonly<{
    create: string;
    restore: string;
    link: string;
    continue: string;
    cancel: string;
    back: string;
    approve: string;
    deny: string;
    reveal: string;
    hide: string;
    retry: string;
    save: string;
    unlock: string;
    allIdentities: string;
  }>;
}

export interface GhostIdUiConfig {
  readonly seedReveal?: SeedRevealVariant;
  readonly verification?: VerificationVariant;
  readonly unlock?: UnlockVariant;
  /** Render the destructive management action in stock IdentityHome markup. */
  readonly showDelete?: boolean;
  readonly terminology?: Partial<GhostIdTerminology>;
  readonly copy?: Partial<Omit<GhostIdCopy, "actions" | "strings">> & {
    readonly actions?: Partial<GhostIdCopy["actions"]>;
    readonly strings?: Partial<GhostIdStringCopy>;
  };
  readonly autoLockOptions?: readonly AutoLockOption[];
  readonly qr?: QrAdapter;
  readonly scanner?: ScannerAdapter;
}

export interface ResolvedGhostIdUiConfig {
  readonly seedReveal: SeedRevealVariant;
  readonly verification: VerificationVariant;
  readonly unlock: UnlockVariant;
  readonly showDelete: boolean;
  readonly terminology: GhostIdTerminology;
  readonly copy: GhostIdCopy;
  readonly autoLockOptions: readonly AutoLockOption[];
  readonly qr?: QrAdapter;
  readonly scanner?: ScannerAdapter;
}

export interface FlowControllerLike<Snapshot = unknown, Action = unknown> {
  snapshot(): Snapshot;
  subscribe(listener: (snapshot: Snapshot) => void): (() => void) | { unsubscribe(): void };
  dispatch?(action: Action): void | Promise<void>;
  send?(action: Action): void | Promise<void>;
  dispose(): void | Promise<void>;
}

export type CreateIdentityFlowAction =
  | { readonly type: "reveal" | "verification-options" | "back" | "cancel" }
  | { readonly type: "verified"; readonly payload: readonly string[] }
  | { readonly type: "continue"; readonly payload?: string };

export type RestoreIdentityFlowAction =
  | { readonly type: "back" | "cancel" }
  | { readonly type: "continue"; readonly payload: string | readonly string[] };

export type UnlockIdentityFlowAction =
  { readonly type: "cancel" | "back" } | { readonly type: "unlock"; readonly payload: string };

export type ShareIdentityFlowAction =
  | { readonly type: "cancel" | "back" | "approve" | "deny" | "reject" }
  | {
      readonly type: "begin";
      readonly payload?: { readonly sessionId: string; readonly shareKey: string };
    };

export type JoinIdentityFlowAction =
  | { readonly type: "cancel" | "back" | "confirm" | "deny" | "reject" }
  | { readonly type: "continue" | "unlock"; readonly payload: string };

export type ManagementIdentityFlowAction =
  | {
      readonly type:
        | "back"
        | "cancel"
        | "lock"
        | "rename"
        | "change-password"
        | "reveal-seed"
        | "auto-lock"
        | "delete"
        | "done";
    }
  | {
      readonly type: "save";
      readonly payload:
        string | AutoLockPolicyLike | null | { readonly current: string; readonly next: string };
    }
  | { readonly type: "request"; readonly payload: string };

export interface GhostIdFlowSnapshotByKind {
  readonly create: CreateFlowSnapshot;
  readonly restore: RestoreFlowSnapshot;
  readonly unlock: UnlockFlowSnapshot;
  readonly share: ShareFlowSnapshot;
  readonly join: JoinFlowSnapshot;
  readonly identity: ManagementFlowSnapshot;
}

export interface GhostIdFlowActionByKind {
  readonly create: CreateIdentityFlowAction;
  readonly restore: RestoreIdentityFlowAction;
  readonly unlock: UnlockIdentityFlowAction;
  readonly share: ShareIdentityFlowAction;
  readonly join: JoinIdentityFlowAction;
  readonly identity: ManagementIdentityFlowAction;
}

export type GhostIdFlowController<K extends FlowKind> = FlowControllerLike<
  GhostIdFlowSnapshotByKind[K],
  GhostIdFlowActionByKind[K]
>;

export interface IdentityVaultLike {
  listIdentities(): Promise<readonly IdentitySummaryLike[]>;
  getIdentity(id: string): Promise<IdentitySummaryLike>;
  selectIdentity?(id: string): Promise<void>;
  renameIdentity(id: string, label: string): Promise<void>;
  changePassword(id: string, current: string, next: string): Promise<void>;
  revealMnemonic(id: string, password: string): Promise<string>;
  deleteIdentity(id: string): Promise<void>;
  setAutoLockPolicy(policy: AutoLockPolicyLike, id?: string): Promise<void>;
  clearAutoLockOverride?(id: string): Promise<void>;
  lock(id?: string): Promise<void>;
}

export interface GhostIdClientLike<ClientSnapshot = unknown> {
  readonly vault: IdentityVaultLike;
  ready?(): Promise<void>;
  snapshot(): ClientSnapshot;
  subscribe(
    listener: (snapshot: ClientSnapshot, event?: unknown) => void
  ): (() => void) | { unsubscribe(): void };
  recordActivity(): void;
  createBootFlow?(): FlowControllerLike;
  createIdentityFlow?(options?: {
    readonly wordCount?: 12 | 24;
    readonly mnemonic?: string;
  }): GhostIdFlowController<"create">;
  createRestoreFlow?(): GhostIdFlowController<"restore">;
  createUnlockFlow?(
    identityId?: string
  ): GhostIdFlowController<"unlock"> | Promise<GhostIdFlowController<"unlock">>;
  createManagementFlow?(
    identityId?: string
  ): GhostIdFlowController<"identity"> | Promise<GhostIdFlowController<"identity">>;
  createShareFlow?(identityId?: string): GhostIdFlowController<"share">;
  createJoinFlow?(): GhostIdFlowController<"join">;
  dispose(): void | Promise<void>;
}

export type GhostIdFlowFactories = Readonly<{
  [K in FlowKind]?: () => GhostIdFlowController<K> | Promise<GhostIdFlowController<K>>;
}>;

export interface GhostIdVueContext<ClientSnapshot = unknown> {
  readonly client: GhostIdClientLike<ClientSnapshot>;
  readonly config: ResolvedGhostIdUiConfig;
  readonly snapshot: ShallowRef<ClientSnapshot>;
  /** Most recent client event, kept separate from the immutable client snapshot. */
  readonly event: ShallowRef<unknown>;
  readonly flowFactories: GhostIdFlowFactories;
}

export interface FlowBinding<Snapshot = unknown, Action = unknown> {
  readonly state: Readonly<ShallowRef<Snapshot | undefined>>;
  /** Set when an asynchronous or race-sensitive flow factory cannot initialize. */
  readonly initializationError?: Readonly<Ref<unknown>>;
  readonly ready: Promise<void>;
  readonly send: (action: Action) => Promise<unknown>;
  readonly dispose: () => Promise<void>;
}

export interface IdentitiesBinding {
  readonly identities: Readonly<Ref<readonly IdentitySummaryLike[]>>;
  readonly pending: Readonly<Ref<boolean>>;
  readonly error: Readonly<Ref<unknown>>;
  readonly refresh: () => Promise<void>;
  readonly select: (id: string) => Promise<void>;
}
