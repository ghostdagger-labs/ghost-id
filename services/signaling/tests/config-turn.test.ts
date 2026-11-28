import { createHmac } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { encodeBase64Url } from "@ghostdagger/ghostid-signaling-protocol";

import { loadSignalingConfig, type SignalingConfig } from "../src/config.js";
import { FixedWindowRateLimiter } from "../src/rate-limit.js";
import { createIceConfiguration } from "../src/turn.js";

describe("signaling configuration", () => {
  test("defaults to an origin allowlist and missing-Origin denial", () => {
    const config = loadSignalingConfig({});
    expect(config.allowedOrigins).not.toBe("*");
    expect(config.allowMissingOrigin).toBe(false);
    expect(config.trustProxyHeaders).toBe(false);
    expect(config.trustedProxyAddresses.size).toBe(0);
    expect(config.defaultSessionTtlMs).toBe(300_000);
  });

  test("requires an explicit boolean and exact proxy addresses before trusting headers", () => {
    const config = loadSignalingConfig({
      GHOSTID_TRUST_PROXY_HEADERS: "true",
      GHOSTID_TRUSTED_PROXY_ADDRESSES: "127.0.0.1,2001:db8::1"
    });
    expect(config.trustProxyHeaders).toBe(true);
    expect(config.trustedProxyAddresses).toEqual(new Set(["127.0.0.1", "2001:db8::1"]));
    expect(() => loadSignalingConfig({ GHOSTID_TRUST_PROXY_HEADERS: "true" })).toThrow();
    expect(() => loadSignalingConfig({ GHOSTID_TRUSTED_PROXY_ADDRESSES: "127.0.0.1" })).toThrow();
    expect(() =>
      loadSignalingConfig({
        GHOSTID_TRUST_PROXY_HEADERS: "true",
        GHOSTID_TRUSTED_PROXY_ADDRESSES: "not-an-address"
      })
    ).toThrow();
    expect(() => loadSignalingConfig({ GHOSTID_TRUST_PROXY_HEADERS: "yes" })).toThrow();
  });

  test("rejects incomplete or short TURN REST secret configuration", () => {
    expect(() => loadSignalingConfig({ GHOSTID_TURN_URLS: "turn:localhost:3478" })).toThrow();
    expect(() =>
      loadSignalingConfig({
        GHOSTID_TURN_URLS: "turn:localhost:3478",
        GHOSTID_TURN_SECRET: "short"
      })
    ).toThrow();
  });
});

describe("rate limiting", () => {
  test("bounds requests per key and reopens after the window", () => {
    const limiter = new FixedWindowRateLimiter(2, 1000);
    expect(limiter.consume("client", 100).allowed).toBe(true);
    expect(limiter.consume("client", 200).allowed).toBe(true);
    expect(limiter.consume("client", 300)).toMatchObject({ allowed: false, retryAfterMs: 800 });
    expect(limiter.consume("client", 1100).allowed).toBe(true);
  });
});

describe("coturn REST credentials", () => {
  test("returns session-bounded ephemeral HMAC-SHA1 credentials without the static secret", async () => {
    const secret = "local-test-turn-secret-that-is-at-least-32-bytes";
    const config: SignalingConfig = {
      hostname: "127.0.0.1",
      port: 0,
      allowedOrigins: "*",
      allowMissingOrigin: true,
      trustProxyHeaders: false,
      trustedProxyAddresses: new Set(),
      defaultSessionTtlMs: 300_000,
      maximumSessionTtlMs: 300_000,
      maximumSessions: 10,
      maximumMessageBytes: 65_536,
      bindTimeoutMs: 10_000,
      disconnectTimeoutMs: 15_000,
      sessionCreateLimitPerMinute: 20,
      iceRequestLimitPerMinute: 60,
      messagesPerMinute: 240,
      stunUrls: ["stun:localhost:3478"],
      iceTransportPolicy: "relay",
      turn: {
        secret,
        urls: ["turn:localhost:3478?transport=udp"],
        credentialTtlSeconds: 300
      }
    };
    const now = 1_750_000_000_000;
    const response = await createIceConfiguration(
      config,
      encodeBase64Url(new Uint8Array(32).fill(1)),
      now + 120_000,
      now
    );
    expect(response.expiresAt).toBe(now + 120_000);
    expect(response.iceTransportPolicy).toBe("relay");

    const turn = response.iceServers[1];
    expect(turn?.username).toBe("1750000120:ghostid-AQEBAQEBAQEB");
    expect(turn?.credential).toBe(
      createHmac("sha1", secret)
        .update(turn?.username ?? "")
        .digest("base64")
    );
    expect(JSON.stringify(response)).not.toContain(secret);
  });
});
