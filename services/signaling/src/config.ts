import {
  DEFAULT_SESSION_TTL_MS,
  MAX_RELAY_MESSAGE_BYTES,
  MAX_SESSION_TTL_MS,
  MIN_SESSION_TTL_MS,
  type IceServer
} from "@ghostdagger/ghostid-signaling-protocol";
import { isIP } from "node:net";

export interface TurnRestConfig {
  readonly secret: string;
  readonly urls: readonly string[];
  readonly credentialTtlSeconds: number;
}

export interface SignalingConfig {
  readonly hostname: string;
  readonly port: number;
  readonly allowedOrigins: ReadonlySet<string> | "*";
  readonly allowMissingOrigin: boolean;
  readonly trustProxyHeaders: boolean;
  readonly trustedProxyAddresses: ReadonlySet<string>;
  readonly defaultSessionTtlMs: number;
  readonly maximumSessionTtlMs: number;
  readonly maximumSessions: number;
  readonly maximumMessageBytes: number;
  readonly bindTimeoutMs: number;
  readonly disconnectTimeoutMs: number;
  readonly sessionCreateLimitPerMinute: number;
  readonly iceRequestLimitPerMinute: number;
  readonly messagesPerMinute: number;
  readonly stunUrls: readonly string[];
  readonly iceTransportPolicy: "all" | "relay";
  readonly turn?: TurnRestConfig;
}

type Environment = Record<string, string | undefined>;

const DEFAULT_ORIGINS = [
  "http://127.0.0.1:1420",
  "http://localhost:1420",
  "http://tauri.localhost",
  "https://tauri.localhost",
  "tauri://localhost"
];

