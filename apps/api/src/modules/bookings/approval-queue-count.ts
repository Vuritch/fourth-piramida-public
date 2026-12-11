import { database, databaseSchemaSql as schema } from "../../database.js";
import { requestAccess } from "../../access-context.js";

/** Count the unfiltered queue from its three indexed sources, deduplicating bookings. */
export async function countDefaultApprovalQueue(companyId: string | null) {
  const access = requestAccess.getStore();
  if (companyId && access?.partnerCompanyId && companyId !== access.partnerCompanyId) return 0;
  const company = access?.partnerCompanyId ?? companyId;
  const assignedUser = access && !access.owner && access.bookingScope === "ASSIGNED" ? access.userId : null;
  const scope = `($1::uuid IS NULL OR b.partner_company_id=$1::uuid)
    AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM ${schema}.booking_staff_assignments sa WHERE sa.booking_id=b.id AND sa.user_id=$2::uuid))`;
  const rows = await database.$queryRawUnsafe<{ total: number }[]>(`WITH queue_ids AS (
    SELECT b.id FROM ${schema}.bookings b WHERE ${scope} AND b.approval_status IN ('SUBMITTED','UNDER_REVIEW','RESUBMITTED')
    UNION
    SELECT b.id FROM ${schema}.booking_amendments a JOIN ${schema}.bookings b ON b.id=a.booking_id
      WHERE ${scope} AND a.status='PENDING' AND b.approval_status='CONFIRMED' AND b.exception_status='NONE' AND b.completion_status<>'COMPLETED'
    UNION
    SELECT b.id FROM ${schema}.booking_exception_cases c JOIN ${schema}.bookings b ON b.id=c.booking_id
      WHERE ${scope} AND c.status='PENDING' AND c.kind='CANCELLATION'
  ) SELECT count(*)::int AS total FROM queue_ids`, company, assignedUser);
  return rows[0]?.total ?? 0;
}
