import { database } from "../../database.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { frozenRequirements } from "./booking-requirements-policy.js";
import { projectBookingReadiness, type MissingRequirement } from "./booking-requirements.service.js";
import { ReadinessInvalidInputError } from "./booking-readiness-work.js";

export type BookingRequirementsSummary = {
  state: "CURRENT" | "UNAVAILABLE";
  missing: MissingRequirement[];
};

/** A read-only, current display projection; it never advances jobs or cancels bookings. */
export async function bookingRequirementsSummaries(ids: readonly string[], at = new Date()) {
  const unique = [...new Set(ids)];
  const result = new Map<string, BookingRequirementsSummary>();
  if (!unique.length) return result;
  await database.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    // Only hydrate visible page IDs. Relations are fetched in batches, not per row.
    for (let offset = 0; offset < unique.length; offset += 200) {
      const bookings = await tx.booking.findMany({
        where: { id: { in: unique.slice(offset, offset + 200) }, approvalStatus: "CONFIRMED", exceptionStatus: "NONE" },
        select: {
          id: true, approvalStatus: true, exceptionStatus: true, completionStatus: true, readinessStatus: true,
          readinessInputRevision: true, readinessEvaluatedRevision: true, readinessEvaluatedAt: true,
          serviceStartsAt: true, serviceDate: true, departureLocalTime: true,
          adultCount: true, childCount: true, infantCount: true, passengers: true, partyRevision: true,
          pickupHotelName: true, roomNumber: true,
          product: { select: { availabilityPolicy: { select: { localStartTime: true, timeZone: true } } } },
          commercialSnapshot: { select: { details: true } }, commercialRevisions: { ...latestCommercialRevision, select: { details: true } },
          requirementWaivers: { select: { requirementKey: true, partyRevision: true } },
          documents: { where: { deletedAt: null, reviewStatus: "APPROVED" },
            select: { requirementId: true, passengerOrdinal: true, purgeClaimedAt: true, purgedAt: true } },
        },
      });
      for (const booking of bookings) {
        const unavailable: BookingRequirementsSummary = { state: "UNAVAILABLE", missing: [] };
        // Live tour edits cannot substitute for missing original booking evidence.
        if (!frozenRequirements.safeParse(effectiveCommercialSnapshot(booking)?.details).success) {
          result.set(booking.id, unavailable);
          continue;
        }
        try {
          const projection = projectBookingReadiness(booking, [], booking.documents.filter(file =>
            booking.completionStatus === "COMPLETED" || !file.purgeClaimedAt && !file.purgedAt), at);
          result.set(booking.id, { state: "CURRENT", missing: projection.missing });
        } catch (error) {
          if (!(error instanceof ReadinessInvalidInputError)) throw error;
          result.set(booking.id, unavailable);
        }
      }
    }
  }, { isolationLevel: "RepeatableRead", timeout: 10000 });
  return result;
}
