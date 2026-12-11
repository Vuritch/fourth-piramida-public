import type { WalletTx } from "../wallet/wallet-core.js";
import { lockBookingFinance } from "../wallet/wallet-booking.js";
import { database } from "../../database.js";
import { BookingRequirementsService } from "./booking-requirements.service.js";
import { queueOperationalNotification, deliverOperationalNotificationInTransaction } from "./booking-operational-notifications.js";
import { readinessFailure, readinessRetryAt, reportReadinessFailure } from "./booking-readiness-work.js";
import { invalidatePendingAmendments } from "./booking-amendment-state.js";
import { computeMonthlyDocumentCleanupDueAt } from "./booking-document-retention.js";
import { recordAutomaticCompletionCollection } from "../finance/automatic-collection.js";

type BookingTx = WalletTx;

// Operational completion also records the agreed expected collection once.
// Settlement posting remains separate and preserves immutable ledger history.
export async function completeBookingOperation(tx: BookingTx, bookingId: string,
  at: Date, actorId: string | null, requireFrozenEnd = true) {
  // Every rules version must serialize with exception requests on the booking.
  await lockBookingFinance(tx, bookingId);
  const locked = await tx.booking.updateMany({ where: { id: bookingId,
    approvalStatus: "CONFIRMED", completionStatus: { not: "COMPLETED" }, exceptionStatus: "NONE",
    ...(requireFrozenEnd ? { serviceEndsAt: { lte: at } } : {}) }, data: { updatedAt: at } });
  if (!locked.count) return false;
  const current = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { documentCancellationEnabled: true } });
  if (current.documentCancellationEnabled) {
    // A delayed worker must process departure cancellation before completion.
    await new BookingRequirementsService().persistInTransaction(tx, bookingId, at);
    if ((await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { exceptionStatus: true } })).exceptionStatus !== "NONE") return false;
  }
  if (await tx.bookingExceptionCase.count({ where: { bookingId, kind: "NO_SHOW", status: { not: "REJECTED" } } })) return false;
  const changed = await tx.booking.updateMany({ where: { id: bookingId,
    approvalStatus: "CONFIRMED", completionStatus: { not: "COMPLETED" }, exceptionStatus: "NONE",
    ...(requireFrozenEnd ? { serviceEndsAt: { lte: at } } : {}) },
    data: { completionStatus: "COMPLETED", operationalCompletedAt: at,
      documentClosedAt: at, documentCleanupDueAt: computeMonthlyDocumentCleanupDueAt(at),
      ...(actorId ? { updatedByUserId: actorId } : {}), version: { increment: 1 } } });
  if (!changed.count) return false;
  // Completion remains eligible even when evaluation needs recovery. Isolate
  // evaluation so a DB statement error cannot abort the operational transition.
  let reqContext: Awaited<ReturnType<BookingRequirementsService["contextInTransaction"]>> | null = null;
  await tx.$executeRawUnsafe("SAVEPOINT completion_readiness");
  try {
    reqContext = (await new BookingRequirementsService().persistInTransaction(tx, bookingId, at, false)).value;
  } catch (error) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT completion_readiness");
    reportReadinessFailure("booking_completion_readiness_deferred", bookingId, error);
    const current = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { readinessInputRevision: true } });
    const failure = readinessFailure(error);
    await tx.bookingReadinessWork.upsert({ where: { bookingId }, create: { bookingId, requestedRevision: current.readinessInputRevision,
      status: failure.status, attempts: 1, nextAttemptAt: readinessRetryAt(1, at), lastErrorCode: failure.code, lastErrorAt: at },
      update: { requestedRevision: current.readinessInputRevision, status: failure.status, attempts: { increment: 1 },
        nextAttemptAt: readinessRetryAt(1, at), lastErrorCode: failure.code, lastErrorAt: at } });
  }
  await tx.$executeRawUnsafe("RELEASE SAVEPOINT completion_readiness");
  const hasMissingRequirements = Boolean(reqContext?.missing.length);
  await invalidatePendingAmendments(tx, bookingId, actorId,
    "Pending amendment closed because the booking completed at its service end.", at);
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId },
    select: {
      id: true,
      partnerCompanyId: true,
      officialReference: true,
      serviceEndsAt: true,
      customerCollectionMode: true,
      expectedFpCollectionAmount: true,
      customerCurrencyCode: true,
      settlementCurrencyCode: true,
      updatedByUserId: true,
      createdByUserId: true,
    } });

  await recordAutomaticCompletionCollection(tx, bookingId, actorId, at);
  const event = await tx.administrativeAuditEvent.create({ data: { actorId,
    partnerCompanyId: booking.partnerCompanyId, category: "BOOKING", entityType: "BOOKING",
    entityId: bookingId, action: "OPERATIONALLY_COMPLETED",
    detail: JSON.stringify({ serviceEndsAt: booking.serviceEndsAt?.toISOString() ?? null,
      completedAt: at.toISOString(), source: actorId ? "ADMIN" : "AUTOMATIC",
      missingRequirements: hasMissingRequirements ? reqContext!.missing : [] }) } });

  if (hasMissingRequirements) {
    const missingSummary = reqContext!.missing.map((m) => m.title).filter((v, i, a) => a.indexOf(v) === i).join(", ");
    const noticeBody = `${booking.officialReference}: Tour completed with unfulfilled details (${missingSummary}).`;
    await queueOperationalNotification(tx, bookingId, event.id, "Tour completed with missing details", "BOTH", noticeBody);
    await deliverOperationalNotificationInTransaction(tx, event.id, at);
  } else if (!reqContext) {
    await queueOperationalNotification(tx, bookingId, event.id, "Tour completed: requirements need review", "BOTH",
      `${booking.officialReference}: The tour completed. Requirement evaluation is pending recovery; Admin should review the frozen policy.`);
    await deliverOperationalNotificationInTransaction(tx, event.id, at);
  }
  return true;
}

