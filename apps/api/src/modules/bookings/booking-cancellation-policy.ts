import { z } from "zod";
import { convertUsdCents } from "../finance/commercial-fx.service.js";
export class BookingExceptionConflictError extends Error {}
export class BookingExceptionNotFoundError extends Error { constructor() { super("The booking exception was not found."); } }
export type TravelerCounts = { adultCount: number; childCount: number; infantCount: number };
export const minor = (value: { mul(value: number): { toFixed(digits: number): string } }) => BigInt(value.mul(100).toFixed(0));
export function cents(value: string): bigint {
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(value)) throw new BookingExceptionConflictError("Enter a nonnegative amount with at most two decimals.");
  const [whole = "0", fraction = ""] = value.split("."); return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}
export function money(value: bigint): string { const absolute = value < 0n ? -value : value; return `${value < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`; }
const fee = z.string().regex(/^\d{1,10}\.\d{2}$/).nullable().optional();
const policySchema = z.object({ exceptionPolicy: z.object({ serviceStartsAt: z.iso.datetime({ offset: true }),
  rules: z.array(z.object({ kind: z.enum(["CANCELLATION", "NO_SHOW"]), minimumHoursBeforeService: z.number().int().min(0),
    chargeKind: z.enum(["NONE", "PERCENTAGE", "FIXED_USD", "FULL"]), chargeValue: z.string().regex(/^\d{1,10}\.\d{2}$/), adultFeeUsd: fee, childFeeUsd: fee, infantFeeUsd: fee })) }) }).passthrough();
