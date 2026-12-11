import { database } from "../../database.js";
import { BookingDraftConflictError } from "./booking-draft.service.js";

export async function validateBookingTags(tx: Pick<typeof database, "bookingTag">, ids: readonly string[], prior: readonly string[] = []) {
  const added = [...new Set(ids)].filter((id) => !prior.includes(id));
  if (added.length && await tx.bookingTag.count({ where: { id: { in: added }, isActive: true } }) !== added.length)
    throw new BookingDraftConflictError("Select active booking tags configured by admin.");
}
