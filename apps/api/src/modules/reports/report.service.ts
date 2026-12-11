import { requestAccess } from "../../access-context.js";
import { hasPermission } from "@fourth-piramida/access";
import { database, databaseSchemaSql as schema } from "../../database.js";

export class ReportConflictError extends Error {
  constructor(message: string) { super(message); this.name = "ReportConflictError"; }
}

export type ReportFilter = Readonly<{ from: string; to: string; partnerCompanyId: string | null }>;

function parseDate(value: string): Date {
  const result = new Date(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(result.getTime()) ||
    result.toISOString().slice(0, 10) !== value) throw new ReportConflictError("Use valid calendar dates.");
  return result;
}

export function reportRange(filter: ReportFilter) {
  const from = parseDate(filter.from);
  const to = parseDate(filter.to);
  const span = Math.round((to.getTime() - from.getTime()) / 86400000);
  if (span < 0) throw new ReportConflictError("The end date must be on or after the start date.");
  if (span > 366) throw new ReportConflictError("Choose a range of at most 367 calendar days.");
  return { from, toExclusive: new Date(to.getTime() + 86400000) };
}

type BookingStateCount = {
  approvalStatus: string; completionStatus: string; exceptionStatus: string; readinessStatus: string;
  cancellationStatus: "NONE" | "PARTIAL" | "FULL"; count: number; passengers: number;
};

async function bookingStateSummary(from: Date, to: Date, partnerId: string | null) {
  const access = requestAccess.getStore();
  const tenant = access && !access.owner ? access.partnerCompanyId : null;
  const assignee = access && !access.owner && access.bookingScope === "ASSIGNED" ? access.userId : null;
  // Raw aggregation applies the same tenant and assignment predicates as scoped Booking reads.
  // Full cancellations use the booking status. Partial cancellations count guests left in any applied case.
  return database.$queryRawUnsafe<BookingStateCount[]>(`
    WITH eligible AS MATERIALIZED (
      SELECT b.id, b.approval_status, b.completion_status, b.exception_status, b.readiness_status,
        b.adult_count + b.child_count + b.infant_count AS passengers
      FROM ${schema}.bookings b
      WHERE b.service_date >= $1::date AND b.service_date < $2::date
        AND ($3::uuid IS NULL OR b.partner_company_id = $3::uuid)
        AND ($4::uuid IS NULL OR b.partner_company_id = $4::uuid)
        AND ($5::uuid IS NULL OR EXISTS (
          SELECT 1 FROM ${schema}.booking_staff_assignments a WHERE a.booking_id = b.id AND a.user_id = $5::uuid
        ))
    ), cases AS MATERIALIZED (
      SELECT c.id, c.booking_id, c.affected_adult_count + c.affected_child_count + c.affected_infant_count AS guests
      FROM ${schema}.booking_exception_cases c JOIN eligible b ON b.id = c.booking_id
      WHERE b.exception_status <> 'CANCELLED' AND c.kind = 'CANCELLATION' AND c.status IN ('APPLIED','WAIVED','OVERRIDDEN')
    ), restored AS (
      SELECT c.id, count(DISTINCT guest.key) AS guests
      FROM (SELECT DISTINCT booking_id FROM cases) b
      JOIN ${schema}.booking_status_corrections r ON r.booking_id = b.booking_id AND r.operation = 'RESTORE_GUESTS'
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.after->'allocations') = 'array'
        THEN r.after->'allocations' ELSE '[]'::jsonb END) allocation(value)
      JOIN cases c ON c.booking_id = r.booking_id AND c.id::text = allocation.value->>'caseId'
      CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(allocation.value->'travelerKeys') = 'array'
        THEN allocation.value->'travelerKeys' ELSE '[]'::jsonb END) guest(key)
      GROUP BY c.id
    ), partial AS (
      SELECT DISTINCT c.booking_id FROM cases c LEFT JOIN restored r ON r.id = c.id
      WHERE c.guests > coalesce(r.guests, 0)
    )
    SELECT b.approval_status::text AS "approvalStatus", b.completion_status::text AS "completionStatus",
      b.exception_status::text AS "exceptionStatus", b.readiness_status::text AS "readinessStatus",
      CASE WHEN b.exception_status = 'CANCELLED' THEN 'FULL' WHEN p.booking_id IS NOT NULL THEN 'PARTIAL' ELSE 'NONE' END AS "cancellationStatus",
      count(*)::int AS count, sum(b.passengers)::double precision AS passengers
    FROM eligible b LEFT JOIN partial p ON p.booking_id = b.id
    GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5`, from.toISOString().slice(0, 10), to.toISOString().slice(0, 10), partnerId, tenant, assignee);
}

