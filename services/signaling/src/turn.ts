import type { IceConfigurationResponse, IceServer } from "@ghostdagger/ghostid-signaling-protocol";

import { publicStunServers, type SignalingConfig } from "./config.js";

function standardBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function hmacSha1(secret: string, value: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return standardBase64(new Uint8Array(signature));
}

/** Produces coturn REST credentials bounded by both session and credential expiry. */
export async function createIceConfiguration(
  config: SignalingConfig,
  sessionId: string,
  sessionExpiresAt: number,
  now = Date.now()
): Promise<IceConfigurationResponse> {
  const iceServers: IceServer[] = publicStunServers(config);
  let expiresAt = sessionExpiresAt;

  if (config.turn !== undefined) {
    expiresAt = Math.min(sessionExpiresAt, now + config.turn.credentialTtlSeconds * 1000);
    const expirySeconds = Math.floor(expiresAt / 1000);
    const username = `${expirySeconds}:ghostid-${sessionId.slice(0, 12)}`;
    const credential = await hmacSha1(config.turn.secret, username);
    iceServers.push({
      urls: [...config.turn.urls],
      username,
      credential,
      credentialType: "password"
    });
  }

  return {
    v: 1,
    type: "session.ice",
    iceServers,
    iceTransportPolicy: config.iceTransportPolicy,
    expiresAt
  };
}
