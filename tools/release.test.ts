import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";

import {
  checkAbsent,
  checkDistTags,
  checkPublishContext,
  checkRegistry,
  checkRegistryMetadata,
  readTags,
  releaseChannel,
  repository,
  selectedPackages,
  type Release
} from "./release.js";

const bytes = new TextEncoder().encode("verified archive");
const archive = {
  name: "@ghostdagger/ghostid-core",
  version: "0.1.0-beta.1",
  filename: "ghostdagger-ghostid-core-0.1.0-beta.1.tgz",
  integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64"),
  sha256: createHash("sha256").update(bytes).digest("hex"),
  files: []
};
const release: Release = {
  schemaVersion: 1,
  repository,
  releaseId: "0.1.0-beta.1",
  revision: "a".repeat(40),
  dirty: false,
  publish: [archive.name],
  packages: [archive]
};
const environment = {
  GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY: repository,
  REPOSITORY_PRIVATE: "false",
  GITHUB_REF_TYPE: "tag",
  GITHUB_REF_NAME: "sdk-v0.1.0-beta.1",
  GITHUB_SHA: release.revision
};
const metadata = {
  name: archive.name,
  version: archive.version,
  dist: { integrity: archive.integrity, tarball: "https://registry.npmjs.org/archive.tgz" }
};
const fakeFetch = (handler: (url: string) => Response | Promise<Response>): typeof fetch =>
  ((url: unknown) => Promise.resolve(handler(String(url)))) as typeof fetch;

describe("release safety", () => {
  test("accepts explicit release channels and rejects malformed versions", () => {
    for (const channel of ["alpha", "beta", "rc"])
      expect(releaseChannel("0.1.0-" + channel + ".1")).toBe(channel);
    expect(releaseChannel("1.0.0")).toBe("latest");
    for (const value of ["0.1", "0.1.0-next.1", "0.1.0-beta.01", "0.1.0+build", "v1.0.0"]) {
      expect(() => releaseChannel(value)).toThrow();
    }
  });

  test("supports independently versioned package selection in dependency order", () => {
    const other = { ...archive, name: "@ghostdagger/ghostid-vue", version: "0.2.0-beta.3" };
    expect(
      selectedPackages({
        ...release,
        packages: [archive, other],
        publish: [other.name, archive.name]
      })
    ).toEqual([archive, other]);
    expect(
      selectedPackages({ ...release, packages: [archive, other], publish: [other.name] })
    ).toEqual([other]);
    for (const publish of [[], ["unknown"], [archive.name, archive.name]]) {
      expect(() => selectedPackages({ ...release, publish })).toThrow();
    }
    expect(() =>
      selectedPackages({ ...release, packages: [{ ...archive, version: "0.1.0" }] })
    ).toThrow();
  });

  test("requires public GitHub source, the exact tag and revision, and clean source", () => {
    expect(() => checkPublishContext(release, environment, false)).not.toThrow();
    for (const key of Object.keys(environment)) {
      expect(() =>
        checkPublishContext(release, { ...environment, [key]: "wrong" }, false)
      ).toThrow();
    }
    expect(() => checkPublishContext({ ...release, dirty: true }, environment, false)).toThrow();
    expect(() => checkPublishContext(release, environment, true)).toThrow();
  });

  test("refuses an existing version and registry access errors before publication", async () => {
    await checkAbsent(
      release,
      fakeFetch(() => new Response(null, { status: 404 }))
    );
    for (const status of [200, 401, 403, 500]) {
      await expect(
        checkAbsent(
          release,
          fakeFetch(() => new Response(null, { status }))
        )
      ).rejects.toThrow();
    }
  });

  test("rejects mismatched registry metadata and deprecated versions", () => {
    expect(() => checkRegistryMetadata(metadata, archive)).not.toThrow();
    for (const change of [
      { name: "wrong" },
      { version: "0.2.0" },
      { dist: { integrity: "wrong" } },
      { deprecated: "bad" }
    ]) {
      expect(() => checkRegistryMetadata({ ...metadata, ...change }, archive)).toThrow();
    }
  });

  test("waits for install metadata and verifies actual downloaded bytes", async () => {
    let requests = 0;
    await checkRegistry(release, {
      attempts: 3,
      intervalMs: 0,
      fetcher: fakeFetch((url) => {
        if (url.endsWith(".tgz")) return new Response(bytes);
        requests++;
        return Response.json({ versions: requests > 1 ? { [archive.version]: metadata } : {} });
      })
    });
    expect(requests).toBe(2);
    await expect(
      checkRegistry(release, {
        attempts: 1,
        fetcher: fakeFetch((url) =>
          url.endsWith(".tgz")
            ? new Response("tampered")
            : Response.json({ versions: { [archive.version]: metadata } })
        )
      })
    ).rejects.toThrow("integrity");
  });

  test("fails closed on registry authorization errors, missing versions and foreign tarballs", async () => {
    await expect(
      checkRegistry(release, {
        attempts: 1,
        fetcher: fakeFetch(() => new Response(null, { status: 403 }))
      })
    ).rejects.toThrow("403");
    await expect(
      checkRegistry(release, {
        attempts: 1,
        fetcher: fakeFetch(() => new Response(null, { status: 404 }))
      })
    ).rejects.toThrow("propagation");
    await expect(
      checkRegistry(release, {
        attempts: 1,
        fetcher: fakeFetch(() =>
          Response.json({
            versions: {
              [archive.version]: {
                ...metadata,
                dist: { ...metadata.dist, tarball: "https://example.com/archive.tgz" }
              }
            }
          })
        )
      })
    ).rejects.toThrow("origin");
  });

  test("reads JSON tags, retries propagation, and preserves an existing latest", async () => {
    let calls = 0;
    await checkDistTags(
      release,
      { [archive.name]: "0.0.1" },
      {
        attempts: 2,
        intervalMs: 0,
        fetcher: fakeFetch(() =>
          Response.json({
            latest: "0.0.1",
            candidate: archive.version,
            beta: ++calls === 1 ? "old" : archive.version
          })
        )
      }
    );
    expect(calls).toBe(2);
    await expect(
      checkDistTags(
        release,
        { [archive.name]: "0.0.1" },
        {
          attempts: 1,
          fetcher: fakeFetch(() =>
            Response.json({
              latest: archive.version,
              candidate: archive.version,
              beta: archive.version
            })
          )
        }
      )
    ).rejects.toThrow("latest");
    await expect(
      checkDistTags(
        release,
        {},
        {
          attempts: 1,
          fetcher: fakeFetch(() => Response.json({ candidate: "old", beta: archive.version }))
        }
      )
    ).rejects.toThrow("converge");
  });

  test("rejects malformed and unauthorized tag reads", async () => {
    for (const body of [[], null, { beta: 3 }]) {
      await expect(
        readTags(
          archive.name,
          fakeFetch(() => Response.json(body))
        )
      ).rejects.toThrow();
    }
    await expect(
      readTags(
        archive.name,
        fakeFetch(() => new Response("beta: old"))
      )
    ).rejects.toThrow();
    await expect(
      readTags(
        archive.name,
        fakeFetch(() => new Response(null, { status: 401 }))
      )
    ).rejects.toThrow("401");
  });
});