export class BookingOperationalCompletionService {
  async run(at = new Date()) {
    let completed = 0, failed = 0;
    let cursor: string | undefined;
    // Bound a run while allowing later batches to continue on the next minute.
    for (let batch = 0; batch < 10; batch += 1) {
      const candidates = await database.booking.findMany({ where: {
        approvalStatus: "CONFIRMED", exceptionStatus: "NONE", completionStatus: { not: "COMPLETED" },
        exceptionCases: { none: { kind: "NO_SHOW", status: { not: "REJECTED" } } },
        serviceEndsAt: { lte: at } }, select: { id: true }, orderBy: { id: "asc" }, take: 100,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      for (const booking of candidates) {
        try {
          if (await database.$transaction((tx) => completeBookingOperation(tx, booking.id, at, null))) completed += 1;
        } catch (error) {
          failed++;
          reportReadinessFailure("booking_completion_record_failed", booking.id, error);
          try {
            const current = await database.booking.findUnique({ where: { id: booking.id }, select: { readinessInputRevision: true } });
            if (current) {
              const failure = readinessFailure(error);
              await database.bookingReadinessWork.upsert({ where: { bookingId: booking.id },
                create: { bookingId: booking.id, requestedRevision: current.readinessInputRevision, status: failure.status, attempts: 1,
                  nextAttemptAt: readinessRetryAt(1, at), lastErrorCode: failure.code, lastErrorAt: at },
                update: { requestedRevision: current.readinessInputRevision, status: failure.status, attempts: { increment: 1 },
                  nextAttemptAt: readinessRetryAt(1, at), lastErrorCode: failure.code, lastErrorAt: at } });
            }
          } catch (recordError) { reportReadinessFailure("booking_completion_failure_record_failed", booking.id, recordError); }
        }
      }
      if (candidates.length < 100) break;
      cursor = candidates.at(-1)!.id;
    }
    const missingEndTime = await database.booking.count({ where: { approvalStatus: "CONFIRMED",
      exceptionStatus: "NONE", completionStatus: { not: "COMPLETED" }, serviceEndsAt: null } });
    // Also retry durable operational completions whose financial transaction was
    // interrupted. Reviews still require the existing explicit Admin decision.
    let financialPosted = 0, financialDeferred = 0, financialFailed = 0;
    const { BookingCompletionService } = await import("../finance/booking-completion.service.js");
    for (let batch = 0; batch < 10; batch++) {
      const candidates: { id: string; updatedByUserId: string | null; createdByUserId: string }[] = await database.booking.findMany({ where: { approvalStatus: "CONFIRMED",
        completionStatus: "COMPLETED", exceptionStatus: "NONE", financialPostedAt: null,
        commercialSnapshot: { isNot: null },
        exceptionCases: { none: { status: "PENDING" } },
        OR: [{ serviceEndsAt: { lte: at } }, { serviceEndsAt: null }],
        AND: [{ OR: [{ financialCompletionNextAttemptAt: null }, { financialCompletionNextAttemptAt: { lte: at } }] }] },
        select: { id: true, updatedByUserId: true, createdByUserId: true },
        orderBy: [{ financialCompletionAttemptedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }], take: 100 });
      for (const row of candidates) {
        // Persist before attempting: interruption/review cannot monopolize the next pass.
        await database.booking.updateMany({ where: { id: row.id, financialPostedAt: null }, data: {
          financialCompletionAttemptedAt: at, financialCompletionNextAttemptAt: new Date(at.getTime() + 60000) } });
        try {
          const result = await new BookingCompletionService().complete(row.id, row.updatedByUserId ?? row.createdByUserId);
          if (result.status === "COMPLETED") {
            financialPosted++;
          } else {
            financialDeferred++;
            await database.booking.updateMany({ where: { id: row.id, financialPostedAt: null }, data: { financialCompletionNextAttemptAt: new Date(at.getTime() + 300000) } });
          }
        } catch (error) {
          financialFailed++;
          reportReadinessFailure("booking_completion_finance_deferred", row.id, error);
        }
      }
      if (candidates.length < 100) break;
    }
    const [completedUnpostedCount, pendingReviewCount] = await Promise.all([
      database.booking.count({ where: { approvalStatus: "CONFIRMED", completionStatus: "COMPLETED", exceptionStatus: "NONE", financialPostedAt: null } }).catch(() => 0),
      database.bookingFinancialReview ? database.bookingFinancialReview.count({ where: { status: "PENDING" } }).catch(() => 0) : Promise.resolve(0),
    ]);
    return { completed, failed, missingEndTime, financialPosted, financialDeferred, financialFailed, completedUnpostedCount, pendingReviewCount };
  }
}
