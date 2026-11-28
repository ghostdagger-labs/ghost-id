import type { LifecycleEventSource } from "./types.js";

/** Keep document visibility and window navigation behind the injectable lifecycle port. */
export function defaultLifecycleSource(): LifecycleEventSource | undefined {
  if (typeof document !== "object") return undefined;
  const ownerDocument = document;
  const target = (type: string) =>
    type === "pagehide" ? ownerDocument.defaultView : ownerDocument;
  return {
    get visibilityState() {
      return ownerDocument.visibilityState;
    },
    addEventListener(type, listener) {
      target(type)?.addEventListener(type, listener);
    },
    removeEventListener(type, listener) {
      target(type)?.removeEventListener(type, listener);
    }
  };
}
