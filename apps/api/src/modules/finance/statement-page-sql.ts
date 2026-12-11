import { database, databaseSchemaSql as s } from "../../database.js";
import { parseToCents, type StatementProjectionLine } from "@fourth-piramida/access";
import type { StatementPageFilter } from "./statement-page.js";

const isWallet = `(position('WALLET' in l.type::text)>0 OR l.type::text IN ('FINANCE_TO_WALLET','FINANCE_WITHDRAWAL'))`;
const snapshots = `snapshots AS MATERIALIZED (SELECT item.key,item.value FROM ${s}.partner_statements st
 CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(st.booking_snapshots)='object' THEN st.booking_snapshots ELSE '{}'::jsonb END) item WHERE st.id=$1::uuid)`;
const base = `WITH ${snapshots}, source AS (
 SELECT l.*, ctx.value AS booking, ${isWallet} AS wallet
 FROM ${s}.partner_statement_lines l LEFT JOIN snapshots ctx ON ctx.key=l.booking_id::text WHERE l.statement_id=$1::uuid
), grouped AS (
 SELECT booking_id, (array_agg(id ORDER BY posted_at DESC,id DESC))[1] AS id,
 sum(signed_amount) AS amount, sum(CASE WHEN type::text='BOOKING_B2B_CHARGE' THEN signed_amount ELSE 0 END) AS charge,
 sum(CASE WHEN type::text IN ('CANCELLATION_CHARGE','NO_SHOW_CHARGE') THEN signed_amount ELSE 0 END) AS cancellation,
 bool_or(type::text IN ('CANCELLATION_CHARGE','NO_SHOW_CHARGE')) AS cancelled
 FROM source WHERE booking_id IS NOT NULL AND NOT wallet GROUP BY booking_id
)`;

/** Frozen statements aggregate inside PostgreSQL; only a requested row page and
 * complete small summaries cross the DB connection. Legacy missing snapshots use
 * the existing historical resolver instead of inventing incomplete totals. */
