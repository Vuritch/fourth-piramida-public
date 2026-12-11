import { database } from "../../database.js";
import { env } from "../../env.js";
import { lockBookingFinance } from "../wallet/wallet-booking.js";
import type { BookingDocumentStorage } from "./booking-document-storage.js";

/** Claim under the booking lock before touching storage. A restore observes the claim. */
export class BookingDocumentCleanupService {
  constructor(private readonly storage: BookingDocumentStorage) {}

  async run(at = new Date(), limit = 100) {
    const uploads = await this.recoverUploads(at, limit);
    const draftBefore = env.ABANDONED_DRAFT_RETENTION_DAYS ? new Date(at.getTime() - env.ABANDONED_DRAFT_RETENTION_DAYS * 86400000) : null;
    const removedBefore = env.BOOKING_REMOVED_DOCUMENT_RETENTION_DAYS
      ? new Date(at.getTime() - env.BOOKING_REMOVED_DOCUMENT_RETENTION_DAYS * 86400000) : null;
    const rows = await database.bookingDocument.findMany({ where: {
      purgedAt: null, AND: [
        { OR: [{ nextPurgeAt: null }, { nextPurgeAt: { lte: at } }] },
        { OR: [{ purgeClaimedAt: { not: null } }, ...(removedBefore ? [{ deletedAt: { lte: removedBefore } }] : []), { booking: { documentCleanupDueAt: { lte: at },
          OR: [{ exceptionStatus: "CANCELLED" }, { completionStatus: "COMPLETED" }] } },
          ...(draftBefore ? [{ booking: { approvalStatus: "DRAFT" as const, updatedAt: { lt: draftBefore }, exceptionStatus: "NONE" as const, completionStatus: "NOT_READY" as const } }] : [])] },
      ],
    }, orderBy: [{ nextPurgeAt: "asc" }, { id: "asc" }], take: limit });
    let purged = 0, failed = 0;
    for (const row of rows) {
      const claimed = await database.$transaction(async tx => {
        await lockBookingFinance(tx, row.bookingId);
        const document = await tx.bookingDocument.findUniqueOrThrow({ where: { id: row.id }, include: { booking: true } });
        if (document.purgedAt || document.nextPurgeAt && document.nextPurgeAt > at) return false;
        const abandoned = Boolean(draftBefore && document.booking.approvalStatus === "DRAFT" && document.booking.updatedAt < draftBefore &&
          document.booking.exceptionStatus === "NONE" && document.booking.completionStatus !== "COMPLETED");
        if (abandoned && !document.purgeClaimedAt && (await tx.financeReceipt.count({ where: { bookingId: row.bookingId, claimedAt: { not: null } } }) ||
          await tx.bookingCustomerCollection.count({ where: { bookingId: row.bookingId } }) || await tx.dispute.count({ where: { bookingId: row.bookingId } }) ||
          await tx.ledgerEntry.count({ where: { bookingId: row.bookingId } }) || await tx.partnerMoneyTransfer.count({ where: { bookingId: row.bookingId } }))) {
          // Protected drafts must not occupy every slot in the bounded cleanup queue.
          await tx.bookingDocument.update({ where: { id: row.id }, data: { nextPurgeAt: new Date(at.getTime() + 86400000) } });
          return false;
        }
        const removed = Boolean(removedBefore && document.deletedAt && document.deletedAt <= removedBefore);
        const closed = Boolean(document.booking.documentCleanupDueAt && document.booking.documentCleanupDueAt <= at &&
          (document.booking.exceptionStatus === "CANCELLED" || document.booking.completionStatus === "COMPLETED"));
        if (removed && !document.purgeClaimedAt && await tx.dispute.count({ where: { bookingId: row.bookingId,
          status: { in: ["OPEN", "UNDER_REVIEW", "WAITING_FOR_PARTNER"] } } })) {
          await tx.bookingDocument.update({ where: { id: row.id }, data: { nextPurgeAt: new Date(at.getTime() + 86400000) } });
          return false;
        }
        if (!document.purgeClaimedAt && !abandoned && !removed && !closed) return false;
        if (!abandoned) await tx.booking.update({ where: { id: row.bookingId }, data: { updatedAt: at } });
        await tx.bookingDocument.update({ where: { id: row.id }, data: {
          purgeClaimedAt: document.purgeClaimedAt ?? at, nextPurgeAt: new Date(at.getTime() + 60000), purgeAttempts: { increment: 1 },
          ...(abandoned ? { deletedAt: document.deletedAt ?? at } : {}),
        } });
        if (abandoned && !document.purgeClaimedAt) await tx.administrativeAuditEvent.create({ data: { category: "BOOKING", entityType: "booking_document", entityId: row.id,
          action: "ABANDONED_DRAFT_DOCUMENT_EXPIRED", detail: JSON.stringify({ bookingId: row.bookingId, retentionDays: env.ABANDONED_DRAFT_RETENTION_DAYS }) } });
        return true;
      });
      if (!claimed) continue;
      try {
        if (this.storage.purge) await this.storage.purge(row.storageKey);
        else await this.storage.remove(row.storageKey);
        await database.$transaction(async tx => {
          await tx.bookingDocument.update({ where: { id: row.id }, data: { purgedAt: at, nextPurgeAt: null } });
          await tx.administrativeAuditEvent.create({ data: { category: "BOOKING", entityType: "booking_document", entityId: row.id,
            action: "DOCUMENT_RETENTION_PURGED", detail: JSON.stringify({ bookingId: row.bookingId, documentId: row.id }) } });
        });
        purged++;
      } catch {
        failed++;
        await database.bookingDocument.update({ where: { id: row.id }, data: {
          nextPurgeAt: new Date(at.getTime() + Math.min(3600000, 60000 * 2 ** Math.min(row.purgeAttempts, 6))),
        } });
      }
    }
    return { checked: rows.length, purged, failed: failed + uploads.failed, uploads };
  }

  async recoverUploads(at = new Date(), limit = 100) {
    const intents = await database.bookingDocumentUploadIntent.findMany({ where: { expiresAt: { lte: at } },
      orderBy: [{ expiresAt: "asc" }, { storageKey: "asc" }], take: limit });
    let purged = 0, failed = 0;
    for (const intent of intents) {
      const claimed = await database.bookingDocumentUploadIntent.updateMany({
        where: { storageKey: intent.storageKey, expiresAt: { lte: at } },
        data: { cleanupClaimedAt: at, expiresAt: new Date(at.getTime() + 60000), cleanupAttempts: { increment: 1 } },
      });
      if (!claimed.count) continue;
      try {
        // A registered file must never be removed by upload recovery.
        if (!await database.bookingDocument.count({ where: { storageKey: intent.storageKey } })) {
          if (this.storage.purge) await this.storage.purge(intent.storageKey);
          else await this.storage.remove(intent.storageKey);
          purged++;
        }
        await database.bookingDocumentUploadIntent.deleteMany({ where: { storageKey: intent.storageKey } });
      } catch {
        failed++;
        await database.bookingDocumentUploadIntent.updateMany({ where: { storageKey: intent.storageKey }, data: {
          expiresAt: new Date(at.getTime() + Math.min(3600000, 60000 * 2 ** Math.min(intent.cleanupAttempts, 6))),
        } });
      }
    }
    return { checked: intents.length, purged, failed };
  }
}
