import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runTauriNativeAcceptance } from "./tauri-acceptance-runner.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const projectRoot = join(root, "examples", "tauri-vue");
const executable = await runTauriNativeAcceptance(projectRoot);

if (executable === undefined) {
  console.log("Tauri host configuration passed; native launch acceptance is macOS-only for v0.1.");
}
