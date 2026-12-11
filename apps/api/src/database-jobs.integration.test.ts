import assert from "node:assert/strict";
import test from "node:test";
import { createPrismaClient, runExclusiveDatabaseJob } from "@fourth-piramida/database";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
test("database pool enforces server query and lock timeouts", { skip: !schema || !/^fp_test_[a-z0-9_]+$/.test(schema) }, async () => {
  const previous = process.env["DATABASE_STATEMENT_TIMEOUT_MS"];
  process.env["DATABASE_STATEMENT_TIMEOUT_MS"] = "100";
  const client = createPrismaClient(testUrl!);
  if (previous === undefined) delete process.env["DATABASE_STATEMENT_TIMEOUT_MS"]; else process.env["DATABASE_STATEMENT_TIMEOUT_MS"] = previous;
  try {
    assert.deepEqual(await client.$queryRawUnsafe("SHOW statement_timeout"), [{ statement_timeout: "100ms" }]);
    assert.deepEqual(await client.$queryRawUnsafe("SHOW lock_timeout"), [{ lock_timeout: "5s" }]);
    await assert.rejects(client.$queryRawUnsafe("SELECT pg_sleep(1)"));
    assert.deepEqual(await client.$queryRawUnsafe("SELECT 1 AS usable"), [{ usable: 1 }]);
  } finally { await client.$disconnect(); }
});
test("separate job sessions exclude concurrent work and release locks after errors",
  { skip: !schema || !/^fp_test_[a-z0-9_]+$/.test(schema) }, async () => {
    if (!testUrl) throw new Error("An isolated TEST_DATABASE_URL is required.");
    let release!: () => void;
    let started!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const ready = new Promise<void>((resolve) => { started = resolve; });
    const key = 900001;
    const first = runExclusiveDatabaseJob(testUrl, key, async () => { started(); await hold; return "first"; });
    await ready;
    try {
      assert.deepEqual(await runExclusiveDatabaseJob(testUrl, key, async () => { throw new Error("Should not run"); }),
        { acquired: false });
    } finally { release(); }
    assert.deepEqual(await first, { acquired: true, result: "first" });
    await assert.rejects(runExclusiveDatabaseJob(testUrl, key, async () => { throw new Error("Simulated job failure"); }));
    assert.deepEqual(await runExclusiveDatabaseJob(testUrl, key, async () => "next"), { acquired: true, result: "next" });
  });