export type FrozenRule = z.infer<typeof policySchema>["exceptionPolicy"]["rules"][number];
export function frozenPolicy(details: unknown) {
  const parsed = policySchema.safeParse(details); if (!parsed.success) throw new BookingExceptionConflictError("This booking has no frozen exception policy; review it manually."); return parsed.data.exceptionPolicy;
}
export const guestCount = (counts: TravelerCounts) => counts.adultCount + counts.childCount + counts.infantCount;
export function affectedCounts(booking: TravelerCounts, requested?: TravelerCounts): TravelerCounts {
  const counts = requested ?? { adultCount: booking.adultCount, childCount: booking.childCount, infantCount: booking.infantCount };
  for (const key of ["adultCount", "childCount", "infantCount"] as const) if (!Number.isInteger(counts[key]) || counts[key] < 0 || counts[key] > booking[key])
    throw new BookingExceptionConflictError("Choose canceled travelers within the remaining Adult, Child and Infant counts.");
  if (!guestCount(counts)) throw new BookingExceptionConflictError("Cancel at least one traveler."); return counts;
}
export function cancellationIsFree(start: Date, at: Date) { return start.getTime() - at.getTime() >= 24 * 3600000; }
export function ruleFor(kind: "CANCELLATION" | "NO_SHOW", rules: FrozenRule[], start: Date, at: Date, automaticAtDeparture = false, allowPostDeparture = false): FrozenRule {
  if (kind === "NO_SHOW" && at < start) throw new BookingExceptionConflictError("Use cancellation for non-attendance.");
  if (kind === "CANCELLATION" && at >= start && !automaticAtDeparture && !allowPostDeparture) throw new BookingExceptionConflictError("Cancellation after the tour time slot starts needs an admin decision.");
  const milliseconds = automaticAtDeparture || (allowPostDeparture && at >= start) ? 0 : start.getTime() - at.getTime();
  const rule = rules.filter((item) => item.kind === kind).sort((a, b) => b.minimumHoursBeforeService - a.minimumHoursBeforeService)
    .find((item) => kind === "NO_SHOW" || milliseconds >= item.minimumHoursBeforeService * 3600000);
  if (kind === "CANCELLATION") {
    if (cancellationIsFree(start, at)) {
      if (rule && rule.minimumHoursBeforeService >= 24 && rule.chargeKind !== "NONE") {
        return rule;
      }
      return { kind, minimumHoursBeforeService: 24, chargeKind: "NONE", chargeValue: "0.00" };
    }
  }
  if (!rule && kind === "CANCELLATION") return { kind, minimumHoursBeforeService: 0, chargeKind: "NONE", chargeValue: "0.00" };
  if (!rule) throw new BookingExceptionConflictError("No configured cancellation policy covers this booking. Admin must configure or review the policy."); return rule;
}
export function affectedEntitlement(details: unknown, booking: TravelerCounts, counts: TravelerCounts, remaining: bigint): bigint {
  if (guestCount(counts) === guestCount(booking)) return remaining;
  const lines = (details && typeof details === "object" ? (details as { lines?: unknown }).lines : null);
  const prices: Record<string, bigint> = {};
  if (Array.isArray(lines)) for (const line of lines) if (line?.kind === "BASE" && ["ADULT", "CHILD", "INFANT"].includes(line.code) && typeof line.amountUsd === "string") prices[line.code] = (prices[line.code] ?? 0n) + cents(line.amountUsd);
  const weighted = ["ADULT", "CHILD", "INFANT"].some((key) => prices[key] !== undefined);
  const weight = (values: TravelerCounts) => weighted ? BigInt(values.adultCount) * (prices["ADULT"] ?? 0n) + BigInt(values.childCount) * (prices["CHILD"] ?? 0n) + BigInt(values.infantCount) * (prices["INFANT"] ?? 0n) : BigInt(guestCount(values));
  const all = weight(booking), selected = weight(counts);
  return all ? (remaining * selected + all / 2n) / all : 0n;
}
export function calculateSuggestedCollection(details: unknown, booking: TravelerCounts, remainingCounts: TravelerCounts, previousAmount: bigint): bigint {
  if (guestCount(remainingCounts) === 0) return 0n;
  if (guestCount(remainingCounts) === guestCount(booking)) return previousAmount;
  const lines = (details && typeof details === "object" ? (details as { lines?: unknown }).lines : null);
  const prices: Record<string, bigint> = {};
  if (Array.isArray(lines)) for (const line of lines) if (line?.kind === "BASE" && ["ADULT", "CHILD", "INFANT"].includes(line.code) && typeof line.amountUsd === "string") prices[line.code] = (prices[line.code] ?? 0n) + cents(line.amountUsd);
  const weighted = ["ADULT", "CHILD", "INFANT"].some((key) => prices[key] !== undefined);
  const weight = (values: TravelerCounts) => weighted ? BigInt(values.adultCount) * (prices["ADULT"] ?? 0n) + BigInt(values.childCount) * (prices["CHILD"] ?? 0n) + BigInt(values.infantCount) * (prices["INFANT"] ?? 0n) : BigInt(guestCount(values));
  const all = weight(booking), remainingWeight = weight(remainingCounts);
  return all ? (previousAmount * remainingWeight + all / 2n) / all : 0n;
}
export function policyCharge(rule: FrozenRule, entitlement: bigint, unitsPerUsd: string, counts: TravelerCounts): bigint {
  if (rule.chargeKind === "NONE") return 0n;
  if (rule.chargeKind === "FULL") return entitlement;
  if (rule.chargeKind === "PERCENTAGE") return (entitlement * cents(rule.chargeValue) + 5000n) / 10000n;
  const usd = BigInt(counts.adultCount) * cents(rule.adultFeeUsd ?? rule.chargeValue) + BigInt(counts.childCount) * cents(rule.childFeeUsd ?? rule.chargeValue) + BigInt(counts.infantCount) * cents(rule.infantFeeUsd ?? rule.chargeValue);
  const value = BigInt(convertUsdCents(Number(usd), unitsPerUsd)); return value > entitlement ? entitlement : value;
}
export type FeeDecision = { mode: "POLICY" | "FREE" | "FIXED" | "PERCENTAGE" | "FULL" | "CUSTOM" | "REDUCTION" | "AGE_FEES";
  value?: string | undefined; adultFeeUsd?: string | undefined; childFeeUsd?: string | undefined; infantFeeUsd?: string | undefined };
export function decisionCharge(input: FeeDecision, proposed: bigint, entitlement: bigint, unitsPerUsd: string, counts: TravelerCounts) {
  let value: bigint;
  if (input.mode === "POLICY") value = proposed;
  else if (input.mode === "FREE") value = 0n;
  else if (input.mode === "FULL") value = entitlement;
  else if (input.mode === "PERCENTAGE") { const percent = cents(input.value ?? ""); if (percent > 10000n) throw new BookingExceptionConflictError("Percentage must be between 0 and 100."); value = (entitlement * percent + 5000n) / 10000n; }
  else if (input.mode === "REDUCTION") { const reduction = cents(input.value ?? ""); if (reduction > proposed) throw new BookingExceptionConflictError("A reduction cannot exceed the normal policy fee."); value = proposed - reduction; }
  else if (input.mode === "AGE_FEES") value = policyCharge({ kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "FIXED_USD", chargeValue: "0.00", adultFeeUsd: input.adultFeeUsd ?? "0.00", childFeeUsd: input.childFeeUsd ?? "0.00", infantFeeUsd: input.infantFeeUsd ?? "0.00" }, entitlement, unitsPerUsd, counts);
  else value = cents(input.value ?? "") * (input.mode === "FIXED" ? BigInt(guestCount(counts)) : 1n);
  if (value > entitlement) throw new BookingExceptionConflictError("Cancellation charge cannot exceed the canceled travelers' tour entitlement."); return value;
}
