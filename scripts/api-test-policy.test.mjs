import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { classifyTestRun, runIsolatedTest, validateIsolationManifest } from "./api-test-policy.mjs";

const apiRoot = fileURLToPath(new URL("../apps/api/", import.meta.url));
const file = "src/known.integration.test.ts";
const entry = { file, testName: "known assertion", reason: "Tracked exception", assertion: {
  code: "ERR_ASSERTION", operator: "strictEqual", actual: false, expected: true, line: 12, column: 3,
} };
const leaf = { file: join(apiRoot, file), name: entry.testName, testId: 2, parentId: 1,
  failureType: "testCodeFailure", assertion: { ...entry.assertion } };
const parent = { file: join(apiRoot, file), name: "parent", testId: 1, parentId: 0, failureType: "subtestsFailed", assertion: null };
const failureReport = failures => ({ version: 1, failures, summary: {
  success: false, counts: { tests: failures.length, failed: failures.length, cancelled: 0 },
} });
const classify = (failures, allowances = [entry]) => classifyTestRun({ status: 1 }, failureReport(failures), allowances, apiRoot);

test("only the exact named assertion and its failed parent are allowed", () => {
  const result = classify([leaf, parent]);
  assert.equal(result.accepted, true);
  assert.deepEqual(result.known, [entry]);
});
for (const [name, change] of [
  ["another test in the same file", { name: "new regression" }],
  ["another file", { file: join(apiRoot, "src/other.integration.test.ts") }],
  ["another assertion location", { assertion: { ...entry.assertion, line: 13 } }],
  ["another assertion value", { assertion: { ...entry.assertion, actual: 0 } }],
  ["another assertion operator", { assertion: { ...entry.assertion, operator: "deepStrictEqual" } }],
  ["a test timeout", { failureType: "testTimeoutFailure" }],
  ["a process failure", { failureType: "testCodeFailure", assertion: null }],
]) test(`the exception rejects ${name}`, () => assert.equal(classify([{ ...leaf, ...change }, parent]).accepted, false));

test("an additional failing child cannot hide behind a known parent", () => {
  assert.equal(classify([leaf, { ...leaf, name: "new child", testId: 3 }, parent]).accepted, false);
});
test("an orphan failed parent and duplicate known failures are rejected", () => {
  assert.equal(classify([parent]).accepted, false);
  assert.equal(classify([leaf, { ...leaf, testId: 3 }, parent]).accepted, false);
});
test("exceptions remain disabled outside an explicitly qualified run", () => assert.equal(classify([leaf, parent], []).accepted, false));
test("missing/truncated reports, cancellation, signals and abnormal exits fail closed", () => {
  for (const [result, report] of [
    [{ status: 1 }, null], [{ status: 1 }, { version: 1, failures: [] }],
    [{ status: 1 }, { ...failureReport([leaf]), summary: { success: false, counts: { tests: 1, failed: 1, cancelled: 1 } } }],
    [{ status: null, signal: "SIGTERM" }, failureReport([leaf])], [{ status: 2 }, failureReport([leaf])],
    [{ status: 0 }, failureReport([leaf])],
  ]) assert.equal(classifyTestRun(result, report, [entry], apiRoot).accepted, false);
});
test("a known test that passes does not require a failure to keep the gate green", () => {
  const report = { version: 1, failures: [], summary: { success: true, counts: { tests: 1, failed: 0, cancelled: 0 } } };
  assert.equal(classifyTestRun({ status: 0 }, report, [entry], apiRoot).accepted, true);
});
test("file-only allowances are invalid configuration", () => {
  assert.throws(() => validateIsolationManifest({ isolated: [file], knownFailures: [{ file, reason: "Too broad" }] }));
  assert.doesNotThrow(() => validateIsolationManifest({ isolated: [file], knownFailures: [entry] }));
});

for (const failureStage of ["create", "migration", "test process", "cleanup"]) {
  test(`${failureStage} errors always remain infrastructure failures`, async () => {
    const calls = [];
    const result = await runIsolatedTest({
      create: async () => { calls.push("create"); if (failureStage === "create") throw new Error("Cannot connect"); return true; },
      migrate: () => { calls.push("migration"); return failureStage === "migration" ? 1 : 0; },
      run: () => { calls.push("test process"); if (failureStage === "test process") throw new Error("Cannot spawn"); return { accepted: true, known: [entry] }; },
      cleanup: async () => { calls.push("cleanup"); if (failureStage === "cleanup") throw new Error("Cannot drop"); },
    });
    assert.equal(result.infrastructureFailures.length, 1);
    assert.equal(result.infrastructureFailures[0].stage, failureStage);
    assert.equal(calls.includes("cleanup"), failureStage !== "create");
    if (failureStage === "migration") assert.equal(calls.includes("test process"), false);
  });
}
test("schema ownership is required and an existing schema is never cleaned up", async () => {
  const result = await runIsolatedTest({ create: () => false, migrate: () => assert.fail("must not migrate"),
    run: () => assert.fail("must not run"), cleanup: () => assert.fail("must not clean up") });
  assert.equal(result.infrastructureFailures[0].stage, "create");
});

test("the actual Node reporter distinguishes assertions from crashed test files", () => {
  const directory = mkdtempSync(join(tmpdir(), "fp-policy-test-"));
  try {
    const fixture = join(directory, "fixture.mjs"), reportFile = join(directory, "report.json");
    writeFileSync(fixture, "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('parent', async t => { await t.test('known assertion', () => assert.equal(false, true)); });\n");
    const run = () => {
      const environment = { ...process.env };
      delete environment.NODE_TEST_CONTEXT;
      const result = spawnSync(process.execPath, ["--test", `--test-reporter=${new URL("./api-test-report.mjs", import.meta.url).href}`,
        `--test-reporter-destination=${reportFile}`, fixture], { encoding: "utf8", env: environment });
      assert.ok(!result.error, result.error?.message);
      assert.ok(result.status === 0 || result.status === 1, result.stderr);
      return { result, report: JSON.parse(readFileSync(reportFile, "utf8")) };
    };
    const { result, report } = run();
    const actualLeaf = report.failures.find(item => item.failureType === "testCodeFailure");
    assert.equal(actualLeaf.assertion.line, 3);
    const allowance = { ...entry, file: "fixture.mjs", assertion: actualLeaf.assertion };
    assert.equal(classifyTestRun(result, report, [allowance], directory).accepted, true);
    writeFileSync(fixture, "import test from 'node:test';\ntest('known assertion', () => process.exit(1));\n");
    const crashed = run();
    assert.equal(classifyTestRun(crashed.result, crashed.report, [allowance], directory).accepted, false);
  } finally {
    if (dirname(directory) !== tmpdir()) throw new Error("Unexpected policy-test directory.");
    rmSync(directory, { recursive: true, force: true });
  }
});
