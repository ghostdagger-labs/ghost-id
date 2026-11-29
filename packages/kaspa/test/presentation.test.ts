import { describe, expect, it } from "bun:test";
import { mergeGhostIdContent } from "@ghostdagger/ghostid-ui-contract";
import { kaspaContent } from "../src/presentation.js";

describe("Kaspa presentation preset", () => {
  it("specializes chain-neutral defaults without a framework dependency", () => {
    const neutral = mergeGhostIdContent();
    const kaspa = mergeGhostIdContent([kaspaContent.content]);

    expect(neutral.values.chainName).toBe("the configured network");
    expect(neutral.copy.strings.setupAddressLabel).toBe("Address");
    expect(kaspa.values.chainName).toBe("Kaspa");
    expect(kaspa.copy.strings.setupAddressLabel).toBe("Kaspa address");
  });
});
