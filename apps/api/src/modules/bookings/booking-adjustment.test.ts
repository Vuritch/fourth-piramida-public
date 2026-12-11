import assert from "node:assert/strict";
import test from "node:test";

import { applyBookingAdjustment } from "./booking-adjustment.js";
import type { BookingQuote } from "./booking-quote.service.js";

const quote: BookingQuote = {
  product: { id: "product", code: "TOUR", name: "Tour", categoryId: "category" },
  lines: [], baseUsdAmount: "100.00", addonUsdAmount: "20.00",
  discountUsdAmount: "20.00", finalUsdAmount: "100.00",
  settlementCurrencyCode: "EUR", settlementAmount: "90.00",
  fx: { rateVersionId: "rate", unitsPerUsd: "0.90000000", effectiveFrom: null },
  promotion: null,
};

const reason = "Approved commercial agreement";

test("booking adjustment applies after promotion and before settlement conversion", () => {
  const cases = [
    { kind: "PERCENT_DISCOUNT", value: "10.00", final: "90.00", settlement: "81.00", delta: "-10.00" },
    { kind: "FIXED_DISCOUNT", value: "25.00", final: "75.00", settlement: "67.50", delta: "-25.00" },
    { kind: "FIXED_SURCHARGE", value: "15.00", final: "115.00", settlement: "103.50", delta: "15.00" },
    { kind: "FULL_OVERRIDE", value: "60.00", final: "60.00", settlement: "54.00", delta: "-40.00" },
  ] as const;
  for (const item of cases) {
    const adjusted = applyBookingAdjustment(quote, { kind: item.kind, value: item.value, reason });
    assert.equal(adjusted.finalUsdAmount, item.final);
    assert.equal(adjusted.settlementAmount, item.settlement);
    assert.equal(adjusted.adjustment?.originalUsdAmount, "100.00");
    assert.equal(adjusted.adjustment?.adjustmentUsdAmount, item.delta);
    assert.equal(adjusted.discountUsdAmount, "20.00");
  }
});

test("booking adjustment rejects unsupported discounts and missing audit reason", () => {
  assert.throws(() => applyBookingAdjustment(quote,
    { kind: "PERCENT_DISCOUNT", value: "100.01", reason }), /at most 100/);
  assert.throws(() => applyBookingAdjustment(quote,
    { kind: "FIXED_DISCOUNT", value: "101.00", reason }), /outside the supported money range/);
  assert.throws(() => applyBookingAdjustment(quote,
    { kind: "FULL_OVERRIDE", value: "50.00", reason: "short" }), /clear reason/);
  assert.throws(() => applyBookingAdjustment({ ...quote, fx: { ...quote.fx,
    unitsPerUsd: "9999999999.00000000" } },
    { kind: "FULL_OVERRIDE", value: "999999999999.99", reason }), /outside the supported money range/);
});
