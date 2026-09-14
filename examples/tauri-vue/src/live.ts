import { createGhostId, IndexedDbIdentityStore, type GhostIdClient } from "@ghostid/core";
import { initializeKaspa, KaspaAdapter } from "@ghostid/kaspa";
import {
  IceConfigurationResponseSchema,
  type IceConfigurationResponse
} from "@ghostid/signaling-protocol";
import type { GhostIdClientLike, GhostIdFlowFactories } from "@ghostid/vue";
import { withPairingPresentation } from "./pairing-presentation.js";

export interface LiveSettings {
  readonly network: "kaspa:mainnet" | "kaspa:testnet-10";
  readonly wordCount: 12 | 24;
  readonly autoLockMs: number | null;
  readonly relayBaseUrl: string;
  readonly account: number;
  readonly index: number;
  /**
   * Optional device partition used by the in-app pairing lab. The protocol appId
   * deliberately stays constant while each simulated device gets independent,
   * durable browser storage.
   */
  readonly storageScope?: string;
  readonly deviceName?: string;
}

export interface LiveClient {
  readonly client: GhostIdClientLike;
  readonly flowFactories: GhostIdFlowFactories;
}

export type EndpointPresetId = "local-direct" | "local-forced-turn" | "custom";

export interface EndpointPreset {
  readonly label: string;
  readonly relayBaseUrl?: string;
  readonly expectedIceTransportPolicy?: "all" | "relay";
  readonly detail: string;
}

export const ENDPOINT_PRESETS: Readonly<Record<EndpointPresetId, EndpointPreset>> = Object.freeze({
  "local-direct": Object.freeze({
    label: "Local direct",
    relayBaseUrl: "http://127.0.0.1:8787",
    expectedIceTransportPolicy: "all",
    detail: "The local relay may select host, server-reflexive, or TURN candidates."
  }),
  "local-forced-turn": Object.freeze({
    label: "Local forced TURN",
    relayBaseUrl: "http://127.0.0.1:8787",
    expectedIceTransportPolicy: "relay",
    detail: "Run the local forced-relay Compose overlay; the relay must return relay-only ICE."
  }),
  custom: Object.freeze({
    label: "Custom",
    detail: "The authenticated relay ICE response declares the transport policy."
  })
});

/** Owns live-client replacement, stale initialization rejection, and teardown ordering. */
export class LiveRuntimeCoordinator {
  #revision = 0;
  #current: GhostIdClientLike | undefined;
  #teardown: Promise<void> = Promise.resolve();

  get current(): GhostIdClientLike | undefined {
    return this.#current;
  }

  async replace(initialize?: () => Promise<LiveClient>): Promise<LiveClient | undefined> {
    const revision = ++this.#revision;
    const previous = this.#current;
    this.#current = undefined;
    await this.#queueDisposal(previous);
    if (revision !== this.#revision || !initialize) return undefined;

    let runtime: LiveClient;
    try {
      runtime = await initialize();
    } catch (reason) {
      if (revision !== this.#revision) return undefined;
      throw reason;
    }
    if (revision !== this.#revision) {
      await this.#queueDisposal(runtime.client);
      return undefined;
    }
    this.#current = runtime.client;
    return runtime;
  }

  async clear(): Promise<undefined> {
    await this.replace();
    return undefined;
  }

  async dispose(): Promise<void> {
    await this.replace();
  }

  #queueDisposal(client: GhostIdClientLike | undefined): Promise<void> {
    if (!client) return this.#teardown;
    const disposal = this.#teardown
      .catch(() => undefined)
      .then(async () => {
        await client.dispose();
      });
    this.#teardown = disposal.catch(() => undefined);
    return disposal;
  }
}

export interface IceSessionCredentials {
  readonly sessionId: string;
  readonly role: "admin" | "joiner";
  readonly capability: string;
}

/** Fetch short-lived TURN credentials only after the relay authorizes a session role. */
export async function fetchSessionIce(
  relayBaseUrl: string,
  credentials: IceSessionCredentials,
  signal?: AbortSignal
): Promise<IceConfigurationResponse> {
  const response = await fetch(
    `${relayBaseUrl.replace(/\/$/u, "")}/v1/sessions/${encodeURIComponent(credentials.sessionId)}/ice`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        v: 1,
        type: "session.ice.request",
        role: credentials.role,
        capability: credentials.capability
      }),
      ...(signal ? { signal } : {})
    }
  );
  if (!response.ok) throw new Error(`ICE configuration request failed (${response.status}).`);
  return IceConfigurationResponseSchema.parse(await response.json());
}

export async function createLiveClient(settings: LiveSettings): Promise<LiveClient> {
  await initializeKaspa();
  const adapter = new KaspaAdapter(settings.network);
  const relayBase = new URL(settings.relayBaseUrl);
  const signalingUrl = new URL("/v1/ws", relayBase);
  signalingUrl.protocol = relayBase.protocol === "https:" ? "wss:" : "ws:";

  const storageScope = settings.storageScope?.trim();
  const isolatedStorage = storageScope
    ? {
        store: new IndexedDbIdentityStore({
          databaseName: `GhostIDDB:dev.ghostid.workbench:${storageScope}`
        }),
        // Two simulated devices must not invalidate one another merely because
        // they share this browser origin. Real devices never share a channel.
        broadcastChannelFactory: (name: string) =>
          typeof BroadcastChannel === "function"
            ? new BroadcastChannel(`${name}:${storageScope}`)
            : undefined
      }
    : {};

  const client: GhostIdClient = createGhostId({
    appId: "dev.ghostid.workbench",
    adapters: [adapter],
    defaultChainId: settings.network,
    wordCount: settings.wordCount,
    defaultAutoLock:
      settings.autoLockMs === null
        ? { mode: "never" }
        : { mode: "duration", durationMs: settings.autoLockMs, resetOnActivity: true },
    profilePaths: [{ chainId: settings.network, account: settings.account, index: settings.index }],
    ...isolatedStorage,
    linking: {
      relayUrls: [signalingUrl.href],
      // Local coturn provides STUN without credentials. The transport appends
      // session-scoped TURN entries returned by fetchSessionIce().
      iceServers: [{ urls: "stun:127.0.0.1:3478" }],
      ...(settings.deviceName ? { deviceName: settings.deviceName } : {}),
      appName: "Ledger Desk",
      // Storage scope simulates a separate physical device. Pairing context must
      // remain application-scoped or the protocol will (correctly) reject the
      // two workbench panes as different apps.
      appContext: "dev.ghostid.workbench"
    },
    lifecycle: { lockOnHidden: true, lockOnNavigateAway: true }
  });
  try {
    await client.ready();
  } catch (error) {
    await client.dispose();
    throw error;
  }

  const flowFactories: GhostIdFlowFactories = {
    create: () => client.createIdentityFlow({ wordCount: settings.wordCount }),
    restore: () => client.createRestoreFlow(),
    unlock: () => client.createUnlockFlow(),
    identity: () => client.createManagementFlow(),
    share: () => withPairingPresentation(client.createShareFlow()),
    join: () => withPairingPresentation(client.createJoinFlow())
  };
  return { client, flowFactories };
}
