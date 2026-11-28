import type { GhostIdClient } from "./client.js";
import { GhostIdError, operationError } from "./errors.js";
import type { GhostIdEvent } from "./events.js";
import type {
  CreateFlowSnapshot,
  RestoreFlowSnapshot,
  UnlockFlowSnapshot,
  ManagementFlowSnapshot,
  ShareFlowSnapshot,
  JoinFlowSnapshot
} from "./flows.js";
import type { IdentitySummary } from "./types.js";
import { deepClone, deepFreeze } from "./utils.js";

export type GhostIdExperienceIntent =
  "access" | "switch" | "manage" | "share" | "create" | "restore" | "join";

export type GhostIdExperienceRequest =
  | { readonly intent?: "access"; readonly identityId?: string }
  | { readonly intent: "manage" | "share"; readonly identityId?: string }
  | { readonly intent: "switch" | "create" | "restore" }
  | { readonly intent: "join"; readonly pairingLink?: string };

export interface ExperienceFlowSnapshots {
  readonly create: CreateFlowSnapshot;
  readonly restore: RestoreFlowSnapshot;
  readonly unlock: UnlockFlowSnapshot;
  readonly identity: ManagementFlowSnapshot;
  readonly share: ShareFlowSnapshot;
  readonly join: JoinFlowSnapshot;
}

export type ExperienceFlowKind = keyof ExperienceFlowSnapshots;

/** Structural lifetime contract; decorated controllers retain their public flow methods. */
export interface ExperienceFlowController<Snapshot> {
  snapshot(): Readonly<Snapshot>;
  subscribe(
    listener: (snapshot: Readonly<Snapshot>) => void
  ): (() => void) | { unsubscribe(): void };
  dispose(): void | Promise<void>;
}

export type ExperienceFlow = {
  [K in ExperienceFlowKind]: {
    readonly id: number;
    readonly kind: K;
    readonly controller: ExperienceFlowController<ExperienceFlowSnapshots[K]>;
  };
}[ExperienceFlowKind];

export type ExperienceFlowFactories = {
  readonly [K in ExperienceFlowKind]?: (
    identityId?: string
  ) =>
    | ExperienceFlowController<ExperienceFlowSnapshots[K]>
    | Promise<ExperienceFlowController<ExperienceFlowSnapshots[K]>>;
};

export interface GhostIdExperienceOptions {
  readonly flowFactories?: ExperienceFlowFactories;
}

export interface GhostIdExperienceResult {
  readonly intent: GhostIdExperienceIntent;
  readonly identityId: string;
  readonly reason:
    | "unlocked"
    | "switched"
    | "created"
    | "restored"
    | "joined"
    | "shared"
    | "done"
    | "locked"
    | "deleted";
}

export interface GhostIdExperienceCancellation {
  readonly intent: GhostIdExperienceIntent;
  readonly reason: "user" | "denied" | "timeout" | "failed" | "interrupted";
}

export type ExperienceFlowOutcome =
  | { readonly type: "complete" }
  | { readonly type: "cancel"; readonly reason?: GhostIdExperienceCancellation["reason"] }
  | { readonly type: "back" | "locked" | "deleted" | "interrupted" };

export type GhostIdExperienceAction =
  | { readonly type: "continue" | "back" | "cancel" | "retry" }
  | { readonly type: "choose"; readonly intent: "create" | "restore" | "join" | "share" }
  | { readonly type: "select"; readonly identityId: string }
  | { readonly type: "identities" }
  | {
      readonly type: "flow-exit";
      readonly flowId: number;
      readonly outcome: ExperienceFlowOutcome;
    };

export type GhostIdExperienceRoute = "boot" | "welcome" | "choose" | "select" | ExperienceFlowKind;

export interface GhostIdExperienceSnapshot {
  readonly intent: GhostIdExperienceIntent;
  readonly status: "idle" | "active" | "error" | "complete" | "cancelled" | "disposed";
  readonly route: GhostIdExperienceRoute;
  readonly busy: boolean;
  readonly revision: number;
  readonly identityId?: string;
  readonly identities: readonly IdentitySummary[];
  readonly capabilities: { readonly linking: boolean };
  readonly error?: GhostIdError;
  readonly result?: GhostIdExperienceResult;
  readonly cancellation?: GhostIdExperienceCancellation;
}

