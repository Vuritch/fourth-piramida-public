import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createOwnedTestSchema, dropOwnedTestSchema, withTestMigrationLock, freshTestSchema } from "./test-schema.mjs";
import { classifyTestRun, runIsolatedTest, validateIsolationManifest } from "./api-test-policy.mjs";

const unitOnly = process.argv.includes("--unit");
const integrationOnly = process.argv.includes("--integration");
const coverage = process.argv.includes("--coverage");
if (unitOnly && integrationOnly) throw new Error("Choose unit or integration tests, not both.");
const apiRoot = fileURLToPath(new URL("../apps/api/", import.meta.url));
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const isolation = validateIsolationManifest(JSON.parse(readFileSync(new URL("./integration-isolation.json", import.meta.url), "utf8")));
const isolatedFiles = new Set(isolation.isolated);
const allowKnownFailures = process.env.RELEASE_KNOWN_FAILURES === "1";
const tests = readdirSync(new URL("../apps/api/src/", import.meta.url), { recursive: true })
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => `src/${name.replaceAll('\\', '/')}`);
const needsDatabase = (name) => name.endsWith(".integration.test.ts") || readFileSync(`${apiRoot}/${name}`, "utf8").includes("TEST_DATABASE_URL");
const url = process.env.TEST_DATABASE_URL;
let schema;
try { schema = new URL(url).searchParams.get("schema"); } catch { /* handled below */ }
if (!unitOnly && (!url || !/^fp_test_[a-z0-9_]+$/.test(schema ?? ""))) {
  throw new Error("TEST_DATABASE_URL must identify an isolated fp_test_* schema. Integration tests may not use application data.");
}
const explicit = process.argv.slice(2).filter((arg) => !["--unit", "--integration", "--coverage"].includes(arg));
const knownTests = new Set(tests);
const requested = explicit.map(name => {
  const normalized = relative(apiRoot, resolve(apiRoot, name)).replaceAll("\\", "/");
  if (!knownTests.has(normalized)) throw new Error(`Requested test file was not found: ${name}`);
  return normalized;
});
const selected = requested.length ? [...new Set(requested)] : tests.filter((name) => unitOnly ? !needsDatabase(name) : integrationOnly ? needsDatabase(name) : true);
if (unitOnly && selected.some(needsDatabase)) throw new Error("Database tests cannot run in unit mode.");
if (!selected.length) throw new Error("No tests selected.");
console.log(`[test-selection] ${selected.length} file(s): ${selected.join(", ")}`);
const environment = { ...process.env, NODE_ENV: "test", DATABASE_URL: url,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "unit-only-test-secret-with-32-characters",
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "http://localhost:4000",
  WEB_ORIGIN: process.env.WEB_ORIGIN ?? "http://localhost:3000" };
const unitEnvironment = { ...environment, DATABASE_URL: "postgresql://unit:unit@127.0.0.1:1/unit?schema=fp_test_unit",
  SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", SMTP_FROM: "unit@example.invalid", SMTP_USER: "", SMTP_PASSWORD: "", SMTP_SECURE: "false",
  SMTP_REQUIRE_TLS: "false", DATA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64") };
delete unitEnvironment.TEST_DATABASE_URL;
const coverageArgs = coverage ? ["--experimental-test-coverage", "--test-coverage-include=**/src/**/*.ts", "--test-coverage-include=**/web/lib/*.ts",
  "--test-coverage-exclude=**/*.test.ts", "--test-coverage-exclude=**/generated/**"] : [];
function runTests(files, env) {
  const reportDirectory = mkdtempSync(join(tmpdir(), "fp-api-report-"));
  const reportFile = join(reportDirectory, "outcomes.json");
  try {
    const result = spawnSync(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1",
      "--test-reporter=spec", "--test-reporter-destination=stdout",
      `--test-reporter=${new URL("./api-test-report.mjs", import.meta.url).href}`,
      `--test-reporter-destination=${reportFile}`, ...coverageArgs, ...files],
      { cwd: apiRoot, env, stdio: "inherit" });
    let report = null;
    try { report = JSON.parse(readFileSync(reportFile, "utf8")); } catch { /* Missing reports fail closed. */ }
    return { ...classifyTestRun(result, report, allowKnownFailures ? isolation.knownFailures : [], apiRoot), status: result.status };
  } finally {
    // This path was returned by mkdtemp, and must remain a direct child of the intended temp directory.
    if (dirname(reportDirectory) !== tmpdir()) throw new Error("Unexpected test-report directory.");
    rmSync(reportDirectory, { recursive: true, force: true });
  }
}
function migrate(connection) { return withTestMigrationLock(connection, () => {
  const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  const result = spawnSync(command, ["--filter", "@fourth-piramida/database", "db:migrate:deploy"], {
    cwd: projectRoot,
    env: { ...environment, DATABASE_URL: connection, TEST_DATABASE_URL: connection },
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}); }
let failed = false;
const units = selected.filter((name) => !needsDatabase(name));
const integration = selected.filter(needsDatabase);
const shared = integration.filter((name) => !isolatedFiles.has(name));
const isolated = integration.filter((name) => isolatedFiles.has(name));
for (const [files, env] of [[units, unitEnvironment], [shared, environment]]) {
  if (!files.length) continue;
  const result = runTests(files, env);
  if (!result.accepted) { console.error(`[test-failure] ${result.reason}`); failed = true; }
}
for (const [index, file] of isolated.entries()) {
  const connection = new URL(url);
  connection.searchParams.set("schema", freshTestSchema(`fp_test_iso_${index}`));
  const isolatedUrl = connection.toString();
  const isolatedEnvironment = { ...environment, DATABASE_URL: isolatedUrl, TEST_DATABASE_URL: isolatedUrl };
  console.log(`\n[isolated] ${file}`);
  const outcome = await runIsolatedTest({
    create: () => createOwnedTestSchema(isolatedUrl), migrate: () => migrate(isolatedUrl),
    run: () => runTests([file], isolatedEnvironment), cleanup: () => dropOwnedTestSchema(isolatedUrl),
  });
  for (const failure of outcome.infrastructureFailures) {
    console.error(`[infrastructure-failure] ${file}: ${failure.stage}: ${failure.message}`);
  }
  if (outcome.infrastructureFailures.length || !outcome.result?.accepted) {
    if (outcome.result && !outcome.result.accepted) console.error(`[test-failure] ${outcome.result.reason}`);
    failed = true;
  } else for (const known of outcome.result.known) {
    console.warn(`[known-failure] ${file}: ${known.testName}: exact assertion ${known.assertion.line}:${known.assertion.column}; ${known.reason}`);
  }
}
process.exitCode = failed ? 1 : 0;
