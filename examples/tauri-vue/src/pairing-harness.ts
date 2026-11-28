import {
  AdminPairingCoordinator,
  BrowserPairingRelay,
  BrowserPairingRtc,
  JoinerPairingCoordinator,
  MemoryIdentityStore,
  createGhostId,
  type Argon2idDeriver,
  type Argon2idParams,
  type AdminPairingSnapshot,
  type BlockchainAdapter,
  type DerivedPublicData,
  type GhostIdClient,
  type IdentityTransferDto,
  type JoinerPairingSnapshot,
  type PairingRtcPeerPort,
  type PairingRtcPort,
  type RandomSource,
  type SecretInput,
  type SelectedCandidatePairDiagnostic
} from "@ghostdagger/ghostid-core";
import type { IceConfigurationResponse, RelayRole } from "@ghostdagger/ghostid-signaling-protocol";

const APP_ID = "dev.ghostid.pairing-harness";
const APP_CONTEXT = "browser-forced-turn-v1";
const DEFAULT_SIGNALING_URL = "ws://127.0.0.1:8787/v1/ws";
const DATABASE_NAME = `GhostIDDB:${APP_ID}`;
const IDENTITY_STORE = "identities";
const PUBLIC_VECTOR_MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const HARNESS_CHAIN_ID = "test:pairing-harness";

type HarnessRole = "admin" | "joiner";

interface HarnessSnapshot {
  readonly role?: HarnessRole;
  readonly state: string;
  readonly sasWords: readonly string[];
  readonly localSasConfirmed: boolean;
  readonly remoteSasConfirmed: boolean;
  readonly importStarted: boolean;
  readonly importCommitted: boolean;
  readonly errorCode?: string;
}

interface PairingHarnessApi {
  startAdmin(signalingUrl?: string): Promise<string>;
  startJoiner(pairingLink: string, signalingUrl?: string): Promise<void>;
  confirmSas(matches?: boolean): void;
  transfer(): Promise<void>;
  allowImport(): void;
  snapshot(): HarnessSnapshot;
  selectedCandidatePair(): Promise<SelectedCandidatePairDiagnostic | undefined>;
  hasDurableIdentity(): Promise<boolean>;
  dispose(): void;
}

declare global {
  interface Window {
    ghostIdPairingHarness: PairingHarnessApi;
  }
}

class DiagnosticRtc implements PairingRtcPort {
  readonly #inner = new BrowserPairingRtc();
  #peer?: PairingRtcPeerPort;

  createPeer(role: RelayRole, configuration: IceConfigurationResponse): PairingRtcPeerPort {
    const peer = this.#inner.createPeer(role, configuration);
    this.#peer = peer;
    return peer;
  }

  selectedCandidatePair(): Promise<SelectedCandidatePairDiagnostic | undefined> {
    return this.#peer?.getSelectedCandidatePair() ?? Promise.resolve(undefined);
  }
}

function ownedBytes(value: Uint8Array): Uint8Array<ArrayBuffer> {
  const output = new Uint8Array(value.byteLength);
  output.set(value);
  return output;
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

/** Fast test-only KDF; it still produces a structurally valid, AES-GCM encrypted keystore. */
class HarnessKeyDeriver implements Argon2idDeriver {
  async deriveKey(
    password: Uint8Array,
    salt: Uint8Array,
    params: Argon2idParams
  ): Promise<Uint8Array> {
    const encodedParams = new TextEncoder().encode(
      `${params.memKiB}:${params.iterations}:${params.parallelism}`
    );
    return new Uint8Array(
      await crypto.subtle.digest("SHA-256", concatenate([password, salt, encodedParams]))
    );
  }
}

class BrowserRandomSource implements RandomSource {
  bytes(length: number): Uint8Array {
    return crypto.getRandomValues(new Uint8Array(length));
  }
}

class HarnessAdapter implements BlockchainAdapter {
  readonly chainId = HARNESS_CHAIN_ID;

  async derivePublic(
    secret: SecretInput,
    options: { readonly account?: number; readonly index?: number } = {}
  ): Promise<DerivedPublicData> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", ownedBytes(secret.bytes)));
    const publicKey = new Uint8Array(33);
    publicKey[0] = 2;
    publicKey.set(digest, 1);
    const account = options.account ?? 0;
    const index = options.index ?? 0;
    const suffix = [...digest]
      .slice(0, 8)
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return {
      publicKey,
      address: `test:${suffix}:${account}:${index}`,
      path: `m/44'/1'/${account}'/0/${index}`
    };
  }

  signMessage(): Promise<string> {
    return Promise.reject(new Error("Signing is outside the pairing harness."));
  }

  verifyMessage(): Promise<boolean> {
    return Promise.resolve(false);
  }
}

function clientConfig(store?: MemoryIdentityStore) {
  const adapter = new HarnessAdapter();
  return {
    appId: APP_ID,
    adapters: [adapter],
    defaultChainId: adapter.chainId,
    ...(store ? { store } : {}),
    keystore: {
      deriver: new HarnessKeyDeriver(),
      random: new BrowserRandomSource()
    }
  };
}

async function createValidTransferFixture(): Promise<IdentityTransferDto> {
  const client = createGhostId(clientConfig(new MemoryIdentityStore()));
  try {
    await client.ready();
    const password = `Gh-${crypto.randomUUID()}-${crypto.randomUUID()}`;
    const identity = await client.vault.createIdentity({
      mnemonic: PUBLIC_VECTOR_MNEMONIC,
      password,
      label: "Browser pairing fixture",
      metadata: { fixture: "pairing-browser-public-v1" }
    });
    return await client.vault.exportIdentityTransfer(identity.id);
  } finally {
    client.dispose();
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(IDENTITY_STORE)) {
        database.createObjectStore(IDENTITY_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed."));
  });
}

