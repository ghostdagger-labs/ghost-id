import { createHash } from "node:crypto";
import { cp, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { loadReleasePackages, verifyReleaseManifest } from "./release-packages.js";
import { runTauriNativeAcceptance } from "./tauri-acceptance-runner.js";

interface PackageExpectation {
  readonly required: readonly string[];
  readonly exportKeys: readonly string[];
  readonly manifestFiles: readonly string[];
  readonly publicSurfaceFiles: readonly string[];
  readonly sideEffects?: boolean | readonly string[];
  readonly forbiddenPaths?: readonly RegExp[];
  readonly forbiddenPublicSurface: readonly RegExp[];
}

interface PackageManifest {
  readonly name?: string;
  readonly version?: string;
  readonly license?: string;
  readonly repository?: unknown;
  readonly homepage?: string;
  readonly bugs?: unknown;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly private?: boolean;
  readonly type?: string;
  readonly files?: readonly string[];
  readonly main?: string;
  readonly types?: string;
  readonly style?: string;
  readonly sideEffects?: boolean | readonly string[];
  readonly exports?: unknown;
  readonly scripts?: Readonly<Record<string, string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly engines?: Readonly<Record<string, string>>;
  readonly publishConfig?: {
    readonly access?: string;
    readonly registry?: string;
    readonly tag?: string;
  };
}

const root = fileURLToPath(new URL("..", import.meta.url));
const artifacts = join(root, "artifacts", "packages");
const registryConsumer = process.argv.includes("--registry");
const managerArg = process.argv.find((arg) => arg.startsWith("--manager="))?.split("=")[1] ?? "bun";
if (!["bun", "npm", "pnpm", "all", "both"].includes(managerArg))
  throw new Error("Unknown consumer manager.");
const managers =
  managerArg === "all"
    ? ["bun", "npm", "pnpm"]
    : managerArg === "both"
      ? ["npm", "pnpm"]
      : [managerArg];
for (const arg of process.argv.slice(2)) {
  if (arg !== "--registry" && !arg.startsWith("--manager="))
    throw new Error(`Unknown option: ${arg}`);
}
let consumerManager = "bun";
const tauriExample = join(root, "examples", "tauri-vue");

const expectations: Readonly<Record<string, PackageExpectation>> = Object.freeze({
  "@ghostdagger/ghostid-core": {
    required: [
      "package/package.json",
      "package/README.md",
      "package/dist/index.js",
      "package/dist/index.d.ts",
      "package/dist/crypto/argon2.worker.js",
      "package/dist/crypto/argon2.worker.d.ts"
    ],
    exportKeys: [".", "./argon2-worker"],
    manifestFiles: ["dist", "README.md", "CHANGELOG.md", "LICENSE"],
    publicSurfaceFiles: ["package/dist/index.js", "package/dist/index.d.ts"],
    forbiddenPublicSurface: [
      /decryptKeystoreV1/u,
      /encryptKeystoreV1/u,
      /entropyFromMnemonic/u,
      /mnemonicFromEntropy/u,
      /privateKey\s*:/u
    ]
  },
  "@ghostdagger/ghostid-kaspa": {
    required: [
      "package/package.json",
      "package/README.md",
      "package/dist/index.js",
      "package/dist/index.d.ts",
      "package/dist/presentation.js",
      "package/dist/presentation.d.ts",
      "package/vendor/kaspa.js",
      "package/vendor/kaspa.d.ts",
      "package/vendor/kaspa_bg.wasm",
      "package/vendor/kaspa_bg.wasm.d.ts",
      "package/vendor/LICENSE",
      "package/vendor/README.md",
      "package/PROVENANCE.md"
    ],
    exportKeys: [".", "./presentation", "./wasm"],
    manifestFiles: ["dist", "vendor", "PROVENANCE.md", "README.md", "CHANGELOG.md", "LICENSE"],
    publicSurfaceFiles: ["package/dist/index.d.ts"],
    forbiddenPublicSurface: [/privateKey\s*:/u]
  },
  "@ghostdagger/ghostid-signaling-protocol": {
    required: [
      "package/package.json",
      "package/README.md",
      "package/dist/index.js",
      "package/dist/index.d.ts"
    ],
    exportKeys: ["."],
    manifestFiles: ["dist", "README.md", "CHANGELOG.md", "LICENSE"],
    publicSurfaceFiles: ["package/dist/index.js", "package/dist/index.d.ts"],
    forbiddenPublicSurface: []
  },
  "@ghostdagger/ghostid-ui-contract": {
    required: [
      "package/package.json",
      "package/README.md",
      "package/dist/index.js",
      "package/dist/index.d.ts"
    ],
    exportKeys: ["."],
    manifestFiles: ["dist", "README.md", "CHANGELOG.md", "LICENSE"],
    publicSurfaceFiles: ["package/dist/index.js", "package/dist/index.d.ts"],
    forbiddenPublicSurface: []
  },
  "@ghostdagger/ghostid-vue": {
    required: [
      "package/package.json",
      "package/README.md",
      "package/dist/index.js",
      "package/dist/index.d.ts"
    ],
    exportKeys: ["."],
    manifestFiles: ["dist", "README.md", "CHANGELOG.md", "LICENSE"],
    publicSurfaceFiles: ["package/dist/index.js", "package/dist/index.d.ts"],
    forbiddenPaths: [/\.css$/u],
    forbiddenPublicSurface: []
  },
  "@ghostdagger/ghostid-theme-ghost": {
    required: [
      "package/package.json",
      "package/README.md",
      "package/dist/index.js",
      "package/dist/index.d.ts",
      "package/dist/theme.css",
      "package/dist/fonts/source-sans-3-latin-400-700.woff2",
      "package/dist/fonts/ibm-plex-mono-latin-400.woff2",
      "package/dist/fonts/ibm-plex-mono-latin-500.woff2",
      "package/dist/fonts/ibm-plex-mono-latin-600.woff2",
      "package/licenses/source-sans-3-OFL.txt",
      "package/licenses/ibm-plex-mono-OFL.txt"
    ],
    exportKeys: [".", "./theme.css"],
    manifestFiles: ["dist", "licenses", "README.md", "CHANGELOG.md", "LICENSE"],
    publicSurfaceFiles: [
      "package/dist/index.js",
      "package/dist/index.d.ts",
      "package/dist/theme.css"
    ],
    sideEffects: ["**/*.css"],
    forbiddenPublicSurface: [/https?:\/\//u, /@import\s+url/u]
  },
  "@ghostdagger/ghostid-theme-orrery": {
    required: [
      "package/package.json",
      "package/README.md",
      "package/dist/index.js",
      "package/dist/index.d.ts",
      "package/dist/theme.css",
      "package/dist/fonts/geist-latin-300-700.woff2",
      "package/dist/fonts/geist-mono-latin-400-500.woff2",
      "package/licenses/geist-OFL.txt",
      "package/licenses/geist-mono-OFL.txt",
      "package/dist/fonts/source-sans-3-latin-400-700.woff2",
      "package/dist/fonts/ibm-plex-mono-latin-400.woff2",
      "package/dist/fonts/ibm-plex-mono-latin-500.woff2",
      "package/dist/fonts/ibm-plex-mono-latin-600.woff2",
      "package/licenses/source-sans-3-OFL.txt",
      "package/licenses/ibm-plex-mono-OFL.txt"
    ],
    exportKeys: [".", "./theme.css"],
    manifestFiles: ["dist", "licenses", "README.md", "CHANGELOG.md", "LICENSE"],
    publicSurfaceFiles: [
      "package/dist/index.js",
      "package/dist/index.d.ts",
      "package/dist/theme.css"
    ],
    sideEffects: ["**/*.css"],
    forbiddenPublicSurface: [/https?:\/\//u, /@import\s+url/u]
  }
});

const releasePackages = await loadReleasePackages(root);
const releasesByName = new Map(releasePackages.map((release) => [release.name, release]));

const archives = (await readdir(artifacts))
  .filter((entry) => entry.endsWith(".tgz"))
  .map((entry) => join(artifacts, entry));

if (archives.length !== Object.keys(expectations).length) {
  throw new Error(
    `Expected ${Object.keys(expectations).length} package archives, found ${archives.length}.`
  );
}

const archivesByPackage = new Map<string, string>();
const manifestsByPackage = new Map<string, PackageManifest>();

for (const [packageName, expectation] of Object.entries(expectations)) {
  const release = releasesByName.get(packageName);
  if (!release) throw new Error(`Missing source manifest for ${packageName}.`);
  const archive = join(artifacts, release.archive);
  if (!archives.includes(archive)) throw new Error(`Missing archive ${release.archive}.`);

  const listing = (await runTar(["-tzf", archive])).trim().split("\n");
  const manifest = JSON.parse(
    await runTar(["-xOzf", archive, "package/package.json"])
  ) as PackageManifest;

  verifyReleaseManifest(release, manifest, releasePackages);
  if (
    (await runTar(["-xOzf", archive, "package/LICENSE"])) !==
    (await readFile(join(root, "LICENSE"), "utf8"))
  )
    throw new Error(`${packageName} license differs from the project license.`);
  verifyArchive(packageName, expectation, archive, listing, manifest);
  await verifyExactArchiveListing(packageName, listing);
  await verifyPublicSurface(expectation, archive);
  if (packageName === "@ghostdagger/ghostid-kaspa") await verifyKaspaProvenance(archive);

  archivesByPackage.set(packageName, archive);
  manifestsByPackage.set(packageName, manifest);
}

await verifyTauriPublicImports(manifestsByPackage);
await verifyCleanConsumers(archivesByPackage);

console.log(
  `Verified ${archives.length} GhostID npm tarballs and ${registryConsumer ? "registry" : "archive"} consumers (${managers.join(", ")})${process.env.GHOSTID_VERIFY_NATIVE_TAURI === "1" ? " including its native host" : ""}.`
);

function verifyArchive(
  packageName: string,
  expectation: PackageExpectation,
  archive: string,
  listing: readonly string[],
  manifest: PackageManifest
): void {
  for (const required of expectation.required) {
    if (!listing.includes(required))
      throw new Error(`${basename(archive)} is missing ${required}.`);
  }

  for (const forbiddenPath of expectation.forbiddenPaths ?? []) {
    if (listing.some((entry) => forbiddenPath.test(entry))) {
      throw new Error(`${basename(archive)} contains forbidden path matching ${forbiddenPath}.`);
    }
  }

  if (
    listing.some((entry) =>
      /(?:^|\/)(?:test|tests|src|node_modules|\.env|tsconfig(?:\.[^/]+)?\.json)(?:\/|$)/u.test(
        entry
      )
    )
  ) {
    throw new Error(
      `${basename(archive)} contains source, tests, dependencies, environment files, or build configuration.`
    );
  }

  if (manifest.private === true || manifest.type !== "module") {
    throw new Error(`${basename(archive)} is private or is not strict ESM.`);
  }
  if (
    manifest.engines?.bun !== ">=1.4.2" ||
    manifest.engines.node !== ">=20.19" ||
    manifest.publishConfig?.access !== "public" ||
    manifest.publishConfig.registry !== "https://registry.npmjs.org/" ||
    manifest.publishConfig.tag !== "candidate" ||
    manifest.license !== "MIT"
  ) {
    throw new Error(`${basename(archive)} has incomplete engine or publish metadata.`);
  }
  if (!manifest.scripts?.prepack) {
    throw new Error(`${basename(archive)} does not define a prepack build gate.`);
  }

  if (
    expectation.sideEffects !== undefined &&
    JSON.stringify(manifest.sideEffects) !== JSON.stringify(expectation.sideEffects)
  ) {
    throw new Error(
      `${basename(archive)} sideEffects must be exactly ${JSON.stringify(expectation.sideEffects)}; received ${JSON.stringify(manifest.sideEffects)}.`
    );
  }

  const declaredFiles = [...(manifest.files ?? [])].sort();
  const expectedFiles = [...expectation.manifestFiles].sort();
  if (JSON.stringify(declaredFiles) !== JSON.stringify(expectedFiles)) {
    throw new Error(
      `${basename(archive)} files must be exactly ${expectedFiles.join(", ")}; received ${declaredFiles.join(", ")}.`
    );
  }

  verifyExports(packageName, expectation, listing, manifest);
}

async function verifyExactArchiveListing(
  packageName: string,
  listing: readonly string[]
): Promise<void> {
  const allowed = new Set([
    "package/package.json",
    "package/README.md",
    "package/LICENSE",
    "package/CHANGELOG.md"
  ]);
  const directory = packageName.slice("@ghostdagger/ghostid-".length);
  const packageDirectory = join(root, "packages", directory);
  for (const document of ["CHANGELOG.md", "LICENSE"]) {
    if (await Bun.file(join(packageDirectory, document)).exists()) {
      allowed.add(`package/${document}`);
    }
  }
  const sourceRoot = join(packageDirectory, "src");
  for (const source of await walkFiles(sourceRoot)) {
    if (!source.endsWith(".ts") || source.endsWith(".d.ts")) continue;
    const stem = relative(sourceRoot, source).slice(0, -3);
    for (const suffix of [".js", ".js.map", ".d.ts", ".d.ts.map"]) {
      allowed.add(`package/dist/${stem}${suffix}`);
    }
  }
  if (packageName.startsWith("@ghostdagger/ghostid-theme-")) {
    for (const path of expectations[packageName]!.required) allowed.add(path);
  }

  if (packageName === "@ghostdagger/ghostid-kaspa") {
    for (const path of [
      "package/PROVENANCE.md",
      "package/vendor/kaspa.js",
      "package/vendor/kaspa.d.ts",
      "package/vendor/kaspa_bg.wasm",
      "package/vendor/kaspa_bg.wasm.d.ts",
      "package/vendor/README.md",
      "package/vendor/LICENSE"
    ]) {
      allowed.add(path);
    }
  }

  const actual = [...listing].sort();
  const expected = [...allowed].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    const unexpected = actual.filter((path) => !allowed.has(path));
    const missing = expected.filter((path) => !listing.includes(path));
    throw new Error(
      `${packageName} archive listing differs from build outputs` +
        `${unexpected.length ? `; unexpected: ${unexpected.join(", ")}` : ""}` +
        `${missing.length ? `; missing: ${missing.join(", ")}` : ""}.`
    );
  }
}

function verifyExports(
  packageName: string,
  expectation: PackageExpectation,
  listing: readonly string[],
  manifest: PackageManifest
): void {
  if (
    !manifest.exports ||
    typeof manifest.exports !== "object" ||
    Array.isArray(manifest.exports)
  ) {
    throw new Error(`${packageName} must declare an explicit exports map.`);
  }

  const exportsMap = manifest.exports as Readonly<Record<string, unknown>>;
  const actualKeys = Object.keys(exportsMap).sort();
  const expectedKeys = [...expectation.exportKeys].sort();
  if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
    throw new Error(
      `${packageName} exports changed: expected ${expectedKeys.join(", ")}, received ${actualKeys.join(", ")}.`
    );
  }

  const targets = [
    ...collectExportTargets(manifest.exports),
    ...[manifest.main, manifest.types, manifest.style].filter(
      (target): target is string => typeof target === "string"
    )
  ];
  for (const target of new Set(targets)) {
    if (!target.startsWith("./") || target.includes("*")) {
      throw new Error(`${packageName} has a non-explicit package target ${target}.`);
    }
    const archivedTarget = `package/${target.slice(2)}`;
    if (!listing.includes(archivedTarget)) {
      throw new Error(`${packageName} target ${target} is missing from its archive.`);
    }
  }

  if (!manifest.main || !manifest.types) {
    throw new Error(`${packageName} must expose both ESM main and declaration entry points.`);
  }
  if (
    packageName.startsWith("@ghostdagger/ghostid-theme-") &&
    manifest.style !== "./dist/theme.css"
  ) {
    throw new Error(`${packageName} must expose its complete stylesheet through style.`);
  }
}

function collectExportTargets(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(collectExportTargets);
  if (value && typeof value === "object") {
    return Object.values(value as Readonly<Record<string, unknown>>).flatMap(collectExportTargets);
  }
  throw new Error("Package exports may contain only strings, arrays, and condition objects.");
}

async function verifyPublicSurface(
  expectation: PackageExpectation,
  archive: string
): Promise<void> {
  const combined = (
    await Promise.all(
      expectation.publicSurfaceFiles.map((entry) => runTar(["-xOzf", archive, entry]))
    )
  ).join("\n");
  for (const forbidden of expectation.forbiddenPublicSurface) {
    if (forbidden.test(combined)) {
      throw new Error(`${basename(archive)} exposes forbidden content matching ${forbidden}.`);
    }
  }
}

async function verifyKaspaProvenance(archive: string): Promise<void> {
  const provenance = await runTar(["-xOzf", archive, "package/PROVENANCE.md"]);
  const expectedReleaseDigest = "7eaffac9cd920ef2fdf540c6e10f2a2b7761170ebc62ec57dfa0f71c64567a71";
  const vendoredDigests = Object.freeze({
    "kaspa.js": "82202df28a83b6da08a4fa4a9184b9ad4ef0185d9d9df333544cf7c17013daca",
    "kaspa.d.ts": "79bdaf74a3b30ae6ba26e4a9ac48acdcab22cc4a8ad4a18351b0ab7c20557f9a",
    "kaspa_bg.wasm": "5f90736c80721027ecea1a51509005ebb37a434857fb4882ff03b20b24b923a9",
    "kaspa_bg.wasm.d.ts": "69ea09e735bcde7357caaffa34317a22f23f447630853e6f36a396f6c333cfb6",
    LICENSE: "fb06b99a835c4cdade7f2f180fd87c0198d552cf1e0cd14c34716411b009a92f",
    "README.md": "1de8298e80ff6ac1e3b1549f6e5e01534ad624722f273c0ce6302ee5b20db7fd"
  });
  if (!provenance.includes(expectedReleaseDigest)) {
    throw new Error("Kaspa provenance does not bind the upstream release archive.");
  }
  for (const [file, expectedDigest] of Object.entries(vendoredDigests)) {
    const bytes = await runTarBytes(["-xOzf", archive, `package/vendor/${file}`]);
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (digest !== expectedDigest) throw new Error(`Kaspa ${file} digest mismatch: ${digest}.`);
    if (!provenance.includes(expectedDigest)) {
      throw new Error(`Kaspa provenance does not bind vendor/${file}.`);
    }
  }
}

async function verifyTauriPublicImports(
  manifests: ReadonlyMap<string, PackageManifest>
): Promise<void> {
  const sourceFiles = await walkFiles(join(tauriExample, "src"));
  sourceFiles.push(join(tauriExample, "vite.config.ts"));
  const imports = new Set<string>();
  const importPattern =
    /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)(["'])(@ghostdagger\/ghostid-[a-z0-9-]+(?:\/[^"'\\\s)]+)?)\1/gu;

  for (const file of sourceFiles) {
    const source = await readFile(file, "utf8");
    for (const match of source.matchAll(importPattern)) {
      const specifier = match[2];
      if (specifier) imports.add(specifier);
    }
  }

  if (imports.size === 0) throw new Error("The Tauri example does not exercise GhostID packages.");

  for (const specifier of imports) {
    const parsed = /^(@ghostdagger\/ghostid-[^/]+)(\/.*)?$/u.exec(specifier);
    if (!parsed?.[1]) throw new Error(`Unable to parse GhostID import ${specifier}.`);
    const packageName = parsed[1];
    const subpath = parsed[2] ? `.${parsed[2]}` : ".";
    const manifest = manifests.get(packageName);
    if (!manifest) throw new Error(`The Tauri example imports non-release package ${packageName}.`);
    const exportsMap = manifest.exports as Readonly<Record<string, unknown>>;
    if (!Object.hasOwn(exportsMap, subpath)) {
      throw new Error(
        `The Tauri example imports undeclared entry ${specifier}; ${packageName} does not export ${subpath}.`
      );
    }
  }

  console.log(`Validated ${imports.size} declared GhostID imports in the Tauri example.`);
}

async function verifyCleanConsumers(archivesByPackage: ReadonlyMap<string, string>): Promise<void> {
  const temporaryRoot = await mkdtemp(join(tmpdir(), "ghostid-package-check-"));
  try {
    for (const manager of managers) {
      consumerManager = manager;
      await verifyBunConsumer(join(temporaryRoot, `${manager}-consumer`), archivesByPackage);
      await verifyViteTauriConsumer(
        join(temporaryRoot, `${manager}-vite-tauri-consumer`),
        archivesByPackage
      );
    }
  } finally {
    if (process.env.GHOSTID_KEEP_PACKAGE_FIXTURES === "1") {
      console.log(`Kept package fixtures at ${temporaryRoot}.`);
    } else {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }
}

async function verifyBunConsumer(
  fixture: string,
  archivesByPackage: ReadonlyMap<string, string>
): Promise<void> {
  await mkdir(fixture, { recursive: true });
  const rootManifest = (await Bun.file(join(root, "package.json")).json()) as PackageManifest;
  await writeJson(join(fixture, "package.json"), {
    name: "ghostid-clean-bun-consumer",
    private: true,
    type: "module",
    scripts: {
      smoke: `${consumerManager === "bun" ? "bun" : "node"} ./smoke.mjs`,
      "check:types": "tsc -p tsconfig.json"
    },
    dependencies: await fixtureDependencies(archivesByPackage),
    ...(!registryConsumer && consumerManager !== "pnpm"
      ? { overrides: fixtureOverrides(archivesByPackage) }
      : {}),
    devDependencies: {
      typescript: rootManifest.devDependencies!.typescript
    }
  });
  await writeJson(join(fixture, "tsconfig.json"), {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      lib: ["ES2022", "DOM", "DOM.Iterable"],
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      verbatimModuleSyntax: true,
      skipLibCheck: false,
      noEmit: true,
      types: []
    },
    include: ["consumer.ts"]
  });
  await writeFile(
    join(fixture, "smoke.mjs"),
    `import { readFile, access } from "node:fs/promises";
import {
  GHOST_ID_ERROR_CODES,
  MemoryIdentityStore,
  createDefaultArgon2idDeriver,
  createGhostId,
  deriveIdentityMaterial
} from "@ghostdagger/ghostid-core";
import { KASPA_MAINNET, KaspaAdapter, initializeKaspa } from "@ghostdagger/ghostid-kaspa";
import { kaspaContent } from "@ghostdagger/ghostid-kaspa/presentation";
import {
  PairingLinkPayloadSchema,
  decodePairingLink,
  encodePairingLink
} from "@ghostdagger/ghostid-signaling-protocol";
import { ghostTheme } from "@ghostdagger/ghostid-theme-ghost";
import { orreryTheme } from "@ghostdagger/ghostid-theme-orrery";
import { mergeGhostIdContent } from "@ghostdagger/ghostid-ui-contract";
import { GhostIdProvider, GhostIdExperience, useGhostIdExperience, resolveGhostIdUiConfig } from "@ghostdagger/ghostid-vue";

const identity = deriveIdentityMaterial(
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"
);
if (!identity.id.startsWith("identity_") || identity.id.length !== 73) {
  throw new Error("Core identity derivation failed from the installed tarball.");
}

// Execute the packaged Argon2 implementation, including its module-worker
// entry when the consumer runtime provides Worker.
const password = new TextEncoder().encode("package-consumer-password");
const salt = Uint8Array.from({ length: 16 }, (_, index) => index);
const derivedKey = await createDefaultArgon2idDeriver().deriveKey(password, salt, {
  memKiB: 19_456,
  iterations: 2,
  parallelism: 1
});
const derivedKeyHex = Array.from(derivedKey, (byte) => byte.toString(16).padStart(2, "0")).join("");
if (derivedKeyHex !== "8be48fbc0a47a3f531b73a33b0f43ce5b737d5486fa5fe26771d1050d711b5f6") {
  throw new Error("Packaged Argon2 failed its clean-consumer KAT.");
}
password.fill(0);
salt.fill(0);
derivedKey.fill(0);

// Load the exact packaged WASM asset, then exercise the public Kaspa adapter
// against the published all-zero-entropy KAT.
const kaspaWasmUrl = import.meta.resolve("@ghostdagger/ghostid-kaspa/wasm");
const kaspaWasm = await readFile(new URL(kaspaWasmUrl));
await initializeKaspa({ wasmModule: kaspaWasm });
const entropy = new Uint8Array(16);
const secret = { bytes: entropy, dispose: () => entropy.fill(0) };
const address = await new KaspaAdapter(KASPA_MAINNET).deriveAddress(secret);
secret.dispose();
if (address !== "kaspa:qqd6e65yefepe9wk0m9vuxdufxd80sphy67gwwd0vdaumzdt4tc9s3qt0lqeh") {
  throw new Error(\`Packaged Kaspa WASM returned an unexpected KAT address: \${address}\`);
}

const runtimeExports = [
  GHOST_ID_ERROR_CODES,
  MemoryIdentityStore,
  createGhostId,
  KASPA_MAINNET,
  KaspaAdapter,
  initializeKaspa,
  kaspaContent,
  PairingLinkPayloadSchema,
  decodePairingLink,
  encodePairingLink,
  ghostTheme,
  mergeGhostIdContent,
  GhostIdProvider,
  GhostIdExperience,
  useGhostIdExperience,
  resolveGhostIdUiConfig
];
if (runtimeExports.some((value) => value === undefined)) {
  throw new Error("A documented runtime export is missing.");
}

for (const specifier of [
  "@ghostdagger/ghostid-core/argon2-worker",
  "@ghostdagger/ghostid-kaspa/presentation",
  "@ghostdagger/ghostid-kaspa/wasm",
  "@ghostdagger/ghostid-ui-contract",
  "@ghostdagger/ghostid-theme-ghost",
  "@ghostdagger/ghostid-theme-ghost/theme.css",
  "@ghostdagger/ghostid-theme-orrery",
  "@ghostdagger/ghostid-theme-orrery/theme.css"
]) {
  const resolved = import.meta.resolve(specifier);
  const file = resolved.startsWith("file:") ? new URL(resolved) : resolved;
  if (!resolved) {
    throw new Error(\`Unable to resolve packaged asset \${specifier}.\`);
  }
  await access(file);
}

if (orreryTheme.id !== "orrery" || mergeGhostIdContent([orreryTheme.content]).copy.strings.welcomeTitle !== "Set up your GhostID.") {
  throw new Error("Orrery theme content is missing from the installed package.");
}
const client = createGhostId({
  appId: "com.example.packaged-experience",
  adapters: [new KaspaAdapter(KASPA_MAINNET)],
  defaultChainId: KASPA_MAINNET,
  store: new MemoryIdentityStore(),
  wordCount: 24
});
const journey = client.createExperience();
await journey.start();
if (journey.snapshot().route !== "welcome") throw new Error("Packaged access did not resolve.");
await journey.send({ type: "continue" });
await journey.send({ type: "choose", intent: "create" });
const flow = journey.getActiveFlow();
if (flow?.kind !== "create" || flow.controller.snapshot().wordCount !== 24) {
  throw new Error("Packaged experience did not use the configured create flow.");
}
await journey.send({ type: "cancel" });
await journey.dispose();
if (client.snapshot().status !== "ready") throw new Error("Closing an experience disposed its client.");
client.dispose();
console.log("Clean ESM runtime smoke passed.");
`,
    "utf8"
  );
  await writeFile(
    join(fixture, "consumer.ts"),
    `import {
  MemoryIdentityStore,
  createGhostId,
  deriveIdentityMaterial,
  type BlockchainAdapter,
  type GhostIdConfig,
  type GhostIdErrorCode,
  type SecretInput
} from "@ghostdagger/ghostid-core";
import type * as Argon2WorkerEntry from "@ghostdagger/ghostid-core/argon2-worker";
import {
  KASPA_MAINNET,
  KaspaAdapter,
  initializeKaspa,
  type KaspaChainId
} from "@ghostdagger/ghostid-kaspa";
import { kaspaContent } from "@ghostdagger/ghostid-kaspa/presentation";
import {
  PairingLinkPayloadSchema,
  encodePairingLink,
  type PairingLinkPayload
} from "@ghostdagger/ghostid-signaling-protocol";
import { ghostTheme } from "@ghostdagger/ghostid-theme-ghost";
import { orreryTheme } from "@ghostdagger/ghostid-theme-orrery";
import {
  defineGhostIdContent,
  mergeGhostIdContent,
  type GhostIdThemePreset
} from "@ghostdagger/ghostid-ui-contract";
import {
  GhostIdProvider,
  GhostIdExperience,
  useGhostIdExperience,
  resolveGhostIdUiConfig,
  type GhostIdUiConfig
} from "@ghostdagger/ghostid-vue";

const adapter: BlockchainAdapter = new KaspaAdapter(KASPA_MAINNET);
const chain: KaspaChainId = KASPA_MAINNET;
const config = {
  appId: "com.example.package-check",
  adapters: [adapter],
  defaultChainId: chain,
  profilePaths: []
} satisfies GhostIdConfig;
const ui = {} satisfies GhostIdUiConfig;
const content = defineGhostIdContent({ id: "consumer", content: { copy: { actions: { continue: "Go" } } } });
const theme: GhostIdThemePreset = ghostTheme;
const orrery: GhostIdThemePreset = orreryTheme;
void orrery;
const parsed: PairingLinkPayload = PairingLinkPayloadSchema.parse({});
const code: GhostIdErrorCode = "UNLOCK_FAILED";
const consumeSecret = (secret: SecretInput): Uint8Array => secret.bytes;
type WorkerEntry = typeof Argon2WorkerEntry;

void [
  MemoryIdentityStore,
  createGhostId(config),
  deriveIdentityMaterial,
  initializeKaspa,
  kaspaContent,
  encodePairingLink,
  GhostIdProvider,
  GhostIdExperience,
  useGhostIdExperience,
  resolveGhostIdUiConfig(ui),
  mergeGhostIdContent([theme.content, kaspaContent.content, content.content]),
  parsed,
  code,
  consumeSecret,
  {} as WorkerEntry
];
`,
    "utf8"
  );

  await installConsumer(fixture, archivesByPackage);
  await run([managerExecutable(), "run", "smoke"], fixture);
  await run([managerExecutable(), "run", "check:types"], fixture);
}

async function verifyViteTauriConsumer(
  fixture: string,
  archivesByPackage: ReadonlyMap<string, string>
): Promise<void> {
  await mkdir(fixture, { recursive: true });
  const exampleManifest = JSON.parse(
    await readFile(join(tauriExample, "package.json"), "utf8")
  ) as PackageManifest;
  await cp(join(tauriExample, "src"), join(fixture, "src"), { recursive: true });
  await Promise.all(
    ["index.html", "pairing-harness.html", "tsconfig.json", "vite.config.ts"].map((file) =>
      cp(join(tauriExample, file), join(fixture, file))
    )
  );
  // Compile the exact documented snippets with installed public exports.
  const documented = join(fixture, "src", "documented");
  await mkdir(documented, { recursive: true });
  const coreGuide = await readFile(join(root, "packages/core/README.md"), "utf8");
  const setup = coreGuide.match(/```ts\n([\s\S]*?)```/u)?.[1];
  if (!setup) throw new Error("Core onboarding example is missing.");
  await writeFile(join(documented, "identity.ts"), setup);
  for (const [name, path] of [
    ["Experience", "packages/vue/README.md"],
    ["Ghost", "packages/theme-ghost/README.md"],
    ["Orrery", "packages/theme-orrery/README.md"]
  ] as const) {
    const guide = await readFile(join(root, path), "utf8");
    const samples = [...guide.matchAll(/```vue\n([\s\S]*?)```/gu)];
    for (const [index, sample] of samples.entries()) {
      await writeFile(join(documented, `${name}${index}.vue`), sample[1]!);
    }
  }
  const { codeSamples } = await import("../website/src/content.js");
  const websiteSamples = join(documented, "website");
  await mkdir(websiteSamples, { recursive: true });
  await writeFile(join(websiteSamples, "identity.ts"), codeSamples.core);
  await writeFile(join(websiteSamples, "Experience.vue"), codeSamples.vue);
  await copyTauriHost(join(tauriExample, "src-tauri"), join(fixture, "src-tauri"));
  await writeJson(join(fixture, "package.json"), {
    name: "ghostid-clean-vite-tauri-consumer",
    private: true,
    type: "module",
    scripts: {
      build: "vue-tsc --noEmit && vite build",
      "tauri:build": "tauri build -- --locked"
    },
    dependencies: {
      ...exampleManifest.dependencies,
      ...(await fixtureDependencies(archivesByPackage))
    },
    ...(!registryConsumer && consumerManager !== "pnpm"
      ? { overrides: fixtureOverrides(archivesByPackage) }
      : {}),
    devDependencies: {
      ...Object.fromEntries(
        ["@tauri-apps/cli", "@vitejs/plugin-vue", "typescript", "vite", "vue-tsc"].map((name) => [
          name,
          exampleManifest.devDependencies![name]
        ])
      )
    }
  });

  await installConsumer(fixture, archivesByPackage);
  await run([managerExecutable(), "run", "build"], fixture);

  const outputFiles = await walkFiles(join(fixture, "dist"));
  const relativeOutput = outputFiles.map((file) => relative(join(fixture, "dist"), file));
  for (const extension of [".html", ".js", ".css", ".wasm"]) {
    if (!relativeOutput.some((file) => file.endsWith(extension))) {
      throw new Error(`The clean Tauri/Vite build did not emit a ${extension} artifact.`);
    }
  }

  const inspectable = outputFiles.filter((file) => /\.(?:html|js|css|map)$/u.test(file));
  const combined = (await Promise.all(inspectable.map((file) => readFile(file, "utf8")))).join(
    "\n"
  );
  if (
    !combined.includes("[data-ghostid-theme]") ||
    !combined.includes("--ghostid-color-text") ||
    !combined.includes("Kaspa address")
  ) {
    throw new Error(
      "The clean Tauri/Vite build did not retain the installed Ghost theme and Kaspa presentation."
    );
  }
  if (
    /workspace:|\/packages\/(?:core|kaspa|vue|theme-ghost|theme-orrery|ui-contract|signaling-protocol)\/src\//u.test(
      combined
    )
  ) {
    throw new Error(
      "The clean Tauri/Vite build retains a workspace or source-tree package reference."
    );
  }

  await verifyCopiedTauriHost(join(fixture, "src-tauri"));
  if (process.env.GHOSTID_VERIFY_NATIVE_TAURI === "1" && consumerManager === "bun") {
    if (process.platform !== "darwin") {
      throw new Error(
        "GHOSTID_VERIFY_NATIVE_TAURI=1 is supported only on the macOS acceptance runner."
      );
    }
    await run([managerExecutable(), "run", "tauri:build"], fixture);
    await runTauriNativeAcceptance(fixture, "Clean packed Tauri consumer");
  }
}

async function copyTauriHost(source: string, destination: string): Promise<void> {
  await mkdir(destination, { recursive: true });
  await Promise.all(
    ["Cargo.toml", "Cargo.lock", "build.rs", "tauri.conf.json", "Info.plist"].map((file) =>
      cp(join(source, file), join(destination, file))
    )
  );
  await Promise.all(
    ["capabilities", "icons", "src"].map((directory) =>
      cp(join(source, directory), join(destination, directory), { recursive: true })
    )
  );
}

async function verifyCopiedTauriHost(tauriRoot: string): Promise<void> {
  const manifest = await readFile(join(tauriRoot, "Cargo.toml"), "utf8");
  const launcherCapability = JSON.parse(
    await readFile(join(tauriRoot, "capabilities", "default.json"), "utf8")
  ) as { readonly permissions?: readonly string[] };
  const experienceCapability = JSON.parse(
    await readFile(join(tauriRoot, "capabilities", "experience.json"), "utf8")
  ) as { readonly permissions?: readonly string[] };
  const config = JSON.parse(await readFile(join(tauriRoot, "tauri.conf.json"), "utf8")) as {
    readonly identifier?: string;
    readonly app?: {
      readonly withGlobalTauri?: boolean;
      readonly windows?: readonly { readonly incognito?: boolean }[];
      readonly security?: { readonly csp?: string };
    };
  };
  if (/tauri-plugin-/u.test(manifest)) {
    throw new Error("The clean Tauri consumer unexpectedly includes a privileged Tauri plugin.");
  }
  if (
    JSON.stringify(launcherCapability.permissions) !==
      JSON.stringify(["core:default", "core:webview:allow-create-webview-window"]) ||
    JSON.stringify(experienceCapability.permissions) !==
      JSON.stringify(["core:default", "core:window:allow-set-focus"])
  ) {
    throw new Error("The clean Tauri consumer does not retain the narrow core-only capability.");
  }
  const csp = config.app?.security?.csp ?? "";
  if (
    config.identifier !== "dev.ghostid.workbench" ||
    config.app?.withGlobalTauri !== false ||
    config.app.windows?.[0]?.incognito !== false ||
    !csp.includes("wasm-unsafe-eval") ||
    !csp.includes("worker-src") ||
    !csp.includes("turn://127.0.0.1:3478") ||
    /(?:^|\s)(?:stun|stuns|turn|turns):(?:\s|;)/u.test(csp)
  ) {
    throw new Error("The clean Tauri consumer lost its stable-origin or narrow webview policy.");
  }
}

async function fixtureDependencies(
  archivesByPackage: ReadonlyMap<string, string>
): Promise<Readonly<Record<string, string>>> {
  const example = (await Bun.file(join(tauriExample, "package.json")).json()) as PackageManifest;
  return Object.fromEntries([
    ...[...archivesByPackage.entries()].map(([name, archive]) => [
      name,
      registryConsumer ? releasesByName.get(name)!.manifest.version : `file:${archive}`
    ]),
    ["@tauri-apps/api", example.dependencies!["@tauri-apps/api"]],
    ["vue", example.dependencies!.vue]
  ]);
}

function fixtureOverrides(
  archivesByPackage: ReadonlyMap<string, string>
): Readonly<Record<string, string>> {
  // Before publication, force transitive @ghostdagger/ghostid-* version edges to these exact archives instead
  // of letting the package manager consult the registry for versions that do not exist there yet.
  return Object.fromEntries(
    [...archivesByPackage.entries()].map(([name, archive]) => [name, `file:${archive}`])
  );
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, undefined, 2)}\n`, "utf8");
}

async function walkFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walkFiles(path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function run(command: readonly string[], cwd: string): Promise<void> {
  const child = Bun.spawn([...command], {
    cwd,
    stdout: "inherit",
    stderr: "inherit",
    env: {
      ...consumerEnvironment(cwd),
      ...(command.includes("tauri:build")
        ? {
            CARGO_HOME: process.env.CARGO_HOME ?? join(homedir(), ".cargo"),
            RUSTUP_HOME: process.env.RUSTUP_HOME ?? join(homedir(), ".rustup")
          }
        : {})
    }
  });
  const exitCode = await child.exited;
  if (exitCode !== 0) {
    throw new Error(`${command.join(" ")} failed with exit code ${exitCode} in ${cwd}.`);
  }
}

async function runTar(arguments_: readonly string[]): Promise<string> {
  return new TextDecoder().decode(await runTarBytes(arguments_));
}

async function runTarBytes(arguments_: readonly string[]): Promise<Uint8Array> {
  const child = Bun.spawn(["tar", ...arguments_], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).arrayBuffer(),
    new Response(child.stderr).text(),
    child.exited
  ]);
  if (exitCode !== 0) throw new Error(`tar ${arguments_.join(" ")} failed: ${stderr}`);
  return new Uint8Array(stdout);
}

function managerExecutable(): string {
  return consumerManager === "bun" ? process.execPath : consumerManager;
}

function consumerEnvironment(fixture: string): NodeJS.ProcessEnv {
  // Fresh credentials, caches and stores; never pass publisher credentials to an install.
  return {
    PATH: process.env.PATH,
    HOME: join(fixture, "home"),
    TMPDIR: tmpdir(),
    CI: "true",
    npm_config_userconfig: join(fixture, "empty.npmrc"),
    npm_config_globalconfig: join(fixture, "empty-global.npmrc"),
    npm_config_registry: "https://registry.npmjs.org/",
    npm_config_cache: join(fixture, ".npm-cache"),
    BUN_INSTALL_CACHE_DIR: join(fixture, ".bun-cache")
  };
}

async function installConsumer(
  fixture: string,
  archivesByPackage: ReadonlyMap<string, string>
): Promise<void> {
  await mkdir(join(fixture, "home"), { recursive: true });
  await writeFile(join(fixture, "empty.npmrc"), "");
  await writeFile(join(fixture, "empty-global.npmrc"), "");
  if (consumerManager === "pnpm") {
    // JSON is valid YAML. pnpm 11 reads overrides from the workspace file.
    await writeJson(
      join(fixture, "pnpm-workspace.yaml"),
      registryConsumer ? {} : { overrides: fixtureOverrides(archivesByPackage) }
    );
  }
  await run(
    [
      managerExecutable(),
      "install",
      "--ignore-scripts",
      ...(consumerManager === "pnpm"
        ? ["--store-dir", join(fixture, ".pnpm-store"), "--no-frozen-lockfile"]
        : [])
    ],
    fixture
  );
}
