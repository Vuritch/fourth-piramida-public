import { database, databaseSchemaSql } from "../../database.js";
import { queueOperationalNotification, deliverOperationalNotification } from "./booking-operational-notifications.js";
import { ReadinessInvalidInputError, readinessFailure, readinessRetryAt, reportReadinessFailure } from "./booking-readiness-work.js";
import type { BookingRequirementsService, RequirementsTx } from "./booking-requirements.service.js";
import { lockBookingFinance } from "../wallet/wallet-booking.js";

type Evaluate = (tx: RequirementsTx, bookingId: string, at: Date) => ReturnType<BookingRequirementsService["contextInTransaction"]>;
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object"
  ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)])) : value;
const materialMissing = (items: unknown) => JSON.stringify(canonical(Array.isArray(items) ? [...items].sort((a, b) => String(a?.key).localeCompare(String(b?.key))) : []));

export async function persistReadiness(tx: RequirementsTx, evaluate: Evaluate, bookingId: string, at: Date, notify = true) {
  // Caller owns the Booking row lock before reading requirements or work state.
  const value = await evaluate(tx, bookingId, at);
  const { booking } = value;
  if (booking.approvalStatus === "CONFIRMED" && !value.departure)
    throw new ReadinessInvalidInputError("DEPARTURE_MISSING", "The confirmed tour time slot needs Admin review.");
  const changed = booking.readinessStatus !== value.status || materialMissing(booking.missingRequirements) !== materialMissing(value.missing);
  const warningAction = `REQUIREMENTS_WARNING_${value.departure?.getTime() ?? 0}`;
  const priorWarning = await tx.administrativeAuditEvent.findFirst({ where: { entityId: bookingId, entityType: "BOOKING", action: warningAction }, select: { id: true } });
  await tx.booking.update({ where: { id: bookingId }, data: {
    readinessStatus: value.status, missingRequirements: value.missing,
    readinessEvaluatedRevision: booking.readinessInputRevision, readinessEvaluatedAt: at } });
  const events: string[] = [];
  if (changed) {
    const event = await tx.administrativeAuditEvent.create({ data: { category: "BOOKING", entityType: "BOOKING", entityId: bookingId,
      action: "BOOKING_READINESS_UPDATED", detail: JSON.stringify({ before: booking.readinessStatus, after: value.status, missing: value.missing,
        deadline: value.deadline, inputRevision: booking.readinessInputRevision, policySource: value.policySource }) } });
    if (notify && booking.approvalStatus === "CONFIRMED" && value.status !== "PENDING") {
      const summary = [...new Set(value.missing.map(item => item.title))].join(", ");
      const body = value.status.startsWith("READY") ? `${booking.officialReference}: All effective requirements and documents are now complete.`
        : `${booking.officialReference}: Missing ${summary || "requirements"}. Review the Booking's effective requirements.`;
      // A departure/completion warning below is the corresponding notice when a
      // missing Booking first crosses those boundaries; do not duplicate it here.
      if (!value.missing.length || !value.departure || !value.deadline || at < value.deadline || booking.completionStatus === "COMPLETED" || priorWarning) {
        await queueOperationalNotification(tx, bookingId, event.id, value.status.startsWith("READY") ? "Booking requirements completed" : "Booking details pending: missing requirements", "BOTH", body);
        events.push(event.id);
      }
    }
  }
  if (booking.approvalStatus === "CONFIRMED" && value.missing.length && value.deadline && value.departure && at >= value.deadline && at < value.departure && booking.completionStatus !== "COMPLETED") {
    if (!priorWarning) {
      const event = await tx.administrativeAuditEvent.create({ data: { category: "BOOKING", entityType: "BOOKING", entityId: bookingId,
        action: warningAction, detail: JSON.stringify({ missing: value.missing, departure: value.departure,
          inputRevision: booking.readinessInputRevision, warning: "Required details are missing within 12 hours of tour time slot." }) } });
      const missingSummary = value.missing.map(item => `${item.title}${item.passengerSlotLabel ? ` — ${item.passengerSlotLabel}` : ""}`).join(", ");
      const documentMissing = value.missing.some(item => item.kind === "DOCUMENT");
      const action = documentMissing ? "Upload the missing required documents and complete the listed details before the Tour Time Slot."
        : "Complete the listed booking details before the Tour Time Slot.";
      const policyNotice = booking.documentCancellationEnabled && documentMissing
        ? " Missing required documents will cause automatic cancellation when the Tour Time Slot starts, according to this booking's policy." : "";
      await queueOperationalNotification(tx, bookingId, event.id, "Required booking details missing before the tour time slot", "BOTH",
        `${booking.officialReference}: Missing ${missingSummary}. ${action}${policyNotice}`);
      events.push(event.id);
    }
  }
  if (booking.documentCancellationEnabled && booking.approvalStatus === "CONFIRMED" && booking.exceptionStatus === "NONE" &&
      booking.completionStatus !== "COMPLETED" && value.departure && at >= value.departure && value.missing.some(item => item.kind === "DOCUMENT")) {
    const { expireRestorationRequestsInTransaction } = await import("./booking-restoration-expiry.js");
    await expireRestorationRequestsInTransaction(tx,bookingId,at);
    await tx.bookingExceptionCase.updateMany({ where: { bookingId, status: "PENDING" }, data: {
      status: "REJECTED", systemDecided: true, decidedAt: at, decisionReason: "Superseded by automatic cancellation for missing required documents when the tour time slot starts." } });
    const { BookingExceptionService } = await import("./booking-exception.service.js");
    await new BookingExceptionService().requestInTransaction(tx, bookingId, null, "CANCELLATION", null,
      "Automatic cancellation: required documents were missing when the tour time slot started.", undefined, at, true);
    await tx.bookingReadinessWork.deleteMany({ where: { bookingId } });
    return { status: "CANCELLED", events, value };
  }
  let next: Date | null = null;
  if (booking.approvalStatus === "CONFIRMED" && booking.completionStatus !== "COMPLETED" && value.missing.length) {
    if (value.deadline && at < value.deadline) next = value.deadline;
    else if (value.departure && at < value.departure) next = value.departure;
  }
  if (next) await tx.bookingReadinessWork.upsert({ where: { bookingId }, create: { bookingId, requestedRevision: booking.readinessInputRevision, nextAttemptAt: next },
    update: { requestedRevision: booking.readinessInputRevision, status: "PENDING", attempts: 0, nextAttemptAt: next, lastErrorCode: null, lastErrorAt: null } });
  else await tx.bookingReadinessWork.deleteMany({ where: { bookingId } });
  return { status: value.status, events, value };
}

