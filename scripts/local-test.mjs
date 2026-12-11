import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const dbRequire = createRequire(new URL("../packages/database/package.json", import.meta.url));
const { config } = dbRequire("dotenv");
config({ path: new URL("../.env", import.meta.url), quiet: true });
if (process.env.NODE_ENV === "production") throw new Error("Local test setup must not run in production.");
const { freshTestSchema } = await import("./test-schema.mjs");
const schema = process.env.TEST_SCHEMA ?? freshTestSchema("fp_test_stabilization");
if (!/^fp_test_[a-z0-9_]+$/.test(schema)) throw new Error("Use an isolated lowercase fp_test_* schema.");
const url = new URL(process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Local test setup requires a local PostgreSQL host.");
url.searchParams.set("schema", schema);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL = url.toString();
const prepareOnly = process.argv.includes("--prepare-only");
const { createOwnedTestSchema, dropOwnedTestSchema, withTestMigrationLock, assertOwnedTestSchema } = await import("./test-schema.mjs");
const owned = await createOwnedTestSchema(url.toString());
if (!owned) {
  await assertOwnedTestSchema(url.toString());
  if (!prepareOnly) throw new Error("The test schema already exists. Choose a fresh schema instead of reusing another run's fixtures.");
}
const keepSchema = process.argv.includes("--keep-schema");
let setupComplete = false;
try {
await withTestMigrationLock(url.toString(), async () => {
for (const command of ["db:migrate:deploy", "build"]) {
  const result = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm",
    ["--filter", "@fourth-piramida/database", command], { stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Setup command failed (${result.status ?? 1}).`);
}
});
for (const dependency of ["@fourth-piramida/access", "@fourth-piramida/localization"]) {
  const result = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["--filter", dependency, "build"], { stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${dependency} build failed (${result.status ?? 1}).`);
}
setupComplete = true;
if (!prepareOnly) {
const result = spawnSync(process.execPath, [fileURLToPath(new URL("test-api.mjs", import.meta.url)), ...process.argv.slice(2).filter((flag) => flag !== "--keep-schema")],
  { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

}
} finally {
  if (owned && !keepSchema && (!prepareOnly || !setupComplete)) await dropOwnedTestSchema(url.toString());
  else console.log(`Test schema retained: ${schema}`);
}
