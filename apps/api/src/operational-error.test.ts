import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { databaseConcurrencyConflict, operationalError, retryDatabaseTransaction } from "./operational-error.js";

test("database conflicts recognize nested driver codes without matching unrelated errors", () => {
  for (const code of ["P2034", "40001", "40P01"]) {
    assert.equal(databaseConcurrencyConflict({ meta: { driverAdapterError: { cause: { originalError: { originalCode: code } } } } }), true);
    assert.equal(operationalError({ meta: { driverAdapterError: { cause: { originalError: { originalCode: code } } } } }).errorCode, code);
  }
  const cycle: Record<string, unknown> = {}; cycle["cause"] = cycle;
  assert.equal(databaseConcurrencyConflict(cycle), false);
  assert.equal(databaseConcurrencyConflict({ code: "P2002", message: "40001 in private SQL text" }), false);
});

test("database-only transaction retries rollbacks with a finite attempt limit", async () => {
  let calls = 0;
  assert.equal(await retryDatabaseTransaction(async () => { if (++calls < 3) throw { code: "40001" }; return "committed"; }), "committed");
  assert.equal(calls, 3); calls = 0;
  await assert.rejects(retryDatabaseTransaction(async () => { calls++; throw { code: "40P01" }; })); assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(retryDatabaseTransaction(async () => { calls++; throw { code: "P2002" }; })); assert.equal(calls, 1);
});
test("operational diagnostics retain nested codes but omit raw SQL and personal data", () => {
  const error = Object.assign(new Error("SELECT password='do-not-log'; guest@example.invalid"), { cause: { code: "55P03", constraint: "safe_constraint", message: "private-address" } });
  const result = operationalError(error);
  assert.equal(result.errorCode, "55P03"); assert.equal(result.constraint, "safe_constraint");
  assert.match(result.hint, /lock/); assert.doesNotMatch(JSON.stringify(result), /do-not-log|guest@|private-address|SELECT/);
});
test("production uncaught errors and rejected promises exit with sanitized fatal diagnostics", () => {
  for (const operation of ["throw new Error('private-password')", "Promise.reject(new Error('private-password'))"]) {
    const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `import { installFatalErrorHandlers } from './src/fatal-errors.ts'; installFatalErrorHandlers('api'); ${operation};`], { encoding: "utf8", env: { ...process.env, NODE_ENV: "production" } });
    assert.equal(result.status, 1); assert.match(result.stderr, /process_failure/); assert.doesNotMatch(result.stderr, /private-password/);
  }
});
