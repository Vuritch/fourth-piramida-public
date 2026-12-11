import assert from "node:assert/strict";
import test from "node:test";

import { evaluatePromotion, type PromotionContext, type PromotionRule } from "./promotion-rule.js";

const rule: PromotionRule = {
  code: "EARLY10",
  discountKind: "PERCENTAGE",
  discountValue: "10.00",
  currencyCode: "USD",
  validFrom: new Date("2026-01-01T00:00:00Z"),
  validTo: new Date("2027-01-01T00:00:00Z"),
  serviceFrom: "2026-10-01",
  serviceTo: "2026-12-31",
  minB2BAmount: "100.00",
  minPassengerCount: 2,
  earlyBookingMinDays: 7,
  usageLimit: 100,
  partnerUsageLimit: 10,
  allowStacking: false,
  appliesToAddons: false,
  isEnabled: true,
  productIds: ["product-a"],
  categoryIds: [],
};

const context: PromotionContext = {
  bookingAt: new Date("2026-09-28T10:00:00Z"),
  bookingLocalDate: "2026-09-28",
  serviceDate: "2026-10-10",
  productId: "product-a",
  categoryId: "category-a",
  baseB2BCents: 10000,
  addonB2BCents: 4000,
  passengerCount: 2,
  globalUses: 99,
  partnerUses: 9,
  existingPromotionCount: 0,
  existingPromotionsAllowStacking: true,
  currencyCode: "USD",
};

test("percentage promotion discounts only eligible B2B components", () => {
  assert.deepEqual(evaluatePromotion(rule, context), {
    eligible: true,
    reasons: [],
    eligibleSubtotalCents: 10000,
    discountCents: 1000,
    finalEligibleCents: 9000,
  });
  assert.equal(evaluatePromotion({ ...rule, appliesToAddons: true }, context).discountCents, 1400);
});

test("fixed promotion is capped at the eligible subtotal", () => {
  const result = evaluatePromotion({
    ...rule, discountKind: "FIXED", discountValue: "500.00",
  }, context);
  assert.equal(result.discountCents, 10000);
  assert.equal(result.finalEligibleCents, 0);
});

test("promotion rejects exhausted usage, wrong dates, and disallowed stacking", () => {
  const result = evaluatePromotion(rule, {
    ...context,
    serviceDate: "2026-09-30",
    globalUses: 100,
    partnerUses: 10,
    existingPromotionCount: 1,
  });
  assert.equal(result.eligible, false);
  assert.deepEqual(result.reasons, [
    "SERVICE_DATE_TOO_EARLY",
    "EARLY_BOOKING_NOT_MET",
    "GLOBAL_USAGE_LIMIT_REACHED",
    "PARTNER_USAGE_LIMIT_REACHED",
    "STACKING_NOT_ALLOWED",
  ]);
  assert.equal(result.discountCents, 0);
});

test("category eligibility works and cross-currency input is rejected", () => {
  assert.equal(evaluatePromotion({
    ...rule, productIds: [], categoryIds: ["category-a"],
  }, context).eligible, true);
  assert.throws(() => evaluatePromotion({ ...rule, currencyCode: "USD" }, {
    ...context, currencyCode: "EUR" as "USD",
  }), /currency/);
});
