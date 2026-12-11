import { lockBookingFinance } from "../wallet/wallet-booking.js";
import { database } from "../../database.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { BookingAmendmentConflictError } from "./booking-amendment.service.js";
import { invalidatePendingAmendments } from "./booking-amendment-state.js";

/** Operational consumed markers; no inventory and no mutation of accepted commercial history. */
export async function markExtraServiceConsumed(bookingId: string, choiceId: string, version: number, actorId: string, reason: string) {
  return database.$transaction(async tx => {
    await lockBookingFinance(tx, bookingId);
    const locked = await tx.booking.updateMany({ where: { id: bookingId, version, approvalStatus: "CONFIRMED", exceptionStatus: "NONE" }, data: { updatedAt: new Date() } });
    if (!locked.count) throw new BookingAmendmentConflictError("The booking changed. Reload before marking a service consumed.");
    const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
    const snapshot = effectiveCommercialSnapshot(booking), details = snapshot?.details as { lines?: { choiceId?: string }[] } | undefined;
    if (!details?.lines?.some(line => line.choiceId === choiceId) || !booking.selectedOptionChoiceIds.includes(choiceId))
      throw new BookingAmendmentConflictError("Only an accepted selected extra service can be marked consumed.");
    if (await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } })) throw new BookingAmendmentConflictError("Review the pending cancellation before marking extra services consumed.");
    if (booking.consumedOptionChoiceIds.includes(choiceId)) return { id: bookingId, version, consumedOptionChoiceIds: booking.consumedOptionChoiceIds };
    const after = [...booking.consumedOptionChoiceIds, choiceId];
    await tx.bookingAdminCorrectionEvent.create({ data: { bookingId, actorId, reason: reason.trim(),
      before: { consumedOptionChoiceIds: booking.consumedOptionChoiceIds }, after: { consumedOptionChoiceIds: after } } });
    await invalidatePendingAmendments(tx, bookingId, actorId, "Extra-service consumption changed the booking. Review a new amendment.");
    return tx.booking.update({ where: { id: bookingId }, data: { consumedOptionChoiceIds: after, version: { increment: 1 }, updatedByUserId: actorId } });
  }, { isolationLevel: "Serializable" });
}
