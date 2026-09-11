import { describe, expect, test } from "bun:test";

import {
  DataChannelControlMessageSchema,
  EncryptedIdentityEnvelopeSchema,
  IdentityTransferDtoSchema,
  MAX_PAIRING_LINK_PAYLOAD_ENCODED_CHARACTERS,
  PAIRING_LINK_PREFIX,
  PairingLinkPayloadSchema,
  PublicMetadataSchema,
  RelayClientMessageSchema,
  RelayServerMessageSchema,
  decodePairingLink
} from "../src/index.js";

const SCHEMAS = Object.freeze({
  pairingLink: PairingLinkPayloadSchema,
  relayClient: RelayClientMessageSchema,
  relayServer: RelayServerMessageSchema,
  transferDto: IdentityTransferDtoSchema,
  envelope: EncryptedIdentityEnvelopeSchema,
  dataChannel: DataChannelControlMessageSchema,
  metadata: PublicMetadataSchema
});

function deterministicValues(count: number): unknown[] {
  let state = 0x6d2b79f5;
  const random = (): number => {
    state = Math.imul(state ^ (state >>> 15), state | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) / 4_294_967_296;
  };
  const scalar = (): unknown => {
    switch (Math.floor(random() * 9)) {
      case 0:
        return null;
      case 1:
        return random() > 0.5;
      case 2:
        return Math.floor(random() * Number.MAX_SAFE_INTEGER);
      case 3:
        return random() * 2 - 1;
      case 4:
        return "x".repeat(Math.floor(random() * 70_000));
      case 5:
        return `identity_${Math.floor(random() * 1e9).toString(16)}`;
      case 6:
        return undefined;
      case 7:
        return Number.NaN;
      default:
        return "\ud800";
    }
  };
  const value = (depth: number): unknown => {
    if (depth <= 0 || random() < 0.55) return scalar();
    if (random() < 0.45) {
      return Array.from({ length: Math.floor(random() * 8) }, () => value(depth - 1));
    }
    const output: Record<string, unknown> = {};
    for (let index = 0; index < Math.floor(random() * 8); index += 1) {
      output[`field_${Math.floor(random() * 20)}`] = value(depth - 1);
    }
    return output;
  };
  return Array.from({ length: count }, () => value(4));
}

describe("malformed wire-input properties", () => {
  test("all public boundary schemas reject or parse deterministic hostile values without throwing", () => {
    const corpus = deterministicValues(512);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    corpus.push(cyclic, 1n, Symbol("unsupported"), () => "unsupported");

    for (const [name, schema] of Object.entries(SCHEMAS)) {
      for (const [index, input] of corpus.entries()) {
        try {
          const result = schema.safeParse(input);
          if (
            result.success &&
            name !== "metadata" &&
            result.data !== null &&
            typeof result.data === "object" &&
            !Array.isArray(result.data)
          ) {
            expect(
              schema.safeParse({ ...result.data, __ghostidUnexpectedField: true }).success,
              `${name} accepted an unknown field for corpus item ${index}`
            ).toBe(false);
          }
        } catch (error) {
          throw new Error(`${name} threw for malformed corpus item ${index}`, { cause: error });
        }
      }
    }
  });

  test("oversized strings never pass a transfer, relay, or data-channel boundary", () => {
    const oversized = "x".repeat(300 * 1024);
    for (const schema of [
      RelayClientMessageSchema,
      RelayServerMessageSchema,
      IdentityTransferDtoSchema,
      EncryptedIdentityEnvelopeSchema,
      DataChannelControlMessageSchema
    ]) {
      expect(schema.safeParse({ v: 1, type: oversized, payload: oversized }).success).toBe(false);
    }
  });

  test("every sampled encoded pairing-link length above the byte-derived cap is rejected", () => {
    const overages = [1, 2, 3, 17, 257, 4096, 65_536] as const;
    for (const overage of overages) {
      const encoded = "A".repeat(MAX_PAIRING_LINK_PAYLOAD_ENCODED_CHARACTERS + overage);
      expect(() => decodePairingLink(`${PAIRING_LINK_PREFIX}${encoded}`)).toThrow(
        expect.objectContaining({ code: "PAIRING_LINK_MALFORMED" })
      );
    }
  });
});
