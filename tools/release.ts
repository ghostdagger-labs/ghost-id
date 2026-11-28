import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  loadReleasePackages,
  verifyReleaseManifest,
  type ReleaseManifest
} from "./release-packages.js";

export const repository = "ghostdagger-labs/ghost-id";
export const registry = "https://registry.npmjs.org/";
export const root = fileURLToPath(new URL("..", import.meta.url));
export const artifacts = join(root, "artifacts/packages");
const command = (name: string, args: string[], cwd = root): string =>
  execFileSync(name, args, { cwd, encoding: "utf8" });
const revision = (): string => command("git", ["rev-parse", "HEAD"]).trim();
const dirty = (): boolean => Boolean(command("git", ["status", "--porcelain"]).trim());
const digest = (bytes: Uint8Array, algorithm: "sha256" | "sha512"): string =>
  createHash(algorithm)
    .update(bytes)
    .digest(algorithm === "sha512" ? "base64" : "hex");

export interface ReleaseArchive {
  readonly name: string;
  readonly version: string;
  readonly filename: string;
  readonly integrity: string;
  readonly sha256: string;
  readonly files: readonly string[];
}

export interface Release {
  readonly schemaVersion: 1;
  readonly repository: string;
  readonly releaseId: string;
  readonly revision: string;
  readonly dirty: boolean;
  readonly publish: readonly string[];
  readonly packages: readonly ReleaseArchive[];
}

export function releaseChannel(version: string): string {
  const match =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/u.exec(version);
  assert(match, "Expected X.Y.Z or X.Y.Z-{alpha,beta,rc}.N");
  return match[4] ?? "latest";
}

export function selectedPackages(release: Release): readonly ReleaseArchive[] {
  assert(release.publish.length > 0, "An explicit non-empty publication set is required");
  assert.equal(
    new Set(release.publish).size,
    release.publish.length,
    "Duplicate publication selection"
  );
  const names = new Set(release.packages.map((pkg) => pkg.name));
  for (const name of release.publish) assert(names.has(name), "Unknown release package: " + name);
  const channel = releaseChannel(release.releaseId);
  return release.packages.filter((pkg) => {
    if (!release.publish.includes(pkg.name)) return false;
    assert.equal(
      releaseChannel(pkg.version),
      channel,
      "Selected package channel differs from release channel"
    );
    return true;
  });
}

export function validatePublishMetadata(manifest: ReleaseManifest, directory: string): void {
  assert.equal(manifest.license, "MIT", "Project packages must be MIT licensed");
  assert.notEqual(manifest.private, true);
  assert.deepEqual(manifest.publishConfig, { registry, access: "public", tag: "candidate" });
  assert.deepEqual(manifest.repository, {
    type: "git",
    url: "git+https://github.com/" + repository + ".git",
    directory: "packages/" + directory
  });
  releaseChannel(manifest.version);
}

async function inspectArchive(directory: string, filename: string): Promise<ReleaseArchive> {
  const file = join(directory, filename);
  const bytes = await readFile(file);
  const files = command("tar", ["-tzf", file]).trim().split("\n").sort();
  assert.equal(new Set(files).size, files.length, "Duplicate tarball entries");
  for (const path of files) {
    assert(
      path.startsWith("package/") && !path.split("/").includes("..") && !path.includes("\\"),
      "Unsafe archive path"
    );
    assert(
      !/(?:^|\/)(?:\.env(?:\.[^/]*)?|\.npmrc|node_modules|\.git)(?:\/|$)/u.test(path),
      "Private configuration in archive"
    );
  }
  const manifest = JSON.parse(
    command("tar", ["-xOzf", file, "package/package.json"])
  ) as ReleaseManifest;
  assert.equal(
    command("tar", ["-xOzf", file, "package/LICENSE"]),
    await readFile(join(root, "LICENSE"), "utf8")
  );
  for (const name of ["README.md", "CHANGELOG.md", "dist/index.js", "dist/index.d.ts"]) {
    assert(files.includes("package/" + name), "Missing package file: " + name);
  }
  return {
    name: manifest.name,
    version: manifest.version,
    filename,
    integrity: "sha512-" + digest(bytes, "sha512"),
    sha256: digest(bytes, "sha256"),
    files
  };
}

