import { isTauri } from "@tauri-apps/api/core";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Window as TauriWindow } from "@tauri-apps/api/window";

export type WorkbenchMode = "live" | "pairing" | "gallery";
export type WorkbenchSurface = "configuration" | "ledger" | "pairing" | "gallery";

export interface WorkbenchSettings {
  readonly mode: WorkbenchMode;
  readonly preview: "desktop" | "mobile";
  readonly seedReveal: "grid" | "sheet" | "one-at-a-time";
  readonly verification: "type" | "place";
  readonly unlock: "card" | "split" | "focus";
  readonly terminology: "theme" | "identity" | "wallet" | "profile";
  readonly themeName: "ghost" | "orrery";
  readonly theme: "light" | "dark";
  readonly accent: "spruce" | "teal" | "indigo" | "plum";
  readonly network: "kaspa:mainnet" | "kaspa:testnet-10";
  readonly wordCount: 12 | 24;
  readonly autoLock: "5" | "15" | "30" | "never";
  readonly account: number;
  readonly addressIndex: number;
  readonly endpointPreset: "local-direct" | "local-forced-turn" | "custom";
  readonly relayBaseUrl: string;
  readonly screenName: string;
  readonly visualState: "normal" | "busy" | "error" | "success";
}

export const DEFAULT_WORKBENCH_SETTINGS: WorkbenchSettings = Object.freeze({
  mode: "live",
  preview: "desktop",
  seedReveal: "grid",
  verification: "place",
  unlock: "card",
  terminology: "theme",
  themeName: "ghost",
  theme: "light",
  accent: "spruce",
  network: "kaspa:testnet-10",
  wordCount: 12,
  autoLock: "15",
  account: 0,
  addressIndex: 0,
  endpointPreset: "local-direct",
  relayBaseUrl: "http://127.0.0.1:8787",
  screenName: "Welcome",
  visualState: "normal"
});

const SETTINGS_KEYS = Object.freeze([
  "preview",
  "seedReveal",
  "verification",
  "unlock",
  "terminology",
  "themeName",
  "theme",
  "accent",
  "network",
  "wordCount",
  "autoLock",
  "account",
  "addressIndex",
  "endpointPreset",
  "relayBaseUrl",
  "screenName",
  "visualState"
] as const);

let nextWindowId = 0;

export function surfaceForMode(mode: WorkbenchMode): Exclude<WorkbenchSurface, "configuration"> {
  return mode === "live" ? "ledger" : mode;
}

export function parseWorkbenchLocation(search: string): {
  readonly settings: WorkbenchSettings;
  readonly surface: WorkbenchSurface;
} {
  const params = new URLSearchParams(search);
  const surface = readChoice(params, "surface", ["ledger", "pairing", "gallery"] as const);
  const mode: WorkbenchMode =
    surface === "ledger"
      ? "live"
      : surface === "pairing"
        ? "pairing"
        : surface === "gallery"
          ? "gallery"
          : "live";
  return {
    surface: surface ?? "configuration",
    settings: {
      mode,
      preview: readChoice(params, "preview", ["desktop", "mobile"] as const) ?? "desktop",
      seedReveal:
        readChoice(params, "seedReveal", ["grid", "sheet", "one-at-a-time"] as const) ?? "grid",
      verification: readChoice(params, "verification", ["type", "place"] as const) ?? "place",
      unlock: readChoice(params, "unlock", ["card", "split", "focus"] as const) ?? "card",
      terminology:
        readChoice(params, "terminology", ["theme", "identity", "wallet", "profile"] as const) ??
        "theme",
      themeName: readChoice(params, "themeName", ["ghost", "orrery"] as const) ?? "ghost",
      theme: readChoice(params, "theme", ["light", "dark"] as const) ?? "light",
      accent:
        readChoice(params, "accent", ["spruce", "teal", "indigo", "plum"] as const) ?? "spruce",
      network:
        readChoice(params, "network", ["kaspa:mainnet", "kaspa:testnet-10"] as const) ??
        "kaspa:testnet-10",
      wordCount: readChoice(params, "wordCount", [12, 24] as const) ?? 12,
      autoLock: readChoice(params, "autoLock", ["5", "15", "30", "never"] as const) ?? "15",
      account: readNonNegativeInteger(params.get("account")) ?? 0,
      addressIndex: readNonNegativeInteger(params.get("addressIndex")) ?? 0,
      endpointPreset:
        readChoice(params, "endpointPreset", [
          "local-direct",
          "local-forced-turn",
          "custom"
        ] as const) ?? "local-direct",
      relayBaseUrl: params.get("relayBaseUrl") || "http://127.0.0.1:8787",
      screenName: params.get("screenName") || "Welcome",
      visualState:
        readChoice(params, "visualState", ["normal", "busy", "error", "success"] as const) ??
        "normal"
    }
  };
}

export function buildExperienceUrl(
  settings: WorkbenchSettings,
  baseHref = window.location.href
): URL {
  const url = new URL(baseHref);
  url.search = "";
  url.hash = "";
  url.searchParams.set("surface", surfaceForMode(settings.mode));
  for (const key of SETTINGS_KEYS) url.searchParams.set(key, String(settings[key]));
  return url;
}

export async function openExperienceWindow(settings: WorkbenchSettings): Promise<void> {
  const url = buildExperienceUrl(settings);
  const surface = surfaceForMode(settings.mode);
  const title =
    surface === "ledger"
      ? "Ledger Desk"
      : surface === "pairing"
        ? "GhostID Pairing Lab"
        : "GhostID Component Gallery";
  const size = windowSize(settings.mode, settings.preview);

  if (!isTauri()) {
    const opened = window.open(
      url.href,
      "_blank",
      `popup=yes,width=${size.width},height=${size.height}`
    );
    if (!opened) throw new Error("The new window was blocked. Allow pop-ups and try again.");
    return;
  }

  const label = `${surface}-${Date.now()}-${++nextWindowId}`;
  await new Promise<void>((resolve, reject) => {
    const child = new WebviewWindow(label, {
      url: `index.html${url.search}`,
      title,
      ...size,
      center: true,
      focus: true,
      visible: true,
      incognito: false
    });
    void child.once("tauri://created", () => resolve());
    void child.once("tauri://error", ({ payload }) =>
      reject(new Error(typeof payload === "string" ? payload : `Could not open ${title}.`))
    );
  });
}

export async function focusConfigurationWindow(): Promise<void> {
  if (!isTauri()) {
    window.opener?.focus();
    return;
  }
  const configuration = await TauriWindow.getByLabel("main");
  await configuration?.setFocus();
}

function windowSize(mode: WorkbenchMode, preview: WorkbenchSettings["preview"]) {
  if (mode === "pairing") {
    return { width: 1180, height: 760, minWidth: 880, minHeight: 620 };
  }
  if (preview === "mobile") {
    return { width: 438, height: 788, minWidth: 360, minHeight: 640 };
  }
  return { width: 980, height: 660, minWidth: 800, minHeight: 600 };
}

function readChoice<const T extends readonly (string | number)[]>(
  params: URLSearchParams,
  key: string,
  choices: T
): T[number] | undefined {
  const value = params.get(key);
  return choices.find((choice) => String(choice) === value);
}

function readNonNegativeInteger(value: string | null): number | undefined {
  if (value === null || !/^\d+$/u.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}
