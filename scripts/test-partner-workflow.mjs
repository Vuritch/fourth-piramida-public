import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { createOwnedTestSchema, dropOwnedTestSchema } from "./test-schema.mjs";
const root = new URL("../", import.meta.url), config = {};
createRequire(new URL("../packages/database/package.json", import.meta.url))("dotenv").config({ path: new URL("../.env", import.meta.url), processEnv: config, quiet: true });
const url = new URL(process.env.TEST_DATABASE_URL ?? config.DATABASE_URL);
url.searchParams.set("schema", `fp_test_partner_browser_${Date.now()}`);
const distDir = process.env.NEXT_DIST_DIR ?? ".next-partner-verification";
const environment = { ...process.env, TEST_SCHEMA: url.searchParams.get("schema"), TEST_DATABASE_URL: url.toString(), DATABASE_URL: url.toString(),
  NEXT_DIST_DIR: distDir, API_RUN_JOBS: "false", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "" };
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const reuseBuild = process.argv.includes("--reuse-build");
if (reuseBuild && (!existsSync(new URL(`../apps/web/${distDir}/BUILD_ID`, import.meta.url)) || !existsSync(new URL("../apps/api/dist/server.js", import.meta.url)))) throw new Error("Build the Partner test application before reusing it.");
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env: environment, stdio: "inherit", windowsHide: true, shell: command.endsWith(".cmd") });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Partner browser verification failed (${result.status}).`);
}
if (!await createOwnedTestSchema(url.toString())) throw new Error("An unused owned browser schema is required.");
try {
  run(process.execPath, ["scripts/local-test.mjs", "--prepare-only"]);
  if (!reuseBuild) run(pnpm, ["--filter", "@fourth-piramida/api", "build"]);
  const { createPrismaClient } = await import("../packages/database/dist/client.js"), db = createPrismaClient(url.toString());
  try {
    await db.user.create({ data: { name: "Translation test administrator", email: "partner-translations@example.invalid", role: "PLATFORM_ADMIN", emailVerified: true } });
    for (const language of [{ code: "en", name: "English", nativeName: "English", direction: "LTR", isSource: true, isDefault: true },
      { code: "ar", name: "Arabic", nativeName: "العربية", direction: "RTL", isSource: false, isDefault: false }]) {
      await db.platformLanguage.upsert({ where: { code: language.code }, create: { ...language, isEnabled: true }, update: { ...language, isEnabled: true } });
    }
  } finally { await db.$disconnect(); }
  run(process.execPath, ["apps/api/dist/scripts/seed-complete-translations.js"]);
  if (!reuseBuild) run(pnpm, ["--filter", "@fourth-piramida/web", "build"]);
  const playwright = createRequire(new URL("../package.json", import.meta.url)).resolve("@playwright/test/cli");
  run(process.execPath, [playwright, "test", "--config=e2e/partner-workflow.config.mjs", ...process.argv.slice(2).filter(arg => arg !== "--reuse-build")]);
} finally {
  await dropOwnedTestSchema(url.toString());
  console.log("Owned Partner browser schema removed.");
}
