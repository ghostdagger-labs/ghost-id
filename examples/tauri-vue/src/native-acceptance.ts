import { invoke, isTauri } from "@tauri-apps/api/core";
import { createGhostId } from "@ghostid/core";
import { initializeKaspa, KaspaAdapter, KASPA_TESTNET_10 } from "@ghostid/kaspa";
import { CameraScannerError, createCameraScanner } from "./camera.js";

const ACCEPTANCE_APP_ID = "dev.ghostid.workbench.acceptance";
const ACCEPTANCE_DATABASE = `GhostIDDB:${ACCEPTANCE_APP_ID}`;
const ACCEPTANCE_MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const ACCEPTANCE_PASSWORD = "Native acceptance: cobalt galaxies orbit safely 4829!";
const RESTORED_PASSWORD = "Native restored: nebula meadows remain private 7351!";
const EXPECTED_ADDRESS = "kaspatest:qqd6e65yefepe9wk0m9vuxdufxd80sphy67gwwd0vdaumzdt4tc9ssxd5s7gn";

type AcceptanceStage = "create" | "verify";

const SECRET_CANARIES = Object.freeze([
  ACCEPTANCE_MNEMONIC,
  ACCEPTANCE_PASSWORD,
  RESTORED_PASSWORD
]);
const CONSOLE_METHODS = Object.freeze(["debug", "error", "info", "log", "warn"] as const);
type ConsoleMethodName = (typeof CONSOLE_METHODS)[number];
type ConsoleMethod = (...data: unknown[]) => void;

export interface NativeAcceptanceLogGuard {
  assertSecretFree(): void;
  dispose(): void;
}

/**
 * Captures renderer console arguments from before the workbench mounts through
 * the acceptance report. Known test secrets are redacted before forwarding and
 * make the acceptance fail, including when nested in ordinary data objects.
 */
export function installNativeAcceptanceLogGuard(): NativeAcceptanceLogGuard {
  const consoleMethods = console as unknown as Record<ConsoleMethodName, ConsoleMethod>;
  const originals = new Map<ConsoleMethodName, ConsoleMethod>();
  let leaked = false;
  let disposed = false;
  for (const method of CONSOLE_METHODS) {
    const original = consoleMethods[method];
    originals.set(method, original);
    consoleMethods[method] = (...data: unknown[]): void => {
      const containsSecret = logValuesContainSecret(data);
      leaked ||= containsSecret;
      if (containsSecret)
        original.call(console, "[GhostID native acceptance redacted a secret-bearing log]");
      else original.apply(console, data);
    };
  }
  return {
    assertSecretFree(): void {
      if (leaked) throw new Error("Native acceptance detected secret-bearing renderer output.");
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const method of CONSOLE_METHODS) {
        const original = originals.get(method);
        if (original) consoleMethods[method] = original;
      }
    }
  };
}

function logValuesContainSecret(values: readonly unknown[]): boolean {
  const pending: unknown[] = [...values];
  const fragments: string[] = [];
  const seen = new WeakSet<object>();
  let cursor = 0;
  let visited = 0;
  while (cursor < pending.length && visited < 10_000) {
    visited += 1;
    const item = pending[cursor++];
    if (typeof item === "string") {
      if (SECRET_CANARIES.some((secret) => item.includes(secret))) return true;
      fragments.push(item);
      continue;
    }
    if (typeof item !== "object" || item === null || seen.has(item)) continue;
    seen.add(item);
    try {
      for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(item))) {
        if ("value" in descriptor) pending.push(descriptor.value);
      }
    } catch {
      return true;
    }
  }
  if (cursor < pending.length) return true;
  const spaced = fragments.join(" ");
  const joined = fragments.join("");
  return SECRET_CANARIES.some((secret) => spaced.includes(secret) || joined.includes(secret));
}

/**
 * Opt-in macOS bundle probe. The Rust host only selects the stage and prints a
 * fixed-vocabulary result; all GhostID work remains in the packaged browser APIs.
 */
export async function runNativeAcceptance(logGuard: NativeAcceptanceLogGuard): Promise<void> {
  try {
    if (!isTauri()) return;
    const stage = await invoke<AcceptanceStage | null>("native_acceptance_stage");
    if (stage === null) return;

    const checks = ["renderer"];
    try {
      if (stage === "create") await createStage(checks);
      else await verifyStage(checks);
      logGuard.assertSecretFree();
      checks.push("secret-log");
      await report(stage, true, checks);
    } catch {
      checks.push("failure");
      await report(stage, false, checks);
    }
  } finally {
    logGuard.dispose();
  }
}

