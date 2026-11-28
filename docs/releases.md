# Preparing package releases

GhostID packages use independent versions managed by Changesets. The reviewed public package list and dependency build order live in `tools/release-packages.ts`. Packing reads each version from its package manifest; the root workspace version is not a release version for all libraries.

## Preparing and verifying artifacts

1. Add a Changeset for changes to public packages. Commit the implementation and dependency lockfile together.
2. When preparing a release, run `bun run version-packages`. This applies pending Changesets and refreshes Bun's lockfile without running install scripts. Review the resulting versions, changelogs, and internal dependency updates.
3. Run `bun install --frozen-lockfile`, `bun run check`, `bun run audit:dependencies`, and `bun run audit:licenses`.
4. Run `bun run check:packages`. This packs all seven libraries, verifies their contents and source metadata, checks that each `workspace:*` dependency became the corresponding package's actual version, and exercises isolated consumers. Their tool versions come from workspace manifests rather than duplicate hard-coded pins.
5. Run the browser and forced-TURN suites, and the macOS Tauri acceptance checks required by `.github/workflows/package-artifacts.yml`.

The artifact workflow labels its upload with the commit SHA. Tarballs under `artifacts/packages` retain each package's own version. A version bump, a prerelease, or a license change does not require editing the packing scripts. Changelogs and a `LICENSE` file are included when present in each package directory. Bun does not automatically inherit a workspace-root license; copy the selected license into each public package when licensing the project.

These commands and workflows only prepare and verify artifacts. They do not publish to npm. Package versions in the working repository remain unchanged until `version-packages` is intentionally run.

## Before enabling publication

The packages currently declare `UNLICENSED`; selecting and supplying the project's license remains a release decision. The verifier compares the packed license with the source declaration rather than forcing `UNLICENSED` forever.

Confirm control of the `@ghostid` npm scope and configure the intended publisher. Each manifest provides repository, package-directory, homepage, and issue metadata. Verify the source repository's visibility and npm provenance requirements before configuring a publishing workflow. Any future publisher should publish the exact verified tarballs in dependency order, with an explicit dist-tag, without rebuilding them.

## Dependency security maintenance

Runtime dependencies and direct development dependencies are pinned. Commit `bun.lock` after updates and run the full audit when checking for lower-severity findings (`bun audit`); the CI gate rejects high and critical findings.

Two root overrides currently apply to the development-only `@vue/test-utils` → `js-beautify` tree: `glob@14.0.2` and `editorconfig@4.0.1`. Upstream ranges otherwise retain vulnerable glob/minimatch versions. The editorconfig override requires Node 22 when executed with Node; the repository's development commands use the pinned Bun runtime. Remove these overrides when upstream dependency ranges include the fixes. They are not dependencies of the published browser libraries.