export interface GhostIdExperienceCoordinator {
  start(): Promise<void>;
  snapshot(): Readonly<GhostIdExperienceSnapshot>;
  subscribe(listener: (snapshot: Readonly<GhostIdExperienceSnapshot>) => void): () => void;
  send(action: GhostIdExperienceAction): Promise<void>;
  getActiveFlow(): ExperienceFlow | undefined;
  dispose(): Promise<void>;
}

interface Destination {
  readonly route: GhostIdExperienceRoute;
  readonly identityId?: string;
}

interface ExperienceLease {
  acquire(experience: IdentityExperience): void;
  release(experience: IdentityExperience): void;
}

function unsubscribe(subscription: (() => void) | { unsubscribe(): void } | undefined): void {
  if (typeof subscription === "function") subscription();
  else subscription?.unsubscribe();
}

/** Package-private implementation. Create through the client to share its lifetime and lease. */
export class IdentityExperience implements GhostIdExperienceCoordinator {
  readonly #client: GhostIdClient;
  readonly #request: GhostIdExperienceRequest;
  readonly #factories: ExperienceFlowFactories;
  readonly #lease: ExperienceLease;
  readonly #listeners = new Set<(snapshot: Readonly<GhostIdExperienceSnapshot>) => void>();
  #snapshot: GhostIdExperienceSnapshot;
  #flow?: ExperienceFlow;
  #flowSnapshot?: ExperienceFlowSnapshots[ExperienceFlowKind];
  #flowSubscription?: (() => void) | { unsubscribe(): void };
  #history: Destination[] = [];
  #resume: "access" | "manage" | "share";
  #returnToManagement = false;
  #generation = 0;
  #flowSequence = 0;
  #started = false;
  #leased = false;
  #disposed = false;
  #selecting = false;
  #cleanup: Promise<void> = Promise.resolve();

