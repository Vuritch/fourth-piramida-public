import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createOwnedTestSchema, dropOwnedTestSchema, withTestMigrationLock } from "./test-schema.mjs";

const root = resolve(import.meta.dirname, ".."), config = {};
createRequire(root + "/packages/database/package.json")("dotenv").config({ path: root + "/.env", processEnv: config, quiet: true });
const target = new URL(process.env.TEST_DATABASE_URL ?? config.DATABASE_URL);
// Always create our own schema, even when an explicit test URL is provided.
target.searchParams.set("schema", `fp_test_wallet_${Date.now()}`);
const evidence = resolve(process.env.WALLET_TEST_EVIDENCE ?? root + "/test-results/wallet");
mkdirSync(evidence, { recursive: true });
const env = { ...process.env, NODE_ENV: "test", DATABASE_URL: target.toString(), TEST_DATABASE_URL: target.toString(),
  BETTER_AUTH_SECRET: "isolated-wallet-test-secret-at-least-32-characters", BETTER_AUTH_URL: "http://localhost:4107", WEB_ORIGIN: "http://localhost:3107",
  API_INTERNAL_URL: "http://localhost:4107", API_RUN_JOBS: "false", FX_PROVIDER: "DISABLED", REQUIRE_PLATFORM_MFA: "false", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "",
  SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", SMTP_FROM: "wallet@example.invalid", SMTP_SECURE: "false", SMTP_REQUIRE_TLS: "false", SMTP_USER: "", SMTP_PASSWORD: "",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), DOCUMENT_LOCAL_DIR: evidence + "/private-documents", DOCUMENT_S3_BUCKET: "", DOCUMENT_S3_REGION: "", WALLET_TEST_EVIDENCE: evidence,
  NEXT_DIST_DIR: ".next-wallet-verification" };
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
async function run(name, command, args, cwd = root) {
  const file = resolve(evidence, `${name}.log`); writeFileSync(file, "");
  const code = await new Promise((done, reject) => {
    // pnpm arguments are fixed literals; no connection strings or user input enter the shell.
    const child = spawn(command, args, { cwd, env, windowsHide: true, shell: command === "pnpm.cmd" });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", b => appendFileSync(file, b));
    child.once("error", reject); child.once("close", done);
  });
  console.log(`${name}: ${code === 0 ? "passed" : "failed"} (${file})`);
  if (code !== 0) throw new Error(`${name} failed; inspect its evidence log.`);
}
if (!await createOwnedTestSchema(target.toString())) throw new Error("Refusing to reuse an existing test schema.");
try {
  await withTestMigrationLock(target.toString(), () => run("migrations", pnpm, ["exec", "prisma", "migrate", "deploy", "--config", "prisma7.config.ts"], root + "/packages/database"));
  if (process.argv.includes("--browser")) {
    if (!process.argv.includes("--reuse-build")) {
    await run("database-build", pnpm, ["--filter", "@fourth-piramida/database", "build"]);
    await run("localization-build", pnpm, ["--filter", "@fourth-piramida/localization", "build"]);
    await run("api-build", pnpm, ["--filter", "@fourth-piramida/api", "build"]);
    await run("web-build", pnpm, ["--filter", "@fourth-piramida/web", "build"]);
    }
    await run("wallet-browser", pnpm, ["exec", "playwright", "test", "--config", "e2e/wallet.config.mjs"]);
  } else {
    // The existing HTTP fixture explicitly tests the project's standard trusted origin.
    env.BETTER_AUTH_URL = "http://localhost:4000"; env.WEB_ORIGIN = "http://localhost:3000";
    const tests = ["src/modules/wallet/wallet-audit.integration.test.ts", "src/modules/wallet/wallet.integration.test.ts", "src/modules/wallet/wallet-booking.integration.test.ts", "src/modules/wallet/wallet-http.integration.test.ts"];
    if (process.argv.includes("--regressions")) tests.push("src/modules/bookings/booking-lifecycle.integration.test.ts", "src/modules/bookings/booking-amendment-lifecycle.integration.test.ts", "src/modules/bookings/meeting-remediation-regressions.integration.test.ts");
    await run("wallet-integration", process.execPath, ["scripts/test-api.mjs", "--integration", ...(process.argv.includes("--all") ? [] : tests)]);
  }
} finally {
  await dropOwnedTestSchema(target.toString());
  writeFileSync(resolve(evidence, "schema-cleanup.json"), JSON.stringify({ schema: target.searchParams.get("schema"), dropped: true }));
  console.log("Owned wallet test schema removed. The application database was not migrated.");
}
