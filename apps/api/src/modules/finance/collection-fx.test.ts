import assert from "node:assert/strict";
import test from "node:test";

import { convertMinorAtRate, settlementCollections } from "./collection-fx.service.js";
import { calculateBookingSettlement } from "./booking-settlement.js";

function amount(minor: bigint) {
  return {
    mul(_value: number) { return { toFixed(_digits: number) { return minor.toString(); } }; },
    toFixed(_digits: number) { return `${minor / 100n}.${String(minor < 0n ? -(minor % 100n) : minor % 100n).padStart(2, "0")}`; },
  };
}

function fp(id: string, source: bigint, converted: bigint | null, reversed = false) {
  return {
    id, collector: "FOURTH_PIRAMIDA" as const, kind: "PAYMENT" as const,
    signedAmount: amount(source), currencyCode: "EUR",
    reversedBy: reversed ? { id: `${id}-reversal` } : null,
    conversion: converted === null ? null : {
      sourceSignedAmount: amount(source), sourceCurrencyCode: "EUR",
      settlementSignedAmount: amount(converted), settlementCurrencyCode: "USD",
    },
  };
}

test("approved conversion is required for each active FP collection", () => {
  assert.deepEqual(settlementCollections([fp("first", 6000n, 6600n), fp("second", 4000n, null)], "EUR", "USD"), {
    fpSettlementMinor: 6600n, missingConversionIds: ["second"],
  });
});

test("reversed collections keep their audit conversion but have no settlement effect", () => {
  const records = [fp("first", 6000n, 6600n, true), {
    ...fp("reverse", -6000n, null), kind: "REVERSAL" as const,
  }, fp("second", 4000n, 4400n)];
  const result = settlementCollections(records, "EUR", "USD");
  assert.deepEqual(result, { fpSettlementMinor: 4400n, missingConversionIds: [] });
  assert.deepEqual(calculateBookingSettlement({
    confirmedB2bEntitlement: { currencyCode: "USD", minorUnits: 10000n },
    actualCustomerCollectionsReceivedByFp: { currencyCode: "USD", minorUnits: result.fpSettlementMinor },
  }), { currencyCode: "USD", signedMinorUnits: 5600n, direction: "PARTNER_OWES_FP" });
});

test("conversion rounds half a cent away from zero and preserves refund sign", () => {
  assert.equal(convertMinorAtRate(1n, "0.50000000"), 1n);
  assert.equal(convertMinorAtRate(-1n, "0.50000000"), -1n);
  assert.equal(convertMinorAtRate(6000n, "1.10000000"), 6600n);
  assert.throws(() => convertMinorAtRate(100n, "0"));
});