async function createStage(checks: string[]): Promise<void> {
  await deleteDatabase(ACCEPTANCE_DATABASE);
  checks.push("indexeddb");
  await initializeKaspa();
  checks.push("kaspa");
  const client = createAcceptanceClient();
  try {
    await client.ready();
    const identity = await client.vault.createIdentity({
      mnemonic: ACCEPTANCE_MNEMONIC,
      label: "Native acceptance identity",
      password: ACCEPTANCE_PASSWORD
    });
    checks.push("argon");
    if (client.vault.getUnlockedIdentityId() !== identity.id) {
      throw new Error("Create did not finish unlocked.");
    }
    if (identity.publicProfile?.addresses[0]?.address !== EXPECTED_ADDRESS) {
      throw new Error("Kaspa address KAT failed.");
    }
    checks.push("created");
  } finally {
    await client.dispose();
  }
  checks.push("disposed");
}

async function verifyStage(checks: string[]): Promise<void> {
  await initializeKaspa();
  checks.push("kaspa");
  const client = createAcceptanceClient();
  try {
    await client.ready();
    checks.push("indexeddb");
    const identities = await client.vault.listIdentities();
    const identity = identities[0];
    if (identities.length !== 1 || !identity?.locked) {
      throw new Error("The persisted identity was not restored in a locked state.");
    }
    if (identity.publicProfile?.addresses[0]?.address !== EXPECTED_ADDRESS) {
      throw new Error("The persisted Kaspa public profile changed.");
    }
    checks.push("persisted");
    await client.vault.unlock(identity.id, ACCEPTANCE_PASSWORD);
    checks.push("argon", "unlocked");
    await client.vault.renameIdentity(identity.id, "Native acceptance verified");
    const renamed = await client.vault.getIdentity(identity.id);
    if (renamed.label !== "Native acceptance verified") {
      throw new Error("The native management write was not durable.");
    }
    checks.push("renamed");
    const restored = await client.vault.restoreIdentity({
      mnemonic: ACCEPTANCE_MNEMONIC,
      password: RESTORED_PASSWORD
    });
    if (
      restored.id !== identity.id ||
      restored.createdAt !== identity.createdAt ||
      restored.label !== "Native acceptance verified" ||
      restored.publicProfile?.addresses[0]?.address !== EXPECTED_ADDRESS
    ) {
      throw new Error("Same-seed restore did not preserve public identity state.");
    }
    await client.vault.lock(restored.id, "manual");
    await client.vault.unlock(restored.id, RESTORED_PASSWORD);
    checks.push("restored");
    await verifyLoopbackDataChannel();
    checks.push("webrtc");
    if (typeof navigator.mediaDevices?.getUserMedia !== "function") {
      throw new Error("The camera permission API is unavailable.");
    }
    checks.push("camera-api");
    await verifyCameraDenialMapping();
    checks.push("camera-denial");
    await verifyWorkbenchRemountAndPasteFallback();
    checks.push("config-remount", "paste-fallback");
  } finally {
    await client.dispose();
  }
  checks.push("disposed");
  await deleteDatabase(ACCEPTANCE_DATABASE);
}

async function verifyCameraDenialMapping(): Promise<void> {
  const scanner = createCameraScanner({
    getUserMedia: async (constraints) => {
      if (constraints.audio !== false) throw new Error("The scanner requested microphone access.");
      throw new DOMException("Denied for acceptance", "NotAllowedError");
    },
    createBarcodeDetector: () => ({ detect: async () => [] })
  });
  try {
    await scanner.scan(new AbortController().signal);
    throw new Error("The denied camera unexpectedly opened.");
  } catch (error) {
    if (!(error instanceof CameraScannerError) || error.code !== "CAMERA_DENIED") throw error;
  }
}

