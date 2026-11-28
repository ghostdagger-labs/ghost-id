import {
  formatGhostIdCopy,
  mergeGhostIdContent,
  type GhostIdContentOverrides
} from "@ghostdagger/ghostid-ui-contract";
import type { GhostIdUiConfig, ResolvedGhostIdUiConfig } from "./types.js";

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value && typeof value === "object" && !Object.isFrozen(value) && !seen.has(value)) {
    seen.add(value);
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested, seen);
  }
  return value;
}

export function resolveGhostIdUiConfig(
  config: GhostIdUiConfig = {},
  contentLayers: readonly (GhostIdContentOverrides | undefined)[] = []
): ResolvedGhostIdUiConfig {
  const scanner = config.scanner;
  const applicationContent: GhostIdContentOverrides = {
    ...(config.terminology ? { terminology: config.terminology } : {}),
    ...(config.copyValues ? { values: config.copyValues } : {}),
    ...(config.copy ? { copy: config.copy } : {})
  };
  const content = mergeGhostIdContent([...contentLayers, applicationContent]);
  const autoLockOptions = deepFreeze(
    (
      config.autoLockOptions ?? [
        {
          label: "Use app default",
          description: "Follow the timeout chosen by the host application.",
          policy: null
        },
        {
          label: "After 5 minutes",
          description: "Tightest. Good on a shared or portable machine.",
          policy: { mode: "duration", durationMs: 300_000, resetOnActivity: true }
        },
        {
          label: "After 15 minutes",
          description: "A balance most people are happy with.",
          policy: { mode: "duration", durationMs: 900_000, resetOnActivity: true }
        },
        {
          label: "After 30 minutes",
          description: "Fewer interruptions during long sessions.",
          policy: { mode: "duration", durationMs: 1_800_000, resetOnActivity: true }
        },
        {
          label: "Never, until I quit",
          description: "Only sensible on a machine nobody else touches.",
          policy: { mode: "never" }
        }
      ]
    ).map((option) => ({
      label: option.label,
      ...(option.description === undefined ? {} : { description: option.description }),
      policy: option.policy ? { ...option.policy } : null
    }))
  );
  const resolved: ResolvedGhostIdUiConfig = {
    seedReveal: config.seedReveal ?? "grid",
    verification: config.verification ?? "type",
    unlock: config.unlock ?? "card",
    showDelete: config.showDelete ?? false,
    terminology: content.terminology,
    copyValues: content.values,
    copy: content.copy,
    autoLockOptions,
    // Adapters/components are opaque consumer objects. Freeze only wrappers so
    // resolving config never mutates a Vue component or adapter owned by the app.
    ...(config.qr
      ? {
          qr: Object.freeze({ ...(config.qr.component ? { component: config.qr.component } : {}) })
        }
      : {}),
    ...(scanner
      ? {
          scanner: Object.freeze({
            scan: (signal: AbortSignal, context?: Parameters<typeof scanner.scan>[1]) =>
              scanner.scan(signal, context)
          })
        }
      : {})
  };
  return Object.freeze(resolved);
}

export { formatGhostIdCopy };