export class ReportService {
  async summary(filter: ReportFilter, exportSections?: { includeFinance?: boolean; includeOperations?: boolean }) {
    const { from, toExclusive } = reportRange(filter);
    if (filter.partnerCompanyId && !await database.partnerCompany.findUnique({
      where: { id: filter.partnerCompanyId }, select: { id: true } })) {
      throw new ReportConflictError("The Partner company was not found.");
    }
    const access = requestAccess.getStore();
    const financialRequested = exportSections ? exportSections.includeFinance !== false : true;
    const operationsRequested = exportSections ? exportSections.includeOperations !== false : true;
    const financialAllowed = financialRequested && (!access || access.bookingScope === "ALL" && hasPermission(access, "financial_reports.view"));
    const bookingFinancialAllowed = financialRequested && (financialAllowed || Boolean(access && hasPermission(access, "collections.view")));
    const operationsAllowed = operationsRequested;
    const partnerWhere = filter.partnerCompanyId ? { partnerCompanyId: filter.partnerCompanyId } : {};
    const serviceBookings = { serviceDate: { gte: from, lt: toExclusive }, ...partnerWhere };
    const [states, products, entitlement, collections, ledger, balances, reviews, unpostedCompletedBookings] = await Promise.all([
      operationsAllowed ? bookingStateSummary(from, toExclusive, filter.partnerCompanyId) : Promise.resolve([]),
      // RP-04: Top products strictly exclude canceled excursions
      operationsAllowed ? database.booking.groupBy({ by: ["productId"], where: { ...serviceBookings, productId: { not: null },
        approvalStatus: { not: "DRAFT" }, exceptionStatus: { not: "CANCELLED" } }, _count: { _all: true },
        orderBy: { _count: { productId: "desc" } }, take: 10 }) : Promise.resolve([]),
      bookingFinancialAllowed ? database.bookingCommercialSnapshot.groupBy({ by: ["settlementCurrencyCode"],
        where: { booking: serviceBookings }, _sum: { settlementAmount: true },
        orderBy: { settlementCurrencyCode: "asc" } }) : Promise.resolve([]),
      // RP-02: Group collections by currency, collector, AND recordingSource (manual vs auto-completion vs corrections)
      bookingFinancialAllowed ? database.bookingCustomerCollection.groupBy({ by: ["currencyCode", "collector", "recordingSource"],
        where: { booking: serviceBookings }, _sum: { signedAmount: true },
        orderBy: [{ currencyCode: "asc" }, { collector: "asc" }, { recordingSource: "asc" }] }) : Promise.resolve([]),
      financialAllowed ? database.ledgerDailyTotal.groupBy({ by: ["currencyCode", "type"], where: {
        postedDay: { gte: from, lt: toExclusive }, ...partnerWhere },
        _sum: { signedAmount: true, movementCount: true },
        orderBy: [{ currencyCode: "asc" }, { type: "asc" }] }) : Promise.resolve([]),
      financialAllowed ? database.ledgerDailyTotal.groupBy({ by: ["partnerCompanyId", "currencyCode"], where: {
        postedDay: { lt: toExclusive }, ...partnerWhere },
        _sum: { signedAmount: true }, orderBy: [{ currencyCode: "asc" }, { partnerCompanyId: "asc" }] }) : Promise.resolve([]),
      bookingFinancialAllowed ? database.bookingFinancialReview.count({ where: { booking: serviceBookings, status: "PENDING" } }) : Promise.resolve(0),
      // RP-03: Completed unposted bookings tracking
      bookingFinancialAllowed ? database.booking.count({ where: { ...serviceBookings, completionStatus: "COMPLETED", financialPostedAt: null, approvalStatus: { not: "DRAFT" } } }) : Promise.resolve(0),
    ]);
    const names = await database.product.findMany({ where: { id: { in: products.flatMap((row) => row.productId ? [row.productId] : []) } },
      select: { id: true, name: true } });
    const nameById = new Map(names.map((item) => [item.id, item.name]));

    type CurrencyAggregate = {
      currencyCode: string;
      totalReceivables: bigint;
      totalPayableCredits: bigint;
      netCents: bigint;
      debtorCount: number;
      creditorCount: number;
    };
    const currencyMap = new Map<string, CurrencyAggregate>();
    for (const row of balances) {
      const code = row.currencyCode.trim();
      const cents = BigInt(Math.round(Number(row._sum.signedAmount ?? 0) * 100));
      let cur = currencyMap.get(code);
      if (!cur) {
        cur = { currencyCode: code, totalReceivables: 0n, totalPayableCredits: 0n, netCents: 0n, debtorCount: 0, creditorCount: 0 };
        currencyMap.set(code, cur);
      }
      cur.netCents += cents;
      if (cents > 0n) {
        cur.totalReceivables += cents;
        cur.debtorCount++;
      } else if (cents < 0n) {
        cur.totalPayableCredits += -cents;
        cur.creditorCount++;
      }
    }
    const sortedCurrencies = [...currencyMap.values()].sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));

    const closingBalances = sortedCurrencies.map((cur) => {
      const signedBalance = (Number(cur.netCents) / 100).toFixed(2);
      const totalReceivables = (Number(cur.totalReceivables) / 100).toFixed(2);
      const totalPayableCredits = (Number(cur.totalPayableCredits) / 100).toFixed(2);
      if (filter.partnerCompanyId) {
        return {
          currencyCode: cur.currencyCode,
          signedBalance,
        };
      }
      return {
        currencyCode: cur.currencyCode,
        signedBalance,
        totalReceivables,
        totalPayableCredits,
        netPosition: signedBalance,
        debtorCount: cur.debtorCount,
        creditorCount: cur.creditorCount,
        isPlatformAggregate: true,
      };
    });

    const receivablesAndPayablesByCurrency = sortedCurrencies.map((cur) => ({
      currencyCode: cur.currencyCode,
      totalReceivables: (Number(cur.totalReceivables) / 100).toFixed(2),
      totalPayableCredits: (Number(cur.totalPayableCredits) / 100).toFixed(2),
      netPosition: (Number(cur.netCents) / 100).toFixed(2),
      debtorCount: cur.debtorCount,
      creditorCount: cur.creditorCount,
      isSettled: cur.debtorCount === 0 && cur.creditorCount === 0 && cur.netCents === 0n,
    }));

    return {
      filter, generatedAt: new Date().toISOString(), mode: "LIVE_ANALYTICS" as const, definitions: {
        bookingBasis: "Service date, inclusive",
        bookingCountBasis: "All approval states; cancellation and readiness are shown separately",
        passengerBasis: "Current stored party counts, after any partial guest removals",
        financialBasis: "Original confirmed B2B entitlement and signed actual customer collections broken down by recording source (manual vs auto-completion vs corrections) (RP-02)",
        ledgerBasis: "Immutable ledger posting date for activity; closing balance includes all prior postings; platform-wide views report receivables and payables separately (RP-01)",
        topProductsBasis: "Top confirmed excursions by volume; canceled excursions excluded (RP-04)",
        unpostedCompletedBasis: "Operationally completed excursions awaiting financial ledger posting reported separately from review queues (RP-03)",
      },
      bookingStates: states,
      topProducts: products.map((row) => ({ productId: row.productId!,
        name: nameById.get(row.productId!) ?? "Archived product", count: row._count._all })),
      originalB2bByCurrency: entitlement.map((row) => ({ currencyCode: row.settlementCurrencyCode.trim(),
        amount: row._sum.settlementAmount?.toFixed(2) ?? "0.00" })),
      actualCollections: collections.map((row) => ({ currencyCode: row.currencyCode.trim(),
        collector: row.collector, recordingSource: row.recordingSource ?? "MANUAL", signedAmount: row._sum.signedAmount?.toFixed(2) ?? "0.00" })),
      ledgerActivity: ledger.map((row) => ({ currencyCode: row.currencyCode.trim(),
        type: row.type, count: Number(row._sum.movementCount ?? 0n), signedAmount: row._sum.signedAmount?.toFixed(2) ?? "0.00" })),
      closingBalances,
      receivablesAndPayablesByCurrency,
      pendingFinancialReviews: reviews,
      unpostedCompletedBookings,
    };
  }
}

