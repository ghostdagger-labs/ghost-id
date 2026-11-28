import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { loadReleasePackages } from "./release-packages.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const packageRoot = join(root, "packages");
const outputDirectory = join(root, "artifacts", "packages");

await assertPinnedBun();
const releasePackages = await loadReleasePackages(root);
await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

for (const releasePackage of releasePackages) {
  const packageDirectory = join(packageRoot, releasePackage.directory);
  await run([process.execPath, "pm", "pack", "--destination", outputDirectory], packageDirectory);

  if (!(await Bun.file(join(outputDirectory, releasePackage.archive)).exists())) {
    throw new Error(`Bun did not produce ${releasePackage.archive}.`);
  }
}

console.log(`Packed ${releasePackages.length} GhostID packages in ${outputDirectory}.`);

async function assertPinnedBun(): Promise<void> {
  const manifest = (await Bun.file(join(root, "package.json")).json()) as {
    readonly packageManager?: string;
  };
  const expected = `bun@${Bun.version}`;
  if (manifest.packageManager !== expected) {
    throw new Error(
      `Package verification must use the pinned runtime ${manifest.packageManager ?? "(missing)"}; received ${expected}.`
    );
  }
}

async function run(command: readonly string[], cwd: string): Promise<void> {
  const child = Bun.spawn([...command], {
    cwd,
    stdout: "inherit",
    stderr: "inherit"
  });
  const exitCode = await child.exited;
  if (exitCode !== 0) {
    throw new Error(`${command.join(" ")} failed with exit code ${exitCode}.`);
  }
}
