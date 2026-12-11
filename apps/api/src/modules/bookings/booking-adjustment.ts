import { convertUsdCents, FxConfigurationError, parseRateScaled } from "../finance/commercial-fx.service.js";
import type { BookingQuote } from "./booking-quote.service.js";

export type BookingConfirmationAdjustment = Readonly<{
  kind: "PERCENT_DISCOUNT" | "FIXED_DISCOUNT" | "FIXED_SURCHARGE" | "FULL_OVERRIDE";
  value: string;
  reason: string;
}>;

export type BookingConfirmationFxOverride = Readonly<{
  unitsPerUsd: string;
  reason: string;
}>;

export class BookingAdjustmentError extends Error {
  constructor(message: string) { super(message); this.name = "BookingAdjustmentError"; }
}

function money(cents: number): string {
  const absolute = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

function cents(value: string): number {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) throw new BookingAdjustmentError("Enter a valid USD amount.");
  const [whole = "0", fraction = ""] = value.split(".");
  const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (result > 99999999999999n) throw new BookingAdjustmentError("The USD amount is outside the supported money range.");
  return Number(result);
}

export function applyBookingAdjustment(
  quote: BookingQuote,
  adjustment: BookingConfirmationAdjustment | null,
  fxOverride: BookingConfirmationFxOverride | null = null,
) {
  let effectiveQuote = quote;
  if (fxOverride && quote.settlementCurrencyCode !== "USD") {
    const fxReason = fxOverride.reason.trim();
    if (fxReason.length < 10 || fxReason.length > 1000) {
      throw new BookingAdjustmentError("An FX rate override requires a reason of at least ten characters.");
    }
    try {
      parseRateScaled(fxOverride.unitsPerUsd);
    } catch {
      throw new BookingAdjustmentError("Enter a positive FX rate with at most eight decimals.");
    }
    const currentFinal = cents(quote.finalUsdAmount);
    const converted = convertUsdCents(currentFinal, fxOverride.unitsPerUsd);
    effectiveQuote = {
      ...quote,
      fx: { ...quote.fx, unitsPerUsd: fxOverride.unitsPerUsd },
      settlementAmount: money(converted),
      lines: quote.lines.map(line => ({
        ...line,
        unitSettlementAmount: money(convertUsdCents(cents(line.amountUsd), fxOverride.unitsPerUsd)),
        totalSettlementAmount: money(convertUsdCents(cents(line.totalUsd), fxOverride.unitsPerUsd)),
      })),
    };
  }
  if (!adjustment) return { ...effectiveQuote, adjustment: null };
  const reason = adjustment.reason.trim();
  if (reason.length < 10 || reason.length > 1000) {
    throw new BookingAdjustmentError("A booking-specific price change needs a clear reason of at least ten characters.");
  }
  const original = cents(effectiveQuote.finalUsdAmount);
  let final: number;
  if (adjustment.kind === "PERCENT_DISCOUNT") {
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(adjustment.value)) {
      throw new BookingAdjustmentError("Enter a discount percentage with at most two decimals.");
    }
    const basisPoints = cents(adjustment.value);
    if (basisPoints <= 0 || basisPoints > 10000) {
      throw new BookingAdjustmentError("The discount percentage must be greater than zero and at most 100.");
    }
    final = original - Number((BigInt(original) * BigInt(basisPoints) + 5000n) / 10000n);
  } else {
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(adjustment.value)) {
      throw new BookingAdjustmentError("Enter a valid USD amount with at most two decimals.");
    }
    const value = cents(adjustment.value);
    if (adjustment.kind !== "FULL_OVERRIDE" && value <= 0) {
      throw new BookingAdjustmentError("The adjustment amount must be greater than zero.");
    }
    final = adjustment.kind === "FIXED_DISCOUNT" ? original - value :
      adjustment.kind === "FIXED_SURCHARGE" ? original + value : value;
  }
  if (!Number.isSafeInteger(final) || final < 0 || final > 99999999999999) {
    throw new BookingAdjustmentError("The final B2B amount is outside the supported money range.");
  }
  let converted: number;
  try {
    converted = convertUsdCents(final, effectiveQuote.fx.unitsPerUsd);
  } catch (error) {
    if (!(error instanceof FxConfigurationError)) throw error;
    throw new BookingAdjustmentError("The adjusted settlement amount is outside the supported money range.");
  }
  if (converted > 99999999999999) {
    throw new BookingAdjustmentError("The converted settlement amount is outside the supported money range.");
  }
  return { ...effectiveQuote, finalUsdAmount: money(final), settlementAmount: money(converted),
    adjustment: { kind: adjustment.kind, value: adjustment.value, reason,
      originalUsdAmount: quote.finalUsdAmount, adjustmentUsdAmount: money(final - original),
      finalUsdAmount: money(final) } };
}
