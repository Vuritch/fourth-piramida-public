import { isDeepStrictEqual } from "node:util";
import { relative, resolve } from "node:path";

export function validateIsolationManifest(manifest) {
  if (!Array.isArray(manifest.isolated) || !Array.isArray(manifest.knownFailures)) throw new Error("Invalid test isolation manifest.");
  const isolated = new Set(manifest.isolated);
  if (isolated.size !== manifest.isolated.length) throw new Error("Duplicate isolated test file.");
  const identities = new Set();
  for (const entry of manifest.knownFailures) {
    if (!isolated.has(entry.file) || typeof entry.testName !== "string" || !entry.testName || !entry.reason
      || entry.assertion?.code !== "ERR_ASSERTION" || entry.assertion.operator !== "strictEqual"
      || !Number.isInteger(entry.assertion.line) || entry.assertion.line < 1
      || !Number.isInteger(entry.assertion.column) || entry.assertion.column < 1
      || !("actual" in entry.assertion) || !("expected" in entry.assertion)) {
      throw new Error("Known failures must identify an isolated test and its exact assertion.");
    }
    const identity = `${entry.file}:${entry.testName}`;
    if (identities.has(identity)) throw new Error("Duplicate known test failure.");
    identities.add(identity);
  }
  return manifest;
}

export function classifyTestRun(result, report, allowances = [], apiRoot = process.cwd()) {
  const reject = reason => ({ accepted: false, known: [], reason });
  if (result.error || result.signal || ![0, 1].includes(result.status)) return reject("Test process failed or was interrupted.");
  if (report?.version !== 1 || !report.summary || !Array.isArray(report.failures)
    || !Number.isInteger(report.summary.counts?.tests) || report.summary.counts.tests < 1) {
    return reject("A complete structured test report is required.");
  }
  if (report.summary.counts.cancelled !== 0) return reject("Cancelled tests cannot be allowed.");
  if (result.status === 0) return report.summary.success === true && report.failures.length === 0
    ? { accepted: true, known: [], reason: "All tests passed." }
    : reject("Exit status and structured results disagree.");
  if (report.summary.success !== false || report.summary.counts.failed !== report.failures.length || !report.failures.length) {
    return reject("Failure summary does not account for every test failure.");
  }
  const acceptedIds = new Set(), known = [], used = new Set();
  for (const failure of report.failures.filter(item => item.failureType !== "subtestsFailed")) {
    const file = failure.file ? relative(resolve(apiRoot), resolve(failure.file)).replaceAll("\\", "/") : null;
    const entry = allowances.find(item => item.file === file && item.testName === failure.name
      && failure.failureType === "testCodeFailure" && isDeepStrictEqual(item.assertion, failure.assertion));
    if (!entry || used.has(entry) || !Number.isInteger(failure.testId)) return reject(`Unexpected failure: ${file ?? "unknown file"}: ${failure.name}`);
    used.add(entry); acceptedIds.add(failure.testId); known.push(entry);
  }
  // A failed parent is accepted only when all of its failed children were individually matched.
  const parents = report.failures.filter(item => item.failureType === "subtestsFailed");
  let pending = [...parents];
  while (pending.length) {
    const remaining = pending.filter(parent => {
      const children = report.failures.filter(item => item.parentId === parent.testId);
      if (!Number.isInteger(parent.testId) || !children.length || children.some(item => !acceptedIds.has(item.testId))) return true;
      acceptedIds.add(parent.testId); return false;
    });
    if (remaining.length === pending.length) return reject("An unmatched failed parent or child remains.");
    pending = remaining;
  }
  return known.length ? { accepted: true, known, reason: "Only exact documented assertions failed." }
    : reject("No documented assertion explains this failure.");
}

export async function runIsolatedTest({ create, migrate, run, cleanup }) {
  let owned = false, result = null, stage = "create";
  const infrastructureFailures = [];
  try {
    owned = await create();
    if (!owned) throw new Error("Refusing to reuse an existing schema.");
    stage = "migration";
    const migrationStatus = await migrate();
    if (migrationStatus !== 0) throw new Error(`Migration failed (${migrationStatus}).`);
    stage = "test process";
    result = await run();
  } catch (error) {
    infrastructureFailures.push({ stage, message: error instanceof Error ? error.message : "Infrastructure error" });
  } finally {
    if (owned) {
      try { await cleanup(); }
      catch (error) { infrastructureFailures.push({ stage: "cleanup", message: error instanceof Error ? error.message : "Cleanup error" }); }
    }
  }
  return { result, infrastructureFailures };
}
