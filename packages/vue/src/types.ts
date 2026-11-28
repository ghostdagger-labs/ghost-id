import type { Component, Ref, ShallowRef } from "vue";
import type {
  GhostIdContentOverrides,
  GhostIdCopy,
  GhostIdCopyOverrides,
  GhostIdTerminology
} from "@ghostdagger/ghostid-ui-contract";
export type {
  GhostIdCopy,
  GhostIdCopyOverrides,
  GhostIdStringCopy,
  GhostIdTerminology
} from "@ghostdagger/ghostid-ui-contract";
import type {
  GhostIdClient,
  CreateFlowSnapshot,
  JoinFlowSnapshot,
  ManagementFlowSnapshot,
  RestoreFlowSnapshot,
  ShareFlowSnapshot,
  UnlockFlowSnapshot
} from "@ghostdagger/ghostid-core";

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

export interface GhostIdUiConfig {
  readonly seedReveal?: SeedRevealVariant;
  readonly verification?: VerificationVariant;
  readonly unlock?: UnlockVariant;
  /** Render the destructive management action in stock IdentityHome markup. */
  readonly showDelete?: boolean;
  readonly terminology?: Partial<GhostIdTerminology>;
  readonly copy?: GhostIdCopyOverrides;
  /** Application-level values for global copy placeholders such as {chainName}. */
  readonly copyValues?: GhostIdContentOverrides["values"];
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
  readonly copyValues: Readonly<Record<string, string | number>>;
  readonly copy: GhostIdCopy;
  readonly autoLockOptions: readonly AutoLockOption[];
  readonly qr?: QrAdapter;
  readonly scanner?: ScannerAdapter;
}

export interface FlowBindingOptions {
  readonly ownership?: "owned" | "borrowed";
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
  readonly capabilities?: GhostIdClient["capabilities"];
  createExperience?: GhostIdClient["createExperience"];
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
  readonly experienceFlowFactories: GhostIdFlowFactories;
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
