import { BookingExceptionConflictError, cents, guestCount, money, type TravelerCounts } from "./booking-cancellation-policy.js";
import { frozenExtraLines, frozenPassengerSelections } from "./booking-extra-service-cancellation.js";
import type { PassengerQuantities } from "./booking-extra-services.js";

export const ages = ["adultCount", "childCount", "infantCount"] as const;
export const emptyCounts = (): TravelerCounts => ({ adultCount: 0, childCount: 0, infantCount: 0 });
export const object = (value: unknown): any => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
export type RestoreSelection = { caseId: string; travelerKeys: string[]; extraQuantities?: PassengerQuantities | undefined };
export type RestoreAllocation = { caseId: string; travelerKeys: string[]; counts: TravelerCounts; extraQuantities: PassengerQuantities;
  entitlement: string; reversedFee: string; allRestored: boolean; fixedServiceIds: string[]; originalCounts:TravelerCounts; caseEntitlement:string };

export function cancellationRestorationSnapshot(booking: { adultCount: number; childCount: number; infantCount: number; passengers: unknown;
  selectedOptionChoiceIds: string[]; selectedOptionQuantities: unknown; selectedOptionPassengerQuantities: unknown; consumedOptionChoiceIds: string[] }, ordinals: readonly number[], details: unknown) {
  const passengers = Array.isArray(booking.passengers) ? booking.passengers.map(object) : [];
  return { version: 1, details, selectedOptionChoiceIds: booking.selectedOptionChoiceIds, selectedOptionQuantities: booking.selectedOptionQuantities,
    selectedOptionPassengerQuantities: booking.selectedOptionPassengerQuantities, consumedOptionChoiceIds: booking.consumedOptionChoiceIds,
    travelers: ordinals.map(ordinal => ({ ordinal, age: ordinal < booking.adultCount ? "adultCount" : ordinal < booking.adultCount + booking.childCount ? "childCount" : "infantCount",
      ...(typeof passengers.find(item => item.ordinal === ordinal)?.name === "string" ? { name: passengers.find(item => item.ordinal === ordinal)!.name } : {}),
      ...(typeof passengers.find(item => item.ordinal === ordinal)?.ageYears === "number" ? { ageYears: passengers.find(item => item.ordinal === ordinal)!.ageYears } : {}) })) };
}

type Case = { id: string; status: string; affectedAdultCount: number; affectedChildCount: number; affectedInfantCount: number;
  affectedEntitlementAmount: { toFixed(digits: number): string } | null; finalAmount: { toFixed(digits: number): string } | null;
  proposedAmount: { toFixed(digits: number): string }; policySnapshot: unknown; currencyCode: string };
