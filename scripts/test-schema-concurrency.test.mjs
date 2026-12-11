import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { createOwnedTestSchema, dropOwnedTestSchema, assertOwnedTestSchema, freshTestSchema } from "./test-schema.mjs";
test("fresh schema names remain unique even when many callers share one timestamp", t => {
  t.mock.method(Date, "now", () => 1793184730000);
  const names = Array.from({ length: 1000 }, () => freshTestSchema());
  assert.equal(new Set(names).size, names.length); names.forEach(name => { assert.match(name, /^fp_test_[a-z0-9_]+$/); assert.ok(name.length <= 63); });
  assert.ok(freshTestSchema("fp_test_stabilization").length <= 63);
});
test("parallel creation has exactly one owner and commits the ownership marker atomically", async () => {
  createRequire(new URL("../packages/database/package.json", import.meta.url))("dotenv").config({ path: new URL("../.env", import.meta.url), quiet: true });
  const url = new URL(process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL); url.searchParams.set("schema", freshTestSchema("fp_test_schema_race"));
  let owned = false;
  try {
    const results = await Promise.all([createOwnedTestSchema(url.toString()), createOwnedTestSchema(url.toString())]);
    owned = results.includes(true); assert.equal(results.filter(Boolean).length, 1); await assertOwnedTestSchema(url.toString());
  } finally { if (owned) await dropOwnedTestSchema(url.toString()); }
});
