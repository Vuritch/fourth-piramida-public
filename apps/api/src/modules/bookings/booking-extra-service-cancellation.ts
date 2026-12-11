import { z } from "zod";
import { BookingExceptionConflictError, cents, guestCount, type TravelerCounts } from "./booking-cancellation-policy.js";
import { passengerAgeUnits, passengerCountKey, selectedOptionPassengerQuantitiesSchema, type PassengerQuantities } from "./booking-extra-services.js";

const lineSchema = z.object({ kind: z.enum(["BASE", "ADDON"]), code: z.string(), amountUsd: z.string(), totalUsd: z.string(), quantity: z.number().int().min(0),
  chargeUnit: z.string().optional(), choiceId: z.string().optional(), pricingUnit: z.string().optional(),
  eligibility: z.object({ adults: z.boolean(), children: z.boolean(), infants: z.boolean() }).optional() }).passthrough();
export function frozenExtraLines(details: unknown) {
  const parsed = z.object({ lines: z.array(lineSchema) }).passthrough().safeParse(details);
  const rawLines = details && typeof details === "object" && "lines" in details ? details.lines : null;
  if (!parsed.success && Array.isArray(rawLines) && rawLines.some(line => line && typeof line === "object" && "choiceId" in line)) {
    throw new BookingExceptionConflictError("The frozen extra-service price lines are invalid. Admin must review cancellation.");
  }
  return parsed.success ? parsed.data.lines : [];
}
export function hasManagedExtras(details: unknown) { return frozenExtraLines(details).some(line => Boolean(line.choiceId)); }

export function frozenPassengerSelections(details: unknown, booking: TravelerCounts, quantities: unknown, consumedIds: readonly string[] = []): PassengerQuantities {
  const lines = frozenExtraLines(details).filter(line => line.choiceId && line.pricingUnit === "PER_PASSENGER");
  const provided = quantities == null ? {} : selectedOptionPassengerQuantitiesSchema.parse(quantities);
  const original = z.object({ travelerCounts: z.object({ adultCount: z.number(), childCount: z.number(), infantCount: z.number() }) }).passthrough().safeParse(details);
  const result: PassengerQuantities = {};
  for (const id of new Set(lines.map(line => line.choiceId!))) {
    const rows = lines.filter(line => line.choiceId === id), consumed = consumedIds.includes(id);
    const counts: TravelerCounts = { adultCount: 0, childCount: 0, infantCount: 0 };
    for (const age of passengerAgeUnits) {
      const key = passengerCountKey[age], typed = rows.filter(line => line.chargeUnit === age);
      const legacy = rows.find(line => !line.chargeUnit);
      const eligible = age === "ADULT" ? legacy?.eligibility?.adults : age === "CHILD" ? legacy?.eligibility?.children : legacy?.eligibility?.infants;
      const frozen = typed.length ? typed.reduce((n, line) => n + line.quantity, 0) : eligible ? (original.success ? original.data.travelerCounts : booking)[key] : 0;
      counts[key] = consumed ? frozen : provided[id]?.[key] ?? (quantities != null && !legacy ? 0 : Math.min(frozen, booking[key]));
    }
    result[id] = counts;
  }
  return result;
}

export function passengerCancellationSelection(details: unknown, booking: TravelerCounts, canceled: TravelerCounts, quantities: unknown,
  consumedIds: readonly string[], requested?: PassengerQuantities) {
  if (requested && !selectedOptionPassengerQuantitiesSchema.safeParse(requested).success)
    throw new BookingExceptionConflictError("Enter valid extra-service cancellation quantities.");
  const current = frozenPassengerSelections(details, booking, quantities, consumedIds), selected: PassengerQuantities = {}, remaining: PassengerQuantities = { ...current };
  const options = Object.entries(current).filter(([id]) => !consumedIds.includes(id)).map(([id, counts]) => {
    const line = frozenExtraLines(details).find(line => line.choiceId === id)!;
    const min = { adultCount: 0, childCount: 0, infantCount: 0 }, max = { ...min }, value = { ...min };
    for (const age of passengerAgeUnits) {
      const key = passengerCountKey[age];
      min[key] = Math.max(0, counts[key] - (booking[key] - canceled[key]));
      max[key] = Math.min(counts[key], canceled[key]);
      const amount = requested?.[id]?.[key] ?? min[key];
      if (amount < min[key] || amount > max[key]) throw new BookingExceptionConflictError("Extra-service cancellation quantities do not match the canceled guests.");
      value[key] = amount;
    }
    selected[id] = value;
    remaining[id] = { adultCount: counts.adultCount - value.adultCount, childCount: counts.childCount - value.childCount, infantCount: counts.infantCount - value.infantCount };
    return { id, label: String(line["label"] ?? line.code), min, max, quantities: value, needsSelection: !requested?.[id] && passengerAgeUnits.some(age => min[passengerCountKey[age]] !== max[passengerCountKey[age]]) };
  });
  if (requested && Object.keys(requested).some(id => !selected[id])) throw new BookingExceptionConflictError("Select only unconsumed passenger extras for cancellation.");
  return { current, selected, remaining, options, needsSelection: options.some(option => option.needsSelection) };
}

