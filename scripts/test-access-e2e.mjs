import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createOwnedTestSchema, dropOwnedTestSchema } from "./test-schema.mjs";

const root = new URL("../", import.meta.url), config = {};
createRequire(new URL("../packages/database/package.json", import.meta.url))("dotenv").config({ path: new URL("../.env", import.meta.url), processEnv: config, quiet: true });
const url = new URL(process.env.TEST_DATABASE_URL ?? config.DATABASE_URL);
url.searchParams.set("schema", `fp_test_access_browser_${Date.now()}`);
const environment = { ...process.env, TEST_SCHEMA: url.searchParams.get("schema"), TEST_DATABASE_URL: url.toString(), DATABASE_URL: url.toString(), NODE_ENV: "test" };
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env: environment, stdio: "inherit", windowsHide: true, shell: command.endsWith(".cmd") });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Access browser verification failed (${result.status}).`);
}
if (!await createOwnedTestSchema(url.toString())) throw new Error("An unused owned browser-test schema is required.");
try {
  run(process.execPath, ["scripts/local-test.mjs", "--prepare-only"]);
  run(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["exec", "playwright", "test", "e2e/access.spec.mjs"]);
} finally {
  await dropOwnedTestSchema(url.toString());
  console.log("Owned staff-access browser schema removed.");
}
