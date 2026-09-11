import { describe, expect, test } from "bun:test";

import { BrowserPairingRelay } from "../src/pairing/ports.js";

const SIGNALING_URL = "wss://relay.example/v1/ws";

function relayWithResponse(response: Response): BrowserPairingRelay {
  return new BrowserPairingRelay({
    fetch: (async () => response) as unknown as typeof fetch
  });
}

describe("browser pairing relay response limits", () => {
  test("rejects an oversized Content-Length before accessing the body", async () => {
    let bodyAccessed = false;
    const response = {
      ok: true,
      status: 200,
      headers: new Headers({ "Content-Length": String(64 * 1024 + 1) }),
      get body(): ReadableStream<Uint8Array> {
        bodyAccessed = true;
        throw new Error("body must not be accessed");
      }
    } as unknown as Response;

    await expect(
      relayWithResponse(response).createSession(SIGNALING_URL, "com.example.app")
    ).rejects.toMatchObject({ code: "SIGNALING_FAILED", retryable: false });
    expect(bodyAccessed).toBe(false);
  });

  test("cancels a chunked response as soon as its streamed bytes exceed 64 KiB", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(40 * 1024));
      },
      cancel() {
        cancelled = true;
      }
    });
    const response = new Response(body, { status: 200 });

    await expect(
      relayWithResponse(response).createSession(SIGNALING_URL, "com.example.app")
    ).rejects.toMatchObject({ code: "SIGNALING_FAILED", retryable: false });
    expect(cancelled).toBe(true);
  });
});
