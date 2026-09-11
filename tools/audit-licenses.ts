interface LicensePackage {
  readonly name?: string;
  readonly versions?: readonly string[];
  readonly license?: string;
}

export {};

type LicenseReport = Readonly<Record<string, readonly LicensePackage[]>>;

const allowedLicenses = new Set([
  "Apache-2.0",
  "Apache-2.0 OR MIT",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "MIT"
]);

const child = Bun.spawn([process.execPath, "pm", "licenses", "--prod", "--json"], {
  stdout: "pipe",
  stderr: "pipe"
});
const [stdout, stderr, exitCode] = await Promise.all([
  new Response(child.stdout).text(),
  new Response(child.stderr).text(),
  child.exited
]);
if (exitCode !== 0) {
  throw new Error(`Unable to enumerate production licenses: ${stderr.slice(0, 2_048)}`);
}

const report = JSON.parse(stdout) as LicenseReport;
const rejected: string[] = [];
let packageCount = 0;
for (const [group, packages] of Object.entries(report)) {
  if (!allowedLicenses.has(group)) {
    rejected.push(`${group}: ${packages.map((entry) => entry.name ?? "unknown").join(", ")}`);
  }
  for (const entry of packages) {
    packageCount += 1;
    if (!entry.name || !entry.versions?.length || entry.license !== group) {
      rejected.push(`${group}: malformed package license record`);
    }
  }
}
if (packageCount === 0) throw new Error("The production license report was unexpectedly empty.");
if (rejected.length > 0) {
  throw new Error(`Unapproved or malformed production licenses:\n${rejected.join("\n")}`);
}

console.log(
  `Verified ${packageCount} production dependency records against the approved permissive-license policy.`
);
