export type PromotionRule = Readonly<{
  code: string;
  discountKind: "PERCENTAGE" | "FIXED";
  discountValue: string;
  currencyCode: "USD";
  validFrom: Date;
  validTo: Date;
  serviceFrom: string | null;
  serviceTo: string | null;
  minB2BAmount: string | null;
  minPassengerCount: number | null;
  earlyBookingMinDays: number | null;
  usageLimit: number | null;
  partnerUsageLimit: number | null;
  allowStacking: boolean;
  appliesToAddons: boolean;
  isEnabled: boolean;
  productIds: readonly string[];
  categoryIds: readonly string[];
}>;

export type PromotionContext = Readonly<{
  bookingAt: Date;
  bookingLocalDate: string;
  serviceDate: string;
  productId: string;
  categoryId: string;
  baseB2BCents: number;
  addonB2BCents: number;
  passengerCount: number;
  globalUses: number;
  partnerUses: number;
  existingPromotionCount: number;
  existingPromotionsAllowStacking: boolean;
  currencyCode: "USD";
}>;

export type PromotionResult = Readonly<{
  eligible: boolean;
  reasons: readonly string[];
  eligibleSubtotalCents: number;
  discountCents: number;
  finalEligibleCents: number;
}>;

export function usdToCents(value: string): number {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) throw new Error("Invalid USD amount.");
  const [whole = "0", fraction = ""] = value.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new Error("USD amount is too large.");
  return cents;
}

function calendarDaysBetween(first: string, second: string): number {
  const firstTime = Date.parse(`${first}T00:00:00.000Z`);
  const secondTime = Date.parse(`${second}T00:00:00.000Z`);
  if (!Number.isFinite(firstTime) || !Number.isFinite(secondTime)) {
    throw new Error("Booking and service dates must use YYYY-MM-DD.");
  }
  return Math.round((secondTime - firstTime) / 86400000);
}

export function evaluatePromotion(rule: PromotionRule, context: PromotionContext): PromotionResult {
  if (context.currencyCode !== rule.currencyCode) throw new Error("Promotion currency does not match the B2B quote.");
  for (const value of [context.baseB2BCents, context.addonB2BCents]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("B2B amounts must be nonnegative integer cents.");
  }
  const eligibleSubtotalCents = context.baseB2BCents +
    (rule.appliesToAddons ? context.addonB2BCents : 0);
  if (!Number.isSafeInteger(eligibleSubtotalCents)) throw new Error("B2B subtotal is too large.");
  const reasons: string[] = [];
  if (!rule.isEnabled) reasons.push("DISABLED");
  if (context.bookingAt < rule.validFrom || context.bookingAt >= rule.validTo) reasons.push("OUTSIDE_VALIDITY");
  if (rule.serviceFrom && context.serviceDate < rule.serviceFrom) reasons.push("SERVICE_DATE_TOO_EARLY");
  if (rule.serviceTo && context.serviceDate > rule.serviceTo) reasons.push("SERVICE_DATE_TOO_LATE");
  if (rule.productIds.length || rule.categoryIds.length) {
    if (!rule.productIds.includes(context.productId) && !rule.categoryIds.includes(context.categoryId)) {
      reasons.push("PRODUCT_NOT_APPLICABLE");
    }
  }
  if (rule.minB2BAmount !== null && eligibleSubtotalCents < usdToCents(rule.minB2BAmount)) {
    reasons.push("MINIMUM_AMOUNT_NOT_MET");
  }
  if (rule.minPassengerCount !== null && context.passengerCount < rule.minPassengerCount) {
    reasons.push("MINIMUM_PASSENGERS_NOT_MET");
  }
  if (rule.earlyBookingMinDays !== null &&
    calendarDaysBetween(context.bookingLocalDate, context.serviceDate) < rule.earlyBookingMinDays) {
    reasons.push("EARLY_BOOKING_NOT_MET");
  }
  if (rule.usageLimit !== null && context.globalUses >= rule.usageLimit) reasons.push("GLOBAL_USAGE_LIMIT_REACHED");
  if (rule.partnerUsageLimit !== null && context.partnerUses >= rule.partnerUsageLimit) reasons.push("PARTNER_USAGE_LIMIT_REACHED");
  if (context.existingPromotionCount > 0 &&
    (!rule.allowStacking || !context.existingPromotionsAllowStacking)) {
    reasons.push("STACKING_NOT_ALLOWED");
  }
  if (eligibleSubtotalCents === 0) reasons.push("NO_ELIGIBLE_AMOUNT");

  if (reasons.length) {
    return { eligible: false, reasons, eligibleSubtotalCents, discountCents: 0, finalEligibleCents: eligibleSubtotalCents };
  }
  const subtotal = BigInt(eligibleSubtotalCents);
  const rawDiscount = rule.discountKind === "FIXED"
    ? BigInt(usdToCents(rule.discountValue))
    : (subtotal * BigInt(usdToCents(rule.discountValue)) + 5000n) / 10000n;
  const discountCents = Number(rawDiscount > subtotal ? subtotal : rawDiscount);
  return {
    eligible: true,
    reasons: [],
    eligibleSubtotalCents,
    discountCents,
    finalEligibleCents: eligibleSubtotalCents - discountCents,
  };
}
