import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  loadReleasePackages,
  RELEASE_DIRECTORIES,
  verifyReleaseManifest,
  type ReleaseManifest
} from "./release-packages.js";

const fixtures: string[] = [];
const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));
afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "ghostid-release-test-"));
  fixtures.push(root);
  await writeJson(join(root, "package.json"), {
    name: "release-fixture",
    private: true,
    workspaces: ["packages/*"]
  });
  for (const directory of RELEASE_DIRECTORIES) {
    await mkdir(join(root, "packages", directory), { recursive: true });
    await writeJson(join(root, "packages", directory, "package.json"), {
      name: `@ghostdagger/ghostid-${directory}`,
      version: "0.1.0",
      license: "UNLICENSED",
      files: ["dist", "README.md", "CHANGELOG.md", "LICENSE"],
      ...(directory === "kaspa"
        ? { dependencies: { "@ghostdagger/ghostid-core": "workspace:*" } }
        : {})
    });
  }
  return root;
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, JSON.stringify(value));
}

describe("release manifests", () => {
  test("advances the initial beta with Changesets and exits to stable without changing unrelated packages early", async () => {
    const root = await fixture();
    for (const directory of RELEASE_DIRECTORIES) {
      const path = join(root, "packages", directory, "package.json");
      const manifest = JSON.parse(await readFile(path, "utf8"));
      manifest.version = "0.1.0-beta.1";
      await writeJson(path, manifest);
    }
    await mkdir(join(root, ".changeset"));
    await writeJson(join(root, ".changeset/config.json"), {
      changelog: false,
      commit: false,
      fixed: [],
      linked: [],
      access: "public",
      baseBranch: "main",
      updateInternalDependencies: "patch",
      ignore: []
    });
    const changeset = async (...args: string[]): Promise<void> => {
      const child = Bun.spawn(
        [process.execPath, join(repositoryRoot, "node_modules/@changesets/cli/bin.js"), ...args],
        {
          cwd: root,
          stdout: "pipe",
          stderr: "pipe"
        }
      );
      const [stdout, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited
      ]);
      expect({ status, errors: status ? stdout + stderr : "" }).toEqual({ status: 0, errors: "" });
    };
    await changeset("pre", "enter", "beta");
    await writeFile(
      join(root, ".changeset/fix.md"),
      '---\n"@ghostdagger/ghostid-core": patch\n---\n\nStartup fix.\n'
    );
    await changeset("version");
    let packages = await loadReleasePackages(root);
    expect(packages.find((pkg) => pkg.directory === "core")!.manifest.version).toBe("0.1.0-beta.2");
    expect(packages.find((pkg) => pkg.directory === "kaspa")!.manifest.version).toBe(
      "0.1.0-beta.2"
    );
    expect(packages.find((pkg) => pkg.directory === "ui-contract")!.manifest.version).toBe(
      "0.1.0-beta.1"
    );
    await changeset("pre", "exit");
    await changeset("version");
    packages = await loadReleasePackages(root);
    expect(packages.every((pkg) => pkg.manifest.version === "0.1.0")).toBe(true);
  }, 30_000);

  test("packs independently versioned packages after a real Changesets version operation", async () => {
    const root = await fixture();
    await mkdir(join(root, ".changeset"));
    await writeJson(join(root, ".changeset", "config.json"), {
      changelog: false,
      commit: false,
      fixed: [],
      linked: [],
      access: "public",
      baseBranch: "main",
      updateInternalDependencies: "patch",
      ignore: []
    });
    await writeFile(
      join(root, ".changeset", "fix.md"),
      '---\n"@ghostdagger/ghostid-core": minor\n---\n\nLifecycle fix.\n'
    );
    const child = Bun.spawn(
      [process.execPath, join(repositoryRoot, "node_modules/@changesets/cli/bin.js"), "version"],
      {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe"
      }
    );
    const [output, errors, status] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited
    ]);
    expect({ status, errors: status ? output + errors : "" }).toEqual({ status: 0, errors: "" });
    const packages = await loadReleasePackages(root);
    const core = packages.find((item) => item.name === "@ghostdagger/ghostid-core")!;
    const kaspa = packages.find((item) => item.name === "@ghostdagger/ghostid-kaspa")!;
    expect(core.archive).toBe("ghostdagger-ghostid-core-0.2.0.tgz");
    expect(kaspa.archive).toBe("ghostdagger-ghostid-kaspa-0.1.1.tgz");
    expect(packages.find((item) => item.name === "@ghostdagger/ghostid-ui-contract")!.archive).toBe(
      "ghostdagger-ghostid-ui-contract-0.1.0.tgz"
    );
    const install = Bun.spawn(
      [process.execPath, "install", "--lockfile-only", "--ignore-scripts"],
      {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe"
      }
    );
    const [installOutput, installErrors, installStatus] = await Promise.all([
      new Response(install.stdout).text(),
      new Response(install.stderr).text(),
      install.exited
    ]);
    expect({
      status: installStatus,
      errors: installStatus ? installOutput + installErrors : ""
    }).toEqual({ status: 0, errors: "" });
    await writeFile(join(root, "packages/kaspa/LICENSE"), "Fixture license text.\n");
    await writeFile(join(root, "packages/kaspa/CHANGELOG.md"), "# 0.1.1\n\nUpdated core.\n");
    const pack = Bun.spawn([process.execPath, "pm", "pack", "--destination", root], {
      cwd: join(root, "packages/kaspa"),
      stdout: "pipe",
      stderr: "pipe"
    });
    const [packOutput, packErrors, packStatus] = await Promise.all([
      new Response(pack.stdout).text(),
      new Response(pack.stderr).text(),
      pack.exited
    ]);
    expect({ status: packStatus, errors: packStatus ? packOutput + packErrors : "" }).toEqual({
      status: 0,
      errors: ""
    });
    const tar = Bun.spawn(["tar", "-xOzf", join(root, kaspa.archive), "package/package.json"], {
      stdout: "pipe"
    });
    const packed = (await new Response(tar.stdout).json()) as ReleaseManifest;
    expect(await tar.exited).toBe(0);
    const listing = Bun.spawn(["tar", "-tzf", join(root, kaspa.archive)], { stdout: "pipe" });
    const paths = await new Response(listing.stdout).text();
    expect(await listing.exited).toBe(0);
    expect(paths).toContain("package/CHANGELOG.md");
    expect(paths).toContain("package/LICENSE");
    expect(packed.dependencies!["@ghostdagger/ghostid-core"]).toBe("0.2.0");
    verifyReleaseManifest(kaspa, packed, packages);
    expect(() =>
      verifyReleaseManifest(
        kaspa,
        { ...packed, dependencies: { "@ghostdagger/ghostid-core": "0.1.0" } },
        packages
      )
    ).toThrow("must resolve to 0.2.0");
  }, 30_000);

  test("supports prereleases and a selected source license but rejects stale tarball metadata", async () => {
    const root = await fixture();
    const path = join(root, "packages/core/package.json");
    const source = JSON.parse(await readFile(path, "utf8"));
    await writeJson(path, {
      ...source,
      version: "0.3.0-beta.2",
      license: "MIT",
      repository: { url: "https://example.com/repo", directory: "packages/core" }
    });
    const packages = await loadReleasePackages(root);
    const core = packages.find((item) => item.name === "@ghostdagger/ghostid-core")!;
    expect(core.archive).toBe("ghostdagger-ghostid-core-0.3.0-beta.2.tgz");
    verifyReleaseManifest(core, core.manifest, packages);
    for (const stale of [
      { version: "0.1.0" },
      { license: "UNLICENSED" },
      { repository: undefined }
    ]) {
      expect(() => verifyReleaseManifest(core, { ...core.manifest, ...stale }, packages)).toThrow(
        "differs from its source manifest"
      );
    }
  });

  test("rejects missing or unexpected public packages", async () => {
    const root = await fixture();
    await mkdir(join(root, "packages/extra"));
    await writeJson(join(root, "packages/extra/package.json"), {
      name: "@ghostdagger/ghostid-extra",
      version: "0.1.0"
    });
    await expect(loadReleasePackages(root)).rejects.toThrow("unexpected: extra");
    await writeJson(join(root, "packages/extra/package.json"), { private: true });
    await writeJson(join(root, "packages/core/package.json"), { private: true });
    await expect(loadReleasePackages(root)).rejects.toThrow("Missing: core");
  });
});