export async function processReadiness(evaluate: Evaluate, bookingId: string, at = new Date(), skipLocked = false) {
  let attemptedRevision: number | undefined;
  try {
    const result = await database.$transaction(async tx => {
      if (skipLocked) {
        const owner = await tx.booking.findUnique({ where: { id: bookingId }, select: { partnerCompanyId: true } });
        if (!owner) return { status: "SKIPPED", events: [] as string[] };
        const gate = await tx.$queryRawUnsafe<{ locked: boolean }[]>("SELECT pg_try_advisory_xact_lock_shared(hashtext($1),0) AS locked", `${databaseSchemaSql}:finance-gate`);
        if (!gate[0]?.locked) return { status: "SKIPPED", events: [] as string[] };
        const company = await tx.$queryRawUnsafe<{ locked: boolean }[]>("SELECT pg_try_advisory_xact_lock(hashtext($1),hashtext($2)) AS locked", `${databaseSchemaSql.replaceAll('"', '')}:partner-finance`, owner.partnerCompanyId);
        if (!company[0]?.locked) return { status: "SKIPPED", events: [] as string[] };
      } else await lockBookingFinance(tx, bookingId);
      const rows = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM ${databaseSchemaSql}.bookings WHERE id = $1::uuid FOR UPDATE ${skipLocked ? "SKIP LOCKED" : ""}`, bookingId);
      if (!rows.length) return { status: "SKIPPED", events: [] as string[] };
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: {
        approvalStatus: true, exceptionStatus: true, readinessInputRevision: true } });
      attemptedRevision = booking.readinessInputRevision;
      // A second worker must recheck due work after obtaining Booking. Candidate
      // selection itself is not an ownership claim or a lease.
      if (skipLocked && !await tx.bookingReadinessWork.findFirst({ where: { bookingId, status: { in: ["PENDING", "RETRY"] }, nextAttemptAt: { lte: at } } }))
        return { status: "SKIPPED", events: [] as string[] };
      if (["CANCELLED", "NO_SHOW"].includes(booking.exceptionStatus) || ["WITHDRAWN", "REJECTED"].includes(booking.approvalStatus)) {
        await tx.bookingReadinessWork.deleteMany({ where: { bookingId } });
        return { status: "SKIPPED", events: [] as string[] };
      }
      return persistReadiness(tx, evaluate, bookingId, at);
    }, { isolationLevel: "Serializable", timeout: 15000, maxWait: 2000 });
    for (const event of result.events) await deliverOperationalNotification(event);
    return result.status;
  } catch (error) {
    reportReadinessFailure("booking_readiness_evaluation_failed", bookingId, error);
    try {
      await database.$transaction(async tx => {
        const rows = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM ${databaseSchemaSql}.bookings WHERE id = $1::uuid FOR UPDATE`, bookingId);
        if (!rows.length) return;
        const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { readinessInputRevision: true, readinessEvaluatedRevision: true, readinessEvaluatedAt: true } });
        if (attemptedRevision !== undefined && booking.readinessInputRevision !== attemptedRevision) return;
        const work = await tx.bookingReadinessWork.findUnique({ where: { bookingId } });
        // A completed newer evaluation must not be replaced by an old failure.
        if (booking.readinessEvaluatedAt && booking.readinessEvaluatedRevision === booking.readinessInputRevision && (!work || booking.readinessEvaluatedAt >= at)) return;
        const failure = readinessFailure(error), attempts = (work?.attempts ?? 0) + 1;
        const data = { requestedRevision: booking.readinessInputRevision, status: failure.status, attempts,
          nextAttemptAt: readinessRetryAt(attempts, new Date(Math.max(at.getTime(), Date.now()))), lastErrorCode: failure.code, lastErrorAt: at };
        await tx.bookingReadinessWork.upsert({ where: { bookingId }, create: { bookingId, ...data }, update: data });
      });
    } catch (recordError) { reportReadinessFailure("booking_readiness_retry_record_failed", bookingId, recordError); }
    throw error;
  }
}

