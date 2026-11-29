import { describe, expect, test } from "bun:test";
import { validateRecovery, validateRecoveryTags } from "./recover-release.js";
import { repository, type Release } from "./release.js";

const name = "@ghostdagger/ghostid-ui-contract";
const release: Release = {
  schemaVersion: 1,
  repository,
  releaseId: "0.1.0-beta.3",
  revision: "a".repeat(40),
  dirty: false,
  publish: [name],
  packages: [
    {
      name,
      version: "0.1.0-beta.3",
      filename: "ui.tgz",
      integrity: "sha512-test",
      sha256: "test",
      files: []
    }
  ]
};
const previous = {
  revision: release.revision,
  releaseId: release.releaseId,
  previousLatest: { [name]: "0.1.0-beta.1" }
};
const run = {
  event: "workflow_dispatch",
  path: ".github/workflows/sdk-packages.yml",
  head_sha: release.revision,
  head_branch: "sdk-v" + release.releaseId,
  status: "completed",
  conclusion: "failure",
  run_attempt: 1,
  repository: { full_name: repository, private: false }
};
const jobs = [
  "context",
  "verify / checks",
  "verify / browser-axe",
  "verify / forced-turn",
  "verify / build-tarballs"
]
  .map((name) => ({ name, conclusion: "success" }))
  .concat({ name: "publish", conclusion: "failure" });
const env = {
  GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY: repository,
  REPOSITORY_PRIVATE: "false",
  GITHUB_REF_TYPE: "branch",
  GITHUB_REF_NAME: "main"
};

describe("explicit beta promotion recovery", () => {
  test("accepts only the original failed publication after every artifact gate passed", () => {
    expect(validateRecovery(release, previous, run, jobs, env)).toEqual(previous.previousLatest);
    for (const key of Object.keys(env))
      expect(() =>
        validateRecovery(release, previous, run, jobs, { ...env, [key]: "wrong" })
      ).toThrow();
    for (const key of ["event", "path", "head_sha", "head_branch", "status", "conclusion"])
      expect(() =>
        validateRecovery(release, previous, { ...run, [key]: "wrong" }, jobs, env)
      ).toThrow();
    expect(() =>
      validateRecovery(release, previous, { ...run, run_attempt: 2 }, jobs, env)
    ).toThrow();
    expect(() =>
      validateRecovery(
        release,
        previous,
        { ...run, repository: { full_name: "other/repo", private: false } },
        jobs,
        env
      )
    ).toThrow();
    expect(() =>
      validateRecovery(
        release,
        previous,
        { ...run, repository: { full_name: repository, private: true } },
        jobs,
        env
      )
    ).toThrow();
    for (const job of jobs) {
      expect(() =>
        validateRecovery(
          release,
          previous,
          run,
          jobs.filter((value) => value !== job),
          env
        )
      ).toThrow();
      expect(() =>
        validateRecovery(
          release,
          previous,
          run,
          jobs.map((value) => (value === job ? { ...value, conclusion: "skipped" } : value)),
          env
        )
      ).toThrow();
    }
  });

  test("binds the saved tags, package selection, clean source and beta channel", () => {
    expect(() => validateRecovery({ ...release, dirty: true }, previous, run, jobs, env)).toThrow();
    expect(() =>
      validateRecovery({ ...release, releaseId: "0.1.0" }, previous, run, jobs, env)
    ).toThrow();
    expect(() =>
      validateRecovery(release, { ...previous, revision: "b".repeat(40) }, run, jobs, env)
    ).toThrow();
    expect(() =>
      validateRecovery(release, { ...previous, releaseId: "0.1.0-beta.2" }, run, jobs, env)
    ).toThrow();
    expect(() =>
      validateRecovery(release, { ...previous, previousLatest: {} }, run, jobs, env)
    ).toThrow();
    expect(() =>
      validateRecovery(
        release,
        { ...previous, previousLatest: { ...previous.previousLatest, other: "1.0.0" } },
        run,
        jobs,
        env
      )
    ).toThrow();
    expect(() =>
      validateRecovery({ ...release, publish: [name, name] }, previous, run, jobs, env)
    ).toThrow();
  });

  test("preserves latest and refuses candidate drift or a beta downgrade", () => {
    const tags = { latest: "0.1.0-beta.1", candidate: "0.1.0-beta.3", beta: "0.1.0-beta.2" };
    expect(() => validateRecoveryTags("0.1.0-beta.3", tags, tags.latest)).not.toThrow();
    expect(() =>
      validateRecoveryTags("0.1.0-beta.3", { ...tags, beta: "0.1.0-beta.3" }, tags.latest)
    ).not.toThrow();
    for (const beta of [
      "0.1.0-beta.4",
      "0.1.0-beta.10",
      "0.2.0-beta.1",
      "1.0.0-beta.1",
      "0.1.0",
      ""
    ]) {
      expect(() => validateRecoveryTags("0.1.0-beta.3", { ...tags, beta }, tags.latest)).toThrow();
    }
    expect(() =>
      validateRecoveryTags("0.1.0-beta.3", { ...tags, latest: "0.1.0" }, tags.latest)
    ).toThrow();
    expect(() =>
      validateRecoveryTags("0.1.0-beta.3", { ...tags, candidate: "0.1.0-beta.4" }, tags.latest)
    ).toThrow();
    expect(() => validateRecoveryTags("0.1.0-beta.3", tags, undefined)).toThrow();
  });
});
