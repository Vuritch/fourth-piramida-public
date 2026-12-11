import { closeWalletAmendment } from "../wallet/wallet-booking.js";
import { retryableFinancialConflict, type WalletTx } from "../wallet/wallet-core.js";
import type { database } from "../../database.js";

type CommitmentTx = Pick<typeof database, "bookingCommercialSnapshot" | "bookingCommercialRevision">;
export async function wasBookingConfirmed(tx: CommitmentTx, booking: { id: string; approvalStatus: string; confirmedAt: Date | null }) {
  return booking.approvalStatus === "CONFIRMED" || Boolean(booking.confirmedAt) ||
    await tx.bookingCommercialSnapshot.count({ where: { bookingId: booking.id } }) > 0 ||
    await tx.bookingCommercialRevision.count({ where: { bookingId: booking.id } }) > 0;
}

type InvalidationTx = WalletTx;
// Call only while holding the booking row lock. Closing a proposal never changes
// booking terms, reservations, collections or the immutable finance history.
export async function invalidatePendingAmendments(tx: InvalidationTx, bookingId: string,
  actorId: string | null, reason: string, at = new Date()) {
  const pending = await tx.bookingAmendment.findMany({ where: { bookingId, status: "PENDING" }, select: { id: true } });
  for (const proposal of pending) {
    const changed = await tx.bookingAmendment.updateMany({ where: { id: proposal.id, status: "PENDING" },
      data: { status: "INVALIDATED", decidedById: actorId, decisionReason: reason, decidedAt: at } });
    if (changed.count) await closeWalletAmendment(tx, bookingId, proposal.id, actorId);
    if (changed.count) await tx.administrativeAuditEvent.create({ data: {
      actorId, category: "BOOKING", entityType: "BOOKING_AMENDMENT", entityId: proposal.id,
      action: "AMENDMENT_INVALIDATED", detail: JSON.stringify({ bookingId, reason, source: actorId ? "USER" : "SYSTEM" }),
    } });
  }
}

export function isBookingSerializationConflict(error: unknown) {
  return retryableFinancialConflict(error);
}
