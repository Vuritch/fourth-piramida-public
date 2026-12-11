import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, existsSync } from "node:fs";
import { createOwnedTestSchema, dropOwnedTestSchema, withTestMigrationLock, freshTestSchema } from "./test-schema.mjs";

const root = resolve(import.meta.dirname, ".."), settings = {};
const nextEnvFile = resolve(root, "apps", "web", "next-env.d.ts");
const savedNextEnv = existsSync(nextEnvFile) ? readFileSync(nextEnvFile, "utf8") : null;
const skipBuild = process.argv.includes("--skip-build");
createRequire(root + "/packages/database/package.json")("dotenv").config({ path: root + "/.env", processEnv: settings, quiet: true });
if (process.env.NODE_ENV === "production") throw new Error("Catalog verification requires a local test environment.");
const evidence = resolve(root, "test-results", `catalog-safety-${Date.now()}`), url = new URL(process.env.TEST_DATABASE_URL ?? settings.DATABASE_URL ?? process.env.DATABASE_URL);
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw new Error("Catalog verification requires local PostgreSQL.");
url.searchParams.set("schema", freshTestSchema("fp_test_catalog_safety")); mkdirSync(evidence, { recursive: true });
const env = { ...process.env, DATABASE_URL: url.href, TEST_DATABASE_URL: url.href, NODE_ENV: "test", API_RUN_JOBS: "false", FX_PROVIDER: "DISABLED",
  BETTER_AUTH_SECRET: "fictional-catalog-test-secret-at-least-32-characters", BETTER_AUTH_URL: "http://localhost:4129", WEB_ORIGIN: "http://localhost:3129", API_INTERNAL_URL: "http://localhost:4129", REQUIRE_PLATFORM_MFA: "false",
  SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", SMTP_FROM: "test@example.invalid", SMTP_USER: "", SMTP_PASSWORD: "", SMTP_SECURE: "false", SMTP_REQUIRE_TLS: "false", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"), DOCUMENT_LOCAL_DIR: evidence + "/private-documents", DOCUMENT_S3_BUCKET: "", DOCUMENT_S3_REGION: "", NEXT_DIST_DIR: ".next-catalog-safety", REVIEW_EVIDENCE: evidence };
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
  if (!skipBuild) await run("api-build", pnpm, ["--filter", "@fourth-piramida/api", "build"]);
  await run("integration", process.execPath, ["scripts/test-api.mjs", "--integration", "src/modules/catalog/product-draft-deletion.integration.test.ts", "src/modules/catalog/product-editor-concurrency.integration.test.ts", "src/modules/catalog/product-options.integration.test.ts"]);
  if (!skipBuild) await run("web-build", pnpm, ["--filter", "@fourth-piramida/web", "build"]);
  await run("browser", pnpm, ["exec", "playwright", "test", "--config", "e2e/catalog-safety.config.mjs"]);
} finally {
  if (savedNextEnv && existsSync(nextEnvFile)) writeFileSync(nextEnvFile, savedNextEnv);
  await dropOwnedTestSchema(url.href); writeFileSync(evidence + "/cleanup.json", JSON.stringify({ schema: url.searchParams.get("schema"), dropped: true }));
}
