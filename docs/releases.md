# Public SDK releases

The current public beta release is **0.1.0-beta.3**, published on 2026-11-28 (America/Boise) through GitHub Actions trusted publishing. Five UI-related packages advance to beta.3; the unchanged core and signaling protocol remain at beta.2. The public source is [ghostdagger-labs/ghost-id](https://github.com/ghostdagger-labs/ghost-id). The release tag `sdk-v0.1.0-beta.3` identifies commit `19d5b4c533cd5398c142062ae3f4157fd7e5677d`. Each package's `beta` and `candidate` tags point to its version below; `latest` remains beta.1 for all seven packages.

| Package                                   | Current beta   | Publication order |
| ----------------------------------------- | -------------- | ----------------- |
| `@ghostdagger/ghostid-signaling-protocol` | `0.1.0-beta.2` | 1                 |
| `@ghostdagger/ghostid-core`               | `0.1.0-beta.2` | 2                 |
| `@ghostdagger/ghostid-ui-contract`        | `0.1.0-beta.3` | 3                 |
| `@ghostdagger/ghostid-kaspa`              | `0.1.0-beta.3` | 4                 |
| `@ghostdagger/ghostid-vue`                | `0.1.0-beta.3` | 5                 |
| `@ghostdagger/ghostid-theme-ghost`        | `0.1.0-beta.3` | 6                 |
| `@ghostdagger/ghostid-theme-orrery`       | `0.1.0-beta.3` | 7                 |

The root, signaling service, example and website remain private package manifests. MIT applies to first-party code; vendored Kaspa and font licenses retain their own notices. The own-code LICENSE is copied into every public package and checked against the root. `PROVENANCE.md` and font notices remain in the archives.

## Beta.3 Prototype v2 release

The [beta.3 GitHub prerelease](https://github.com/ghostdagger-labs/ghost-id/releases/tag/sdk-v0.1.0-beta.3) contains the seven verified archives, `release.json`, and `SHA256SUMS`. [Release run 46227602425](https://github.com/ghostdagger-labs/ghost-id/actions/runs/46227602425) passed all pre-publication gates, published the five updated packages through OIDC, and verified their public archive hashes. Its first fresh npm consumer then encountered stale registry metadata for Orrery, so promotion stopped. [Recovery run 46230091328](https://github.com/ghostdagger-labs/ghost-id/actions/runs/46230091328) reverified the original run, source, archives, published versions and saved tags, passed fresh npm/pnpm registry consumers, and promoted and read back `beta` without repeating any upload. [Main CI 46227576052](https://github.com/ghostdagger-labs/ghost-id/actions/runs/46227576052) passed at the tagged source commit. Core and signaling protocol were verified as dependencies and were not republished.

This release updates the shared copy, Ghost typography, controls, and palette to Prototype v2. Ocean is the default accent; Kaspa, Emerald, and Aqua are the other supported choices. Previous accent values fall back to Ocean. Public component APIs, content overrides, and identity-flow behavior remain compatible. Orrery retains its styling, explicit copy overrides, and documented exact-palette contrast limitations.

Independent registry downloads matched the CI archives. Sigstore verification checked each new provenance signature, certificate identity, and transparency-log proof against the release tag, workflow, run, source commit, and archive digest. The home page's existing `@beta` install command was also tested in a fresh anonymous consumer: it resolves core to beta.2 and the updated Kaspa, Vue, Ghost, and transitive UI contract to beta.3. Its `v0.1 beta` label remains accurate; no version-specific home-page edit is needed.

## Beta.2 trusted-publication record

The [beta.2 GitHub prerelease](https://github.com/ghostdagger-labs/ghost-id/releases/tag/sdk-v0.1.0-beta.2) contains the seven original archives, `release.json`, and `SHA256SUMS`. [Release run 46104086871](https://github.com/ghostdagger-labs/ghost-id/actions/runs/46104086871) passed every verification gate, published all seven packages through OIDC, verified anonymous npm/pnpm registry consumers, and promoted and read back the `beta` tags. All seven trusted publishers were validated by these successful publications. [Main CI 46104074024](https://github.com/ghostdagger-labs/ghost-id/actions/runs/46104074024) also passed at the same source commit.

Independent anonymous registry downloads matched the CI archive hashes. Sigstore verification checked each provenance signature, certificate identity, and transparency-log proof. Every signed statement identified the exact `sdk-v0.1.0-beta.2` tag, `sdk-packages.yml` workflow, release run, source commit, and tested archive digest. npm public metadata identifies GitHub as the trusted publisher for every package.

This release preserves beta.1's public APIs and runtime behavior. Its package versions and changelogs record the move to trusted publishing with provenance, and Changesets now excludes the private website from SDK version bumps.

## Initial beta publication record

The [GitHub prerelease](https://github.com/ghostdagger-labs/ghost-id/releases/tag/sdk-v0.1.0-beta.1) contains the seven original tarballs, `release.json`, and `SHA256SUMS`. All archives came from [release verification run 46098810853](https://github.com/ghostdagger-labs/ghost-id/actions/runs/46098810853), which completed successfully at the tagged source commit. [Main CI 46098759756](https://github.com/ghostdagger-labs/ghost-id/actions/runs/46098759756) also passed, including 45 browser tests, 20 website tests, two forced-TURN tests, and native package-consumer and relaunch acceptance.

All seven versions were bootstrapped locally with npm 11.21.3 under `candidate`, without GitHub OIDC provenance. After public metadata propagated, every downloaded archive matched its recorded integrity. Fresh, credential-free npm and pnpm consumers passed runtime cryptographic checks, declaration and documented-snippet checks, and Vite/Tauri frontend builds. Only then were the seven `beta` tags added and read back.

At beta.1 publication, every package's `beta`, `candidate`, and `latest` tags pointed to `0.1.0-beta.1`. npm assigned `latest` during first publication despite `--tag=candidate`, matching Ghostlink's initial-release behavior. This remains a beta; public installation examples use explicit `@beta` or the exact version. There was no previous stable `latest` to preserve.

The initial bootstrap verified that every package's full public metadata returned 404 before any uploads. npm's separate dist-tags endpoint returned 401 for the unpublished names, so that endpoint was not used to infer first-release tag absence. Subsequent releases use the existing package names and the normal previous-tag guard.

## Versions and release preparation

Versions remain independent under Changesets. The two unpublished development Changesets were consolidated into the seven initial-beta changelogs. `.changeset/pre.json` keeps subsequent Changesets in beta mode; add a Changeset for later changes and run `bun run version-packages`. Review the resulting versions, changelogs, exact internal dependencies and `bun.lock`. Use `bun run changeset pre exit` followed by `bun run version-packages` when deliberately preparing stable releases.

The workflow's `release` input is the identifier for the Git tag and artifact manifest, not a forced version for every package. `packages` is an explicit comma-separated list of package directories (for example `core,kaspa,vue`) or `all` for a release of the complete SDK. Select every changed dependency and dependent required by the version plan. Already-published versions are never silently skipped: publication checks the entire selected set before writing and fails if any version exists. Selected packages must share the release identifier's channel (`alpha`, `beta`, `rc`, or stable `latest`). Unselected packages must already be available at their manifest versions for the post-publication consumers to install.

## Local review

Use Bun 1.4.2, Node 24, npm 11.21.3 and pnpm 11.7.0 for release verification. Keep Bun as the workspace package manager; npm and pnpm are isolated consumer/publisher tools.

```sh
bun install --frozen-lockfile
bun run check
bun run audit:dependencies
bun run audit:licenses
bun run check:packages
bun run verify:packages --manager=both
bun run test:browser
bun run test:website:browser
bun run test:integration
bun run test:tauri:rust
GHOSTID_VERIFY_NATIVE_TAURI=1 bun run verify:packages
bun run test:tauri:smoke
bun run release:prepare --release 0.1.0-beta.3 --packages ui-contract,kaspa,vue,theme-ghost,theme-orrery
bun run release:dry-run --release 0.1.0-beta.3
```

Visual baseline jobs run on macOS 15 because the reviewed workbench snapshots are Chromium/macOS baselines. Functional browser coverage still includes Chromium, Firefox and WebKit; forced-TURN runs on Linux. Do not rename macOS screenshots to Linux names or automatically accept new snapshots to make CI green.

`check:packages` builds and packs all seven libraries. `verify:packages` tests existing archives without repacking. It verifies exports, metadata, actual workspace versions, license inclusion, the vendored WASM hashes, runtime Argon2/Kaspa known-answer tests, declarations, documented snippets and the complete Vite/Tauri consumer. `--manager=both` repeats runtime/declaration/build checks with npm and pnpm. `--registry` installs exact registry versions with no local overrides. Every consumer uses fresh caches, stores and empty npm configuration; publisher credentials are not inherited.

`release:prepare` records source revision, source cleanliness, selected packages, archive file lists, SHA-512 integrity and `SHA256SUMS`. It repacks into a temporary directory and compares the bytes with the already-tested archives; it never replaces them. `release:verify` checks the existing manifest and archives. Dirty-checkout artifacts are useful for review but cannot be published by the workflow. Rebuild from the reviewed clean commit for an actual release.

## GitHub workflow

`.github/workflows/sdk-packages.yml` is manual-only. Pushes and tags never publish automatically; `publish` defaults to false. Its reusable `package-artifacts.yml` runs all existing gates, including forced-TURN, browser/website, native Tauri acceptance, npm/pnpm consumers and the publication dry run. It uploads seven tarballs, `release.json` and `SHA256SUMS` as `ghostid-npm-tarballs-COMMIT_SHA`.

For verification only, dispatch from the reviewed branch with `publish: false`, `release: 0.1.0-beta.3`, and `packages: ui-contract,kaspa,vue,theme-ghost,theme-orrery`. Substitute the intended release identifier and changed package selection for future versions. The workflow must first be present on the default branch for manual dispatch.

After review and the one-time bootstrap below, create `sdk-vRELEASE` at the exact clean commit, select that tag, and dispatch with `publish: true`. The Ubuntu publishing job downloads the verified artifacts without installing workspace dependencies or rebuilding. It validates repository, public-source status, tag, commit, selected package set, metadata and checksums. Only publication and explicit recovery jobs receive `id-token: write` in the `npm-release` environment.

It publishes selected packages in dependency order under `candidate`, waits for anonymous install metadata and matching downloaded archives, runs fresh npm/pnpm registry consumers, then promotes each selected package to its version's channel. It reads back tags through npm's JSON endpoint with bounded propagation retries, preserving any pre-existing `latest` during prereleases. `previous-tags.json` is saved even when a publishing step fails. No long-lived npm write token belongs in GitHub.

## One-time bootstrap and account setup

For the initial release, `viktor.albus` refreshed the npm login, verified ownership of `ghostdagger`, and authenticated publication with a security key. The reviewed source repository is public and the GitHub `npm-release` environment exists. For future releases, verify current authorization and environment settings; dry runs alone do not prove publishing authorization.

npm requires a package to exist before configuring its trusted publisher. As with Ghostlink, bootstrap the first real beta locally from the exact CI-verified artifacts in a clean checkout of their release tag. Do not create placeholder versions. Verify `release.json`, its source SHA and `SHA256SUMS` first:

```sh
bun run release:verify --release 0.1.0-beta.1
npm login --registry=https://registry.npmjs.org/
```

Publish each selected tarball in the order above, substituting its full filename:

```sh
npm publish ./artifacts/packages/ghostdagger-ghostid-signaling-protocol-0.1.0-beta.1.tgz --registry=https://registry.npmjs.org/ --access=public --tag=candidate --ignore-scripts --provenance=false
```

The local bootstrap has no GitHub provenance. After all seven publications, run:

```sh
bun run release:registry --release 0.1.0-beta.1
bun run verify:packages --registry --manager=both
```

Only after consumer checks pass, promote each package using `npm dist-tag add PACKAGE@0.1.0-beta.1 beta --registry=https://registry.npmjs.org/`, and inspect all tags. On a package's first publication npm can also assign `latest` despite `--tag=candidate`, as happened with Ghostlink; explicitly document and verify that state. Later betas must preserve an existing stable `latest`. `candidate` is publicly installable and is not a private staging area.

All seven packages have a GitHub Actions trusted publisher configured with these fields:

| Setting             | Value                                   |
| ------------------- | --------------------------------------- |
| Label               | `GhostID SDK releases`                  |
| GitHub organization | `ghostdagger-labs`                      |
| Repository          | `ghost-id`                              |
| Workflow filename   | `sdk-packages.yml`                      |
| Environment         | `npm-release`                           |
| Allowed actions     | Direct `npm publish` and `npm dist-tag` |

All seven connections were saved and their fields and permissions read back on 2026-11-27 (America/Boise). npm also grants `npm stage publish` automatically. The GitHub `npm-release` environment exists, the publishing job uses `id-token: write`, and neither repository nor environment secrets contain a stored npm token. The workflow pins npm 11.21.3 for OIDC publication and tag management. Future releases use the manual `sdk-packages.yml` dispatch on their reviewed release tag with `publish: true`.

The connections were **validated by the successful beta.2 GitHub Actions publications** on 2026-11-27 (America/Boise). The initial validation deadlines no longer apply to these validated connections. Subsequent releases can publish and promote tags through the same workflow without individual npm security-key prompts.

| Package settings                                                                                   | Validated version |
| -------------------------------------------------------------------------------------------------- | ----------------- |
| [Core](https://www.npmjs.com/package/@ghostdagger/ghostid-core/access)                             | `0.1.0-beta.2`    |
| [Signaling protocol](https://www.npmjs.com/package/@ghostdagger/ghostid-signaling-protocol/access) | `0.1.0-beta.2`    |
| [UI contract](https://www.npmjs.com/package/@ghostdagger/ghostid-ui-contract/access)               | `0.1.0-beta.2`    |
| [Kaspa](https://www.npmjs.com/package/@ghostdagger/ghostid-kaspa/access)                           | `0.1.0-beta.2`    |
| [Vue](https://www.npmjs.com/package/@ghostdagger/ghostid-vue/access)                               | `0.1.0-beta.2`    |
| [Ghost theme](https://www.npmjs.com/package/@ghostdagger/ghostid-theme-ghost/access)               | `0.1.0-beta.2`    |
| [Orrery theme](https://www.npmjs.com/package/@ghostdagger/ghostid-theme-orrery/access)             | `0.1.0-beta.2`    |

Use the calling workflow filename above, not `package-artifacts.yml`. npm 11.21.3 supports OIDC for publication and tag management. For new or replacement connections, configure trust near the next legitimate release, check the displayed validation deadline, and recreate expired connections. Saving settings is not proof of successful OIDC publication. Do not republish an existing version merely to validate trust. Subsequent workflow releases generate provenance automatically; verify the attestation's repository, source commit and archive digest.

## Partial releases and recovery

Publication and tag promotion are not atomic across seven packages. On any failure, inspect all versions, archive integrity and tags before proceeding. Do not blindly rerun, auto-skip existing versions, delete releases, or move an existing release tag. Corrected artifacts need new versions; recovery of unchanged artifacts requires separately verifying their identity. The explicit selection mechanism is for a reviewed version plan, not an automatic partial-failure workaround.

For a beta where every selected version was uploaded but promotion stopped, the same workflow supports an explicit `recover_run` input. Dispatch from `main` with the original release identifier, exact package selection, `publish: true`, and original failed run ID. Recovery requires that run's successful verification jobs, unchanged tagged source, original archives and `previous-tags.json`, and matching public downloads. It refuses a different candidate, changed latest tag, or beta downgrade. Fresh anonymous npm/pnpm consumers must pass before OIDC tag promotion; recovery contains no package-upload step. Registry consumers use bounded retries to tolerate metadata propagation. Do not use this path for missing or altered published archives.

After registry checks and promotion pass, create the GitHub release with the original tarballs, `release.json`, `SHA256SUMS`, and release notes. Mark beta releases as prereleases and retain the Orrery exact-palette contrast caveat. Keep public installation examples on an explicit beta/version until a stable release is intended.

## Dependency maintenance

Runtime and direct development dependencies are pinned. Commit lockfile changes with manifest updates. The high/critical advisory gate is `bun run audit:dependencies`; use `bun audit` for all severities. The development-only `@vue/test-utils` → `js-beautify` tree still uses `glob@14.0.2` and `editorconfig@4.0.1` overrides; remove them when upstream ranges include the fixes. They are not published browser runtime dependencies.

References: [Ghostlink publishing pattern](https://github.com/ghostdagger-labs/ghostlink/blob/main/docs/releases/publishing.md), [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/), [npm trust prerequisites](https://docs.npmjs.com/cli/v11/commands/npm-trust/), [npm provenance](https://docs.npmjs.com/generating-provenance-statements/).
