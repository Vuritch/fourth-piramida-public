import { financePeriod, type FinancePeriodInput } from "@fourth-piramida/access";
import { WalletError } from "../wallet/wallet-core.js";

export function periodInput(query: Record<string, unknown>): FinancePeriodInput {
  const result: FinancePeriodInput = {};
  for (const key of ["period", "month", "from", "to"] as const) {
    const value = query[key];
    if (value !== undefined && typeof value !== "string") throw new WalletError("INVALID_FINANCIAL_PERIOD","Invalid financial period.",422);
    if (value !== undefined) result[key] = value;
  }
  try { financePeriod(result); } catch (e) { throw new WalletError("INVALID_FINANCIAL_PERIOD", e instanceof Error ? e.message : "Choose a valid financial period.",422); }
  return result;
}
export function periodDateWhere(input: FinancePeriodInput = {}) {
  const p = financePeriod(input);
  return p.from && p.to ? { gte: p.from, lt: p.to } : undefined;
}
export function ledgerPeriodWhere(input: FinancePeriodInput = {}) {
  const dates = periodDateWhere(input);
  return dates ? { OR: [
    { type: { not: "MONTHLY_WALLET_TRANSFER" as const }, postedAt: dates },
    { type: "MONTHLY_WALLET_TRANSFER" as const, monthlyTransfer: { ledgerEntry: { postedAt: dates } } },
  ] } : {};
}
