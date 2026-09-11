import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";

import { createComposeCommand, helpText, parseDevStackArguments } from "./dev-stack.js";

const root = fileURLToPath(new URL("..", import.meta.url));

interface LauncherResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly commands: readonly string[];
}

async function runLauncher(
  environment: Readonly<Record<string, string>> = {},
  afterSpawn?: (child: ReturnType<typeof Bun.spawn>, commandLog: string) => Promise<void>
): Promise<LauncherResult> {
  const fixtureDirectory = await mkdtemp(join(tmpdir(), "ghostid-dev-stack-test-"));
  const commandLog = join(fixtureDirectory, "commands.log");
  const docker = join(fixtureDirectory, "docker");
  const bun = join(fixtureDirectory, "bun");

  await writeFile(
    docker,
    `#!/bin/sh
printf 'docker:%s\\n' "$*" >> "$GHOSTID_DEV_STACK_TEST_LOG"
case " $* " in
  *" ps --all --quiet "*)
    if [ -n "$GHOSTID_DEV_STACK_TEST_EXISTING" ]; then
      printf '%s\\n' "$GHOSTID_DEV_STACK_TEST_EXISTING"
    fi
    ;;
  *" up --detach "*)
    if [ "$GHOSTID_DEV_STACK_TEST_HANG_UP" = "1" ]; then
      trap 'exit 143' TERM
      trap 'exit 130' INT
      while :; do sleep 1; done
    fi
    exit "\${GHOSTID_DEV_STACK_TEST_UP_EXIT:-0}"
    ;;
  *" down --remove-orphans "*)
    if [ "$GHOSTID_DEV_STACK_TEST_HANG_DOWN" = "1" ]; then
      trap 'exit 143' TERM
      trap 'exit 130' INT
      while :; do sleep 1; done
    fi
    exit "\${GHOSTID_DEV_STACK_TEST_DOWN_EXIT:-0}"
    ;;
esac
`,
    "utf8"
  );
  await writeFile(
    bun,
    `#!/bin/sh
printf 'bun:%s\\n' "$*" >> "$GHOSTID_DEV_STACK_TEST_LOG"
exit "\${GHOSTID_DEV_STACK_TEST_TAURI_EXIT:-0}"
`,
    "utf8"
  );
  await Promise.all([chmod(docker, 0o755), chmod(bun, 0o755)]);

  try {
    const child = Bun.spawn([process.execPath, "run", "tools/dev-stack.ts"], {
      cwd: root,
      env: {
        ...process.env,
        ...environment,
        PATH: `${fixtureDirectory}:${process.env.PATH ?? ""}`,
        GHOSTID_DEV_STACK_TEST_LOG: commandLog
      },
      stdout: "pipe",
      stderr: "pipe"
    });
    await afterSpawn?.(child, commandLog);
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited
    ]);
    const commands = (await readFile(commandLog, "utf8")).trim().split("\n");
    return { exitCode, stdout, stderr, commands };
  } finally {
    await rm(fixtureDirectory, { recursive: true, force: true });
  }
}

function occurrences(commands: readonly string[], fragment: string): number {
  return commands.filter((command) => command.includes(fragment)).length;
}

async function waitForCommand(commandLog: string, fragment: string): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      if ((await readFile(commandLog, "utf8")).includes(fragment)) return;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    await Bun.sleep(10);
  }
  throw new Error(`Timed out waiting for launcher command: ${fragment}`);
}

describe("development stack launcher", () => {
  test("parses direct, forced-TURN, and help modes", () => {
    expect(parseDevStackArguments([])).toEqual({ forcedTurn: false, help: false });
    expect(parseDevStackArguments(["--forced-turn"])).toEqual({
      forcedTurn: true,
      help: false
    });
    expect(parseDevStackArguments(["-h"])).toEqual({ forcedTurn: false, help: true });
    expect(parseDevStackArguments(["--help", "--forced-turn"])).toEqual({
      forcedTurn: true,
      help: true
    });
  });

  test("rejects unknown options", () => {
    expect(() => parseDevStackArguments(["--keep-running"])).toThrow(
      "Unknown option: --keep-running"
    );
  });

  test("adds the forced-relay overlay only in forced-TURN mode", () => {
    expect(createComposeCommand(false)).toEqual([
      "docker",
      "compose",
      "-f",
      "infra/local/docker-compose.yml"
    ]);
    expect(createComposeCommand(true)).toEqual([
      "docker",
      "compose",
      "-f",
      "infra/local/docker-compose.yml",
      "-f",
      "infra/local/docker-compose.forced-relay.yml"
    ]);
  });

  test("documents lifecycle ownership and both entry points", () => {
    expect(helpText()).toContain("bun run dev:stack");
    expect(helpText()).toContain("bun run dev:stack:forced-turn");
    expect(helpText()).toContain("removes it when Tauri exits");
  });

  test("starts healthy infrastructure, launches Tauri, and cleans up exactly once", async () => {
    const result = await runLauncher();

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Relay and TURN are healthy");
    expect(result.commands[0]).toContain("ps --all --quiet");
    expect(result.commands[1]).toContain("up --detach --build --force-recreate --wait");
    expect(occurrences(result.commands, "bun:run build:packages")).toBe(1);
    expect(occurrences(result.commands, "tauri:dev")).toBe(1);
    expect(occurrences(result.commands, "down --remove-orphans")).toBe(1);
  });

  test("preserves the Tauri failure code and still cleans up exactly once", async () => {
    const result = await runLauncher({ GHOSTID_DEV_STACK_TEST_TAURI_EXIT: "7" });

    expect(result.exitCode).toBe(7);
    expect(occurrences(result.commands, "down --remove-orphans")).toBe(1);
  });

  test("cleans up a partially started stack when Compose up fails", async () => {
    const result = await runLauncher({ GHOSTID_DEV_STACK_TEST_UP_EXIT: "9" });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("failed with exit code 9");
    expect(occurrences(result.commands, "bun:")).toBe(0);
    expect(occurrences(result.commands, "down --remove-orphans")).toBe(1);
  });

  test("does not replace or remove a pre-existing Compose project", async () => {
    const result = await runLauncher({ GHOSTID_DEV_STACK_TEST_EXISTING: "container-id" });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("will not replace or remove them");
    expect(occurrences(result.commands, "up --detach")).toBe(0);
    expect(occurrences(result.commands, "down --remove-orphans")).toBe(0);
  });

  test("cleans up after a signal and lets a second signal break stuck cleanup", async () => {
    const result = await runLauncher(
      {
        GHOSTID_DEV_STACK_TEST_HANG_UP: "1",
        GHOSTID_DEV_STACK_TEST_HANG_DOWN: "1"
      },
      async (child, commandLog) => {
        await waitForCommand(commandLog, "up --detach");
        child.kill("SIGTERM");
        await waitForCommand(commandLog, "down --remove-orphans");
        child.kill("SIGTERM");
      }
    );

    expect(result.exitCode).toBe(143);
    expect(result.stdout).toContain("Stopping the GhostID development stack");
    expect(result.stderr).toContain("forcing the current command to stop");
    expect(result.stderr).toContain("Retry manually with");
    expect(occurrences(result.commands, "down --remove-orphans")).toBe(1);
  });
});