async function verifyWorkbenchRemountAndPasteFallback(): Promise<void> {
  const galleryMode = await waitForElement<HTMLInputElement>(
    'input[name="experience"][value="gallery"], input[value="gallery"]'
  );
  galleryMode.click();
  const open = await waitForElement<HTMLButtonElement>(
    '[data-workbench-part="apply-configuration"]'
  );
  open.click();
  await waitForCondition(
    () => document.querySelector(".workbench-shell")?.getAttribute("data-route") === "experience",
    "The workbench did not leave its configuration root."
  );
  await waitForElement<HTMLElement>('[data-ghostid-part="provider"]');

  window.dispatchEvent(new KeyboardEvent("keydown", { key: ",", metaKey: true }));
  await waitForCondition(
    () => document.querySelector(".workbench-shell")?.getAttribute("data-route") === "root",
    "The workbench preferences shortcut did not return to configuration."
  );
  const providerAtRoot = await waitForElement<HTMLElement>('[data-ghostid-part="provider"]');
  const remount = await waitForElement<HTMLButtonElement>(
    '[data-workbench-part="apply-configuration"]'
  );
  remount.click();
  await waitForCondition(
    () =>
      document.querySelector(".workbench-shell")?.getAttribute("data-route") === "experience" &&
      document.querySelector('[data-ghostid-part="provider"]') !== providerAtRoot,
    "The scoped provider did not remount."
  );

  const screen = await waitForElement<HTMLSelectElement>('[data-workbench-part="gallery-screen"]');
  screen.value = "JoinEnterKey";
  screen.dispatchEvent(new Event("change", { bubbles: true }));
  const paste = await waitForElement<HTMLTextAreaElement>('[data-ghostid-part="join-value-input"]');
  const deviceLink = "ghostid://link/v1/native-acceptance-public-value";
  paste.value = deviceLink;
  paste.dispatchEvent(new Event("input", { bubbles: true }));
  const continueButton = await waitForElement<HTMLButtonElement>(
    '[data-ghostid-part="continue-button"]'
  );
  await waitForCondition(
    () => !continueButton.disabled,
    "The pasted device-link action did not become available."
  );
  continueButton.click();
  await waitForCondition(() => {
    const log = document.querySelector(".event-log")?.textContent ?? "";
    return log.includes("[payload omitted]") && !log.includes(deviceLink);
  }, "The permanent paste path did not produce a sanitized event.");
}

async function waitForElement<T extends Element>(selector: string): Promise<T> {
  let element: T | null = null;
  await waitForCondition(() => {
    element = document.querySelector<T>(selector);
    return element !== null;
  }, `The native workbench did not render ${selector}.`);
  return element!;
}

async function waitForCondition(
  condition: () => boolean,
  message: string,
  timeoutMs = 10_000
): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!condition()) {
    if (performance.now() >= deadline) throw new Error(message);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

function createAcceptanceClient() {
  const adapter = new KaspaAdapter(KASPA_TESTNET_10);
  return createGhostId({
    appId: ACCEPTANCE_APP_ID,
    adapters: [adapter],
    defaultChainId: KASPA_TESTNET_10,
    profilePaths: [{ chainId: KASPA_TESTNET_10, account: 0, index: 0 }],
    defaultAutoLock: { mode: "duration", durationMs: 15 * 60_000, resetOnActivity: true },
    keystore: { argon2: { memKiB: 19_456, iterations: 2, parallelism: 1 } }
  });
}

async function verifyLoopbackDataChannel(): Promise<void> {
  const left = new RTCPeerConnection({ iceServers: [] });
  const right = new RTCPeerConnection({ iceServers: [] });
  const channel = left.createDataChannel("ghostid-native-acceptance", { ordered: true });
  let peerChannel: RTCDataChannel | undefined;
  const received = new Promise<string>((resolve) => {
    right.addEventListener(
      "datachannel",
      (event) => {
        peerChannel = event.channel;
        event.channel.addEventListener("message", (message) => resolve(String(message.data)), {
          once: true
        });
      },
      { once: true }
    );
  });
  try {
    await left.setLocalDescription(await left.createOffer());
    await waitForIceGathering(left);
    await right.setRemoteDescription(left.localDescription!);
    await right.setLocalDescription(await right.createAnswer());
    await waitForIceGathering(right);
    await left.setRemoteDescription(right.localDescription!);
    await withTimeout(
      new Promise<void>((resolve) => {
        if (channel.readyState === "open") resolve();
        else channel.addEventListener("open", () => resolve(), { once: true });
      }),
      10_000
    );
    channel.send("ghostid-loopback");
    if ((await withTimeout(received, 10_000)) !== "ghostid-loopback") {
      throw new Error("The loopback DataChannel altered its message.");
    }
  } finally {
    channel.close();
    peerChannel?.close();
    left.close();
    right.close();
  }
}

function waitForIceGathering(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return withTimeout(
    new Promise<void>((resolve) => {
      const changed = (): void => {
        if (peer.iceGatheringState !== "complete") return;
        peer.removeEventListener("icegatheringstatechange", changed);
        resolve();
      };
      peer.addEventListener("icegatheringstatechange", changed);
    }),
    10_000
  );
}

function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Native acceptance timed out.")), timeoutMs);
    operation.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timeout);
        reject(error);
      }
    );
  });
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("IndexedDB deletion failed."));
    request.onblocked = () => reject(new Error("IndexedDB deletion was blocked."));
  });
}

async function report(stage: AcceptanceStage, ok: boolean, checks: readonly string[]) {
  await invoke("native_acceptance_report", { stage, ok, checks: [...checks] });
}
