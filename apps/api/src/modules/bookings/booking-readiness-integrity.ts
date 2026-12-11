import { database } from "../../database.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { evaluateBookingRequirements, frozenRequirements } from "./booking-requirements.service.js";
type Tx = Pick<typeof database, "booking" | "bookingDocument" | "bookingRequirementWaiver">;
export async function inspectBookingReadiness(tx: Tx, at = new Date()) {
  let inspected = 0, cursor: string | undefined;
  const findings: { bookingId: string; reference: string | null; kind: string; persistedStatus: string; effectiveStatus?: string; missingKeys?: string[] }[] = [];
  for (;;) {
    const rows = await tx.booking.findMany({ where: { approvalStatus: "CONFIRMED", exceptionStatus: { notIn: ["CANCELLED", "NO_SHOW"] } },
      select: { id: true, officialReference: true, approvalStatus: true, businessRulesVersion: true, completionStatus: true, serviceStartsAt: true,
        adultCount: true, childCount: true, infantCount: true, passengers: true, partyRevision: true, pickupHotelName: true, roomNumber: true,
        readinessStatus: true, missingRequirements: true, commercialSnapshot: true, commercialRevisions: latestCommercialRevision },
      orderBy: { id: "asc" }, take: 200, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    if (!rows.length) break;
    const [documents, waivers] = await Promise.all([
      tx.bookingDocument.findMany({ where: { bookingId: { in: rows.map(row => row.id) }, deletedAt: null, reviewStatus: "APPROVED" }, select: { bookingId: true, requirementId: true, passengerOrdinal: true, purgeClaimedAt: true, purgedAt: true } }),
      tx.bookingRequirementWaiver.findMany({ where: { bookingId: { in: rows.map(row => row.id) } }, select: { bookingId: true, requirementKey: true, partyRevision: true } }),
    ]);
    for (const row of rows) {
      inspected++; const base = { bookingId: row.id, reference: row.officialReference, persistedStatus: row.readinessStatus };
      const policy = frozenRequirements.safeParse(effectiveCommercialSnapshot(row)?.details);
      if (!policy.success) { findings.push({ ...base, kind: "FROZEN_POLICY_UNAVAILABLE_REQUIRES_REVIEW" }); continue; }
      if (!row.serviceStartsAt) { findings.push({ ...base, kind: "FROZEN_START_UNAVAILABLE_REQUIRES_REVIEW" }); continue; }
      const result = evaluateBookingRequirements(row, policy.data.requirements, documents.filter(item => item.bookingId === row.id &&
        (row.completionStatus === "COMPLETED" || !item.purgeClaimedAt && !item.purgedAt)), waivers.filter(item => item.bookingId === row.id));
      const status = result.missing.length ? row.completionStatus === "COMPLETED" || at.getTime() >= row.serviceStartsAt.getTime() - 12 * 3600000 ? "NOT_READY" : "PENDING" : result.activeWaivers.length ? "READY_WITH_WAIVER" : "READY";
      const missingKeys = result.missing.map(item => item.key).sort(), persistedKeys = Array.isArray(row.missingRequirements) ? row.missingRequirements.map(item => (item as { key?: string })?.key).sort() : null;
      if (JSON.stringify(missingKeys) !== JSON.stringify(persistedKeys)) findings.push({ ...base, kind: "STALE_MISSING_REQUIREMENTS", effectiveStatus: status, missingKeys });
      if (row.readinessStatus !== status) findings.push({ ...base, kind: "STALE_READINESS_STATUS", effectiveStatus: status, missingKeys });
    }
    if (rows.length < 200) break; cursor = rows.at(-1)!.id;
  }
  return { readOnlyDiagnosis: true, inspected, affectedBookings: new Set(findings.map(item => item.bookingId)).size, findings };
}
