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
  readonly policy: AutoLockPolicyLike | null;
}

export interface QrAdapter {
  readonly component?: Component;
}

export interface ScannerAdapter {
  scan(signal: AbortSignal): Promise<string>;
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
  readonly actionFailed: string;
  readonly passwordLabel: string;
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
  readonly chooseActionTitle: string;
  readonly chooseActionDescription: string;
  readonly chooseActionAriaLabel: string;
  readonly generateSeedTitle: string;
  readonly previousWord: string;
  readonly nextWord: string;
  readonly backupAcknowledgement: string;
  readonly backupPromptTitle: string;
  readonly backupPromptDescription: string;
  readonly backupPromptAcknowledgement: string;
  readonly verifySeedTitle: string;
  readonly verifySeedPlaceDescription: string;
  readonly verifySeedTypeDescription: string;
  readonly checkPhrase: string;
  readonly restoreSeedTitle: string;
  readonly restoreSeedDescription: string;
  readonly restoreSeedMalformed: string;
  readonly nameIdentityTitle: string;
  readonly nameIdentityDescription: string;
  readonly identityNameLabel: string;
  readonly createPasswordTitle: string;
  readonly confirmPasswordLabel: string;
  readonly passwordStrengthLabel: string;
  readonly passwordsMismatch: string;
  readonly selectIdentityTitle: string;
  readonly selectIdentityDescription: string;
  readonly selectIdentityEmpty: string;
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
  readonly forgotPassword: string;
  readonly setupCompleteTitle: string;
  readonly setupCompleteDefaultLabel: string;
  readonly setupCompleteDescription: string;
  readonly shareStartTitle: string;
  readonly shareStartDescription: string;
  readonly shareStartWarning: string;
  readonly beginSharing: string;
  readonly creatingShareTitle: string;
  readonly creatingShareDescription: string;
  readonly shareCodeTitle: string;
  readonly deviceLinkValueLabel: string;
  readonly deviceLinkLabel: string;
  readonly expiresAt: string;
  readonly copyLink: string;
  readonly awaitingDeviceTitle: string;
  readonly awaitingDeviceDescription: string;
  readonly peerDeviceLabel: string;
  readonly peerAppLabel: string;
  readonly peerContextLabel: string;
  readonly securityWordsLabel: string;
  readonly sasConfirmation: string;
  readonly reviewDeviceTitle: string;
  readonly transferringTitle: string;
  readonly transferringDescription: string;
  readonly shareResultTitle: string;
  readonly joinEnterTitle: string;
  readonly joinEnterDescription: string;
  readonly cameraScanFailed: string;
  readonly scanning: string;
  readonly scanCode: string;
  readonly joinConnectingTitle: string;
  readonly joinConnectingDescription: string;
  readonly joinCompareTitle: string;
  readonly sasMismatch: string;
  readonly sasMatch: string;
  readonly joinReceivingTitle: string;
  readonly joinReceivingDescription: string;
  readonly importedIdentityLabel: string;
  readonly joinUnlockTitle: string;
  readonly originalPasswordLabel: string;
  readonly joinResultTitle: string;
  readonly identityHomeDescription: string;
  readonly statusLabel: string;
  readonly fingerprintLabel: string;
  readonly createdLabel: string;
  readonly lastUsedLabel: string;
  readonly managementAriaLabel: string;
  readonly renameAction: string;
  readonly changePasswordAction: string;
  readonly revealSeedAction: string;
  readonly autoLockAction: string;
  readonly deleteIdentityAction: string;
  readonly renameIdentityTitle: string;
  readonly renameIdentityDescription: string;
  readonly changePasswordTitle: string;
  readonly changePasswordDescription: string;
  readonly currentPasswordLabel: string;
  readonly newPasswordLabel: string;
  readonly confirmNewPasswordLabel: string;
  readonly newPasswordStrengthLabel: string;
  readonly revealSeedTitle: string;
  readonly freshPasswordRequirement: string;
  readonly done: string;
  readonly autoLockTitle: string;
  readonly autoLockDescription: string;
  readonly lockAfterLabel: string;
  readonly flowCompleteTitle: string;
  readonly flowCancelledTitle: string;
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