function integerFromEnvironment(
  environment: Environment,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  const raw = environment[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} through ${maximum}.`);
  }
  return value;
}

function booleanFromEnvironment(
  environment: Environment,
  name: string,
  fallback: boolean
): boolean {
  const raw = environment[name];
  if (raw === undefined || raw === "") return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(`${name} must be either true or false.`);
}

function commaSeparated(environment: Environment, name: string): string[] {
  return (environment[name] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

function validateIceUrl(value: string, allowedSchemes: readonly string[], name: string): void {
  if (!allowedSchemes.some((scheme) => value.startsWith(`${scheme}:`)) || /\s/u.test(value)) {
    throw new Error(`${name} contains an invalid ICE URL.`);
  }
}

export function loadSignalingConfig(environment: Environment = process.env): SignalingConfig {
  const configuredOrigins = commaSeparated(environment, "GHOSTID_ALLOWED_ORIGINS");
  const allowedOrigins = configuredOrigins.includes("*")
    ? "*"
    : new Set(configuredOrigins.length > 0 ? configuredOrigins : DEFAULT_ORIGINS);

  const stunUrls = commaSeparated(environment, "GHOSTID_STUN_URLS");
  for (const url of stunUrls) validateIceUrl(url, ["stun", "stuns"], "GHOSTID_STUN_URLS");

  const turnUrls = commaSeparated(environment, "GHOSTID_TURN_URLS");
  for (const url of turnUrls) validateIceUrl(url, ["turn", "turns"], "GHOSTID_TURN_URLS");
  const turnSecret = environment.GHOSTID_TURN_SECRET;
  if ((turnSecret === undefined) !== (turnUrls.length === 0)) {
    throw new Error("GHOSTID_TURN_SECRET and GHOSTID_TURN_URLS must be configured together.");
  }
  if (turnSecret !== undefined && new TextEncoder().encode(turnSecret).byteLength < 32) {
    throw new Error("GHOSTID_TURN_SECRET must contain at least 32 UTF-8 bytes.");
  }

  const iceTransportPolicy = environment.GHOSTID_ICE_TRANSPORT_POLICY ?? "all";
  if (iceTransportPolicy !== "all" && iceTransportPolicy !== "relay") {
    throw new Error("GHOSTID_ICE_TRANSPORT_POLICY must be all or relay.");
  }

  const maximumSessionTtlMs = integerFromEnvironment(
    environment,
    "GHOSTID_MAX_SESSION_TTL_MS",
    MAX_SESSION_TTL_MS,
    MIN_SESSION_TTL_MS,
    MAX_SESSION_TTL_MS
  );
  const defaultSessionTtlMs = integerFromEnvironment(
    environment,
    "GHOSTID_SESSION_TTL_MS",
    DEFAULT_SESSION_TTL_MS,
    MIN_SESSION_TTL_MS,
    maximumSessionTtlMs
  );
  const trustProxyHeaders = booleanFromEnvironment(
    environment,
    "GHOSTID_TRUST_PROXY_HEADERS",
    false
  );
  const trustedProxyAddresses = new Set(
    commaSeparated(environment, "GHOSTID_TRUSTED_PROXY_ADDRESSES")
  );
  for (const address of trustedProxyAddresses) {
    if (isIP(address) === 0) {
      throw new Error("GHOSTID_TRUSTED_PROXY_ADDRESSES must contain only IP addresses.");
    }
  }
  if (trustProxyHeaders && trustedProxyAddresses.size === 0) {
    throw new Error("GHOSTID_TRUSTED_PROXY_ADDRESSES is required when proxy headers are trusted.");
  }
  if (!trustProxyHeaders && trustedProxyAddresses.size > 0) {
    throw new Error(
      "GHOSTID_TRUST_PROXY_HEADERS must be true when trusted proxy addresses are configured."
    );
  }

  return {
    hostname: environment.HOST ?? "0.0.0.0",
    port: integerFromEnvironment(environment, "PORT", 8787, 0, 65_535),
    allowedOrigins,
    allowMissingOrigin: booleanFromEnvironment(environment, "GHOSTID_ALLOW_MISSING_ORIGIN", false),
    trustProxyHeaders,
    trustedProxyAddresses,
    defaultSessionTtlMs,
    maximumSessionTtlMs,
    maximumSessions: integerFromEnvironment(
      environment,
      "GHOSTID_MAX_SESSIONS",
      10_000,
      1,
      1_000_000
    ),
    maximumMessageBytes: integerFromEnvironment(
      environment,
      "GHOSTID_MAX_MESSAGE_BYTES",
      MAX_RELAY_MESSAGE_BYTES,
      1024,
      MAX_RELAY_MESSAGE_BYTES
    ),
    bindTimeoutMs: integerFromEnvironment(
      environment,
      "GHOSTID_BIND_TIMEOUT_MS",
      10_000,
      1000,
      60_000
    ),
    disconnectTimeoutMs: integerFromEnvironment(
      environment,
      "GHOSTID_DISCONNECT_TIMEOUT_MS",
      15_000,
      1000,
      60_000
    ),
    sessionCreateLimitPerMinute: integerFromEnvironment(
      environment,
      "GHOSTID_CREATE_LIMIT_PER_MINUTE",
      20,
      1,
      10_000
    ),
    iceRequestLimitPerMinute: integerFromEnvironment(
      environment,
      "GHOSTID_ICE_LIMIT_PER_MINUTE",
      60,
      1,
      10_000
    ),
    messagesPerMinute: integerFromEnvironment(
      environment,
      "GHOSTID_MESSAGES_PER_MINUTE",
      240,
      1,
      100_000
    ),
    stunUrls,
    iceTransportPolicy,
    ...(turnSecret === undefined
      ? {}
      : {
          turn: {
            secret: turnSecret,
            urls: turnUrls,
            credentialTtlSeconds: integerFromEnvironment(
              environment,
              "GHOSTID_TURN_CREDENTIAL_TTL_SECONDS",
              300,
              30,
              3600
            )
          }
        })
  };
}

export function publicStunServers(config: SignalingConfig): IceServer[] {
  return config.stunUrls.length === 0 ? [] : [{ urls: [...config.stunUrls] }];
}