function csvCell(value: string | number, untrusted = false): string {
  let result = String(value);
  if (untrusted && /^[\s]*[=+\-@]/.test(result)) result = `'${result}`;
  return `"${result.replaceAll('"', '""')}"`;
}

export function reportCsv(report: Awaited<ReturnType<ReportService["summary"]>>, options: { includeFinance?: boolean; includeOperations?: boolean } = {}): string {
  const includeFinance = options.includeFinance !== false;
  const includeOperations = options.includeOperations !== false;
  const rows: (string | number)[][] = [["section", "dimension", "currency", "count", "passengers", "amount", "exception_status", "readiness_status", "cancellation_status"]];
  if (includeOperations) {
    for (const row of report.bookingStates) rows.push(["booking_status", `${row.approvalStatus}/${row.completionStatus}`, "", row.count, row.passengers, "", row.exceptionStatus, row.readinessStatus, row.cancellationStatus]);
    for (const row of report.topProducts) rows.push(["product", row.name, "", row.count, "", ""]);
  }
  if (includeFinance) {
    for (const row of report.originalB2bByCurrency) rows.push(["original_b2b_entitlement", "", row.currencyCode, "", "", row.amount]);
    for (const row of report.actualCollections) rows.push(["actual_customer_collection", `${row.collector} [${row.recordingSource}]`, row.currencyCode, "", "", row.signedAmount]);
    for (const row of report.ledgerActivity) rows.push(["ledger_posted_activity", row.type, row.currencyCode, row.count, "", row.signedAmount]);
    rows.push(["audits_and_postings", "pending_financial_reviews", "", report.pendingFinancialReviews, "", ""]);
    rows.push(["audits_and_postings", "unposted_completed_tours", "", report.unpostedCompletedBookings ?? 0, "", ""]);
    for (const row of report.closingBalances) {
      rows.push(["ledger_closing_balance", "", row.currencyCode, "", "", row.signedBalance]);
      if ("totalReceivables" in row && "totalPayableCredits" in row) {
        const agg = row as { totalReceivables: string; totalPayableCredits: string; netPosition: string; debtorCount: number; creditorCount: number };
        rows.push(["receivables_and_payables", "total_receivables", row.currencyCode, agg.debtorCount ?? "", "", agg.totalReceivables]);
        rows.push(["receivables_and_payables", "total_payable_credits", row.currencyCode, agg.creditorCount ?? "", "", agg.totalPayableCredits]);
        rows.push(["receivables_and_payables", "net_position", row.currencyCode, "", "", agg.netPosition]);
      }
    }
  }
  if (report.filter) {
    rows.push(["filter", "service_date_from", "", "", "", report.filter.from], ["filter", "service_date_to", "", "", "", report.filter.to],
      ["filter", "partner_company", "", "", "", report.filter.partnerCompanyId ?? "ALL"]);
  }
  if (report.generatedAt) rows.push(["metadata", "generated_at", "", "", "", report.generatedAt]);
  return `\uFEFF${rows.map((row) => [...row, ...Array(Math.max(0, 9 - row.length)).fill("")].map((cell, index) => csvCell(cell, index === 1)).join(",")).join("\r\n")}\r\n`;
}
