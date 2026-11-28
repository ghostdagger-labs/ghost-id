import type { GhostIdFlowController, GhostIdFlowSnapshotByKind } from "@ghostdagger/ghostid-vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  pairingStageCompletionMs,
  pairingStageDurationMs,
  withPairingPresentation
} from "../src/pairing-presentation.js";

type JoinSnapshot = GhostIdFlowSnapshotByKind["join"];

class TestJoinController {
  readonly listeners = new Set<(snapshot: JoinSnapshot) => void>();
  readonly dispose = vi.fn();
  current = { flow: "join", state: "enter-key", revision: 0, busy: false } as JoinSnapshot;

  snapshot(): JoinSnapshot {
    return this.current;
  }

  subscribe(listener: (snapshot: JoinSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  }

  emit(state: string): void {
    this.current = {
      ...this.current,
      state,
      revision: this.current.revision + 1,
      busy: ["connecting", "receiving"].includes(state)
    } as JoinSnapshot;
    for (const listener of this.listeners) listener(this.current);
  }
}

function props(snapshot: JoinSnapshot): Readonly<Record<string, unknown>> {
  return (
    (snapshot as unknown as { readonly props?: Readonly<Record<string, unknown>> }).props ?? {}
  );
}

describe("pairing presentation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false }))
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps a fast connecting transition visible while progress and messages advance", () => {
    const source = new TestJoinController();
    const controller = withPairingPresentation(source as unknown as GhostIdFlowController<"join">);

    source.emit("connecting");
    expect(controller.snapshot().state).toBe("connecting");
    expect(props(controller.snapshot())).toMatchObject({
      progress: 6,
      progressLabel: "Connecting",
      title: "Opening a direct channel…",
      cancelDisabled: false
    });

    source.emit("compare-words");
    expect(controller.snapshot().state).toBe("connecting");
    expect(props(controller.snapshot()).cancelDisabled).toBe(true);

    vi.advanceTimersByTime(700);
    expect(props(controller.snapshot()).title).toBe("Negotiating encrypted transport…");

    vi.advanceTimersByTime(pairingStageDurationMs - 700);
    expect(props(controller.snapshot())).toMatchObject({
      progress: 100,
      title: "Preparing the secure session…",
      cancelDisabled: true
    });

    vi.advanceTimersByTime(pairingStageCompletionMs);
    expect(controller.snapshot().state).toBe("compare-words");
  });

  it("does not delay pairing failures", () => {
    const source = new TestJoinController();
    const controller = withPairingPresentation(source as unknown as GhostIdFlowController<"join">);

    source.emit("receiving");
    source.emit("error");

    expect(controller.snapshot().state).toBe("error");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("tears down the presentation timer and real controller together", async () => {
    const source = new TestJoinController();
    const controller = withPairingPresentation(source as unknown as GhostIdFlowController<"join">);
    source.emit("connecting");

    await controller.dispose();

    expect(source.dispose).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