async function durableIdentityExists(identityId: string): Promise<boolean> {
  const database = await openDatabase();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(IDENTITY_STORE, "readonly");
      const request = transaction.objectStore(IDENTITY_STORE).getKey(identityId);
      request.onsuccess = () => resolve(request.result !== undefined);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB lookup failed."));
    });
  } finally {
    database.close();
  }
}

let role: HarnessRole | undefined;
let admin: AdminPairingCoordinator | undefined;
let joiner: JoinerPairingCoordinator | undefined;
let diagnosticRtc: DiagnosticRtc | undefined;
let joiningClient: GhostIdClient | undefined;
let transferFixture: IdentityTransferDto | undefined;
let importStarted = false;
let importCommitted = false;
let resolveImport: (() => void) | undefined;
let rejectImport: ((reason?: unknown) => void) | undefined;
let importGate: Promise<void> | undefined;

const status = document.querySelector<HTMLOutputElement>("#pairing-harness-status");

function currentCoordinatorSnapshot(): AdminPairingSnapshot | JoinerPairingSnapshot | undefined {
  return admin?.snapshot() ?? joiner?.snapshot();
}

function renderStatus(): void {
  if (status) status.value = currentCoordinatorSnapshot()?.state ?? "ready";
}

function reset(): void {
  admin?.dispose();
  joiner?.dispose();
  joiningClient?.dispose();
  rejectImport?.(new Error("Pairing harness disposed."));
  role = undefined;
  admin = undefined;
  joiner = undefined;
  diagnosticRtc = undefined;
  joiningClient = undefined;
  transferFixture = undefined;
  importStarted = false;
  importCommitted = false;
  resolveImport = undefined;
  rejectImport = undefined;
  importGate = undefined;
  renderStatus();
}

const api: PairingHarnessApi = Object.freeze({
  async startAdmin(signalingUrl = DEFAULT_SIGNALING_URL): Promise<string> {
    reset();
    role = "admin";
    transferFixture = await createValidTransferFixture();
    diagnosticRtc = new DiagnosticRtc();
    admin = new AdminPairingCoordinator({
      appId: APP_ID,
      appContext: APP_CONTEXT,
      signalingUrl,
      relay: new BrowserPairingRelay(),
      rtc: diagnosticRtc
    });
    admin.subscribe(renderStatus);
    return admin.start();
  },

  async startJoiner(pairingLink: string, signalingUrl = DEFAULT_SIGNALING_URL): Promise<void> {
    reset();
    role = "joiner";
    diagnosticRtc = new DiagnosticRtc();
    joiningClient = createGhostId(clientConfig());
    await joiningClient.ready();
    importGate = new Promise<void>((resolve, reject) => {
      resolveImport = resolve;
      rejectImport = reject;
    });
    joiner = new JoinerPairingCoordinator({
      appId: APP_ID,
      appContext: APP_CONTEXT,
      pairingLink,
      allowedSignalingUrls: [signalingUrl],
      deviceName: "Playwright joiner",
      appName: "GhostID browser harness",
      relay: new BrowserPairingRelay(),
      rtc: diagnosticRtc,
      async importIdentity(dto): Promise<void> {
        importStarted = true;
        renderStatus();
        await importGate;
        await joiningClient!.vault.importLinkedIdentity(dto);
        importCommitted = true;
        renderStatus();
      }
    });
    joiner.subscribe(renderStatus);
    await joiner.start();
  },

  confirmSas(matches = true): void {
    const coordinator = admin ?? joiner;
    if (!coordinator) throw new Error("Pairing has not started.");
    coordinator.confirmSas(matches);
    renderStatus();
  },

  async transfer(): Promise<void> {
    if (!admin) throw new Error("The admin pairing harness has not started.");
    if (!transferFixture) throw new Error("The valid transfer fixture is unavailable.");
    await admin.transferIdentity(transferFixture);
    renderStatus();
  },

  allowImport(): void {
    if (!resolveImport) throw new Error("The joiner import gate is unavailable.");
    resolveImport();
    resolveImport = undefined;
    rejectImport = undefined;
  },

  snapshot(): HarnessSnapshot {
    const snapshot = currentCoordinatorSnapshot();
    return {
      ...(role ? { role } : {}),
      state: snapshot?.state ?? "ready",
      sasWords: Object.freeze([...(snapshot?.sasWords ?? [])]),
      localSasConfirmed: snapshot?.localSasConfirmed ?? false,
      remoteSasConfirmed: snapshot?.remoteSasConfirmed ?? false,
      importStarted,
      importCommitted,
      ...(snapshot?.error ? { errorCode: snapshot.error.code } : {})
    };
  },

  selectedCandidatePair(): Promise<SelectedCandidatePairDiagnostic | undefined> {
    return diagnosticRtc?.selectedCandidatePair() ?? Promise.resolve(undefined);
  },

  hasDurableIdentity(): Promise<boolean> {
    if (!transferFixture && role !== "joiner") return Promise.resolve(false);
    return durableIdentityExists(
      transferFixture?.id ??
        "identity_B690735F6FA658805D17567D9BF43F6F9EB73EFB52D4B3A87492AA05C08DB511"
    );
  },

  dispose(): void {
    reset();
  }
});

window.ghostIdPairingHarness = api;
renderStatus();
