import { database, databaseSchemaSql } from "../database.js";
import { env } from "../env.js";
import { repairLedgerProjection } from "../modules/finance/ledger-projection-repair.js";

// Read-only by default. An explicit local maintenance invocation may rebuild
// derived summaries while retaining the original transactions and statements.
try {
  if (process.argv.includes("--apply")) {
    const url = new URL(env.DATABASE_URL);
    if (env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      throw new Error("This repair command is restricted to a local non-production database.");
    }
    const reasonIndex = process.argv.indexOf("--reason");
    if (reasonIndex === -1 || !process.argv[reasonIndex + 1]) throw new Error("Supply --reason with a clear explanation for the repair.");
    console.log(JSON.stringify({ event: "ledger_projection_repair", result: await repairLedgerProjection(process.argv[reasonIndex + 1]!) }));
  }
  const result = await database.$queryRawUnsafe<{ mismatches: bigint }[]>(`
    WITH source AS (
      SELECT partner_company_id, (posted_at AT TIME ZONE 'UTC')::date AS posted_day,
        currency_code, type, SUM(signed_amount) AS signed_amount, COUNT(*) AS movement_count
      FROM ${databaseSchemaSql}.ledger_entries GROUP BY 1,2,3,4
    )
    SELECT COUNT(*) AS mismatches FROM source s FULL JOIN ${databaseSchemaSql}.ledger_daily_totals p
      USING (partner_company_id, posted_day, currency_code, type)
    WHERE s.signed_amount IS DISTINCT FROM p.signed_amount
      OR s.movement_count IS DISTINCT FROM p.movement_count`);
  const mismatches = Number(result[0]?.mismatches ?? 0n);
  console.log(JSON.stringify({ event: "ledger_total_reconciliation", mismatches }));
  if (mismatches) process.exitCode = 1;
} finally { await database.$disconnect(); }
