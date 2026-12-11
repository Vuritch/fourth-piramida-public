import assert from "node:assert/strict";
import test from "node:test";
import { assertSampleSeedAllowed } from "./sample-seed-guard.js";

test("sample seed refuses production, remote hosts, application schemas, and missing acknowledgement", () => {
  const disposable = "postgresql://fixture:fixture@localhost:5432/fixture?schema=fp_demo_check";
  assert.doesNotThrow(() => assertSampleSeedAllowed(disposable, "development", "true"));
  assert.throws(() => assertSampleSeedAllowed(disposable, "production", "true"));
  assert.throws(() => assertSampleSeedAllowed(disposable.replace("localhost", "remote.example.invalid"), "development", "true"));
  assert.throws(() => assertSampleSeedAllowed(disposable.replace("fp_demo_check", "public"), "development", "true"));
  assert.throws(() => assertSampleSeedAllowed(disposable, "development", undefined));
});