/** Allocate accepted net settlement over frozen charge weights, retaining fixed/consumed extras.
 * Never allocate a per-Booking/per-unit service using the canceled traveler fraction.
 * Existing legacy Bookings continue through their existing policy helper. */
export function extraCancellationAllocation(details: unknown, booking: TravelerCounts, canceled: TravelerCounts,
  remaining: bigint, consumedIds: readonly string[] = [], passengerQuantities?: unknown, canceledExtras?: PassengerQuantities) {
  const lines = frozenExtraLines(details);
  if (!lines.some(line => Boolean(line.choiceId))) return null;
  const all = guestCount(canceled) === guestCount(booking);
  const participants = frozenPassengerSelections(details, booking, passengerQuantities, consumedIds);
  function travelerQuantity(unit: string | undefined, counts: TravelerCounts, fixed: number, selected: boolean): number {
    if (unit === "ADULT") return counts.adultCount;
    if (unit === "CHILD") return counts.childCount;
    if (unit === "INFANT") return counts.infantCount;
    if (unit === "PERSON") return guestCount(counts);
    return selected ? 0 : fixed;
  }
  const party = z.object({ travelerCounts: z.object({ adultCount: z.number().int().min(0), childCount: z.number().int().min(0), infantCount: z.number().int().min(0) }) }).passthrough().safeParse(details);
  const original = party.success ? party.data.travelerCounts : booking;
  const base = lines.filter(line => line.kind === "BASE"), prices: Record<string, bigint> = {};
  for (const line of base) if (["ADULT", "CHILD", "INFANT"].includes(line.code)) prices[line.code] = (prices[line.code] ?? 0n) + cents(line.amountUsd);
  const weighted = Object.keys(prices).length > 0;
  const weight = (counts: TravelerCounts) => weighted ? BigInt(counts.adultCount) * (prices["ADULT"] ?? 0n) +
    BigInt(counts.childCount) * (prices["CHILD"] ?? 0n) + BigInt(counts.infantCount) * (prices["INFANT"] ?? 0n) : BigInt(guestCount(counts));
  // Keep the established Tour base allocation, including group/vehicle tours.
  // A common denominator retains exact fractional weights without intermediate rounding.
  const denominator = weight(original) || 1n, baseGross = base.reduce((sum, line) => sum + cents(line.totalUsd), 0n);
  let currentGross = baseGross * weight(booking), selectedGross = baseGross * weight(canceled), consumedGross = 0n;
  for (const line of lines) {
    if (line.kind === "BASE") continue;
    const consumed = Boolean(line.choiceId && consumedIds.includes(line.choiceId));
    const eligible = (counts: TravelerCounts) => (line.eligibility?.adults ? counts.adultCount : 0) +
      (line.eligibility?.children ? counts.childCount : 0) + (line.eligibility?.infants ? counts.infantCount : 0);
    if (line.pricingUnit === "PER_PASSENGER" && !line.eligibility) throw new BookingExceptionConflictError("The frozen extra-service traveler eligibility is missing. Admin must review cancellation.");
    const unit = line.chargeUnit ?? line.code.split(":").at(-1);
    const age = passengerAgeUnits.find(age => age === line.chargeUnit);
    const selectedParticipants = line.choiceId ? participants[line.choiceId] : undefined;
    const passengerQuantity = (counts: TravelerCounts | undefined) => !counts ? 0 : age ? counts[passengerCountKey[age]] : guestCount(counts);
    const quantity = consumed ? line.quantity : line.pricingUnit === "PER_PASSENGER" ? passengerQuantity(selectedParticipants) :
      line.pricingUnit ? line.quantity : travelerQuantity(unit, booking, line.quantity, false);
    const selected = all ? quantity : consumed ? 0 : line.pricingUnit === "PER_PASSENGER" ?
      (canceledExtras && line.choiceId ? passengerQuantity(canceledExtras[line.choiceId]) : age ? Math.min(quantity, canceled[passengerCountKey[age]]) : eligible(canceled)) :
      line.pricingUnit ? 0 : travelerQuantity(unit, canceled, line.quantity, true);
    const unitMinor = cents(line.amountUsd), current = unitMinor * BigInt(quantity) * denominator;
    currentGross += current; selectedGross += unitMinor * BigInt(selected) * denominator;
    if (consumed) consumedGross += current;
  }
  if (!currentGross) {
    if (remaining) throw new BookingExceptionConflictError("The accepted extra-service amount has no allocatable frozen price lines. Admin must review cancellation.");
    return { entitlement: 0n, retainedConsumed: 0n };
  }
  const rounded = (weight: bigint) => (remaining * weight + currentGross / 2n) / currentGross;
  return { entitlement: all ? remaining : rounded(selectedGross), retainedConsumed: all ? rounded(consumedGross) : 0n };
}

