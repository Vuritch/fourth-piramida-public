import assert from "node:assert/strict";
import test from "node:test";
import { normalizeUsdAmount } from "./money.js";

test("catalog money preserves decimal cents and validates the supported range", () => {
  for (const value of ["0.10", "0.29", "10.01", "999999.99", "9999999999.99"]) {
    assert.equal(normalizeUsdAmount(value), value);
  }
  assert.equal(normalizeUsdAmount("0010.1"), "10.10");
  assert.equal(normalizeUsdAmount("0"), "0.00");
  for (const value of ["1e3", "1.001", "-1.00", "10000000000", "NaN", "Infinity"]) {
    assert.throws(() => normalizeUsdAmount(value), RangeError);
  }
});
