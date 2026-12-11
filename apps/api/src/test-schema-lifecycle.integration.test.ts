import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("test schema cleanup drops owned fixtures and refuses application or pre-existing schemas", async () => {
  const connection = new URL(process.env["TEST_DATABASE_URL"]!);
  assert.match(connection.searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  const { createOwnedTestSchema, dropOwnedTestSchema } = await import(new URL("../../../scripts/test-schema.mjs", import.meta.url).href);
  const { database } = await import("./database.js");
  const name = `fp_test_ownership_${randomUUID().replaceAll("-", "")}`;
  connection.searchParams.set("schema", name);
  try {
    assert.equal(await createOwnedTestSchema(connection.toString()), true);
    assert.equal(await createOwnedTestSchema(connection.toString()), false);
    await dropOwnedTestSchema(connection.toString());
    await dropOwnedTestSchema(connection.toString());
    const absent = await database.$queryRawUnsafe<{ count: bigint }[]>("SELECT count(*) FROM pg_namespace WHERE nspname=$1", name);
    assert.equal(absent[0]?.count, 0n);
    await database.$executeRawUnsafe(`CREATE SCHEMA "${name}"`);
    assert.equal(await createOwnedTestSchema(connection.toString()), false);
    await assert.rejects(dropOwnedTestSchema(connection.toString()), /not created by/);
    const present = await database.$queryRawUnsafe<{ count: bigint }[]>("SELECT count(*) FROM pg_namespace WHERE nspname=$1", name);
    assert.equal(present[0]?.count, 1n);
    connection.searchParams.set("schema", "public");
    await assert.rejects(dropOwnedTestSchema(connection.toString()), /isolated/);
  } finally {
    // Only the uniquely named fixture created above is removed; no older schema is claimed.
    await database.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${name}"`);
    await database.$disconnect();
  }
});
