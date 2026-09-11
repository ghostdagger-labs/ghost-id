import { describe, expect, test } from "bun:test";

import * as core from "../src/index.js";

describe("public API safety", () => {
  test("does not export raw entropy or raw keystore decryption helpers", () => {
    const names = Object.keys(core);
    expect(names).not.toContain("decryptKeystoreV1");
    expect(names).not.toContain("encryptKeystoreV1");
    expect(names).not.toContain("entropyFromMnemonic");
    expect(names).not.toContain("mnemonicFromEntropy");
    expect(names).not.toContain("toTransferDto");
    expect(names).not.toContain("_keystoreInternals");
  });
});
