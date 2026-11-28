import type { GhostIdFlowController, GhostIdFlowSnapshotByKind } from "@ghostdagger/ghostid-vue";

type PairingFlow = "share" | "join";
type PairingStage = "connecting" | "receiving" | "transferring";
type PairingSnapshot<K extends PairingFlow> = GhostIdFlowSnapshotByKind[K];

interface PresentedSnapshot {
  readonly state?: string;
  readonly props?: Readonly<Record<string, unknown>>;
}

interface StageDefinition {
  readonly label: string;
  readonly messages: readonly string[];
}

const stageDefinitions: Readonly<Partial<Record<PairingStage, StageDefinition>>> = Object.freeze({
  connecting: Object.freeze({
    label: "Connecting",
    messages: Object.freeze([
      "Opening a direct channel…",
      "Negotiating encrypted transport…",
      "Verifying the pairing keys…",
      "Preparing the secure session…"
    ])
  }),
  transferring: Object.freeze({
    label: "Sending encrypted identity",
    messages: Object.freeze([
      "Sealing the keystore…",
      "Sending encrypted bytes…",
      "Waiting for device validation…",
      "Confirming the import…"
    ])
  }),
  receiving: Object.freeze({
    label: "Receiving",
    messages: Object.freeze([
      "Receiving encrypted bytes…",
      "Validating the locked keystore…",
      "Saving the encrypted identity…",
      "Confirming the import…"
    ])
  })
});

const immediateStates = new Set(["cancelled", "denied", "error", "timeout"]);

export const pairingStageDurationMs = 2_400;
export const pairingStageCompletionMs = 180;

function unsubscribe(subscription: (() => void) | { unsubscribe(): void } | undefined): void {
  if (typeof subscription === "function") subscription();
  else subscription?.unsubscribe();
}

function reducedMotionRequested(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

class PairingPresentation<K extends PairingFlow> {
  readonly #controller: GhostIdFlowController<K>;
  readonly #listeners = new Set<(snapshot: PairingSnapshot<K>) => void>();
  readonly #reducedMotion = reducedMotionRequested();
  #subscription: (() => void) | { unsubscribe(): void } | undefined;
  #presented: PairingSnapshot<K>;
  #stage:
    | {
        readonly name: PairingStage;
        readonly startedAt: number;
        snapshot: PairingSnapshot<K>;
      }
    | undefined;
  #latest: PairingSnapshot<K>;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #disposed = false;

  constructor(controller: GhostIdFlowController<K>) {
    this.#controller = controller;
    this.#presented = controller.snapshot();
    this.#latest = this.#presented;
    this.#subscription = controller.subscribe((snapshot) => this.#accept(snapshot));
  }

  snapshot(): PairingSnapshot<K> {
    return this.#presented;
  }

  subscribe(listener: (snapshot: PairingSnapshot<K>) => void): () => void {
    if (this.#disposed) throw new Error("Pairing presentation is disposed.");
    this.#listeners.add(listener);
    listener(this.#presented);
    return () => this.#listeners.delete(listener);
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#clearTimer();
    unsubscribe(this.#subscription);
    this.#subscription = undefined;
    this.#listeners.clear();
    await this.#controller.dispose();
  }

  #accept(snapshot: PairingSnapshot<K>): void {
    if (this.#disposed) return;
    this.#latest = snapshot;
    const state = (snapshot as unknown as PresentedSnapshot).state;

    if (state && immediateStates.has(state)) {
      this.#stage = undefined;
      this.#clearTimer();
      this.#publish(snapshot);
      return;
    }

    if (this.#stage) {
      if (state === this.#stage.name) this.#stage.snapshot = snapshot;
      this.#renderStage();
      return;
    }

    const definition = state ? stageDefinitions[state as PairingStage] : undefined;
    if (!state || !definition) {
      this.#publish(snapshot);
      return;
    }

    this.#stage = {
      name: state as PairingStage,
      startedAt: Date.now(),
      snapshot
    };
    this.#renderStage();
  }

  #renderStage(): void {
    const stage = this.#stage;
    if (!stage || this.#disposed) return;
    this.#clearTimer();

    const elapsed = Math.max(0, Date.now() - stage.startedAt);
    const operationFinished = (this.#latest as unknown as PresentedSnapshot).state !== stage.name;
    const minimumElapsed = elapsed >= pairingStageDurationMs;
    const definition = stageDefinitions[stage.name]!;
    const messageIndex = Math.min(
      definition.messages.length - 1,
      Math.floor((elapsed / pairingStageDurationMs) * definition.messages.length)
    );
    const progress =
      operationFinished && minimumElapsed
        ? 100
        : Math.min(92, Math.round(6 + (elapsed / pairingStageDurationMs) * 86));
    const current = stage.snapshot as unknown as PresentedSnapshot;
    const presented = {
      ...current,
      props: {
        ...current.props,
        progress,
        progressLabel: definition.label,
        title: definition.messages[messageIndex]!,
        cancelDisabled: operationFinished
      }
    } as unknown as PairingSnapshot<K>;
    this.#publish(presented);

    if (operationFinished && minimumElapsed) {
      this.#timer = setTimeout(() => {
        this.#stage = undefined;
        this.#timer = undefined;
        this.#publish(this.#latest);
      }, pairingStageCompletionMs);
      return;
    }

    const nextMessageAt =
      stage.startedAt +
      (Math.min(messageIndex + 1, definition.messages.length) * pairingStageDurationMs) /
        definition.messages.length;
    const remainingMinimum = pairingStageDurationMs - elapsed;
    const nextDelay = this.#reducedMotion
      ? remainingMinimum > 0
        ? Math.max(1, Math.min(nextMessageAt - Date.now(), remainingMinimum))
        : 250
      : 40;
    this.#timer = setTimeout(() => this.#renderStage(), nextDelay);
  }

  #publish(snapshot: PairingSnapshot<K>): void {
    this.#presented = snapshot;
    for (const listener of this.#listeners) listener(snapshot);
  }

  #clearTimer(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#timer = undefined;
  }
}

/**
 * Smooths only the example's successful pairing transitions. The wrapped controller
 * continues cryptography, persistence, acknowledgements, and teardown immediately.
 */
export function withPairingPresentation<K extends PairingFlow>(
  controller: GhostIdFlowController<K>
): GhostIdFlowController<K> {
  const presentation = new PairingPresentation(controller);
  return new Proxy(controller, {
    get(target, property) {
      if (property === "snapshot") return presentation.snapshot.bind(presentation);
      if (property === "subscribe") return presentation.subscribe.bind(presentation);
      if (property === "dispose") return presentation.dispose.bind(presentation);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}
