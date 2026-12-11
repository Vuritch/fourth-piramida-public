import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
export function freshTestSchema(prefix = "fp_test_run") {
  if (!/^fp_test_[a-z0-9_]+$/.test(prefix) || prefix.length > 31) throw new Error("Invalid test schema prefix.");
  return `${prefix}_${Date.now()}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}
const requireDatabase = createRequire(new URL("../packages/database/package.json", import.meta.url));
const { Client } = requireDatabase("pg");
const marker = "fourth-piramida:owned-disposable-test-schema:v1";
function target(connectionString) {
  const url = new URL(connectionString), schema = url.searchParams.get("schema");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !/^fp_test_[a-z0-9_]+$/.test(schema ?? "") || schema.length > 63) throw new Error("Test schema cleanup requires a local isolated fp_test_* database with a name of at most 63 characters.");
  return { url, schema };
}
async function withClient(connectionString, action) {
  const { url, schema } = target(connectionString);
  const client = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000 });
  try { await client.connect(); return await action(client, schema); } finally { await client.end(); }
}
export function createOwnedTestSchema(connectionString) {
  return withClient(connectionString, async (client, schema) => {
    const exists = (await client.query("SELECT 1 FROM pg_namespace WHERE nspname=$1", [schema])).rowCount;
    if (exists) return false;
    await client.query("BEGIN");
    try {
      await client.query(`CREATE SCHEMA "${schema}"`);
      await client.query(`COMMENT ON SCHEMA "${schema}" IS '${marker}'`);
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      if (error.code === "42P06" || error.code === "23505" && error.constraint === "pg_namespace_nspname_index") return false;
      throw error;
    }
  });
}
export function dropOwnedTestSchema(connectionString) {
  return withClient(connectionString, async (client, schema) => {
    const row = (await client.query("SELECT obj_description(oid,'pg_namespace') AS marker FROM pg_namespace WHERE nspname=$1", [schema])).rows[0];
    if (!row) return;
    if (row.marker !== marker) throw new Error("Refusing to drop a schema not created by the disposable test runner.");
    await client.query(`DROP SCHEMA "${schema}" CASCADE`);
  });
}
export function assertOwnedTestSchema(connectionString) {
  return withClient(connectionString, async (client, schema) => {
    const row = (await client.query("SELECT obj_description(oid,'pg_namespace') AS marker FROM pg_namespace WHERE nspname=$1", [schema])).rows[0];
    if (row?.marker !== marker) throw new Error("Browser fixtures require a locally owned disposable test schema.");
  });
}
// Prisma's migration lock alone can deadlock a concurrent-index migration with
// another migration process waiting inside PostgreSQL. Wait outside a database
// transaction, and serialize disposable migrations across schemas in this DB.
export function withTestMigrationLock(connectionString, work) {
  return withClient(connectionString, async client => {
    const started = Date.now();
    while (!(await client.query("SELECT pg_try_advisory_lock(734002,0) AS acquired")).rows[0].acquired) {
      if (Date.now()-started > 180000) throw new Error("Another disposable test migration is still running. Retry after it finishes.");
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    try { return await work(); }
    finally { await client.query("SELECT pg_advisory_unlock(734002,0)"); }
  });
}
