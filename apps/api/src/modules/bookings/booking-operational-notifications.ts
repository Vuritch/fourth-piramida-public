import { database, databaseSchemaSql } from "../../database.js";
import { retryDatabaseTransaction } from "../../operational-error.js";
import { notifyBookingEvent } from "./booking-notifications.js";
import { ReadinessInvalidInputError, readinessFailure, readinessRetryAt, reportReadinessFailure } from "./booking-readiness-work.js";

type Tx = Pick<typeof database, "bookingOperationalNotification">;
function notificationBody(body: string | null) {
  const current = body?.match(/^(.*): Missing (.*)\. (Complete the listed booking details before the Tour Time Slot\.|Upload the missing required documents and complete the listed details before the Tour Time Slot\.)( Missing required documents will cause automatic cancellation when the Tour Time Slot starts, according to this booking's policy\.)?$/);
  if (current) {
    const source = current[4]
      ? "{reference}: Missing {missingSummary}. Upload the missing required documents and complete the listed details before the Tour Time Slot. Missing required documents will cause automatic cancellation when the Tour Time Slot starts, according to this booking's policy."
      : current[3]?.startsWith("Upload")
        ? "{reference}: Missing {missingSummary}. Upload the missing required documents and complete the listed details before the Tour Time Slot."
        : "{reference}: Missing {missingSummary}. Complete the listed booking details before the Tour Time Slot.";
    return { text: body!, source, values: { reference: current[1] ?? "", missingSummary: current[2] ?? "" } };
  }
  const match = body?.match(/^(.*): Missing (.*)\. Upload required documents before departure to avoid automatic cancellation and policy fees\.$/);
  return match ? { text: body!, source: "{reference}: Missing {missingSummary}. Upload required documents before the tour time slot to avoid automatic cancellation and policy fees.",
    values: { reference: match[1] ?? "", missingSummary: match[2] ?? "" } } : body ?? undefined;
}
const mandatoryWarning = (title: string) => ["Required booking details missing before the tour time slot", "Tour Time Slot started with pending requirements", "Tour completed with missing details", "Tour completed: requirements need review"].includes(title);
// Compatibility for callers that complete inside a larger transaction: attempt
// delivery under a savepoint, retaining the durable event if delivery fails.
export async function deliverOperationalNotificationInTransaction(tx: Pick<typeof database,
  "bookingOperationalNotification" | "booking" | "user" | "notification" | "notificationPreference" | "outboundMail" | "platformLanguage" | "uiTranslation" | "$executeRawUnsafe">, eventId: string, at: Date) {
  await tx.$executeRawUnsafe("SAVEPOINT operational_notice_delivery");
  try {
    const item = await tx.bookingOperationalNotification.findUniqueOrThrow({ where: { eventId } });
    const booking = await tx.booking.findUniqueOrThrow({ where: { id: item.bookingId }, select: { id: true, partnerCompanyId: true, officialReference: true } });
    await notifyBookingEvent(tx, booking, eventId, item.title, item.audience as "ADMIN" | "PARTNER" | "BOTH", notificationBody(item.body), mandatoryWarning(item.title));
    await tx.bookingOperationalNotification.update({ where: { eventId }, data: { status: "DELIVERED", deliveredAt: at } });
  } catch (error) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT operational_notice_delivery");
    reportReadinessFailure("booking_operational_notification_deferred", "transaction", error);
  }
  await tx.$executeRawUnsafe("RELEASE SAVEPOINT operational_notice_delivery");
}
export async function queueOperationalNotification(tx: Tx, bookingId: string, eventId: string,
  title: string, audience: "ADMIN" | "PARTNER" | "BOTH", body?: string) {
  await tx.bookingOperationalNotification.createMany({ data: [{ bookingId, eventId, title, audience, body: body?.slice(0, 2000) ?? null }], skipDuplicates: true });
  const item = await tx.bookingOperationalNotification.findUniqueOrThrow({ where: { eventId } });
  if (item.bookingId !== bookingId || item.title !== title || item.audience !== audience || item.body !== (body?.slice(0, 2000) ?? null))
    throw new ReadinessInvalidInputError("NOTIFICATION_EVENT_CONFLICT", "The operational notification event needs Admin review.");
  return item.id;
}

export class BookingOperationalNotificationService {
  async deliver(eventId: string, at = new Date()) {
    let bookingId = "unknown";
    try {
      return await retryDatabaseTransaction(() => database.$transaction(async tx => {
        const locks = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM ${databaseSchemaSql}.booking_operational_notifications
          WHERE event_id = $1::uuid AND status IN ('PENDING','RETRY') AND next_attempt_at <= $2 FOR UPDATE SKIP LOCKED`, eventId, at);
        if (!locks.length) return "SKIPPED";
        const item = await tx.bookingOperationalNotification.findUniqueOrThrow({ where: { eventId } });
        bookingId = item.bookingId;
        if (!item.title.trim() || !["ADMIN", "PARTNER", "BOTH"].includes(item.audience))
          throw new ReadinessInvalidInputError("NOTIFICATION_PAYLOAD_INVALID", "The operational notification needs Admin review.");
        const booking = await tx.booking.findUniqueOrThrow({ where: { id: item.bookingId },
          select: { id: true, partnerCompanyId: true, officialReference: true } });
        await notifyBookingEvent(tx, booking, item.eventId, item.title, item.audience as "ADMIN" | "PARTNER" | "BOTH", notificationBody(item.body), mandatoryWarning(item.title));
        await tx.bookingOperationalNotification.update({ where: { id: item.id }, data: {
          status: "DELIVERED", deliveredAt: at, lastErrorCode: null, lastErrorAt: null } });
        return "DELIVERED";
      }, { timeout: 15000, maxWait: 2000 }));
    } catch (error) {
      reportReadinessFailure("booking_operational_notification_failed", bookingId, error);
      try {
        await database.$transaction(async tx => {
          const rows = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM ${databaseSchemaSql}.booking_operational_notifications
            WHERE event_id = $1::uuid AND status IN ('PENDING','RETRY') FOR UPDATE`, eventId);
          if (!rows.length) return;
          const item = await tx.bookingOperationalNotification.findUniqueOrThrow({ where: { eventId } });
          const failure = readinessFailure(error), attempts = item.attempts + 1;
          await tx.bookingOperationalNotification.update({ where: { id: item.id }, data: {
            status: failure.status, attempts, nextAttemptAt: readinessRetryAt(attempts, at), lastErrorCode: failure.code, lastErrorAt: at } });
        });
      } catch (recordError) { reportReadinessFailure("booking_operational_notification_retry_record_failed", bookingId, recordError); }
      return "FAILED";
    }
  }
  async run(at = new Date(), limit = 100) {
    const take = Math.max(1, Math.min(500, limit)), result = { delivered: 0, failed: 0, skipped: 0 };
    const rows = await database.bookingOperationalNotification.findMany({ where: { status: { in: ["PENDING", "RETRY"] }, nextAttemptAt: { lte: at } },
      select: { eventId: true }, orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }], take });
    for (const row of rows) {
      const status = await this.deliver(row.eventId, at);
      if (status === "DELIVERED") result.delivered++; else if (status === "FAILED") result.failed++; else result.skipped++;
    }
    if (result.failed) throw new Error(`${result.failed} operational notification deliveries remain queued for recovery.`);
    return result;
  }
}

export async function deliverOperationalNotification(eventId: string) {
  // Committed domain state is independent from notification/mail delivery.
  await new BookingOperationalNotificationService().deliver(eventId);
}
