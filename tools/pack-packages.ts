import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

interface ReleasePackage {
  readonly directory: string;
  readonly name: string;
  readonly archive: string;
}

const RELEASE_VERSION = "0.1.0";
const RELEASE_PACKAGES: readonly ReleasePackage[] = Object.freeze([
  {
    directory: "signaling-protocol",
    name: "@ghostid/signaling-protocol",
    archive: `ghostid-signaling-protocol-${RELEASE_VERSION}.tgz`
  },
  {
    directory: "core",
    name: "@ghostid/core",
    archive: `ghostid-core-${RELEASE_VERSION}.tgz`
  },
  {
    directory: "ui-contract",
    name: "@ghostid/ui-contract",
    archive: `ghostid-ui-contract-${RELEASE_VERSION}.tgz`
  },
  {
    directory: "kaspa",
    name: "@ghostid/kaspa",
    archive: `ghostid-kaspa-${RELEASE_VERSION}.tgz`
  },
  {
    directory: "vue",
    name: "@ghostid/vue",
    archive: `ghostid-vue-${RELEASE_VERSION}.tgz`
  },
  {
    directory: "theme-ghost",
    name: "@ghostid/theme-ghost",
    archive: `ghostid-theme-ghost-${RELEASE_VERSION}.tgz`
  },
  {
    directory: "theme-orrery",
    name: "@ghostid/theme-orrery",
    archive: `ghostid-theme-orrery-${RELEASE_VERSION}.tgz`
  }
]);

const root = fileURLToPath(new URL("..", import.meta.url));
const packageRoot = join(root, "packages");
const outputDirectory = join(root, "artifacts", "packages");

await assertPinnedBun();
await assertReleasePackageSet();
await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

for (const releasePackage of RELEASE_PACKAGES) {
  const packageDirectory = join(packageRoot, releasePackage.directory);
  const manifest = (await Bun.file(join(packageDirectory, "package.json")).json()) as {
    readonly name?: string;
    readonly version?: string;
    readonly private?: boolean;
  };

  if (
    manifest.name !== releasePackage.name ||
    manifest.version !== RELEASE_VERSION ||
    manifest.private === true
  ) {
    throw new Error(
      `${releasePackage.directory}/package.json is not the expected public ${releasePackage.name}@${RELEASE_VERSION}.`
    );
  }

  await run([process.execPath, "pm", "pack", "--destination", outputDirectory], packageDirectory);

  if (!(await Bun.file(join(outputDirectory, releasePackage.archive)).exists())) {
    throw new Error(`Bun did not produce ${releasePackage.archive}.`);
  }
}

console.log(`Packed ${RELEASE_PACKAGES.length} GhostID packages in ${outputDirectory}.`);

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

async function assertReleasePackageSet(): Promise<void> {
  const expectedNames = new Set(RELEASE_PACKAGES.map((releasePackage) => releasePackage.name));
  const discoveredNames: string[] = [];

  for (const entry of await readdir(packageRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestFile = Bun.file(join(packageRoot, entry.name, "package.json"));
    if (!(await manifestFile.exists())) continue;
    const manifest = (await manifestFile.json()) as {
      readonly name?: string;
      readonly private?: boolean;
    };
    if (manifest.private !== true && manifest.name) discoveredNames.push(manifest.name);
  }

  const unexpected = discoveredNames.filter((name) => !expectedNames.has(name));
  const missing = [...expectedNames].filter((name) => !discoveredNames.includes(name));
  if (unexpected.length > 0 || missing.length > 0) {
    throw new Error(
      `Release package set changed. Missing: ${missing.join(", ") || "none"}; unexpected: ${unexpected.join(", ") || "none"}.`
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
