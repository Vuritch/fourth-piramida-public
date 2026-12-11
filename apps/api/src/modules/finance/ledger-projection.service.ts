import type { Prisma } from "@fourth-piramida/database";
import { databaseSchemaSql } from "../../database.js";

type ProjectionTransaction = Pick<Prisma.TransactionClient, "$queryRawUnsafe" | "$executeRawUnsafe">;

export async function lockLedgerProjection(tx: ProjectionTransaction) {
  await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '5s'");
  // Postings take the ledger lock first, then update the projection via a trigger.
  // Keep that order and prevent a posting from falling between rebuild queries.
  await tx.$executeRawUnsafe(`LOCK TABLE ${databaseSchemaSql}.ledger_entries IN SHARE ROW EXCLUSIVE MODE`);
  await tx.$executeRawUnsafe(`LOCK TABLE ${databaseSchemaSql}.ledger_daily_totals IN EXCLUSIVE MODE`);
}

export async function ledgerProjectionMismatches(tx: ProjectionTransaction): Promise<number> {
  const rows = await tx.$queryRawUnsafe<{ mismatches: bigint }[]>(`
    WITH source AS (
      SELECT partner_company_id, (posted_at AT TIME ZONE 'UTC')::date AS posted_day,
        currency_code, type, SUM(signed_amount) AS signed_amount, COUNT(*) AS movement_count
      FROM ${databaseSchemaSql}.ledger_entries GROUP BY 1,2,3,4
    ) SELECT COUNT(*) AS mismatches FROM source s FULL JOIN ${databaseSchemaSql}.ledger_daily_totals p
      USING (partner_company_id, posted_day, currency_code, type)
    WHERE s.signed_amount IS DISTINCT FROM p.signed_amount OR s.movement_count IS DISTINCT FROM p.movement_count`);
  return Number(rows[0]?.mismatches ?? 0n);
}

/** Rebuild derived report data only. Never rewrite transactions or statements. */
export async function rebuildLedgerProjection(tx: ProjectionTransaction) {
  await lockLedgerProjection(tx);
  const before = await ledgerProjectionMismatches(tx);
  if (before === 0) return { before, after: 0, upserted: 0, removed: 0 };
  const upserted = await tx.$executeRawUnsafe(`
    INSERT INTO ${databaseSchemaSql}.ledger_daily_totals AS totals
      (partner_company_id, posted_day, currency_code, type, signed_amount, movement_count)
    SELECT partner_company_id, (posted_at AT TIME ZONE 'UTC')::date, currency_code, type,
      SUM(signed_amount), COUNT(*) FROM ${databaseSchemaSql}.ledger_entries GROUP BY 1,2,3,4
    ON CONFLICT (partner_company_id, posted_day, currency_code, type) DO UPDATE SET
      signed_amount = EXCLUDED.signed_amount, movement_count = EXCLUDED.movement_count
    WHERE (totals.signed_amount, totals.movement_count) IS DISTINCT FROM
      (EXCLUDED.signed_amount, EXCLUDED.movement_count)`);
  const removed = await tx.$executeRawUnsafe(`
    DELETE FROM ${databaseSchemaSql}.ledger_daily_totals p WHERE NOT EXISTS (
      SELECT 1 FROM ${databaseSchemaSql}.ledger_entries l WHERE l.partner_company_id = p.partner_company_id
        AND (l.posted_at AT TIME ZONE 'UTC')::date = p.posted_day
        AND l.currency_code = p.currency_code AND l.type = p.type)`);
  const after = await ledgerProjectionMismatches(tx);
  if (after !== 0) throw new Error("Ledger summary verification failed; the rebuild must be rolled back.");
  return { before, after, upserted, removed };
}
