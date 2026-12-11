import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { createOwnedTestSchema, dropOwnedTestSchema, withTestMigrationLock, freshTestSchema } from "./test-schema.mjs";

const root = resolve(import.meta.dirname, ".."), settings = {};
const skipBuild = process.argv.includes("--skip-build");
createRequire(root + "/packages/database/package.json")("dotenv").config({ path: root + "/.env", processEnv: settings, quiet: true });
if (process.env.NODE_ENV === "production") throw new Error("Theme verification requires a local test environment.");
const evidence = resolve(root, "test-results", `theme-${Date.now()}`), url = new URL(process.env.TEST_DATABASE_URL ?? settings.DATABASE_URL ?? process.env.DATABASE_URL);
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw new Error("Theme verification requires local PostgreSQL.");
url.searchParams.set("schema", freshTestSchema("fp_test_theme_browser")); mkdirSync(evidence, { recursive: true });
const env = { ...process.env, DATABASE_URL: url.href, TEST_DATABASE_URL: url.href, NODE_ENV: "test", API_RUN_JOBS: "false", FX_PROVIDER: "DISABLED",
  BETTER_AUTH_SECRET: "fictional-theme-test-secret-at-least-32-characters", BETTER_AUTH_URL: "http://localhost:4137", WEB_ORIGIN: "http://localhost:3137", API_INTERNAL_URL: "http://localhost:4137", REQUIRE_PLATFORM_MFA: "false",
  SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", SMTP_FROM: "test@example.invalid", SMTP_USER: "", SMTP_PASSWORD: "", SMTP_SECURE: "false", SMTP_REQUIRE_TLS: "false", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"), DOCUMENT_LOCAL_DIR: evidence + "/private-documents", DOCUMENT_S3_BUCKET: "", DOCUMENT_S3_REGION: "", NEXT_DIST_DIR: ".next-theme-verification", THEME_TEST_EVIDENCE: evidence };
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
async function run(name, command, args, cwd = root) {
  const log = evidence + "/" + name + ".log"; writeFileSync(log, "");
  console.log(`${name}: running (${log})`);
  const code = await new Promise((done, reject) => { const child = spawn(command, args, { cwd, env, windowsHide: true, shell: command === "pnpm.cmd" }); for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => appendFileSync(log, chunk)); child.once("error", reject); child.once("close", done); });
  console.log(`${name}: ${code === 0 ? "passed" : "failed"}`); if (code !== 0) throw new Error(name + " failed; see " + log);
}
if (!await createOwnedTestSchema(url.href)) throw new Error("Refusing an existing schema.");
try {
  await withTestMigrationLock(url.href, () => run("migrations", pnpm, ["exec", "prisma", "migrate", "deploy", "--config", "prisma7.config.ts"], root + "/packages/database"));
  await run("lint", pnpm, ["lint"]);
  await run("localization", pnpm, ["i18n:check"]);
  await run("types", pnpm, ["typecheck"]);
  if (!skipBuild) await run("api-build", pnpm, ["--filter", "@fourth-piramida/api", "build"]);
  if (!skipBuild) await run("web-build", pnpm, ["--filter", "@fourth-piramida/web", "build"]);
  await run("browser", pnpm, ["exec", "playwright", "test", "--config", "e2e/theme-controls.config.mjs"]);
} finally {
  await dropOwnedTestSchema(url.href); writeFileSync(evidence + "/cleanup.json", JSON.stringify({ schema: url.searchParams.get("schema"), dropped: true }));
}