export async function frozenStatementPage(statementId: string, currency: string, filter: StatementPageFilter) {
  const [legacy] = await database.$queryRawUnsafe<{ missing: boolean }[]>(`WITH ${snapshots} SELECT EXISTS (
    SELECT 1 FROM (SELECT DISTINCT booking_id FROM ${s}.partner_statement_lines WHERE statement_id=$1::uuid AND booking_id IS NOT NULL) b
    LEFT JOIN snapshots ctx ON ctx.key=b.booking_id::text WHERE ctx.key IS NULL OR
      ((ctx.value->>'isPartiallyCancelled'='true' OR coalesce((ctx.value->>'cancelledEntitlementAmount')::numeric,0)>0)
        AND (ctx.value->'cancelledPaxBreakdown' IS NULL OR ctx.value->'cancelledPaxBreakdown'='null'::jsonb))
    ) AS missing`, statementId);
  if (legacy?.missing) return null;
  const [summaryRows, types, pages] = await Promise.all([
    database.$queryRawUnsafe<Record<string, string | number | null>[]>(`${base}, contexts AS (
      SELECT g.*, src.booking AS b FROM grouped g JOIN source src ON src.id=g.id
    ), costs AS (
      SELECT *, CASE WHEN b->>'costCurrencyCode'=$2 AND b->>'tourCost' IS NOT NULL AND (
        b->>'isPartiallyCancelled'='true' OR
        b->>'extraCost' IS NOT NULL AND (b->>'tourCost')::numeric>=0 AND (b->>'extraCost')::numeric>=0 AND (b->>'tourCost')::numeric+(b->>'extraCost')::numeric=charge
      ) THEN (b->>'tourCost')::numeric ELSE charge END AS tour,
      CASE WHEN b->>'costCurrencyCode'=$2 AND b->>'tourCost' IS NOT NULL AND (
        b->>'isPartiallyCancelled'='true' OR
        b->>'extraCost' IS NOT NULL AND (b->>'tourCost')::numeric>=0 AND (b->>'extraCost')::numeric>=0 AND (b->>'tourCost')::numeric+(b->>'extraCost')::numeric=charge
      ) THEN coalesce((b->>'extraCost')::numeric,0) ELSE 0 END AS extra FROM contexts
    ) SELECT count(*)::integer AS "excursionCount", sum(coalesce((b->>'adultCount')::integer,0)) AS "totalAd",
      sum(coalesce((b->>'childCount')::integer,0)) AS "totalChd", sum(coalesce((b->>'infantCount')::integer,0)) AS "totalInf",
      sum(tour) AS "totalTourCharges",sum(extra) AS "totalExtra",sum(cancellation) AS "totalCancellationCharges",
      sum(charge+cancellation) AS "totalBookingsCharges",
      sum(tour+extra+cancellation) AS "activeBookingsCharges",
      sum(charge-tour-extra) AS "ledgerAdjustmentDelta",
      sum(charge+cancellation-coalesce((b->>'actualFpCollectionAmount')::numeric,0)) AS "totalBookingsNet",
      sum(coalesce((b->>'actualFpCollectionAmount')::numeric,0)) AS "totalFpCashCollected",
      sum(coalesce((b->>'actualPartnerCollectionAmount')::numeric,0)) AS "totalPartnerCashCollected",
      sum(coalesce((b->>'actualCollectionAmount')::numeric,0)) AS "totalCashCollected",
      sum(coalesce((b->>'unconvertedCollectionCount')::integer,0)) AS "unconvertedCollectionCount",
      (SELECT -coalesce(sum(signed_amount),0) FROM source WHERE type::text='PARTNER_PAYMENT') AS "totalPaymentsReceived",
      (SELECT coalesce(sum(signed_amount),0) FROM source WHERE wallet) AS "totalWalletTransfers",
      (SELECT coalesce(sum(abs(signed_amount)),0) FROM source WHERE wallet) AS "walletTotal",
      (SELECT coalesce(sum(signed_amount),0) FROM source WHERE wallet AND signed_amount > 0) AS "walletCreditsTotal",
      (SELECT coalesce(sum(abs(signed_amount)),0) FROM source WHERE wallet AND signed_amount < 0) AS "walletDebtsTotal",
      (SELECT coalesce(sum(signed_amount),0) FROM source WHERE type::text='MANUAL_ADJUSTMENT') AS "totalAdjustments",
      (SELECT coalesce(sum(signed_amount),0) FROM source) AS "totalNetMovement" FROM costs`, statementId, currency.trim()),
    database.$queryRawUnsafe<{ type: string; signedAmount: string; count: number }[]>(`SELECT type::text AS type,sum(signed_amount)::numeric(28,2)::text AS "signedAmount",count(*)::integer AS count FROM ${s}.partner_statement_lines WHERE statement_id=$1::uuid GROUP BY type`, statementId),
    database.$queryRawUnsafe<{ items: StatementProjectionLine[]; total: number }[]>(`${base}, row_data AS (
      SELECT jsonb_build_object('id',l.id,'ledgerEntryId',l.ledger_entry_id,'signedAmount',
        (CASE WHEN $2 IN ('EXCURSIONS','COLLECTIONS') THEN g.amount ELSE l.signed_amount END)::numeric(28,2)::text,
        'type',l.type,'bookingId',l.booking_id,'postedAt',l.posted_at,'memo',l.memo,'booking',l.booking,
        'bookingChargeAmount',g.charge::numeric(28,2)::text,'cancellationChargeAmount',g.cancellation::numeric(28,2)::text,
        'hasCancellationCharge',coalesce(g.cancelled,false),'isCancelled',coalesce(g.cancelled OR l.booking->>'status'='CANCELLED' OR l.booking->>'exceptionStatus'='CANCELLED',false)) AS data,
        l.posted_at,l.id
      FROM source l LEFT JOIN grouped g ON g.id=l.id
      WHERE CASE $2 WHEN 'LEDGER' THEN true WHEN 'WALLET' THEN l.wallet WHEN 'OTHER' THEN l.booking_id IS NULL AND NOT l.wallet
        WHEN 'COLLECTIONS' THEN g.id IS NOT NULL AND coalesce((l.booking->>'actualCollectionAmount')::numeric,0)<>0 ELSE g.id IS NOT NULL END
    ), filtered AS (
      SELECT * FROM row_data WHERE $3='' OR position(lower($3) in lower(concat_ws(' ', data->'booking'->>'pickupHotelName',data->'booking'->>'roomNumber',
        data->'booking'->'product'->>'name',data->'booking'->>'officialReference',data->'booking'->>'leadGuestName',data->>'memo',data->>'bookingId',data->>'type')))>0
    ), page AS (SELECT * FROM filtered ORDER BY posted_at,id LIMIT $4::integer OFFSET $5::integer)
    SELECT coalesce((SELECT jsonb_agg(data ORDER BY posted_at,id) FROM page),'[]'::jsonb) AS items,(SELECT count(*)::integer FROM filtered) AS total`,
      statementId, filter.view, filter.search, filter.limit, (filter.page - 1) * filter.limit),
  ]);
  const stats = Object.fromEntries(Object.entries(summaryRows[0] ?? {}).map(([key, value]) => [key, Number(value ?? 0)]));
  stats['totalPax'] = stats['totalAd']! + stats['totalChd']! + stats['totalInf']!;
  const page = pages[0]!;
  const net = types.reduce((sum, row) => sum + parseToCents(row.signedAmount), 0n);
  const absolute = net < 0n ? -net : net;
  return { lines: page.items, frozenNetMovement: `${net < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`,
    linePage: { total: page.total, nextPage: filter.page * filter.limit < page.total ? filter.page + 1 : null, view: filter.view },
    summary: { stats, kpiLines: types, walletTotal: stats['walletTotal'] ?? 0, walletCount: types.filter(row => row.type.includes("WALLET") || ["FINANCE_TO_WALLET", "FINANCE_WITHDRAWAL"].includes(row.type)).reduce((sum, row) => sum + row.count, 0), lineCount: types.reduce((sum, row) => sum + row.count, 0) } };
}
