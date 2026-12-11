import assert from "node:assert/strict";
import test from "node:test";

import { convertUsdCents, FxConfigurationError, parseRateScaled } from "./commercial-fx.service.js";

test("commercial FX conversion uses exact decimal rounding", () => {
  assert.equal(convertUsdCents(10000, "0.92000000"), 9200);
  assert.equal(convertUsdCents(101, "1.00500000"), 102);
  assert.equal(convertUsdCents(0, "48.50000000"), 0);
  assert.equal(parseRateScaled("48.5"), 4850000000n);
});

test("invalid and zero rates are rejected", () => {
  assert.throws(() => parseRateScaled("0"), FxConfigurationError);
  assert.throws(() => parseRateScaled("1.123456789"), FxConfigurationError);
  assert.throws(() => convertUsdCents(-1, "1"), FxConfigurationError);
});
