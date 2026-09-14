import { constants } from "node:fs";
import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

type AcceptanceStage = "create" | "verify";

const EXPECTED_CHECKS = Object.freeze({
  create: ["renderer", "indexeddb", "kaspa", "argon", "created", "disposed", "secret-log"],
  verify: [
    "renderer",
    "kaspa",
    "indexeddb",
    "persisted",
    "argon",
    "unlocked",
    "renamed",
    "restored",
    "webrtc",
    "camera-api",
    "camera-denial",
    "launch-settings",
    "window-launch",
    "secret-log",
    "disposed"
  ]
} satisfies Record<AcceptanceStage, readonly string[]>);

const SECRET_LOG_CANARIES = Object.freeze([
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
  "Native acceptance: cobalt galaxies orbit safely 4829!",
  "Native restored: nebula meadows remain private 7351!"
]);
const MAX_NATIVE_OUTPUT_BYTES = 1024 * 1024;

export async function runTauriNativeAcceptance(
  projectRoot: string,
  label = "Tauri macOS packaged runtime"
): Promise<string | undefined> {
  await verifyTauriHostConfiguration(projectRoot);
  if (process.platform !== "darwin") return undefined;

  const executable = await findBundledExecutable(
    join(projectRoot, "src-tauri", "target", "release", "bundle")
  );
  await access(executable, constants.X_OK);
  for (const stage of ["create", "verify"] as const) {
    await runNativeAcceptanceStage(projectRoot, executable, stage, EXPECTED_CHECKS[stage]);
  }
  console.log(`${label} acceptance passed across relaunch: ${executable}`);
  return executable;
}

async function runNativeAcceptanceStage(
  projectRoot: string,
  executable: string,
  stage: AcceptanceStage,
  expectedChecks: readonly string[]
): Promise<void> {
  const child = Bun.spawn([executable], {
    cwd: projectRoot,
    env: {
      ...process.env,
      GHOSTID_NATIVE_ACCEPTANCE: "1",
      GHOSTID_NATIVE_ACCEPTANCE_STAGE: stage
    },
    stdout: "pipe",
    stderr: "pipe"
  });
  const stdoutMonitor = monitorNativeAcceptanceOutput(child.stdout, stage);
  const stderrPromise = readCappedOutput(child.stderr, "stderr");
  void stdoutMonitor.completed.catch(() => undefined);
  void stderrPromise.catch(() => undefined);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const report = await Promise.race([
      stdoutMonitor.report,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error(`The native ${stage} stage timed out.`)),
          120_000
        );
      })
    ]);
    if (!report.ok) {
      throw new Error(
        `The native ${stage} stage reported failure after checks: ${report.checks.join(", ")}.`
      );
    }
    if (
      report.checks.length !== expectedChecks.length ||
      expectedChecks.some((check) => !report.checks.includes(check))
    ) {
      throw new Error(
        `The native ${stage} stage omitted an acceptance check; received ${report.checks.join(", ")}.`
      );
    }
    await stopProcess(child);
    const [stdout, stderr] = await Promise.all([stdoutMonitor.completed, stderrPromise]);
    assertSecretCanariesAbsent(stdout, stderr, stage);
  } catch (error) {
    await stopProcess(child);
    const [stdout, stderr] = await Promise.all([
      stdoutMonitor.completed.catch((outputError: unknown) => String(outputError)),
      stderrPromise.catch((outputError: unknown) => String(outputError))
    ]);
    throw new Error(
      `${error instanceof Error ? error.message : `The native ${stage} stage failed.`}${
        stdout || stderr
          ? `\n${redactSecretCanaries(`${stdout}\n${stderr}`).trim().slice(0, 4_096)}`
          : ""
      }`
    );
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

interface NativeAcceptanceReport {
  readonly ok: boolean;
  readonly checks: readonly string[];
}

function monitorNativeAcceptanceOutput(
  stream: ReadableStream<Uint8Array>,
  expectedStage: AcceptanceStage
): {
  readonly report: Promise<NativeAcceptanceReport>;
  readonly completed: Promise<string>;
} {
  const marker = "GHOSTID_NATIVE_ACCEPTANCE_REPORT|";
  let resolveReport!: (report: NativeAcceptanceReport) => void;
  let rejectReport!: (error: unknown) => void;
  let reportSettled = false;
  const report = new Promise<NativeAcceptanceReport>((resolve, reject) => {
    resolveReport = resolve;
    rejectReport = reject;
  });
  const completed = (async (): Promise<string> => {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let output = "";
    let buffered = "";
    let outputBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        const decoded = decoder.decode(value, { stream: !done });
        outputBytes += value?.byteLength ?? 0;
        output += decoded;
        if (outputBytes > MAX_NATIVE_OUTPUT_BYTES) {
          throw new Error("Native stdout exceeded the acceptance output limit.");
        }
        buffered += decoded;
        const lines = buffered.split(/\r?\n/u);
        const trailing = lines.pop() ?? "";
        if (done) {
          if (trailing) lines.push(trailing);
          buffered = "";
        } else {
          buffered = trailing;
        }
        for (const line of lines) {
          const markerIndex = line.indexOf(marker);
          if (markerIndex === -1 || reportSettled) continue;
          const [stage, rawOk, rawChecks] = line.slice(markerIndex + marker.length).split("|");
          if (stage !== expectedStage || (rawOk !== "true" && rawOk !== "false")) {
            throw new Error("The native acceptance report was malformed.");
          }
          reportSettled = true;
          resolveReport({
            ok: rawOk === "true",
            checks: rawChecks?.split(",").filter(Boolean) ?? []
          });
        }
        if (done) break;
      }
      if (!reportSettled) {
        throw new Error(
          `The bundled app exited before reporting its native ${expectedStage} stage.`
        );
      }
      return output;
    } catch (error) {
      if (!reportSettled) {
        reportSettled = true;
        rejectReport(error);
      }
      throw error;
    } finally {
      reader.releaseLock();
    }
  })();
  return { report, completed };
}

