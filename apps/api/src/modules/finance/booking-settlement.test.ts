import assert from "node:assert/strict";
import test from "node:test";

import {
  BookingSettlementInputError,
  calculateBookingSettlement,
  type CurrencyAmount,
} from "./booking-settlement.js";

function usd(minorUnits: bigint): CurrencyAmount {
  return { currencyCode: "USD", minorUnits };
}

function settle(
  fpCollectionsMinor: bigint,
  sellingPriceMinor = 14_000n,
) {
  return calculateBookingSettlement({
    confirmedB2bEntitlement: usd(10_000n),
    confirmedCustomerSellingPrice: usd(sellingPriceMinor),
    actualCustomerCollectionsReceivedByFp: usd(fpCollectionsMinor),
  });
}

test("Partner collection leaves the full B2B entitlement owed", () => {
  assert.deepEqual(settle(0n), {
    currencyCode: "USD",
    signedMinorUnits: 10_000n,
    direction: "PARTNER_OWES_FP",
  });
});

test("Fourth Piramida collection creates the Partner margin credit", () => {
  assert.deepEqual(settle(14_000n), {
    currencyCode: "USD",
    signedMinorUnits: -4_000n,
    direction: "FP_OWES_PARTNER",
  });
});

test("split collection leaves only the unpaid B2B amount owed", () => {
  assert.deepEqual(settle(6_000n), {
    currencyCode: "USD",
    signedMinorUnits: 4_000n,
    direction: "PARTNER_OWES_FP",
  });
});

test("the neutral collection case has no interparty obligation", () => {
  assert.deepEqual(settle(10_000n), {
    currencyCode: "USD",
    signedMinorUnits: 0n,
    direction: "SETTLED",
  });
});

test("cross-currency settlement is rejected", () => {
  assert.throws(
    () => calculateBookingSettlement({
      confirmedB2bEntitlement: usd(10_000n),
      confirmedCustomerSellingPrice: usd(14_000n),
      actualCustomerCollectionsReceivedByFp: {
        currencyCode: "EUR",
        minorUnits: 6_000n,
      },
    }),
    BookingSettlementInputError,
  );
});

test("customer overcollection is accepted and credits the Partner", () => {
  assert.deepEqual(settle(15_000n), {
    currencyCode: "USD",
    signedMinorUnits: -5_000n,
    direction: "FP_OWES_PARTNER",
  });
});
