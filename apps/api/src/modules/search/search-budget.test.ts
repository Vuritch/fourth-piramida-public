import assert from "node:assert/strict";
import test from "node:test";
import { withSearchBudget, closeSearchDatabase } from "./search-budget.js";
test("broad searches cannot occupy the reserved reference-search lane", async () => {
  const releases: Array<() => void> = [];
  const broad = [0,1].map(() => withSearchBudget(() => new Promise<void>(resolve => releases.push(resolve))));
  try {
    assert.equal(await withSearchBudget(async () => "precise result", true), "precise result");
    assert.equal(releases.length, 2);
  } finally { releases.forEach(resolve => resolve()); await Promise.all(broad); await closeSearchDatabase(); }
});
