import assert from "node:assert/strict";
import test from "node:test";
import { reconcileRecords } from "./use-stable-records";

test("identical results retain rows and order without relying on a version field", () => {
  const old = [{ id: "a", version: 1, readiness: { status: "READY" }, amounts: ["100.00"] }, { id: "b", version: 1 }];
  assert.equal(reconcileRecords(old, structuredClone(old)), old);
  const reordered = reconcileRecords(old, structuredClone(old).reverse());
  assert.equal(reordered[0], old[1]);
  assert.equal(reordered[1], old[0]);
});

test("status, requirements, prices and cancellation changes replace the row even at the same id/version", () => {
  const old = [{ id: "a", version: 1, exceptionStatus: "NONE", financeStatus: "PENDING", readinessStatus: "READY",
    missingRequirements: [] as { key: string }[], snapshot: { amount: "100.00", currency: "USD" } }];
  for (const patch of [
    { exceptionStatus: "CANCELLED" }, { financeStatus: "POSTED" }, { readinessStatus: "NOT_READY" },
    { missingRequirements: [{ key: "ROOM" }] }, { snapshot: { amount: "120.00", currency: "EUR" } },
  ]) {
    const updated = { ...structuredClone(old[0]!), ...patch };
    const result = reconcileRecords(old, [updated]);
    assert.equal(result[0], updated);
    assert.notEqual(result[0], old[0]);
  }
});

test("added, removed and filtered rows exactly follow the incoming page", () => {
  const old = [{ id: "a", value: "A" }, { id: "b", value: "B" }];
  const added = { id: "c", value: "C" };
  assert.deepEqual(reconcileRecords(old, [{ ...old[1]! }, added]), [old[1], added]);
  assert.equal(reconcileRecords(old, [{ ...old[1]! }])[0], old[1]);
  assert.deepEqual(reconcileRecords(old, []), []);
});

test("comparison preserves optional-field presence and handles non-JSON values conservatively", () => {
  const previous = [{ id: "a", value: undefined }];
  const incoming = [{ id: "a" }];
  assert.equal(reconcileRecords(previous, incoming)[0], incoming[0]);
  const dated = [{ id: "a", date: new Date(0) }];
  const newDates = structuredClone(dated);
  assert.equal(reconcileRecords(dated, newDates)[0], newDates[0]);
});
