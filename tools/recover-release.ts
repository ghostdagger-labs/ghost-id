import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  checkDistTags,
  checkRegistry,
  readTags,
  registry,
  releaseChannel,
  repository,
  selectedPackages,
  type Release
} from "./release.js";

interface OriginalRun {
  event: string;
  path: string;
  head_sha: string;
  head_branch: string;
  status: string;
  conclusion: string;
  run_attempt: number;
  repository: { full_name: string; private: boolean };
}
interface Job {
  name: string;
  conclusion: string;
}
interface PreviousTags {
  revision: string;
  releaseId: string;
  previousLatest: Record<string, string | null>;
}

export function validateRecovery(
  release: Release,
  previous: PreviousTags,
  run: OriginalRun,
  jobs: readonly Job[],
  env: NodeJS.ProcessEnv
): Record<string, string | undefined> {
  assert.equal(env.GITHUB_ACTIONS, "true");
  assert.equal(env.GITHUB_REPOSITORY, repository);
  assert.equal(env.REPOSITORY_PRIVATE, "false");
  assert.equal(env.GITHUB_REF_TYPE, "branch");
  assert.equal(env.GITHUB_REF_NAME, "main", "Recovery runs only from reviewed main");
  assert.equal(release.repository, repository);
  assert.equal(release.dirty, false);
  assert.equal(releaseChannel(release.releaseId), "beta", "Recovery supports beta releases only");
  assert.equal(run.repository.full_name, repository);
  assert.equal(run.repository.private, false);
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.path, ".github/workflows/sdk-packages.yml");
  assert.equal(run.head_sha, release.revision);
  assert.equal(run.head_branch, "sdk-v" + release.releaseId);
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, "failure");
  assert.equal(run.run_attempt, 1, "Inspect repeated publication attempts separately");
  for (const name of [
    "context",
    "verify / checks",
    "verify / browser-axe",
    "verify / forced-turn",
    "verify / build-tarballs"
  ]) {
    assert.equal(jobs.find((job) => job.name === name)?.conclusion, "success", name);
  }
  assert.equal(jobs.find((job) => job.name === "publish")?.conclusion, "failure");
  assert.equal(previous.revision, release.revision);
  assert.equal(previous.releaseId, release.releaseId);
  assert.deepEqual(Object.keys(previous.previousLatest).sort(), [...release.publish].sort());
  return Object.fromEntries(
    selectedPackages(release).map((pkg) => {
      const value = previous.previousLatest[pkg.name];
      assert(value === null || typeof value === "string");
      return [pkg.name, value ?? undefined];
    })
  );
}

export function validateRecoveryTags(
  version: string,
  tags: Record<string, string>,
  previousLatest: string | undefined
): void {
  assert.equal(releaseChannel(version), "beta");
  assert.equal(tags.latest, previousLatest, "The previous latest tag changed");
  assert.equal(tags.candidate, version, "Candidate no longer identifies the reviewed archive");
  assert(tags.beta, "Missing previous beta tag");
  assert.equal(releaseChannel(tags.beta), "beta");
  const parts = (value: string) => value.replace("-beta.", ".").split(".").map(Number);
  const current = parts(tags.beta);
  const target = parts(version);
  const difference = current.findIndex((value, index) => value !== target[index]);
  assert(
    difference === -1 || current[difference]! < target[difference]!,
    "Refusing a beta downgrade"
  );
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      mode: { type: "string" },
      run: { type: "string" },
      release: { type: "string" },
      packages: { type: "string" },
      source: { type: "string" }
    }
  });
  assert(values.mode === "verify" || values.mode === "promote");
  assert(values.run && /^\d+$/u.test(values.run));
  assert(values.release && values.packages && values.source);
  const source = resolve(values.source);
  const directory = resolve(source, "artifacts/packages");
  const release = JSON.parse(await readFile(resolve(directory, "release.json"), "utf8")) as Release;
  const previous = JSON.parse(
    await readFile(resolve(directory, "previous-tags.json"), "utf8")
  ) as PreviousTags;
  assert.equal(release.releaseId, values.release);
  const expected = values.packages.split(",").map((name) => "@ghostdagger/ghostid-" + name);
  assert.deepEqual([...release.publish].sort(), expected.sort());
  const api = async (path: string) => {
    const response = await fetch(`https://api.github.com/repos/${repository}/${path}`, {
      headers: {
        Authorization: `Bearer ${process.env.GH_TOKEN}`,
        Accept: "application/vnd.github+json"
      },
      signal: AbortSignal.timeout(30_000)
    });
    assert(response.ok, "GitHub recovery evidence: HTTP " + response.status);
    return response.json();
  };
  const run = await api("actions/runs/" + values.run);
  const jobs = await api("actions/runs/" + values.run + "/jobs?filter=latest&per_page=100");
  const previousLatest = validateRecovery(release, previous, run, jobs.jobs, process.env);
  // The original tagged verifier binds every archive and dependency to its source.
  // No source, archive, tag, or GitHub context is rewritten for recovery.
  assert.equal(
    execFileSync("git", ["status", "--porcelain"], { cwd: source, encoding: "utf8" }).trim(),
    ""
  );
  execFileSync(
    process.execPath,
    ["run", "release:verify", "--release", values.release, "--packages", values.packages],
    { cwd: source, stdio: "inherit" }
  );
  await checkRegistry(release);
  for (const pkg of selectedPackages(release)) {
    validateRecoveryTags(pkg.version, await readTags(pkg.name), previousLatest[pkg.name]);
  }
  if (values.mode === "promote") {
    for (const pkg of selectedPackages(release)) {
      execFileSync(
        "npm",
        ["dist-tag", "add", pkg.name + "@" + pkg.version, "beta", "--registry=" + registry],
        { cwd: source, stdio: "inherit" }
      );
    }
    await checkDistTags(release, previousLatest);
  }
  console.log(
    `Recovery ${values.mode}: ${release.releaseId}; original run ${values.run}; no uploads`
  );
}

if (import.meta.main) await main();
