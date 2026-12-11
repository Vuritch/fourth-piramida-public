/** Reject malformed successful responses before they can enable a financial action. */
export function validBookingQuote(value: unknown, requireQuoteToken = true): boolean {
  if (!value || typeof value !== "object") return false;
  const quote = value as Record<string, unknown>;
  const money = (v: unknown) => typeof v === "string" && /^-?\d+\.\d{2}$/.test(v);
  return (!requireQuoteToken || typeof quote["quoteToken"] === "string" && /^[a-f0-9]{64}$/.test(quote["quoteToken"])) &&
    money(quote["finalUsdAmount"]) && money(quote["settlementAmount"]) && typeof quote["settlementCurrencyCode"] === "string" &&
    /^[A-Z]{3}$/.test(quote["settlementCurrencyCode"]) && Array.isArray(quote["lines"]) && quote["lines"].every(line =>
      line && typeof line === "object" && ["BASE", "ADDON", "COMPONENT", "DISCOUNT"].includes(line.kind) &&
      typeof line.label === "string" && Number.isInteger(line.quantity) && line.quantity >= 0 && money(line.amountUsd) && money(line.totalUsd) &&
      (!line.choiceId || (typeof line.choiceId === "string" && ["PER_BOOKING", "PER_PASSENGER", "PER_UNIT"].includes(line.pricingUnit) &&
        money(line.totalSettlementAmount) && line.settlementCurrencyCode === quote["settlementCurrencyCode"])));
}