  constructor(
    client: GhostIdClient,
    request: GhostIdExperienceRequest,
    options: GhostIdExperienceOptions,
    lease: ExperienceLease
  ) {
    this.#client = client;
    this.#request = Object.freeze({ ...request });
    this.#factories = Object.freeze({ ...options.flowFactories });
    this.#lease = lease;
    const intent = request.intent ?? "access";
    this.#resume = intent === "manage" || intent === "share" ? intent : "access";
    this.#snapshot = deepFreeze({
      intent,
      status: "idle",
      route: "boot",
      busy: false,
      revision: 0,
      identities: [],
      capabilities: client.capabilities
    });
  }

  snapshot(): Readonly<GhostIdExperienceSnapshot> {
    return deepFreeze(deepClone(this.#snapshot));
  }

  subscribe(listener: (snapshot: Readonly<GhostIdExperienceSnapshot>) => void): () => void {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
    this.#listeners.add(listener);
    listener(this.snapshot());
    return () => this.#listeners.delete(listener);
  }

  getActiveFlow(): ExperienceFlow | undefined {
    return this.#flow;
  }

  async start(): Promise<void> {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
    if (this.#started) return;
    try {
      this.#lease.acquire(this);
      this.#leased = true;
    } catch (error) {
      this.#fail(error);
      throw error;
    }
    this.#started = true;
    await this.#run((generation) => this.#begin(generation));
  }

  async send(action: GhostIdExperienceAction): Promise<void> {
    if (this.#disposed) throw new GhostIdError("DISPOSED");
    if (this.#terminal()) return;
    if (action.type === "retry" && !this.#leased) {
      this.#started = false;
      return this.start();
    }
    if (action.type === "cancel" && !this.#started) {
      this.#cancel("user");
      return;
    }
    if (!this.#started) throw new GhostIdError("OPERATION_FAILED");
    // A host may finish unmounting after a newer route has already been selected.
    if (action.type === "flow-exit" && action.flowId !== this.#flow?.id) return;
    const previous: Destination = {
      route: this.#snapshot.route,
      identityId: this.#snapshot.identityId
    };
    const flow = this.#flow;
    const flowSnapshot = this.#flowSnapshot;
    await this.#run(async (generation) => {
      if (action.type === "cancel") return this.#cancel("user");
      if (action.type === "retry") {
        // A factory can fail before a handle exists. Retain its destination and
        // parent journey instead of restarting the original request at welcome.
        if (["create", "restore", "join"].includes(previous.route)) {
          return this.#open(previous, generation);
        }
        if (["identity", "share", "unlock"].includes(previous.route) && previous.identityId) {
          return this.#resolve(generation, previous.identityId);
        }
        return this.#begin(generation);
      }
      if (action.type === "back") return this.#back(generation);
      if (action.type === "continue" && previous.route === "welcome") {
        this.#history.push(previous);
        return this.#open({ route: "choose" }, generation);
      }
      if (action.type === "identities") {
        this.#history.push(previous);
        return this.#open({ route: "select" }, generation);
      }
      if (action.type === "select") {
        this.#checkTarget(action.identityId);
        this.#history.push(previous);
        await this.#select(action.identityId, generation);
        if (this.#current(generation)) await this.#resolve(generation, action.identityId);
        return;
      }
      if (action.type === "choose") {
        if (action.intent === "share" && previous.route !== "identity")
          throw new GhostIdError("OPERATION_FAILED");
        this.#history.push(previous);
        if (action.intent === "share") {
          this.#requireLinking();
          this.#returnToManagement = true;
          this.#resume = "share";
          return this.#resolve(generation, previous.identityId);
        }
        return this.#open({ route: action.intent, identityId: previous.identityId }, generation);
      }
      if (action.type === "flow-exit" && flow) {
        return this.#exitFlow(flow.kind, flowSnapshot, action.outcome, generation);
      }
      throw new GhostIdError("OPERATION_FAILED", {
        message: "This navigation action is unavailable."
      });
    });
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return this.#cleanup;
    this.#disposed = true;
    ++this.#generation;
    const cleanup = this.#dropFlow();
    this.#release();
    this.#history = [];
    this.#snapshot = deepFreeze({
      ...this.#snapshot,
      status: "disposed",
      busy: false,
      identities: [],
      error: undefined,
      revision: this.#snapshot.revision + 1
    });
    this.#notify();
    this.#listeners.clear();
    await cleanup;
  }

  /** Invoked synchronously by the owning client before its legacy flow cleanup. */
  handleVaultEvent(event: GhostIdEvent): void {
    if (!this.#started || this.#terminal() || this.#disposed || this.#selecting) return;
    const bound = this.#snapshot.identityId;
    if (
      event.type === "IDENTITY_SWITCHED" &&
      bound &&
      event.identityId !== bound &&
      ["identity", "share", "unlock"].includes(this.#snapshot.route)
    ) {
      void this.#run(async (generation) => {
        if (this.#target())
          throw new GhostIdError("IDENTITY_NOT_ACTIVE", { context: { identityId: bound } });
        this.#history = [];
        await this.#open({ route: "select" }, generation);
      });
      return;
    }
    if (!("identityId" in event) || event.identityId !== bound) return;
    if (
      event.type === "IDENTITY_DELETED" ||
      (event.type === "VAULT_INVALIDATED" && event.action === "deleted")
    ) {
      if (this.#snapshot.route === "identity" && event.type === "IDENTITY_DELETED") {
        void this.#run(() => this.#complete(bound!, "deleted"));
      } else {
        void this.#run(async (generation) => {
          if (this.#target())
            throw new GhostIdError("IDENTITY_NOT_FOUND", { context: { identityId: bound } });
          this.#history = [];
          await this.#open({ route: "select" }, generation);
        });
      }
      return;
    }
    if (event.type === "LOCKED" && event.reason === "switch") return;
    const invalidated = event.type === "VAULT_INVALIDATED" && event.action !== "updated";
    if (event.type !== "LOCKED" && !invalidated) return;
    if (!["identity", "share", "unlock"].includes(this.#snapshot.route)) return;
    if (
      event.type === "LOCKED" &&
      event.reason === "manual" &&
      this.#snapshot.route === "identity"
    ) {
      void this.#run(() => this.#complete(bound!, "locked"));
    } else {
      void this.#run((generation) =>
        this.#open({ route: "unlock", identityId: bound }, generation)
      );
    }
  }

  interrupt(): void {
    if (!this.#started || this.#terminal() || this.#disposed) return;
    // Invalidate pending factories and clear child secrets before publishing a retry surface.
    ++this.#generation;
    void this.#dropFlow();
    this.#fail(
      new GhostIdError("OPERATION_FAILED", {
        message: "The identity flow was interrupted. Start again to continue.",
        retryable: true,
        context: { operation: "experience.interrupted" }
      })
    );
  }

  async #begin(generation: number): Promise<void> {
    this.#history = [];
    this.#returnToManagement = false;
    this.#resume =
      this.#snapshot.intent === "manage" || this.#snapshot.intent === "share"
        ? this.#snapshot.intent
        : "access";
    this.#publish({ route: "boot", status: "active", busy: true, error: undefined });
    await this.#client.ready();
    if (!this.#current(generation)) return;
    if (this.#snapshot.intent === "share" || this.#snapshot.intent === "join")
      this.#requireLinking();
    if (this.#target()) await this.#client.vault.getIdentity(this.#target()!);
    if (!this.#current(generation)) return;
    if (["create", "restore", "join"].includes(this.#snapshot.intent)) {
      return this.#open(
        { route: this.#snapshot.intent as "create" | "restore" | "join" },
        generation
      );
    }
    if (this.#snapshot.intent === "switch") return this.#open({ route: "select" }, generation);
    await this.#resolve(generation, this.#target());
  }

  async #resolve(generation: number, identityId?: string): Promise<void> {
    const identities = await this.#client.vault.listIdentities();
    if (!this.#current(generation)) return;
    const id = this.#target() ?? identityId ?? this.#client.vault.getActiveIdentityId();
    this.#publish({ identities });
    if (!id) return this.#open({ route: identities.length ? "select" : "welcome" }, generation);
    await this.#client.vault.getIdentity(id);
    if (!this.#current(generation)) return;
    await this.#select(id, generation);
    if (!this.#current(generation)) return;
    if (this.#resume === "manage")
      return this.#open({ route: "identity", identityId: id }, generation);
    if (this.#client.vault.getUnlockedIdentityId() !== id)
      return this.#open({ route: "unlock", identityId: id }, generation);
    if (this.#resume === "share") return this.#open({ route: "share", identityId: id }, generation);
    this.#complete(id, this.#snapshot.intent === "switch" ? "switched" : "unlocked");
  }

  async #select(id: string, generation: number): Promise<void> {
    this.#checkTarget(id);
    this.#selecting = true;
    try {
      await this.#client.vault.selectIdentity(id);
    } finally {
      this.#selecting = false;
    }
    if (this.#current(generation)) this.#publish({ identityId: id });
  }

  async #open(destination: Destination, generation: number): Promise<void> {
    if (!this.#current(generation)) return;
    const { route, identityId } = destination;
    if (route === "share" || route === "join") this.#requireLinking();
    const identities = await this.#client.vault.listIdentities();
    if (!this.#current(generation)) return;
    this.#publish({
      route,
      identityId,
      identities,
      status: "active",
      busy: true,
      error: undefined
    });
    if (["welcome", "choose", "select", "boot"].includes(route)) {
      this.#publish({ busy: false });
      return;
    }
    const kind = route as ExperienceFlowKind;
    const custom = this.#factories[kind];
    const controller = await (custom ? custom(identityId) : this.#defaultFactory(kind, identityId));
    if (!this.#current(generation)) {
      await controller.dispose();
      return;
    }
    const handle = Object.freeze({ id: ++this.#flowSequence, kind, controller }) as ExperienceFlow;
    this.#flow = handle;
    this.#flowSnapshot = controller.snapshot();
    this.#flowSubscription = controller.subscribe((snapshot) => {
      if (this.#flow !== handle || !this.#current(generation)) return;
      this.#flowSnapshot = snapshot;
      if (kind === "unlock" && snapshot.state === "complete") {
        queueMicrotask(() => {
          if (this.#flow === handle)
            void this.send({ type: "flow-exit", flowId: handle.id, outcome: { type: "complete" } });
        });
      }
    });
    this.#publish({ busy: false });
  }

  #defaultFactory(
    kind: ExperienceFlowKind,
    identityId?: string
  ):
    | ExperienceFlowController<ExperienceFlowSnapshots[ExperienceFlowKind]>
    | Promise<ExperienceFlowController<ExperienceFlowSnapshots[ExperienceFlowKind]>> {
    switch (kind) {
      case "create":
        return this.#client.createIdentityFlow();
      case "restore":
        return this.#client.createRestoreFlow();
      case "unlock":
        return this.#client.createUnlockFlow(identityId);
      case "identity":
        return this.#client.createManagementFlow(identityId);
      case "share":
        return this.#client.createShareFlow(identityId);
      case "join":
        return this.#client.createJoinFlow();
    }
  }

  async #exitFlow(
    kind: ExperienceFlowKind,
    snapshot: ExperienceFlowSnapshots[ExperienceFlowKind] | undefined,
    outcome: ExperienceFlowOutcome,
    generation: number
  ): Promise<void> {
    if (outcome.type === "interrupted")
      return this.#open({ route: "unlock", identityId: this.#snapshot.identityId }, generation);
    if (outcome.type === "locked" || outcome.type === "deleted") {
      const id = this.#snapshot.identityId;
      if (kind !== "identity" || !id) throw new GhostIdError("OPERATION_FAILED");
      if (outcome.type === "locked" && this.#client.vault.getUnlockedIdentityId() === id)
        throw new GhostIdError("OPERATION_FAILED");
      if (
        outcome.type === "deleted" &&
        (await this.#client.vault.listIdentities()).some((identity) => identity.id === id)
      )
        throw new GhostIdError("OPERATION_FAILED");
      if (this.#current(generation)) this.#complete(id, outcome.type);
      return;
    }
    if (outcome.type === "back" || outcome.type === "cancel") {
      if (kind === "identity" && outcome.type === "back") {
        this.#complete(this.#snapshot.identityId!, "done");
        return;
      }
      return this.#back(generation, outcome.type === "cancel" ? outcome.reason : undefined);
    }
    if (!snapshot || !["complete", "success"].includes(snapshot.state))
      throw new GhostIdError("OPERATION_FAILED");
    if (kind === "identity") {
      this.#complete(this.#snapshot.identityId!, "done");
      return;
    }
    if (kind === "share") {
      if (!("importAcknowledged" in snapshot) || !snapshot.importAcknowledged)
        throw new GhostIdError("LINK_IMPORT_FAILED");
      if (this.#returnToManagement) return this.#returnManagement(generation);
      const id = this.#snapshot.identityId!;
      if (
        this.#client.vault.getActiveIdentityId() !== id ||
        this.#client.vault.getUnlockedIdentityId() !== id
      )
        throw new GhostIdError("IDENTITY_LOCKED");
      this.#complete(id, "shared");
      return;
    }
    const id =
      "identity" in snapshot
        ? snapshot.identity?.id
        : "identityId" in snapshot
          ? snapshot.identityId
          : undefined;
    if (!id) throw new GhostIdError("IDENTITY_NOT_ACTIVE");
    this.#checkTarget(id);
    if (this.#client.vault.getActiveIdentityId() !== id)
      throw new GhostIdError("IDENTITY_NOT_ACTIVE");
    if (this.#client.vault.getUnlockedIdentityId() !== id || this.#resume !== "access") {
      return this.#resolve(generation, id);
    }
    const reason =
      kind === "create"
        ? "created"
        : kind === "restore"
          ? "restored"
          : kind === "join"
            ? "joined"
            : this.#snapshot.intent === "switch"
              ? "switched"
              : "unlocked";
    this.#complete(id, reason);
  }

  async #back(
    generation: number,
    reason: GhostIdExperienceCancellation["reason"] = "user"
  ): Promise<void> {
    if (this.#returnToManagement) return this.#returnManagement(generation);
    const destination = this.#history.pop();
    if (destination) return this.#open(destination, generation);
    this.#cancel(reason);
  }

  async #returnManagement(generation: number): Promise<void> {
    this.#returnToManagement = false;
    this.#resume = "manage";
    while (this.#history.length) {
      const destination = this.#history.pop()!;
      if (destination.route === "identity") return this.#open(destination, generation);
    }
    return this.#resolve(generation, this.#snapshot.identityId);
  }

  async #run(operation: (generation: number) => void | Promise<void>): Promise<void> {
    const generation = ++this.#generation;
    const cleanup = this.#dropFlow();
    this.#publish({ status: "active", busy: true, error: undefined });
    await cleanup;
    if (!this.#current(generation)) return;
    try {
      await operation(generation);
    } catch (error) {
      if (this.#current(generation)) this.#fail(error);
    }
  }

  #dropFlow(): Promise<void> {
    const flow = this.#flow;
    this.#flow = undefined;
    this.#flowSnapshot = undefined;
    unsubscribe(this.#flowSubscription);
    this.#flowSubscription = undefined;
    if (flow) {
      try {
        const disposal = flow.controller.dispose();
        this.#cleanup = Promise.all([this.#cleanup, disposal])
          .then(() => undefined)
          .catch(() => undefined);
      } catch {
        /* Core cleanup remains best-effort; generation checks isolate stale work. */
      }
    }
    return this.#cleanup;
  }

  #target(): string | undefined {
    return "identityId" in this.#request ? this.#request.identityId : undefined;
  }
  #checkTarget(id: string): void {
    if (this.#target() && this.#target() !== id)
      throw new GhostIdError("IDENTITY_NOT_ACTIVE", {
        message: "Continue with the identity requested by the application.",
        context: { identityId: this.#target() }
      });
  }
  #requireLinking(): void {
    if (!this.#client.capabilities.linking) throw new GhostIdError("LINKING_NOT_CONFIGURED");
  }
  #current(generation: number): boolean {
    return !this.#disposed && this.#generation === generation && !this.#terminal();
  }
  #terminal(): boolean {
    return ["complete", "cancelled", "disposed"].includes(this.#snapshot.status);
  }
  #release(): void {
    if (this.#leased) this.#lease.release(this);
    this.#leased = false;
  }
  #complete(identityId: string, reason: GhostIdExperienceResult["reason"]): void {
    this.#release();
    this.#publish({
      status: "complete",
      busy: false,
      error: undefined,
      identityId,
      result: { intent: this.#snapshot.intent, identityId, reason }
    });
  }
  #cancel(reason: GhostIdExperienceCancellation["reason"]): void {
    this.#release();
    this.#publish({
      status: "cancelled",
      busy: false,
      error: undefined,
      cancellation: { intent: this.#snapshot.intent, reason }
    });
  }
  #fail(error: unknown): void {
    const safe = operationError(error, { operation: "experience" });
    this.#publish({
      status: "error",
      busy: false,
      error: new GhostIdError(safe.code, {
        retryable: safe.retryable,
        context: { operation: "experience", identityId: this.#snapshot.identityId }
      })
    });
  }
  #publish(patch: Partial<GhostIdExperienceSnapshot>): void {
    if (this.#disposed) return;
    this.#snapshot = deepFreeze({
      ...this.#snapshot,
      ...patch,
      revision: this.#snapshot.revision + 1
    });
    this.#notify();
  }
  #notify(): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener(this.snapshot());
      } catch {
        /* Consumers cannot interrupt a journey. */
      }
    }
  }
}
