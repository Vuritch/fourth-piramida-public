import { z } from "zod";
import { database } from "../../database.js";

export const bookingCalendarQuery = z.object({ serviceFrom: z.iso.date(), serviceTo: z.iso.date() }).refine(
  (value) => value.serviceFrom <= value.serviceTo &&
    Date.parse(value.serviceTo) - Date.parse(value.serviceFrom) <= 92 * 86400000,
  "Choose a date range of up to 93 days.",
);

/** Aggregates all matching bookings without transferring passenger/financial records or paging a partial list. */
export async function bookingCalendarCounts(scope: string | null, range: z.infer<typeof bookingCalendarQuery>) {
  const rows = await database.booking.groupBy({ by: ["serviceDate"],
    where: { ...(scope ? { partnerCompanyId: scope } : {}),
      approvalStatus: { in: ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED", "CONFIRMED"] }, exceptionStatus: "NONE",
      serviceDate: { gte: new Date(`${range.serviceFrom}T00:00:00Z`), lte: new Date(`${range.serviceTo}T00:00:00Z`) } },
    _count: { id: true }, orderBy: { serviceDate: "asc" } });
  const days = Object.fromEntries(rows.flatMap((row) => row.serviceDate ? [[row.serviceDate.toISOString().slice(0, 10), row._count.id]] : []));
  return { serviceFrom: range.serviceFrom, serviceTo: range.serviceTo, days,
    total: rows.reduce((sum, row) => sum + row._count.id, 0) };
}
