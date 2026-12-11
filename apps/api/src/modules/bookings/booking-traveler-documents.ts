import { database } from "../../database.js";
type Counts = { adultCount: number; childCount: number; infantCount: number };
// Preview and application use the same age-category retention rule.
export function remappedTravelerOrdinal(old: number, booking: Counts, next: Counts): number | null {
  const category = old < booking.adultCount ? "adult" : old < booking.adultCount + booking.childCount ? "child" : "infant";
  const offset = old - (category === "adult" ? 0 : category === "child" ? booking.adultCount : booking.adultCount + booking.childCount);
  return offset < next[`${category}Count`] ? offset + (category === "adult" ? 0 : category === "child" ? next.adultCount : next.adultCount + next.childCount) : null;
}
export async function remapTravelerDocuments(tx: Pick<typeof database, "bookingDocument" | "administrativeAuditEvent">,
  booking: Counts & { id: string }, next: Counts, actorId: string | null, at = new Date()) {
  const records = await tx.bookingDocument.findMany({ where: { bookingId: booking.id, deletedAt: null, passengerOrdinal: { not: null } }, orderBy: { passengerOrdinal: "asc" } });
  const changes = [];
  for (const file of records) {
    const old = file.passengerOrdinal!;
    const ordinal = remappedTravelerOrdinal(old, booking, next);
    if (ordinal === old) continue;
    await tx.bookingDocument.update({ where: { id: file.id }, data: ordinal === null ? { deletedAt: at, deletedByUserId: actorId } : { passengerOrdinal: ordinal } });
    changes.push({ documentId: file.id, beforeOrdinal: old, afterOrdinal: ordinal });
  }
  if (changes.length) await tx.administrativeAuditEvent.create({ data: { actorId, category: "BOOKING", entityType: "BOOKING", entityId: booking.id,
    action: "BOOKING_TRAVELER_DOCUMENTS_REMAPPED", detail: JSON.stringify({ rule: "Retain the first travelers within each remaining age category", changes }) } });
}
