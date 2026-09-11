import { afterEach, describe, expect, test, vi } from "vitest";

import { installNativeAcceptanceLogGuard } from "../src/native-acceptance.js";

const PASSWORD_CANARY = "Native acceptance: cobalt galaxies orbit safely 4829!";

afterEach(() => vi.restoreAllMocks());

describe("native acceptance logging", () => {
  test("detects and redacts a nested secret-bearing renderer console argument", () => {
    const output = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const guard = installNativeAcceptanceLogGuard();
    const cyclic: { password: string; self?: unknown } = { password: PASSWORD_CANARY };
    cyclic.self = cyclic;

    console.log({ nested: cyclic });

    expect(() => guard.assertSecretFree()).toThrow(/secret-bearing renderer output/u);
    expect(output).toHaveBeenCalledWith(
      "[GhostID native acceptance redacted a secret-bearing log]"
    );
    expect(JSON.stringify(output.mock.calls)).not.toContain(PASSWORD_CANARY);
    guard.dispose();
  });

  test("accepts ordinary output and restores the original console methods", () => {
    const output = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const original = console.info;
    const guard = installNativeAcceptanceLogGuard();

    console.info("public diagnostic", { ready: true });

    expect(() => guard.assertSecretFree()).not.toThrow();
    guard.dispose();
    expect(console.info).toBe(original);
    expect(output).toHaveBeenCalledWith("public diagnostic", { ready: true });
  });
});
