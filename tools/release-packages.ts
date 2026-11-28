import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// Dependency order is deliberate; adding a public package requires reviewing this list.
export const RELEASE_DIRECTORIES = [
  "signaling-protocol",
  "core",
  "ui-contract",
  "kaspa",
  "vue",
  "theme-ghost",
  "theme-orrery"
] as const;

export const EXACT_VERSION =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;

export interface ReleaseManifest {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly private?: boolean;
  readonly repository?: unknown;
  readonly homepage?: string;
  readonly bugs?: unknown;
  readonly publishConfig?: {
    readonly registry?: string;
    readonly access?: string;
    readonly tag?: string;
  };
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

export interface ReleasePackage {
  readonly directory: string;
  readonly name: string;
  readonly archive: string;
  readonly manifest: ReleaseManifest;
}

export async function loadReleasePackages(root: string): Promise<readonly ReleasePackage[]> {
  const packageRoot = join(root, "packages");
  const discovered = new Map<string, ReleaseManifest>();
  for (const entry of await readdir(packageRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    let manifest: ReleaseManifest;
    try {
      manifest = JSON.parse(await readFile(join(packageRoot, entry.name, "package.json"), "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    if (manifest.private !== true) discovered.set(entry.name, manifest);
  }
  const expected = new Set<string>(RELEASE_DIRECTORIES);
  const missing = [...expected].filter((directory) => !discovered.has(directory));
  const unexpected = [...discovered.keys()].filter((directory) => !expected.has(directory));
  if (missing.length || unexpected.length) {
    throw new Error(
      `Release package set changed. Missing: ${missing.join(", ") || "none"}; unexpected: ${unexpected.join(", ") || "none"}.`
    );
  }
  return RELEASE_DIRECTORIES.map((directory) => {
    const manifest = discovered.get(directory)!;
    const name = `@ghostdagger/ghostid-${directory}`;
    if (
      manifest.name !== name ||
      !EXACT_VERSION.test(manifest.version ?? "") ||
      !manifest.license?.trim()
    ) {
      throw new Error(
        `${directory}/package.json needs the expected name, an exact version, and a license declaration.`
      );
    }
    return {
      directory,
      name,
      manifest,
      archive: `ghostdagger-ghostid-${directory}-${manifest.version}.tgz`
    };
  });
}

/** Verify the packed metadata against this checkout, including each resolved workspace edge. */
export function verifyReleaseManifest(
  release: ReleasePackage,
  packed: Partial<ReleaseManifest>,
  releases: readonly ReleasePackage[]
): void {
  for (const field of [
    "name",
    "version",
    "license",
    "repository",
    "homepage",
    "bugs",
    "publishConfig"
  ] as const) {
    if (JSON.stringify(packed[field]) !== JSON.stringify(release.manifest[field])) {
      throw new Error(`${release.archive} ${field} differs from its source manifest.`);
    }
  }
  const versions = new Map(releases.map((item) => [item.name, item.manifest.version]));
  for (const field of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies"
  ] as const) {
    const source = release.manifest[field] ?? {};
    const actual = packed[field] ?? {};
    if (JSON.stringify(Object.keys(source).sort()) !== JSON.stringify(Object.keys(actual).sort())) {
      throw new Error(`${release.name} packed ${field} differ from its source manifest.`);
    }
    for (const [name, version] of Object.entries(source)) {
      const expected = version === "workspace:*" ? versions.get(name) : version;
      if (
        !expected ||
        actual[name] !== expected ||
        (field !== "peerDependencies" && !EXACT_VERSION.test(expected))
      ) {
        throw new Error(
          `${release.name} ${field}.${name} must resolve to ${expected ?? "a release package version"}; received ${actual[name]}.`
        );
      }
    }
  }
}
