import { describe, expect, it } from "bun:test";
import {
  DEFAULT_GHOSTID_COPY,
  defineGhostIdContent,
  defineGhostIdTheme,
  formatGhostIdCopy,
  mergeGhostIdContent
} from "../src/index.js";

describe("GhostID content contract", () => {
  it("merges copy groups independently without replacing untouched defaults", () => {
    const result = mergeGhostIdContent([
      { copy: { strings: { welcomeTitle: "First" } } },
      { copy: { actions: { continue: "Advance" } } }
    ]);

    expect(result.copy.strings.welcomeTitle).toBe("First");
    expect(result.copy.strings.passwordLabel).toBe(DEFAULT_GHOSTID_COPY.strings.passwordLabel);
    expect(result.copy.actions.continue).toBe("Advance");
    expect(result.copy.strings.welcomeContinue).toBe("Advance");
    expect(result.copy.strings.createPasswordContinue).toBe("Advance");
    expect(result.copy.strings.createPasswordStrengthRequired).toBe("Advance");
  });

  it("preserves screen-specific password actions over a generic action in the same layer", () => {
    const result = mergeGhostIdContent([
      { copy: { actions: { continue: "Next" } } },
      {
        copy: {
          actions: { continue: "Advance" },
          strings: {
            createPasswordContinue: "Save {identity}",
            createPasswordStrengthRequired: "Improve password"
          }
        }
      }
    ]);
    expect(result.copy.strings.createPasswordContinue).toBe("Save identity");
    expect(result.copy.strings.createPasswordStrengthRequired).toBe("Improve password");
    expect(result.copy.strings.welcomeContinue).toBe("Advance");
  });

  it("merges terminology and global template values before formatting", () => {
    const result = mergeGhostIdContent([
      {
        terminology: { identity: "persona", identities: "personas" },
        values: { chainName: "Examplechain", addressLabel: "Example address" },
        copy: {
          strings: {
            welcomeTitle: "Create {anIdentity} on {chainName}",
            setupAddressLabel: "{addressLabel}"
          }
        }
      }
    ]);

    expect(result.copy.strings.welcomeTitle).toBe("Create a persona on Examplechain");
    expect(result.copy.strings.setupAddressLabel).toBe("Example address");
  });

  it("preserves placeholders a later component will supply", () => {
    expect(
      formatGhostIdCopy(
        "Hello {label} on {chainName}",
        { identity: "id", identities: "ids" },
        {
          chainName: "Chain"
        }
      )
    ).toBe("Hello {label} on Chain");
  });

  it("applies multiple layers in order with final application precedence", () => {
    const theme = defineGhostIdTheme({
      id: "ghost",
      content: { copy: { strings: { welcomeTitle: "Theme" } } }
    });
    const chain = defineGhostIdContent({
      id: "chain",
      content: {
        values: { chainName: "Chain" },
        copy: { strings: { welcomeTitle: "Chain preset", welcomeDescription: "On {chainName}" } }
      }
    });
    const brand = defineGhostIdContent({
      id: "brand",
      content: { copy: { strings: { welcomeTitle: "Brand" } } }
    });

    const result = mergeGhostIdContent([
      theme.content,
      chain.content,
      brand.content,
      { copy: { strings: { welcomeTitle: "Application" } } }
    ]);

    expect(result.copy.strings.welcomeTitle).toBe("Application");
    expect(result.copy.strings.welcomeDescription).toBe("On Chain");
  });
});