export function restorationCase(item: Case, corrections: readonly { after: unknown }[], fallbackDetails: unknown, legacy?: {counts:TravelerCounts;entitlement:string;selectedOptionChoiceIds:string[];selectedOptionQuantities:unknown;selectedOptionPassengerQuantities:unknown;consumedOptionChoiceIds:string[]}) {
  const policy = object(item.policySnapshot), saved = Object.keys(object(policy.restoration)).length?object(policy.restoration):object(legacy), details = saved.details ?? fallbackDetails;
  const prior = corrections.flatMap(row => Array.isArray(object(row.after).allocations) ? object(row.after).allocations as RestoreAllocation[] : []).filter(row => row.caseId === item.id);
  const storedCounts={adultCount:item.affectedAdultCount,childCount:item.affectedChildCount,infantCount:item.affectedInfantCount};
  const counts = guestCount(storedCounts)?storedCounts:prior[0]?.originalCounts??legacy?.counts??storedCounts;
  const full = policy.beforeCounts ? ages.every(age => policy.beforeCounts[age] === counts[age]) : Boolean(legacy);
  const travelers: { key: string; age: typeof ages[number]; ordinal: number; name?: string; ageYears?: number }[] = [];
  let ordinal = 0;
  for (const age of ages) for (let index = 0; index < counts[age]; index++) {
    const original = Array.isArray(saved.travelers) ? saved.travelers.filter((row: any) => row.age === age)[index] : null;
    const sourceOrdinal = original?.ordinal ?? policy.selectedTravelerOrdinals?.[ordinal] ?? ordinal;
    travelers.push({ key: `${item.id}:${age}:${index}`, age, ordinal: sourceOrdinal, ...(original?.name ? { name: original.name } : {}), ...(typeof original?.ageYears === "number" ? { ageYears: original.ageYears } : {}) }); ordinal++;
  }
  const restoredKeys = new Set(prior.flatMap(row => row.travelerKeys));
  const remainingTravelers = travelers.filter(row => !restoredKeys.has(row.key));
  const extras: PassengerQuantities = {};
  const legacyExtras=full&&!policy.extraServiceCancellations?frozenPassengerSelections(details,counts,saved.selectedOptionPassengerQuantities,saved.consumedOptionChoiceIds??[]):{};
  for (const [id, raw] of Object.entries(object(policy.extraServiceCancellations??legacyExtras))) {
    if(saved.consumedOptionChoiceIds?.includes(id))continue;
    const value = object(raw); extras[id] = emptyCounts();
    for (const age of ages) extras[id]![age] = Math.max(0, Number(value[age] ?? 0) - prior.reduce((sum, row) => sum + (row.extraQuantities[id]?.[age] ?? 0), 0));
  }
  const originalEntitlement = item.affectedEntitlementAmount?.toFixed(2) ?? String(policy.confirmedB2bEntitlement ?? prior[0]?.caseEntitlement ?? legacy?.entitlement ?? "");
  if (!/^\d+\.\d{2}$/.test(originalEntitlement)) throw new BookingExceptionConflictError("The recorded cancellation entitlement needs Admin review before restoration.");
  const remainingEntitlement = cents(originalEntitlement) - prior.reduce((sum, row) => sum + cents(row.entitlement), 0n);
  const lines = frozenExtraLines(details);
  const fixedServiceIds = full ? (saved.selectedOptionChoiceIds ?? []).filter((id: string) => lines.some(line => line.choiceId === id && line.pricingUnit !== "PER_PASSENGER")) : [];
  return { id: item.id, status: item.status, currencyCode: item.currencyCode.trim(), travelers: remainingTravelers, allTravelers: travelers,
    counts, extras, remainingEntitlement, remainingFee: cents(item.finalAmount?.toFixed(2) ?? item.proposedAmount.toFixed(2)), originalEntitlement, prior,
    full: Boolean(full), details, fixedServiceIds: fixedServiceIds as string[], consumedIds:full?(saved.consumedOptionChoiceIds??[]) as string[]:[], retainedConsumed: cents(String(policy.retainedConsumedAmount ?? "0.00")),
    savedQuantities: object(saved.selectedOptionQuantities), savedPassengerQuantities: object(saved.selectedOptionPassengerQuantities) };
}
export type RestorationCase = ReturnType<typeof restorationCase>;

