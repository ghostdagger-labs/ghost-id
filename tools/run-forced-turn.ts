import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const compose = [
  "docker",
  "compose",
  "-f",
  "infra/local/docker-compose.yml",
  "-f",
  "infra/local/docker-compose.forced-relay.yml"
] as const;

let stackStarted = false;
try {
  // Mark cleanup responsibility before Compose runs so a partially created stack
  // is still removed when image build or health waiting fails.
  stackStarted = true;
  await run([
    ...compose,
    "up",
    "-d",
    "--build",
    "--force-recreate",
    "--wait",
    "--wait-timeout",
    "120"
  ]);
  await run([process.execPath, "run", "build:packages"]);
  await run(
    [
      process.execPath,
      "x",
      "playwright",
      "test",
      "tests/browser/pairing.spec.ts",
      "--project=chromium"
    ],
    { GHOSTID_RUN_FORCED_TURN: "1" }
  );

  const logs = await capture([...compose, "logs", "--no-color"]);
  assertNoSensitiveStackObservations(logs);
  const created = count(logs, '"event":"session.created"');
  const bound = count(logs, '"event":"role.bound"');
  if (created < 1 || bound < 2) {
    throw new Error(
      "The relay log did not contain the expected redacted session and role lifecycle events."
    );
  }
  console.log(
    `Forced-TURN acceptance passed with ${created} redacted session event(s) and ${bound} redacted role event(s).`
  );
} finally {
  if (stackStarted) await run([...compose, "down", "--remove-orphans"], {}, false);
}

function assertNoSensitiveStackObservations(logs: string): void {
  const forbidden: Readonly<Record<string, RegExp>> = Object.freeze({
    "published mnemonic fixture": /abandon abandon abandon/u,
    "test password canary": /Gh-[0-9a-f-]{36}/iu,
    "development TURN REST secret": /ghostid-local-turn-rest-secret-change-before-use-2026/u,
    "identity record": /identity_[0-9A-F]{64}/u,
    "keystore field": /["']keystore["']/iu,
    "ciphertext field": /["']ciphertext["']/iu,
    "encrypted transfer body": /ghostid\.identity\.transfer/u,
    "application authenticator": /["']authenticator["']/iu,
    "private application key": /["'](?:privateKey|controlKey|transferKey)["']/u,
    "role capability field": /["'](?:adminCapability|joinCapability|capability)["']/u
  });
  for (const [label, pattern] of Object.entries(forbidden)) {
    if (pattern.test(logs)) {
      // Do not echo the matching line: if this guard fires, its contents may be sensitive.
      throw new Error(`The local stack exposed a forbidden ${label} in its logs.`);
    }
  }
}

function count(value: string, needle: string): number {
  let total = 0;
  let offset = 0;
  while ((offset = value.indexOf(needle, offset)) !== -1) {
    total += 1;
    offset += needle.length;
  }
  return total;
}

async function run(
  command: readonly string[],
  extraEnvironment: Readonly<Record<string, string>> = {},
  failOnError = true
): Promise<number> {
  const child = Bun.spawn([...command], {
    cwd: root,
    env: { ...process.env, ...extraEnvironment },
    stdout: "inherit",
    stderr: "inherit"
  });
  const exitCode = await child.exited;
  if (failOnError && exitCode !== 0) {
    throw new Error(`${command.join(" ")} failed with exit code ${exitCode}.`);
  }
  return exitCode;
}

async function capture(command: readonly string[]): Promise<string> {
  const child = Bun.spawn([...command], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited
  ]);
  if (exitCode !== 0) throw new Error(`${command.join(" ")} failed with exit code ${exitCode}.`);
  return `${stdout}\n${stderr}`;
}
