import type { GhostIdError } from "./errors.js";
import type { AutoLockPolicy, GhostIdSnapshot } from "./types.js";

interface IdentityEventBase {
  readonly identityId: string;
  readonly at: string;
}

export type GhostIdEvent =
  | (IdentityEventBase & { readonly type: "IDENTITY_CREATED" })
  | (IdentityEventBase & { readonly type: "IDENTITY_RESTORED" })
  | (IdentityEventBase & { readonly type: "IDENTITY_IMPORTED" })
  | (IdentityEventBase & { readonly type: "IDENTITY_RENAMED" })
  | (IdentityEventBase & { readonly type: "IDENTITY_DELETED" })
  | (IdentityEventBase & { readonly type: "IDENTITY_SWITCHED" })
  | (IdentityEventBase & { readonly type: "PASSWORD_CHANGED" })
  | (IdentityEventBase & { readonly type: "UNLOCKED" })
  | (IdentityEventBase & { readonly type: "LOCKED"; readonly reason: LockReason })
  | (IdentityEventBase & { readonly type: "SEED_REVEALED" })
  | (IdentityEventBase & {
      readonly type: "AUTO_LOCK_CHANGED";
      readonly policy: AutoLockPolicy | null;
    })
  | {
      readonly type: "DEFAULT_AUTO_LOCK_CHANGED";
      readonly at: string;
      readonly policy: AutoLockPolicy;
    }
  | {
      readonly type: "VAULT_INVALIDATED";
      readonly at: string;
      readonly identityId: string;
      readonly action: "deleted" | "replaced" | "reencrypted" | "imported" | "updated";
    }
  | {
      readonly type: "VAULT_ERROR";
      readonly at: string;
      readonly operation: "invalidation";
      readonly error: GhostIdError;
    }
  | {
      readonly type: "VAULT_ERROR";
      readonly at: string;
      readonly operation: "lock";
      readonly reason: Extract<LockReason, "auto-lock" | "hidden" | "navigate-away">;
      readonly error: GhostIdError;
    };

export type LockReason =
  "manual" | "switch" | "auto-lock" | "hidden" | "navigate-away" | "invalidated" | "disposed";

export type GhostIdListener = (
  snapshot: Readonly<GhostIdSnapshot>,
  event?: Readonly<GhostIdEvent>
) => void;

export type VaultEventListener = (event: Readonly<GhostIdEvent>) => void;
