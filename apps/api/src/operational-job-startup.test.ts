import assert from "node:assert/strict";
import { test } from "node:test";
import { runJobWithStartupRetry } from "./operational-job-startup.js";

test("worker startup retries before entering the job and runs the work once", async () => {
  const attempts: number[] = [];
  let runs = 0;
  let workCalls = 0;
  await runJobWithStartupRetry(async (markWorkStarted) => {
    if (++runs < 3) throw new Error("Could not prepare the job");
    markWorkStarted();
    workCalls++;
  }, () => false, (_error, attempt) => { attempts.push(attempt); }, [0, 0]);
  assert.deepEqual(attempts, [1, 2]);
  assert.equal(workCalls, 1);
});

test("worker startup does not immediately replay work after a failed completion", async () => {
  const failure = new Error("Could not record completion");
  let workCalls = 0;
  await assert.rejects(runJobWithStartupRetry(async (markWorkStarted) => {
    markWorkStarted();
    workCalls++;
    throw failure;
  }, () => false, () => { assert.fail("Work has already started"); }, [0]), failure);
  assert.equal(workCalls, 1);
});

test("worker startup stops retrying when preparation failures exhaust the retry budget", async () => {
  const failure = new Error("Could not connect to the database");
  let runs = 0;
  await assert.rejects(runJobWithStartupRetry(async () => {
    runs++;
    throw failure;
  }, () => false, () => {}, [0, 0]), failure);
  assert.equal(runs, 3);
});

test("worker startup cancels queued retries when shutdown begins", async () => {
  let stopping = false;
  let runs = 0;
  await runJobWithStartupRetry(async () => {
    runs++;
    throw new Error("Could not acquire the database connection");
  }, () => stopping, () => { stopping = true; }, [0]);
  assert.equal(runs, 1);
});
