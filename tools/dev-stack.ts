import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const baseCompose = ["docker", "compose", "-f", "infra/local/docker-compose.yml"] as const;
const forcedTurnOverlay = ["-f", "infra/local/docker-compose.forced-relay.yml"] as const;
const cleanupHint = "docker compose -f infra/local/docker-compose.yml down --remove-orphans";

type ShutdownSignal = "SIGINT" | "SIGTERM";
type ManagedProcess = ReturnType<typeof Bun.spawn>;

export interface DevStackOptions {
  readonly forcedTurn: boolean;
  readonly help: boolean;
}

export function parseDevStackArguments(arguments_: readonly string[]): DevStackOptions {
  let forcedTurn = false;
  let help = false;

  for (const argument of arguments_) {
    if (argument === "--forced-turn") {
      forcedTurn = true;
      continue;
    }
    if (argument === "--help" || argument === "-h") {
      help = true;
      continue;
    }
    throw new Error(`Unknown option: ${argument}`);
  }

  return Object.freeze({ forcedTurn, help });
}

export function createComposeCommand(forcedTurn: boolean): readonly string[] {
  return Object.freeze([...baseCompose, ...(forcedTurn ? forcedTurnOverlay : [])]);
}

export function helpText(): string {
  return [
    "Start the GhostID local relay/TURN stack and native Tauri workbench.",
    "",
    "Usage:",
    "  bun run dev:stack",
    "  bun run dev:stack:forced-turn",
    "  bun run dev:stack -- --forced-turn",
    "",
    "Options:",
    "  --forced-turn  Require WebRTC relay candidates through coturn.",
    "  -h, --help     Show this help.",
    "",
    "The launcher owns the Compose project and removes it when Tauri exits."
  ].join("\n");
}

async function runDevStack(options: DevStackOptions): Promise<number> {
  const compose = createComposeCommand(options.forcedTurn);
  let activeProcess: ManagedProcess | undefined;
  let shutdownSignal: ShutdownSignal | undefined;
  let ownsStack = false;
  let exitCode = 0;

  const signalExitCode = (): number => (shutdownSignal === "SIGINT" ? 130 : 143);
  const onSignal = (signal: ShutdownSignal): void => {
    if (shutdownSignal !== undefined) {
      console.error(
        `Shutdown is already in progress; forcing the current command to stop. If containers remain, run: ${cleanupHint}`
      );
      try {
        activeProcess?.kill("SIGKILL");
      } catch {
        // The current child has already stopped.
      }
      return;
    }
    shutdownSignal = signal;
    console.log("\nStopping the GhostID development stack...");

    const processToStop = activeProcess;
    if (processToStop === undefined) return;
    try {
      processToStop.kill(signal);
    } catch {
      // The child can finish between signal delivery and this best-effort forward.
    }

    const forceKill = setTimeout(() => {
      if (activeProcess !== processToStop) return;
      try {
        processToStop.kill("SIGKILL");
      } catch {
        // The child has already stopped.
      }
    }, 5_000);
    forceKill.unref();
  };

  const waitForProcess = async (child: ManagedProcess): Promise<number> => {
    activeProcess = child;
    try {
      return await child.exited;
    } finally {
      if (activeProcess === child) activeProcess = undefined;
    }
  };

  const run = async (command: readonly string[], failOnError = true): Promise<number> => {
    const child = Bun.spawn([...command], {
      cwd: root,
      env: process.env,
      stdout: "inherit",
      stderr: "inherit"
    });
    const childExitCode = await waitForProcess(child);
    if (failOnError && childExitCode !== 0) {
      throw new Error(`${command.join(" ")} failed with exit code ${childExitCode}.`);
    }
    return childExitCode;
  };

  const capture = async (command: readonly string[]): Promise<string> => {
    const child = Bun.spawn([...command], {
      cwd: root,
      env: process.env,
      stdout: "pipe",
      stderr: "pipe"
    });
    activeProcess = child;
    try {
      const [stdout, stderr, childExitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited
      ]);
      if (childExitCode !== 0) {
        if (stderr.length > 0) process.stderr.write(stderr);
        throw new Error(`${command.join(" ")} failed with exit code ${childExitCode}.`);
      }
      return stdout;
    } finally {
      if (activeProcess === child) activeProcess = undefined;
    }
  };

  const handleSigint = (): void => onSignal("SIGINT");
  const handleSigterm = (): void => onSignal("SIGTERM");
  process.on("SIGINT", handleSigint);
  process.on("SIGTERM", handleSigterm);

  try {
    const existingContainers = await capture([...compose, "ps", "--all", "--quiet"]);
    if (existingContainers.trim().length > 0) {
      throw new Error(
        `The ghostid-local Compose project already has containers. To protect a separately managed stack, this launcher will not replace or remove them. Stop it first with: ${cleanupHint}`
      );
    }

    // Claim cleanup responsibility before Compose runs so partially created
    // containers are removed if image building or health waiting fails.
    ownsStack = true;
    console.log(
      `Starting GhostID infrastructure (${options.forcedTurn ? "forced TURN" : "direct with TURN fallback"})...`
    );
    await run([
      ...compose,
      "up",
      "--detach",
      "--build",
      "--force-recreate",
      "--wait",
      "--wait-timeout",
      "120"
    ]);

    if (shutdownSignal === undefined) {
      console.log("Relay and TURN are healthy. Starting the native Tauri workbench...");
      console.log(
        `In the workbench, choose Live mode and ${options.forcedTurn ? "Local forced TURN" : "Local direct"}.`
      );
      console.log("Close the app or press Ctrl+C here to stop the entire stack.\n");
      exitCode = await run([process.execPath, "run", "dev:tauri"], false);
    }
  } catch (error) {
    if (shutdownSignal === undefined) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`GhostID development stack failed: ${message}`);
      exitCode = 1;
    }
  } finally {
    if (ownsStack) {
      console.log("Stopping local relay and TURN containers...");
      try {
        const cleanupExitCode = await run([...compose, "down", "--remove-orphans"], false);
        if (cleanupExitCode !== 0) {
          console.error(`Compose cleanup failed. Retry manually with: ${cleanupHint}`);
          if (exitCode === 0) exitCode = cleanupExitCode;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Compose cleanup failed: ${message}`);
        console.error(`Retry manually with: ${cleanupHint}`);
        if (exitCode === 0) exitCode = 1;
      }
    }
    process.off("SIGINT", handleSigint);
    process.off("SIGTERM", handleSigterm);
  }

  return shutdownSignal === undefined ? exitCode : signalExitCode();
}

if (import.meta.main) {
  try {
    const options = parseDevStackArguments(process.argv.slice(2));
    if (options.help) {
      console.log(helpText());
    } else {
      process.exitCode = await runDevStack(options);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`${message}\n\n${helpText()}`);
    process.exitCode = 1;
  }
}
