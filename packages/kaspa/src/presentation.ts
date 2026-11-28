import { defineGhostIdContent } from "@ghostdagger/ghostid-ui-contract";

/** Chain presentation values for applications backed by the Kaspa adapter. */
export const kaspaContent = defineGhostIdContent({
  id: "kaspa",
  content: {
    values: {
      chainName: "Kaspa",
      addressLabel: "Kaspa address"
    }
  }
});
