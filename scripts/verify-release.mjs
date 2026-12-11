import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createOwnedTestSchema, dropOwnedTestSchema } from "./test-schema.mjs";
import { checkSourcePackage } from "./source-package.mjs";
const [major, minor] = process.versions.node.split(".").map(Number);
if (major !== 24 || minor < 21) throw new Error("Release verification requires Node >=24.21.0 <25, matching package.json.");
checkSourcePackage(fileURLToPath(new URL("../", import.meta.url)));
function hashFile(path) { return createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex"); }
function gitOutput(args) { const result = spawnSync("git", args, { encoding: "utf8" }); return result.status === 0 ? result.stdout.trim() : "unknown"; }
const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const sourceCommit = gitOutput(["rev-parse", "HEAD"]);
const sourceStatus = gitOutput(["status", "--porcelain"]);
if (sourceCommit === "unknown" || sourceStatus !== "") throw new Error("Release verification requires an exact clean Git snapshot. Commit the intended source first.");
const pnpmVersion = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["--version"],
  { encoding: "utf8", shell: process.platform === "win32" });
if (pnpmVersion.status !== 0 || `pnpm@${pnpmVersion.stdout.trim()}` !== packageJson.packageManager) {
  throw new Error(`Use ${packageJson.packageManager}, matching package.json.`);
}
const isolation = JSON.parse(readFileSync(new URL("./integration-isolation.json", import.meta.url), "utf8"));
const knownFailures = isolation.knownFailures;
const migrations = readdirSync(new URL("../packages/database/prisma/migrations/", import.meta.url), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
const configTemplateFiles = [".env.example", "deploy/.env.example", "deploy/api.env.example", "deploy/web.env.example", "deploy/worker.env.example", "deploy/migrate.env.example"];
const configTemplateHash = createHash("sha256").update(configTemplateFiles.map((path) => hashFile(`../${path}`)).join("\n")).digest("hex");
console.log(`Release baseline: commit=${sourceCommit} dirty=false node=${process.versions.node} pnpm=${packageJson.packageManager} lockfile=${hashFile("../pnpm-lock.yaml")} migrations=${migrations.length} latestMigration=${migrations.at(-1) ?? "none"} configTemplate=${configTemplateHash} projectVersion=${packageJson.version} releaseGatedApiAssertions=${knownFailures.length}`);
for (const entry of knownFailures) console.log(`Release-gated API assertion: ${entry.file}: ${entry.testName}: ${entry.assertion.line}:${entry.assertion.column}`);
let schema;
try { schema = new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema"); } catch { /* handled below */ }
if (!/^fp_test_[a-z0-9_]+$/.test(schema ?? "")) throw new Error("Configure an isolated lowercase TEST_DATABASE_URL before verifying a release.");
const owned = [];
function runNode(script, args = [], environment = process.env) {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], { stdio: "inherit", env: environment });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${script} failed (${result.status ?? 1}).`);
}
try {
runNode("check-source-packaging.mjs", ["--tracked"]);
runNode("generate-proxy-routes.mjs");
runNode("api-test-policy.test.mjs", []);
runNode("source-package.test.mjs", []);
runNode("test-schema-concurrency.test.mjs", []);
runNode("test-booking-refresh.mjs", []);
if (await createOwnedTestSchema(process.env.TEST_DATABASE_URL)) owned.push(process.env.TEST_DATABASE_URL);
runNode("local-test.mjs", ["--prepare-only"], { ...process.env, TEST_SCHEMA: schema });
// The full legacy Playwright suite has a separate advisory workflow. The gate runs the
// maintained targeted browser fixtures below; stale full-suite expectations are tracked in known-issues.
const commands = ["db:validate", "typecheck", "lint", "i18n:check", "test:settings-localization", "test:inputs", "test:partner-editing", "test:auth-recovery", "test:access", "test:wallet", "test:wallet:browser", "test:audit-page", "test:catalog-recovery", "test", "build"];
for (const command of commands) {
  console.log(`Release check: ${command}`);
  let childEnvironment = process.env;
  if (command === "test") childEnvironment = { ...process.env, RELEASE_KNOWN_FAILURES: "1" };
  const result = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", [command],
    { stdio: "inherit", shell: process.platform === "win32", env: childEnvironment });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.status ?? 1}).`);
}
runNode("test-api.mjs", ["--unit", "--coverage"]);
runNode("audit-api-contracts.mjs");
runNode("check-clean-launch.mjs");
const audit = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["audit", "--audit-level", "high"],
  { stdio: "inherit", shell: process.platform === "win32" });
if (audit.error) throw audit.error;
if (audit.status !== 0) throw new Error(`Dependency audit failed (${audit.status ?? 1}).`);
// Build success alone does not prove a migration was applied or a service deployed.
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
console.log(`Release checks passed on Node ${process.versions.node}; project ${pkg.name}; ${knownFailures.length} exact API assertion exception(s) are documented in scripts/integration-isolation.json. This is a qualified baseline, not an all-green production certification.`);
} finally {
  for (const url of owned.reverse()) await dropOwnedTestSchema(url);
}