export async function runReadiness(evaluate: Evaluate, at = new Date(), limit = 100) {
  const take = Math.max(1, Math.min(100, limit)), seen: string[] = [], result = { checked: 0, failed: 0, skipped: 0 };
  // At most 500 Booking evaluations per default invocation. No age horizon,
  // unbounded list, or warning-based exclusion exists.
  for (let batch = 0; batch < 5; batch++) {
    const rows = await database.bookingReadinessWork.findMany({ where: { status: { in: ["PENDING", "RETRY"] }, nextAttemptAt: { lte: at },
      ...(seen.length ? { bookingId: { notIn: seen } } : {}) }, select: { bookingId: true }, orderBy: [{ nextAttemptAt: "asc" }, { bookingId: "asc" }], take });
    for (const row of rows) {
      seen.push(row.bookingId);
      try { if (await processReadiness(evaluate, row.bookingId, at, true) === "SKIPPED") result.skipped++; else result.checked++; }
      catch { result.failed++; }
    }
    if (rows.length < take) break;
  }
  const [pending, attention, oldest] = await Promise.all([
    database.bookingReadinessWork.count({ where: { status: { in: ["PENDING", "RETRY"] }, nextAttemptAt: { lte: at } } }),
    database.bookingReadinessWork.count({ where: { status: "ATTENTION" } }),
    database.bookingReadinessWork.aggregate({ where: { status: { in: ["PENDING", "RETRY"] }, nextAttemptAt: { lte: at } }, _min: { createdAt: true } }),
  ]);
  console.log(JSON.stringify({ event: "booking_readiness_batch", ...result, pending, attention, oldestPendingAt: oldest._min.createdAt?.toISOString() ?? null }));
  if (result.failed) throw new Error(`${result.failed} readiness evaluations remain queued for recovery.`);
  return { ...result, pending, attention };
}

export async function runReadinessDeadlines(evaluate: Evaluate, at = new Date(), limit = 50) {
  // A separate short cadence reserves capacity for newly due boundaries while
  // the ordinary oldest-first lane continues draining historical recovery work.
  const rows = await database.bookingReadinessWork.findMany({ where: { status: { in: ["PENDING", "RETRY"] },
    nextAttemptAt: { lte: at }, deadlineAt: { lte: at } }, select: { bookingId: true },
    orderBy: [{ deadlineAt: "desc" }, { bookingId: "asc" }], take: Math.max(1, Math.min(100, limit)) });
  const result = { checked: 0, skipped: 0, failed: 0 };
  for (const row of rows) {
    try { if (await processReadiness(evaluate, row.bookingId, at, true) === "SKIPPED") result.skipped++; else result.checked++; }
    catch { result.failed++; }
  }
  console.log(JSON.stringify({ event: "booking_readiness_deadlines", ...result }));
  if (result.failed) throw new Error(`${result.failed} deadline evaluations need recovery.`);
  return result;
}
