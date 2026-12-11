import { affectedCounts, BookingExceptionConflictError, guestCount, type TravelerCounts } from "./booking-cancellation-policy.js";
export type TravelerSelection = { travelerOrdinals: readonly number[]; expectedVersion: number };
export function selectTravelers(booking: TravelerCounts & { version: number; businessRulesVersion: number }, requested?: TravelerCounts, selection?: TravelerSelection) {
  const total = guestCount(booking);
  if (selection) {
    if (selection.expectedVersion !== booking.version) throw new BookingExceptionConflictError("This booking changed. Reload it and select the travelers again.");
    const ordinals = [...selection.travelerOrdinals].sort((a, b) => a - b);
    if (!ordinals.length || new Set(ordinals).size !== ordinals.length || ordinals.some((value) => !Number.isInteger(value) || value < 0 || value >= total)) throw new BookingExceptionConflictError("Select unique travelers from the current booking.");
    const counts = { adultCount: 0, childCount: 0, infantCount: 0 };
    for (const ordinal of ordinals) counts[ordinal < booking.adultCount ? "adultCount" : ordinal < booking.adultCount + booking.childCount ? "childCount" : "infantCount"]++;
    if (requested && Object.keys(counts).some((key) => requested[key as keyof TravelerCounts] !== counts[key as keyof TravelerCounts])) throw new BookingExceptionConflictError("Traveler selection does not match the cancellation quantities.");
    return { counts: affectedCounts(booking, counts), ordinals };
  }
  const counts = affectedCounts(booking, requested);
  if (booking.businessRulesVersion >= 2 && guestCount(counts) < total) throw new BookingExceptionConflictError("Select the actual travelers to cancel.");
  return { counts, ordinals: Array.from({ length: total }, (_, ordinal) => ordinal).filter((ordinal) => ordinal < booking.adultCount ? ordinal >= booking.adultCount - counts.adultCount : ordinal < booking.adultCount + booking.childCount ? ordinal >= booking.adultCount + booking.childCount - counts.childCount : ordinal >= total - counts.infantCount) };
}
export function travelerOrdinalMapping(total: number, cancelled: readonly number[]) {
  const removed = new Set(cancelled), mapping = new Map<number, number | null>(); let next = 0;
  for (let ordinal = 0; ordinal < total; ordinal++) mapping.set(ordinal, removed.has(ordinal) ? null : next++);
  return mapping;
}