export function checksumFile(release: Release): string {
  return release.packages.map((pkg) => pkg.sha256 + "  " + pkg.filename).join("\n") + "\n";
}

export async function verifyRelease(release: Release, directory = artifacts): Promise<Release> {
  assert.equal(release.schemaVersion, 1);
  assert.equal(release.repository, repository);
  assert.equal(release.revision, revision(), "Archive source revision differs from checkout");
  assert.equal(typeof release.dirty, "boolean");
  selectedPackages(release);
  const sources = await loadReleasePackages(root);
  assert.equal(release.packages.length, sources.length);
  assert.deepEqual(
    (await readdir(directory)).filter((file) => file.endsWith(".tgz")).sort(),
    sources.map((pkg) => pkg.archive).sort(),
    "Unexpected archive set"
  );
  for (const [index, source] of sources.entries()) {
    validatePublishMetadata(source.manifest, source.directory);
    const recorded = release.packages[index]!;
    assert.equal(recorded.filename, source.archive);
    assert.equal(recorded.name, source.name);
    assert.equal(recorded.version, source.manifest.version);
    assert.deepEqual(
      await inspectArchive(directory, source.archive),
      recorded,
      "Archive bytes or contents differ from release manifest"
    );
    const packed = JSON.parse(
      command("tar", ["-xOzf", join(directory, source.archive), "package/package.json"])
    ) as ReleaseManifest;
    verifyReleaseManifest(source, packed, sources);
  }
  assert.equal(await readFile(join(directory, "SHA256SUMS"), "utf8"), checksumFile(release));
  return release;
}

