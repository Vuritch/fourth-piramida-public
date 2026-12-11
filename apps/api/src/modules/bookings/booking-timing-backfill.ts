import { database } from "../../database.js";
import { z } from "zod";
import { bookingDeparture } from "./booking-edit-window.js";

type JsonObject = Record<string, unknown>;
function object(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}
function instant(value: unknown): Date | null {
  if (typeof value !== "string" || !z.iso.datetime({ offset: true }).safeParse(value).success) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}
function duration(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 525600 ? value : null;
}
export type TimingCandidate = { serviceStartsAt: Date | null; snapshotDetails: unknown;
  productDurationMinutes: number | null; productStatus: string | null };
type TimingResolution = { start: Date; end: Date; source: "HISTORICAL_SNAPSHOT" | "CURRENT_PRODUCT_UPCOMING" | "SEED_CURRENT_PRODUCT";
  durationMinutes: number } | { reviewReason: string };

export function resolveLegacyBookingTiming(candidate: TimingCandidate, at: Date): TimingResolution {
  const details = object(candidate.snapshotDetails);
  const timing = object(details["serviceTiming"]);
  const starts = [candidate.serviceStartsAt, instant(timing["serviceStartsAt"]),
    instant(object(details["exceptionPolicy"])["serviceStartsAt"])].filter((value): value is Date => value !== null);
  const start = starts[0];
  if (!start) return { reviewReason: "Missing historical tour time slot" };
  if (starts.some((value) => value.getTime() !== start.getTime())) return { reviewReason: "Conflicting historical tour time slots" };
  // Only explicit booking snapshots are evidence. Product audit data or the current
  // catalogue is not a historical duration belonging to this booking.
  const historicalDurations = [timing["durationMinutes"], details["durationMinutes"],
    object(details["product"])["durationMinutes"], object(details["productSnapshot"])["durationMinutes"]]
    .filter((value) => value !== undefined && value !== null);
  if (historicalDurations.some((value) => duration(value) === null) ||
    new Set(historicalDurations).size > 1) return { reviewReason: "Invalid or conflicting historical durations" };
  const historicalEnd = instant(timing["serviceEndsAt"]);
  const historicalDuration = duration(historicalDurations[0]);
  if (timing["serviceEndsAt"] != null && !historicalEnd) return { reviewReason: "Invalid historical end time" };
  if (historicalEnd && (historicalEnd <= start || historicalDuration !== null &&
    historicalEnd.getTime() !== start.getTime() + historicalDuration * 60000)) {
    return { reviewReason: "Conflicting historical end time" };
  }
  if (historicalEnd || historicalDuration !== null) {
    const end = historicalEnd ?? new Date(start.getTime() + historicalDuration! * 60000);
    return { start, end, source: "HISTORICAL_SNAPSHOT", durationMinutes: (end.getTime() - start.getTime()) / 60000 };
  }
  if (start <= at) return { reviewReason: "Past tour time slot without a historical duration" };
  const currentDuration = duration(candidate.productDurationMinutes);
  if (!currentDuration || !candidate.productStatus || candidate.productStatus === "ARCHIVED") {
    return { reviewReason: "Upcoming booking without a usable product duration" };
  }
  return { start, end: new Date(start.getTime() + currentDuration * 60000),
    source: "CURRENT_PRODUCT_UPCOMING", durationMinutes: currentDuration };
}

export async function backfillLegacyBookingTiming(options: { apply: boolean; at?: Date; bookingIds?: string[]; seedCurrentDuration?: boolean }) {
  if (options.seedCurrentDuration) {
    const url = new URL(process.env["DATABASE_URL"] ?? "");
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || process.env["NODE_ENV"] === "production") throw new Error("Seed timing backfill is allowed only in a local non-production database.");
  }
  const at = options.at ?? new Date();
  const rows = await database.booking.findMany({ where: { approvalStatus: "CONFIRMED", exceptionStatus: "NONE",
    completionStatus: { not: "COMPLETED" }, serviceEndsAt: null,
    ...(options.bookingIds ? { id: { in: options.bookingIds } } : {}) },
    select: { id: true, version: true, officialReference: true, serviceStartsAt: true, serviceDate: true, departureLocalTime: true, serviceTimingReviewReason: true,
      product: { select: { durationMinutes: true, status: true, availabilityPolicy: true } }, commercialSnapshot: { select: { details: true } } } });
  let backfilled = 0, flagged = 0;
  const review: { bookingId: string; reference: string | null; reason: string }[] = [];
  for (const row of rows) {
    let resolution: TimingResolution = resolveLegacyBookingTiming({ serviceStartsAt: row.serviceStartsAt,
      snapshotDetails: row.commercialSnapshot?.details, productDurationMinutes: row.product?.durationMinutes ?? null,
      productStatus: row.product?.status ?? null }, at);
    if (options.seedCurrentDuration) {
      const start = bookingDeparture(row), minutes = duration(row.product?.durationMinutes);
      resolution = start && minutes ? { start, end: new Date(start.getTime() + minutes * 60000), source: "SEED_CURRENT_PRODUCT", durationMinutes: minutes } :
        { reviewReason: !minutes ? "Seed product duration is not configured" : "Seed tour time slot date or schedule is missing" };
    }
    if ("reviewReason" in resolution) review.push({ bookingId: row.id, reference: row.officialReference, reason: resolution.reviewReason });
    if (!options.apply) { if ("reviewReason" in resolution) flagged++; else backfilled++; continue; }
    await database.$transaction(async (tx) => {
      const where = { id: row.id, version: row.version, serviceEndsAt: null, approvalStatus: "CONFIRMED" as const,
        completionStatus: { not: "COMPLETED" as const }, exceptionStatus: "NONE" as const };
      // Updating the row serializes with confirmation/completion and other backfills.
      const changed = await tx.booking.updateMany({ where: { ...where, ...("reviewReason" in resolution ? {
        OR: [{ serviceTimingReviewReason: null }, { serviceTimingReviewReason: { not: resolution.reviewReason } }],
      } : {}) }, data: "reviewReason" in resolution ? {
        serviceTimingReviewReason: resolution.reviewReason, version: { increment: 1 },
      } : { serviceStartsAt: resolution.start, serviceEndsAt: resolution.end,
        serviceTimingSource: resolution.source, serviceTimingReviewReason: null, version: { increment: 1 } } });
      if (!changed.count) return;
      await tx.administrativeAuditEvent.create({ data: { actorId: null, category: "BOOKING", entityType: "BOOKING",
        entityId: row.id, action: "reviewReason" in resolution ? "LEGACY_TIMING_REVIEW_REQUIRED" : "LEGACY_TIMING_BACKFILLED",
        detail: JSON.stringify({ ...resolution, checkedAt: at.toISOString(), originalStart: row.serviceStartsAt,
          reason: options.seedCurrentDuration ? "Final master specification: use scheduled tour time slot and current duration for seed/test bookings." : "Use booking history first; current product duration only for upcoming bookings." }) } });
      if ("reviewReason" in resolution) flagged++; else backfilled++;
    });
  }
  return { apply: options.apply, candidates: rows.length, backfilled, flagged, review };
}
