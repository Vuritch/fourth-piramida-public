import { database, databaseSchemaSql as s } from "../../database.js";

/** Input IDs must come from the caller's authorized, bounded booking page. */
export async function bookingListCollections(page: readonly { id: string; currency: string }[]) {
  if (!page.length) return new Map<string, { amount: string; unconverted: number }>();
  const rows = await database.$queryRawUnsafe<{ bookingId: string; amount: string | null; unconverted: number }[]>(`
    WITH page AS (SELECT * FROM unnest($1::uuid[],$2::text[]) AS p(id,currency)),
    converted AS (
      SELECT c.booking_id, CASE WHEN btrim(c.currency_code)=p.currency THEN c.signed_amount
        WHEN btrim(x.settlement_currency_code)=p.currency THEN x.settlement_signed_amount END AS amount
      FROM page p JOIN ${s}.booking_customer_collections c ON c.booking_id=p.id AND c.collector='FOURTH_PIRAMIDA'
      LEFT JOIN ${s}.booking_customer_collection_conversions x ON x.collection_id=c.id
    ) SELECT booking_id AS "bookingId",GREATEST(COALESCE(sum(amount),0),0)::numeric(28,2)::text AS amount,
      count(*) FILTER(WHERE amount IS NULL)::integer AS unconverted
    FROM converted GROUP BY booking_id`, page.map(row => row.id), page.map(row => row.currency));
  return new Map(rows.map(row => [row.bookingId, { amount: row.amount ?? "0.00", unconverted: row.unconverted }]));
}
