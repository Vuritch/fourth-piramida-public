import { databaseSchemaSql as s } from "../../database.js";
import type { WalletTx } from "../wallet/wallet-core.js";

const minor = (v: string) => BigInt(v.replace(".", ""));
const money = (v: bigint) => `${v < 0n ? "-" : ""}${(v < 0n ? -v : v) / 100n}.${String((v < 0n ? -v : v) % 100n).padStart(2, "0")}`;
const min = (a: bigint, b: bigint) => a < b ? a : b;
const max = (a: bigint, b: bigint) => a > b ? a : b;
type Lot = { id: string; remaining: string; maximum: string };

/** Allocation only: the caller has already posted the actual Wallet movement. */
export async function recordMonthlyRepayment(tx: WalletTx, partnerId: string, operationId: string,
  reversalOfId: string | undefined, before: bigint, after: bigint) {
  const beforeRows = reversalOfId ? await tx.$queryRawUnsafe<{ amount: string }[]>(`SELECT coalesce(sum(remaining_overdue_usd),0)::text amount FROM ${s}.monthly_finance_settlements WHERE partner_company_id=$1::uuid`,partnerId) : [];
  const otherDeficit = max(-before-minor(beforeRows[0]?.amount ?? "0.00"),0n);
  if (reversalOfId) {
    const prior = await tx.$queryRawUnsafe<{ settlement_id: string; amount: string }[]>(
      `SELECT settlement_id, sum(amount_usd)::text amount FROM ${s}.monthly_finance_repayments
       WHERE operation_id=$1::uuid GROUP BY settlement_id HAVING sum(amount_usd)>0`, reversalOfId);
    for (const row of prior) {
      const lots = await tx.$queryRawUnsafe<Lot[]>(`SELECT id, remaining_overdue_usd::text remaining, amount_usd::text maximum
        FROM ${s}.monthly_finance_settlements WHERE id=$1::uuid AND partner_company_id=$2::uuid FOR UPDATE`, row.settlement_id, partnerId);
      const lot = lots[0]; if (!lot) throw new Error("Monthly repayment ownership mismatch.");
      const restored = min(minor(row.amount), minor(lot.maximum) - minor(lot.remaining));
      if (restored > 0n) await allocate(tx, lot.id, operationId, -restored, "REVERSAL");
    }
    // A credit can first repay debt, then fund a later month's bill with its
    // surplus. Reversing it must also restore that later month's coverage.
    const totals = await tx.$queryRawUnsafe<{ amount: string }[]>(`SELECT coalesce(sum(remaining_overdue_usd),0)::text amount FROM ${s}.monthly_finance_settlements WHERE partner_company_id=$1::uuid`,partnerId);
    let missing = max(max(-after-otherDeficit,0n)-minor(totals[0]?.amount ?? "0.00"),0n);
    if(missing>0n){
      const later=await tx.$queryRawUnsafe<(Lot & {covered:string})[]>(`SELECT m.id,m.remaining_overdue_usd::text remaining,m.amount_usd::text maximum,(m.amount_usd-m.initial_overdue_usd)::text covered
        FROM ${s}.monthly_finance_settlements m JOIN ${s}.financial_operations original ON original.id=$2::uuid AND original.partner_company_id=m.partner_company_id
        WHERE m.partner_company_id=$1::uuid AND m.created_at>=original.created_at AND m.remaining_overdue_usd<m.amount_usd
        ORDER BY m.billing_month,m.currency_code,m.id FOR UPDATE OF m`,partnerId,reversalOfId);
      for(const lot of later){
        const restored=min(missing,min(minor(lot.covered),minor(lot.maximum)-minor(lot.remaining)));
        if(restored>0n)await allocate(tx,lot.id,operationId,-restored,"COVERAGE_REVERSAL");
        missing-=restored;if(!missing)break;
      }
    }
  }
  const rows = await tx.$queryRawUnsafe<Lot[]>(`SELECT id,remaining_overdue_usd::text remaining,amount_usd::text maximum
    FROM ${s}.monthly_finance_settlements WHERE partner_company_id=$1::uuid AND remaining_overdue_usd>0
    ORDER BY billing_month,currency_code,id FOR UPDATE`, partnerId);
  // Reconcile surplus that was previously outside debt allocations as well as
  // new credits. The monthly attribution must never exceed the actual deficit.
  const outstanding = rows.reduce((n, row) => n + minor(row.remaining), 0n);
  let credit = reversalOfId ? max(outstanding - max(-after, 0n), 0n) : min(max(after - before, 0n), max(-before, 0n));
  for (const row of rows) {
    const applied = min(credit, minor(row.remaining));
    if (applied > 0n) await allocate(tx, row.id, operationId, applied, reversalOfId ? "REBALANCE" : "REPAYMENT");
    credit -= applied; if (!credit) break;
  }
}

async function allocate(tx: WalletTx, settlementId: string, operationId: string, amount: bigint, kind: string) {
  const added = await tx.$queryRawUnsafe<{ id: string }[]>(`INSERT INTO ${s}.monthly_finance_repayments
    (settlement_id,operation_id,amount_usd,kind) VALUES ($1::uuid,$2::uuid,$3::numeric,$4)
    ON CONFLICT (settlement_id,operation_id,kind) DO NOTHING RETURNING id`, settlementId, operationId, money(amount), kind);
  if (added.length) await tx.$executeRawUnsafe(`UPDATE ${s}.monthly_finance_settlements
    SET remaining_overdue_usd=remaining_overdue_usd-$2::numeric WHERE id=$1::uuid`, settlementId, money(amount));
}