async function readCappedOutput(
  stream: ReadableStream<Uint8Array>,
  label: string
): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let output = "";
  let outputBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      outputBytes += value?.byteLength ?? 0;
      output += decoder.decode(value, { stream: !done });
      if (outputBytes > MAX_NATIVE_OUTPUT_BYTES) {
        throw new Error(`Native ${label} exceeded the acceptance output limit.`);
      }
      if (done) return output;
    }
  } finally {
    reader.releaseLock();
  }
}

function assertSecretCanariesAbsent(stdout: string, stderr: string, stage: AcceptanceStage): void {
  const output = `${stdout}\n${stderr}`;
  if (SECRET_LOG_CANARIES.some((canary) => output.includes(canary))) {
    throw new Error(`The native ${stage} stage emitted a secret canary.`);
  }
}

function redactSecretCanaries(output: string): string {
  return SECRET_LOG_CANARIES.reduce(
    (sanitized, canary) => sanitized.replaceAll(canary, "[secret canary redacted]"),
    output
  );
}

async function stopProcess(child: ReturnType<typeof Bun.spawn>): Promise<void> {
  child.kill("SIGTERM");
  const stopped = await Promise.race([
    child.exited.then(() => true),
    new Promise<false>((resolve) => setTimeout(() => resolve(false), 5_000))
  ]);
  if (!stopped) {
    child.kill("SIGKILL");
    await child.exited;
  }
}

export async function verifyTauriHostConfiguration(projectRoot: string): Promise<void> {
  const tauriRoot = join(projectRoot, "src-tauri");
  const manifest = await readFile(join(tauriRoot, "Cargo.toml"), "utf8");
  const capability = JSON.parse(
    await readFile(join(tauriRoot, "capabilities", "default.json"), "utf8")
  ) as { readonly permissions?: readonly string[]; readonly windows?: readonly string[] };
  const experienceCapability = JSON.parse(
    await readFile(join(tauriRoot, "capabilities", "experience.json"), "utf8")
  ) as { readonly permissions?: readonly string[]; readonly windows?: readonly string[] };
  const config = JSON.parse(await readFile(join(tauriRoot, "tauri.conf.json"), "utf8")) as {
    readonly identifier?: string;
    readonly app?: {
      readonly withGlobalTauri?: boolean;
      readonly windows?: readonly { readonly incognito?: boolean }[];
      readonly security?: { readonly csp?: string };
    };
  };
  const info = await readFile(join(tauriRoot, "Info.plist"), "utf8");

  if (/tauri-plugin-/u.test(manifest)) {
    throw new Error(
      "The workbench host must not add filesystem, shell, HTTP, keychain, or crypto plugins."
    );
  }
  const expectedPermissions = ["core:default", "core:webview:allow-create-webview-window"];
  if (
    capability.permissions?.length !== expectedPermissions.length ||
    expectedPermissions.some((permission) => !capability.permissions?.includes(permission))
  ) {
    throw new Error(
      "The workbench capability must remain limited to core defaults plus child-window creation."
    );
  }
  if (capability.windows?.length !== 1 || capability.windows[0] !== "main") {
    throw new Error("Only the configuration window may create child windows.");
  }
  if (
    experienceCapability.permissions?.length !== 2 ||
    !experienceCapability.permissions.includes("core:default") ||
    !experienceCapability.permissions.includes("core:window:allow-set-focus")
  ) {
    throw new Error(
      "Experience windows must remain limited to core defaults plus focusing configuration."
    );
  }
  for (const window of ["ledger-*", "pairing-*", "gallery-*"]) {
    if (!experienceCapability.windows?.includes(window)) {
      throw new Error(`The workbench capability does not cover ${window}.`);
    }
  }
  if (
    config.identifier !== "dev.ghostid.workbench" ||
    config.app?.withGlobalTauri !== false ||
    config.app.windows?.[0]?.incognito !== false
  ) {
    throw new Error(
      "The workbench must use its stable origin, persistent webview, and disabled global injection."
    );
  }
  const csp = config.app.security?.csp ?? "";
  for (const required of ["wasm-unsafe-eval", "worker-src", "blob:", "connect-src"]) {
    if (!csp.includes(required)) throw new Error(`The production CSP is missing ${required}.`);
  }
  for (const iceSource of [
    "stun://127.0.0.1:3478",
    "stuns://127.0.0.1:3478",
    "turn://127.0.0.1:3478",
    "turns://127.0.0.1:3478"
  ]) {
    if (!csp.includes(iceSource)) {
      throw new Error(`The production CSP is missing exact ICE source ${iceSource}.`);
    }
  }
  if (/(?:^|\s)(?:stun|stuns|turn|turns):(?:\s|;)/u.test(csp)) {
    throw new Error("The production CSP must not allow a scheme-wide ICE source.");
  }
  if (!info.includes("NSCameraUsageDescription") || /NSMicrophoneUsageDescription/u.test(info)) {
    throw new Error("The macOS host must declare camera-only QR access and no microphone access.");
  }
}

async function findBundledExecutable(directory: string): Promise<string> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "MacOS" && path.includes(".app/Contents/MacOS")) {
        const candidates = await readdir(path, { withFileTypes: true });
        const executable = candidates.find((candidate) => candidate.isFile());
        if (executable) return join(path, executable.name);
      }
      try {
        return await findBundledExecutable(path);
      } catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith("No bundled")) throw error;
      }
    }
  }
  throw new Error(`No bundled macOS executable was found under ${directory}.`);
}