export function allocateRestoration(value: RestorationCase, input: RestoreSelection) {
  if (!input.travelerKeys.length || new Set(input.travelerKeys).size !== input.travelerKeys.length || input.travelerKeys.some(key => !value.travelers.some(row => row.key === key)))
    throw new BookingExceptionConflictError("Select only cancelled guests who have not already been restored.");
  const selected = value.travelers.filter(row => input.travelerKeys.includes(row.key));
  const counts = emptyCounts(), availableCounts = emptyCounts();
  selected.forEach(row => counts[row.age]++); value.travelers.forEach(row => availableCounts[row.age]++);
  const all = selected.length === value.travelers.length;
  const extraQuantities: PassengerQuantities = {}, options: { id: string; label: string; min: TravelerCounts; max: TravelerCounts; quantities: TravelerCounts }[] = [];
  let needsSelection = false;
  const lines = frozenExtraLines(value.details);
  if (input.extraQuantities && Object.keys(input.extraQuantities).some(id => !value.extras[id])) throw new BookingExceptionConflictError("Select only cancelled extra services for restoration.");
  for (const [id, available] of Object.entries(value.extras)) {
    const min = emptyCounts(), max = emptyCounts(), quantities = emptyCounts();
    for (const age of ages) {
      min[age] = Math.max(0, available[age] - (availableCounts[age] - counts[age])); max[age] = Math.min(available[age], counts[age]);
      const amount = input.extraQuantities?.[id]?.[age] ?? min[age];
      if (!Number.isInteger(amount) || amount < min[age] || amount > max[age]) throw new BookingExceptionConflictError("Restored extra quantities must fit the selected guests and cancelled quantities.");
      quantities[age] = amount;
      if (!input.extraQuantities?.[id] && min[age] !== max[age]) needsSelection = true;
    }
    extraQuantities[id] = quantities;
    options.push({ id, label: String(lines.find(line => line.choiceId === id)?.["label"] ?? id), min, max, quantities });
  }
  const base = lines.filter(line => line.kind === "BASE");
  const price = (age: string) => base.filter(line => line.code.toUpperCase() === (age === "adultCount" ? "ADULT" : age === "childCount" ? "CHILD" : "INFANT")).reduce((sum, line) => sum + cents(line.amountUsd), 0n);
  const hasAgePrices = ages.some(age => price(age) > 0n);
  const baseTotal = base.reduce((sum, line) => sum + cents(line.totalUsd), 0n);
  const originalParty = object(object(value.details).travelerCounts);
  const denominator = Math.max(1, ages.reduce((sum, age) => sum + Number(originalParty[age] ?? value.counts[age]), 0));
  const baseWeight = (c: TravelerCounts) => hasAgePrices ? ages.reduce((sum, age) => sum + BigInt(c[age]) * price(age) * BigInt(denominator), 0n) : (baseTotal || 1n) * BigInt(guestCount(c));
  const extraWeight = (q: PassengerQuantities) => Object.entries(q).reduce((sum, [id, counts]) => sum + lines.filter(line => line.choiceId === id && line.pricingUnit === "PER_PASSENGER").reduce((amount, line) => {
    const age = line.chargeUnit === "ADULT" ? "adultCount" : line.chargeUnit === "CHILD" ? "childCount" : line.chargeUnit === "INFANT" ? "infantCount" : null;
    return amount + cents(line.amountUsd) * BigInt(age ? counts[age] : guestCount(counts)) * BigInt(denominator);
  }, 0n), 0n);
  const fixedWeight = [...new Set([...value.fixedServiceIds,...value.consumedIds])].reduce((sum, id) => sum + lines.filter(line => line.choiceId === id).reduce((s, line) => s + cents(line.totalUsd) * BigInt(denominator), 0n), 0n);
  const remainingWeight = baseWeight(availableCounts) + extraWeight(value.extras) + fixedWeight;
  const selectedWeight = baseWeight(counts) + extraWeight(extraQuantities);
  if (value.remainingEntitlement < 0n) throw new BookingExceptionConflictError("The remaining cancellation entitlement is invalid.");
  const entitlement = all ? value.remainingEntitlement : remainingWeight ? (value.remainingEntitlement * selectedWeight + remainingWeight / 2n) / remainingWeight : 0n;
  const refundable = value.remainingFee > value.retainedConsumed ? value.remainingFee - value.retainedConsumed : 0n;
  const refundableEntitlement=value.remainingEntitlement>value.retainedConsumed?value.remainingEntitlement-value.retainedConsumed:0n;
  const proportionalFee = refundableEntitlement ? (refundable * entitlement + refundableEntitlement / 2n) / refundableEntitlement : 0n;
  const reversedFee = all ? value.remainingFee : proportionalFee < refundable ? proportionalFee : refundable;
  return { allocation: { caseId: value.id, travelerKeys: [...input.travelerKeys].sort(), counts, extraQuantities, entitlement: money(entitlement), reversedFee: money(reversedFee), originalCounts:value.counts,caseEntitlement:value.originalEntitlement,
    allRestored: all, fixedServiceIds: all ? value.fixedServiceIds : [] } satisfies RestoreAllocation, options, needsSelection, selected };
}