export async function prepareRelease(
  releaseId: string,
  selection: string,
  directory = artifacts
): Promise<Release> {
  releaseChannel(releaseId);
  const sources = await loadReleasePackages(root);
  const directories =
    selection === "all" ? sources.map((pkg) => pkg.directory) : selection.split(",");
  assert(
    directories.every((name) => sources.some((pkg) => pkg.directory === name)),
    "Unknown package directory in selection"
  );
  assert.equal(new Set(directories).size, directories.length, "Duplicate package selection");
  const packages: ReleaseArchive[] = [];
  const temporary = await mkdtemp(join(tmpdir(), "ghostid-repack-"));
  try {
    for (const source of sources) {
      validatePublishMetadata(source.manifest, source.directory);
      const inspected = await inspectArchive(directory, source.archive);
      // Existing archives have already passed consumer checks. A second pack must
      // produce exactly the same bytes, and never replaces those verified archives.
      command(
        process.execPath,
        ["pm", "pack", "--destination", temporary],
        join(root, "packages", source.directory)
      );
      assert.equal(
        "sha512-" + digest(await readFile(join(temporary, source.archive)), "sha512"),
        inspected.integrity,
        "Non-repeatable tarball: " + source.name
      );
      packages.push(inspected);
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  const release: Release = {
    schemaVersion: 1,
    repository,
    releaseId,
    revision: revision(),
    dirty: dirty(),
    publish: sources.filter((pkg) => directories.includes(pkg.directory)).map((pkg) => pkg.name),
    packages
  };
  selectedPackages(release);
  await writeFile(join(directory, "SHA256SUMS"), checksumFile(release));
  await verifyRelease(release, directory);
  await writeFile(join(directory, "release.json"), JSON.stringify(release, null, 2) + "\n");
  return release;
}

export function checkPublishContext(
  release: Release,
  env: NodeJS.ProcessEnv = process.env,
  checkoutDirty = dirty()
): void {
  assert.equal(env.GITHUB_ACTIONS, "true", "Automated publication requires GitHub Actions");
  assert.equal(env.GITHUB_REPOSITORY, repository, "Unexpected publishing repository");
  assert.equal(env.REPOSITORY_PRIVATE, "false", "Public source is required for provenance");
  assert.equal(env.GITHUB_REF_TYPE, "tag", "Publication requires a reviewed release tag");
  assert.equal(env.GITHUB_REF_NAME, "sdk-v" + release.releaseId, "Release tag mismatch");
  assert.equal(env.GITHUB_SHA, release.revision, "Workflow revision mismatch");
  assert.equal(release.dirty, false, "Cannot publish artifacts prepared from a dirty checkout");
  assert.equal(checkoutDirty, false, "Publishing checkout must be clean");
}

interface RegistryOptions {
  readonly fetcher?: typeof fetch;
  readonly attempts?: number;
  readonly intervalMs?: number;
}
const requestOptions = (): RequestInit => ({
  signal: AbortSignal.timeout(30_000),
  headers: { "Cache-Control": "no-cache" }
});

export async function checkAbsent(release: Release, fetcher: typeof fetch = fetch): Promise<void> {
  for (const pkg of selectedPackages(release)) {
    const response = await fetcher(
      registry + encodeURIComponent(pkg.name) + "/" + encodeURIComponent(pkg.version),
      requestOptions()
    );
    if (response.status === 404) continue;
    assert(response.ok, "Registry access failed: HTTP " + response.status);
    assert.fail(
      pkg.name + "@" + pkg.version + " already exists; inspect partial publication before retrying"
    );
  }
}

export function checkRegistryMetadata(actual: any, pkg: ReleaseArchive): void {
  assert.equal(actual.name, pkg.name);
  assert.equal(actual.version, pkg.version);
  assert.equal(actual.dist?.integrity, pkg.integrity, "Registry integrity mismatch: " + pkg.name);
  assert(!actual.deprecated, "Published package is deprecated");
}

export async function checkRegistry(
  release: Release,
  options: RegistryOptions = {}
): Promise<void> {
  const { fetcher = fetch, attempts = 31, intervalMs = 10_000 } = options;
  let pending = [...selectedPackages(release)];
  for (let attempt = 0; attempt < attempts; attempt++) {
    const next: ReleaseArchive[] = [];
    for (const pkg of pending) {
      const response = await fetcher(registry + pkg.name.replace("/", "%2f"), {
        ...requestOptions(),
        headers: { Accept: "application/vnd.npm.install-v1+json", "Cache-Control": "no-cache" }
      });
      if (response.status === 404) {
        next.push(pkg);
        continue;
      }
      assert(response.ok, "Registry access failed: HTTP " + response.status);
      const actual = ((await response.json()) as any).versions?.[pkg.version];
      if (!actual) {
        next.push(pkg);
        continue;
      }
      checkRegistryMetadata(actual, pkg);
      const url = new URL(actual.dist.tarball);
      assert.equal(url.origin, new URL(registry).origin, "Unexpected tarball origin");
      const download = await fetcher(url.href, requestOptions());
      if (download.status === 404) {
        next.push(pkg);
        continue;
      }
      assert(download.ok, "Registry tarball failed: HTTP " + download.status);
      assert.equal(
        "sha512-" + digest(new Uint8Array(await download.arrayBuffer()), "sha512"),
        pkg.integrity,
        "Downloaded tarball integrity mismatch"
      );
    }
    pending = next;
    if (!pending.length) return;
    if (attempt + 1 < attempts) await delay(intervalMs);
  }
  assert.fail("Registry propagation incomplete; inspect publication before retrying");
}

export async function readTags(
  name: string,
  fetcher: typeof fetch = fetch
): Promise<Record<string, string>> {
  // npm dist-tag ls --json returns plain text in npm 11.21.3.
  const response = await fetcher(
    registry + "-/package/" + name.replace("/", "%2f") + "/dist-tags",
    requestOptions()
  );
  if (response.status === 404) return {};
  assert(response.ok, "Registry tag access failed: HTTP " + response.status);
  const tags: unknown = await response.json();
  assert(tags && typeof tags === "object" && !Array.isArray(tags), "Invalid tag response");
  assert(
    Object.values(tags).every((tag) => typeof tag === "string"),
    "Invalid tag values"
  );
  return tags as Record<string, string>;
}

export async function checkDistTags(
  release: Release,
  previousLatest: Record<string, string | undefined>,
  options: RegistryOptions = {}
): Promise<void> {
  const { fetcher = fetch, attempts = 31, intervalMs = 10_000 } = options;
  let pending = [...selectedPackages(release)];
  for (let attempt = 0; attempt < attempts; attempt++) {
    const next: ReleaseArchive[] = [];
    for (const pkg of pending) {
      const tags = await readTags(pkg.name, fetcher);
      const channel = releaseChannel(pkg.version);
      if (channel !== "latest" && previousLatest[pkg.name] !== undefined) {
        assert.equal(
          tags.latest,
          previousLatest[pkg.name],
          "Prerelease changed latest: " + pkg.name
        );
      }
      if (tags[channel] !== pkg.version || tags.candidate !== pkg.version) next.push(pkg);
    }
    pending = next;
    if (!pending.length) return;
    if (attempt + 1 < attempts) await delay(intervalMs);
  }
  assert.fail("Registry tags did not converge; inspect partial promotion");
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      mode: { type: "string", default: "prepare" },
      release: { type: "string", default: "0.1.0-beta.1" },
      packages: { type: "string" }
    }
  });
  const mode = values.mode!;
  assert(
    ["prepare", "verify", "dry-run", "registry", "publish", "promote"].includes(mode),
    "Unknown release mode"
  );
  const release =
    mode === "prepare"
      ? await prepareRelease(values.release!, values.packages ?? "all")
      : await verifyRelease(JSON.parse(await readFile(join(artifacts, "release.json"), "utf8")));
  assert.equal(release.releaseId, values.release, "Release identifier mismatch");
  if (values.packages !== undefined) {
    const expected =
      values.packages === "all"
        ? release.packages.map((pkg) => pkg.name)
        : values.packages.split(",").map((name) => "@ghostdagger/ghostid-" + name);
    assert.deepEqual(
      [...release.publish].sort(),
      expected.sort(),
      "Publication selection differs from the reviewed inputs"
    );
  }
  if (["publish", "promote"].includes(mode)) checkPublishContext(release);
  if (mode === "publish") {
    await checkAbsent(release); // Check the entire selected set before the first write.
    const previousLatest = Object.fromEntries(
      await Promise.all(
        selectedPackages(release).map(async (pkg) => [
          pkg.name,
          (await readTags(pkg.name)).latest ?? null
        ])
      )
    );
    await writeFile(
      join(artifacts, "previous-tags.json"),
      JSON.stringify(
        { revision: release.revision, releaseId: release.releaseId, previousLatest },
        null,
        2
      ) + "\n"
    );
  }
  if (["publish", "dry-run"].includes(mode)) {
    for (const pkg of selectedPackages(release)) {
      execFileSync(
        "npm",
        [
          "publish",
          join(artifacts, pkg.filename),
          "--registry=" + registry,
          "--access=public",
          "--tag=candidate",
          "--ignore-scripts",
          ...(mode === "dry-run" ? ["--dry-run", "--provenance=false"] : ["--provenance"])
        ],
        { cwd: root, stdio: "inherit" }
      );
    }
  }
  if (["registry", "promote"].includes(mode)) await checkRegistry(release);
  if (mode === "promote") {
    const record = JSON.parse(await readFile(join(artifacts, "previous-tags.json"), "utf8"));
    assert.equal(record.revision, release.revision);
    assert.equal(record.releaseId, release.releaseId);
    const previous: Record<string, string | undefined> = {};
    for (const pkg of selectedPackages(release)) {
      assert(Object.hasOwn(record.previousLatest, pkg.name), "Missing previous tag record");
      const value: unknown = record.previousLatest[pkg.name];
      assert(value === null || typeof value === "string", "Invalid previous latest tag");
      previous[pkg.name] = value ?? undefined;
    }
    for (const pkg of selectedPackages(release)) {
      execFileSync(
        "npm",
        [
          "dist-tag",
          "add",
          pkg.name + "@" + pkg.version,
          releaseChannel(pkg.version),
          "--registry=" + registry
        ],
        { cwd: root, stdio: "inherit" }
      );
    }
    await checkDistTags(release, previous);
  }
  console.log(
    "Release " +
      mode +
      ": " +
      release.releaseId +
      "; " +
      release.publish.length +
      " selected packages" +
      (release.dirty ? " (uncommitted review artifacts; publication prohibited)" : "")
  );
}

if (import.meta.main) await main();