/** Resolve active post-cancellation quantity and consumption state for a frozen price line. */
export function activeFrozenLineQuantity(
  line: {
    kind?: string | undefined;
    code?: string | undefined;
    quantity?: number | undefined;
    choiceId?: string | undefined;
    chargeUnit?: string | undefined;
    pricingUnit?: string | undefined;
  },
  booking: {
    adultCount: number;
    childCount: number;
    infantCount: number;
    exceptionStatus?: string | null;
    selectedOptionChoiceIds?: readonly string[] | null;
    selectedOptionPassengerQuantities?: unknown;
    consumedOptionChoiceIds?: readonly string[] | null;
  },
): { activeQuantity: number; consumed: boolean } {
  const qty = line.quantity ?? 0;
  const consumed = Boolean(line.choiceId && booking.consumedOptionChoiceIds?.includes(line.choiceId));
  if (["CANCELLED", "NO_SHOW"].includes(booking.exceptionStatus ?? "")) {
    return { activeQuantity: consumed ? qty : 0, consumed };
  }
  if (line.kind === "BASE") {
    const unit = (line.chargeUnit ?? line.code ?? "").toUpperCase();
    if (unit === "ADULT") return { activeQuantity: Math.min(qty, booking.adultCount), consumed: false };
    if (unit === "CHILD") return { activeQuantity: Math.min(qty, booking.childCount), consumed: false };
    if (unit === "INFANT") return { activeQuantity: Math.min(qty, booking.infantCount), consumed: false };
    return { activeQuantity: qty, consumed: false };
  }
  if (consumed) return { activeQuantity: qty, consumed: true };
  if (line.choiceId && booking.selectedOptionChoiceIds && !booking.selectedOptionChoiceIds.includes(line.choiceId)) {
    return { activeQuantity: 0, consumed: false };
  }
  if (line.pricingUnit === "PER_PASSENGER" && line.choiceId) {
    const raw = booking.selectedOptionPassengerQuantities;
    if (raw && typeof raw === "object") {
      const q = (raw as Record<string, { adultCount?: number; childCount?: number; infantCount?: number } | undefined>)[line.choiceId];
      if (q) {
        if (line.chargeUnit === "ADULT") return { activeQuantity: Math.min(qty, Number(q.adultCount ?? 0)), consumed: false };
        if (line.chargeUnit === "CHILD") return { activeQuantity: Math.min(qty, Number(q.childCount ?? 0)), consumed: false };
        if (line.chargeUnit === "INFANT") return { activeQuantity: Math.min(qty, Number(q.infantCount ?? 0)), consumed: false };
        return {
          activeQuantity: Math.min(qty, Number(q.adultCount ?? 0) + Number(q.childCount ?? 0) + Number(q.infantCount ?? 0)),
          consumed: false,
        };
      }
    }
  }
  return { activeQuantity: qty, consumed: false };
}
