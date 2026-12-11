import { database, databaseSchemaSql } from "../../database.js";
import { requestAccess } from "../../access-context.js";

export class BookingDuplicateNotFoundError extends Error {
  constructor() { super("The booking draft was not found."); this.name = "BookingDuplicateNotFoundError"; }
}

export class BookingDuplicateService {
  async check(bookingId: string, scopePartnerCompanyId: string | null,
    client: Pick<typeof database, "booking" | "$queryRawUnsafe"> = database) {
    const draft = await client.booking.findFirst({
      where: { id: bookingId, approvalStatus: { in: ["DRAFT", "CHANGES_REQUESTED"] },
        ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      select: { id: true, partnerCompanyId: true, productId: true, serviceDate: true,
        departureLocalTime: true, partnerReference: true, leadGuestName: true,
        adultCount: true, childCount: true, infantCount: true },
    });
    if (!draft) throw new BookingDuplicateNotFoundError();
    if (!draft.productId || !draft.serviceDate) return [];
    // Filter and rank all matching rows in SQL. The result limit applies after
    // matching, so an older duplicate is never hidden by unrelated recent rows.
    const normalize = `${databaseSchemaSql}.normalize_booking_duplicate_field`;
    const access = requestAccess.getStore();
    const assignedUserId = access && !access.owner && access.bookingScope === "ASSIGNED" ? access.userId : null;
    type Match = { bookingId: string; officialReference: string | null; approvalStatus: string;
      partnerReference: boolean; leadGuest: boolean; passengerCounts: boolean; departure: boolean; score: number };
    const candidates = await client.$queryRawUnsafe<Match[]>(`
      WITH matches AS (
        SELECT id AS "bookingId", official_reference AS "officialReference", approval_status AS "approvalStatus",
          COALESCE(${normalize}(partner_reference) = ${normalize}($5::text), FALSE) AS "partnerReference",
          COALESCE(${normalize}(lead_guest_name) = ${normalize}($6::text), FALSE) AS "leadGuest",
          (adult_count = $7::integer AND child_count = $8::integer AND infant_count = $9::integer) AS "passengerCounts",
          (departure_local_time IS NOT DISTINCT FROM $10::text) AS departure
        FROM ${databaseSchemaSql}.bookings
        WHERE partner_company_id = $1::uuid AND product_id = $2::uuid AND service_date = $3::date
          AND id <> $4::uuid AND exception_status = 'NONE'
          AND ($11::uuid IS NULL OR EXISTS (SELECT 1 FROM ${databaseSchemaSql}.booking_staff_assignments a WHERE a.booking_id=bookings.id AND a.user_id=$11::uuid))
          AND approval_status IN ('SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'RESUBMITTED', 'CONFIRMED')
          AND (${normalize}(partner_reference) = ${normalize}($5::text) OR
            (${normalize}(lead_guest_name) = ${normalize}($6::text) AND adult_count = $7::integer
              AND child_count = $8::integer AND infant_count = $9::integer))
      ) SELECT *, (CASE WHEN "partnerReference" THEN 3 ELSE 0 END + CASE WHEN "leadGuest" THEN 2 ELSE 0 END
        + CASE WHEN "passengerCounts" THEN 1 ELSE 0 END + CASE WHEN departure THEN 1 ELSE 0 END) AS score
      FROM matches ORDER BY score DESC, "bookingId" DESC LIMIT 10`,
      draft.partnerCompanyId, draft.productId, draft.serviceDate, draft.id,
      draft.partnerReference, draft.leadGuestName, draft.adultCount, draft.childCount, draft.infantCount, draft.departureLocalTime, assignedUserId);
    return candidates.map((candidate) => ({ bookingId: candidate.bookingId,
      officialReference: candidate.officialReference, approvalStatus: candidate.approvalStatus, score: candidate.score,
      matchedSignals: [candidate.partnerReference ? "PARTNER_REFERENCE" : null,
        candidate.leadGuest ? "LEAD_GUEST" : null, candidate.passengerCounts ? "PASSENGER_COUNTS" : null,
        candidate.departure ? "DEPARTURE" : null].filter((signal): signal is string => signal !== null) }));
  }
}
