import { z } from "zod";

export const selectedOptionQuantitiesSchema = z.record(z.uuid(), z.number().int().min(1).max(10000))
  .refine(value => Object.keys(value).length <= 100, "Select at most 100 extra services.");
export const passengerCountsSchema = z.object({ adultCount: z.number().int().min(0).max(10000),
  childCount: z.number().int().min(0).max(10000), infantCount: z.number().int().min(0).max(10000) }).strict();
export const selectedOptionPassengerQuantitiesSchema = z.record(z.uuid(), passengerCountsSchema)
  .refine(value => Object.keys(value).length <= 100, "Select at most 100 extra services.");
export type PassengerCounts = z.infer<typeof passengerCountsSchema>;
export type PassengerQuantities = z.infer<typeof selectedOptionPassengerQuantitiesSchema>;
export const passengerAgeUnits = ["ADULT", "CHILD", "INFANT"] as const;
export const passengerCountKey = { ADULT: "adultCount", CHILD: "childCount", INFANT: "infantCount" } as const;
export const passengerEligibilityKey = { ADULT: "eligibleAdults", CHILD: "eligibleChildren", INFANT: "eligibleInfants" } as const;
export function extraPassengerCounts(choice: ExtraChoice, counts: PassengerCounts, quantities: unknown): PassengerCounts {
  // Only persisted legacy bookings / clients without an explicit selection use all eligible guests.
  const selected = quantities == null ? {
    adultCount: choice.eligibleAdults ? counts.adultCount : 0,
    childCount: choice.eligibleChildren ? counts.childCount : 0,
    infantCount: choice.eligibleInfants ? counts.infantCount : 0,
  } : selectedOptionPassengerQuantitiesSchema.parse(quantities)[choice.id];
  if (!selected) throw new Error("Choose how many guests want each selected extra service.");
  for (const age of passengerAgeUnits) {
    const key = passengerCountKey[age];
    if (selected[key] > counts[key] || !choice[passengerEligibilityKey[age]] && selected[key] !== 0)
      throw new Error("Extra-service participants must fit the booking's eligible guest counts.");
  }
  if (quantities != null && selected.adultCount + selected.childCount + selected.infantCount === 0)
    throw new Error("Choose at least one guest for the selected extra service, or remove it.");
  return selected;
}
export type ExtraChoice = { id: string; extraPricingUnit: string | null; partnerSelectable: boolean;
  eligibleAdults: boolean; eligibleChildren: boolean; eligibleInfants: boolean; minQuantity: number; maxQuantity: number };
export function extraServiceQuantity(choice: ExtraChoice, counts: { adultCount: number; childCount: number; infantCount: number }, quantities: unknown): number {
  if (!choice.partnerSelectable) throw new Error("This extra service is not available for Partner bookings.");
  const parsed = selectedOptionQuantitiesSchema.safeParse(quantities ?? {});
  if (!parsed.success) throw new Error("Extra-service quantities must be positive whole numbers.");
  const provided = parsed.data[choice.id];
  if (choice.extraPricingUnit === "PER_BOOKING") {
    if (provided !== undefined) throw new Error("Per-Booking extra services have a fixed quantity of one.");
    return 1;
  }
  if (choice.extraPricingUnit === "PER_PASSENGER") {
    if (provided !== undefined) throw new Error("Passenger quantities are calculated from eligible traveler counts.");
    return (choice.eligibleAdults ? counts.adultCount : 0) + (choice.eligibleChildren ? counts.childCount : 0) + (choice.eligibleInfants ? counts.infantCount : 0);
  }
  if (choice.extraPricingUnit === "PER_UNIT") {
    if (provided === undefined || provided < choice.minQuantity || provided > choice.maxQuantity) throw new Error("Choose an extra-service quantity within its configured limits.");
    return provided;
  }
  throw new Error("The extra-service pricing unit is invalid.");
}
