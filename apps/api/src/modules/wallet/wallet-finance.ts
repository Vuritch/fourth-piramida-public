import { databaseSchemaSql } from "../../database.js";
import { postLedgerEntry } from "../finance/ledger-posting.js";
import { financialRequestHash } from "../finance/financial-request.js";
import { assertOutgoing, balance, cents, convert, digest, event, existingOperation, fail, fx, json, max, min, money, newId, notify, operation, quote, readQuote, reason, signedCents, toUsd, uuid, version, walletInstalled, walletTransaction, type WalletTx } from "./wallet-core.js";

type Credit = { id: string; bookingId: string | null; amount: string; remaining: string };
function financeGroupsSql() {
  const s = databaseSchemaSql;
  return `entries AS (
    SELECT l.*,coalesce(l.booking_id::text,l.reversal_of_id::text,mfs.ledger_entry_id::text,bridge.source_ledger_entry_id::text,
      CASE WHEN l.type::text='WALLET_RECOVERY_PAYMENT' THEN coalesce(debt.reversal_of_id::text,debt.id::text) END,l.id::text) group_key
    FROM ${s}.ledger_entries l
    LEFT JOIN ${s}.monthly_finance_sources mfs ON l.type::text='MONTHLY_WALLET_TRANSFER' AND mfs.transfer_entry_id=l.id
    LEFT JOIN ${s}.finance_allocations bridge ON l.source_entity_type='FINANCE_ALLOCATION' AND bridge.id=l.source_entity_id
    LEFT JOIN ${s}.financial_operations op ON l.source_entity_type='FINANCIAL_OPERATION' AND op.id=l.source_entity_id
    LEFT JOIN ${s}.wallet_recovery_cases recovery ON (l.source_entity_type='WALLET_RECOVERY' AND recovery.id=l.source_entity_id) OR (op.source_type='WALLET_RECOVERY' AND recovery.id=op.source_id)
    LEFT JOIN ${s}.ledger_entries debt ON debt.id=recovery.debt_ledger_entry_id
    WHERE l.partner_company_id=$1::uuid AND l.currency_code=$2
  ), g AS (SELECT group_key k,sum(signed_amount) n FROM entries GROUP BY group_key),
  off AS (
    SELECT l.group_key k,sum(CASE WHEN a.source_ledger_entry_id=l.id THEN a.amount ELSE -a.amount END) n
    FROM ${s}.finance_allocations a JOIN entries l ON l.id=a.source_ledger_entry_id OR l.id=a.target_ledger_entry_id
    WHERE a.partner_company_id=$1::uuid AND a.currency_code=$2 AND a.source_type='OFFSET' AND a.state='CONSUMED' GROUP BY l.group_key
  )`;
}
/** Aggregate in PostgreSQL. Source and booking caps both apply, including explicit offsets. */
export async function financeEligibility(tx: WalletTx, partnerId: string, currency: string, permitDebt = false, requested?: bigint): Promise<{ credits: Credit[]; eligible: bigint; debt: bigint }> {
  const s = databaseSchemaSql;
  const result = await tx.$queryRawUnsafe<{ debt: string }[]>(`WITH ${financeGroupsSql()}, held AS (
    SELECT l.group_key k,sum(a.amount) n FROM ${s}.finance_allocations a JOIN entries l ON l.id=a.source_ledger_entry_id WHERE a.partner_company_id=$1::uuid AND a.currency_code=$2 AND a.state='RESERVED' GROUP BY l.group_key
  ), candidates AS (
    SELECT l.id,l.booking_id,l.posted_at,l.group_key k,
      -l.signed_amount-coalesce((SELECT sum(a.amount) FROM ${s}.finance_allocations a WHERE a.source_ledger_entry_id=l.id AND a.state IN ('RESERVED','CONSUMED')),0) remaining,
      greatest(-g.n-coalesce(off.n,0)-coalesce(held.n,0),0) cap
    FROM entries l JOIN g ON g.k=l.group_key LEFT JOIN off USING(k) LEFT JOIN held USING(k)
    WHERE l.partner_company_id=$1::uuid AND l.currency_code=$2 AND l.signed_amount<0 AND NOT EXISTS(SELECT 1 FROM ${s}.ledger_entries r WHERE r.reversal_of_id=l.id)
    AND (l.type::text IN ('PARTNER_CREDIT','FINANCE_RETURN_CREDIT') OR l.type::text='COLLECTION_RECONCILIATION' AND l.booking_id IS NOT NULL OR EXISTS(SELECT 1 FROM ${s}.finance_allocations v WHERE v.source_ledger_entry_id=l.id AND v.state='VERIFIED'))
    AND NOT EXISTS(SELECT 1 FROM ${s}.booking_financial_reviews r WHERE r.booking_id=l.booking_id AND r.status::text='PENDING')
    AND NOT EXISTS(SELECT 1 FROM ${s}.bookings b WHERE b.id=l.booking_id AND b.financial_posted_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM ${s}.disputes d WHERE d.partner_company_id=l.partner_company_id AND d.status::text NOT IN ('RESOLVED','CLOSED','REJECTED'))
  ), capped AS (SELECT *,greatest(least(remaining,cap-coalesce(sum(remaining) OVER(PARTITION BY k ORDER BY posted_at,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0)),0) amount FROM candidates WHERE remaining>0),
  debts AS (
    SELECT coalesce(sum(greatest(g.n + coalesce(off.n, 0), 0)), 0) AS gross_debt
    FROM g LEFT JOIN off USING(k)
  ), unallocated AS (
    SELECT coalesce(sum(-l.signed_amount - coalesce((
      SELECT sum(a.amount) FROM ${s}.finance_allocations a
      WHERE a.source_ledger_entry_id = l.id AND a.state IN ('RESERVED', 'CONSUMED')
    ), 0)), 0) AS unallocated_payments
    FROM entries l
    WHERE l.booking_id IS NULL AND l.signed_amount < 0
      AND l.type::text = 'PARTNER_PAYMENT'
      AND NOT EXISTS (SELECT 1 FROM ${s}.ledger_entries r WHERE r.reversal_of_id = l.id)

  ) SELECT greatest(debts.gross_debt - unallocated.unallocated_payments, 0)::text AS debt FROM debts, unallocated`, partnerId, currency);
  const debt = cents(result[0]?.debt ?? "0", true);
  if (!permitDebt && debt > 0n) return { debt, eligible: 0n, credits: [] };
  const totals = await tx.$queryRawUnsafe<{ eligible: string; credits: Credit[] }[]>(`WITH ${financeGroupsSql()}, held AS (
    SELECT l.group_key k,sum(a.amount) n FROM ${s}.finance_allocations a JOIN entries l ON l.id=a.source_ledger_entry_id WHERE a.partner_company_id=$1::uuid AND a.currency_code=$2 AND a.state='RESERVED' GROUP BY l.group_key
  ), candidates AS (
    SELECT l.id,l.booking_id,l.posted_at,l.group_key k,
      -l.signed_amount-coalesce((SELECT sum(a.amount) FROM ${s}.finance_allocations a WHERE a.source_ledger_entry_id=l.id AND a.state IN ('RESERVED','CONSUMED')),0) remaining,
      greatest(-g.n-coalesce(off.n,0)-coalesce(held.n,0),0) cap
    FROM entries l JOIN g ON g.k=l.group_key LEFT JOIN off USING(k) LEFT JOIN held USING(k)
    WHERE l.partner_company_id=$1::uuid AND l.currency_code=$2 AND l.signed_amount<0 AND NOT EXISTS(SELECT 1 FROM ${s}.ledger_entries r WHERE r.reversal_of_id=l.id)
    AND (l.type::text IN ('PARTNER_CREDIT','FINANCE_RETURN_CREDIT') OR l.type::text='COLLECTION_RECONCILIATION' AND l.booking_id IS NOT NULL OR EXISTS(SELECT 1 FROM ${s}.finance_allocations v WHERE v.source_ledger_entry_id=l.id AND v.state='VERIFIED'))
    AND NOT EXISTS(SELECT 1 FROM ${s}.booking_financial_reviews r WHERE r.booking_id=l.booking_id AND r.status::text='PENDING')
    AND NOT EXISTS(SELECT 1 FROM ${s}.bookings b WHERE b.id=l.booking_id AND b.financial_posted_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM ${s}.disputes d WHERE d.partner_company_id=l.partner_company_id AND d.status::text NOT IN ('RESOLVED','CLOSED','REJECTED'))
  ), capped AS (SELECT *,greatest(least(remaining,cap-coalesce(sum(remaining) OVER(PARTITION BY k ORDER BY posted_at,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0)),0) amount FROM candidates WHERE remaining>0),
  ranked AS (SELECT *,coalesce(sum(amount) OVER(ORDER BY posted_at,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) prior FROM capped WHERE amount>0)
  SELECT coalesce(sum(amount),0)::text eligible,coalesce(jsonb_agg(jsonb_build_object('id',id,'bookingId',booking_id,'amount',amount::text,'remaining',remaining::text) ORDER BY posted_at,id) FILTER(WHERE $3::numeric IS NOT NULL AND prior<$3::numeric),'[]'::jsonb) credits FROM ranked`, partnerId, currency, requested === undefined ? null : money(requested));
  const rawEligible = cents(totals[0]?.eligible ?? "0", true);
  const dailyTotal = await tx.ledgerDailyTotal.aggregate({
    where: { partnerCompanyId: partnerId, currencyCode: currency },
    _sum: { signedAmount: true },
  });
  const netCreditMinor = dailyTotal._sum.signedAmount && dailyTotal._sum.signedAmount.lessThan(0)
    ? BigInt(dailyTotal._sum.signedAmount.abs().mul(100).toFixed(0))
    : 0n;
  const eligible = rawEligible > netCreditMinor ? netCreditMinor : rawEligible;
  return { debt, credits: totals[0]?.credits ?? [], eligible };
}
export async function allocateCredit(tx: WalletTx, partnerId: string, currency: string, amount: bigint, sourceType: "TRANSFER" | "PAYOUT" | "OFFSET", sourceId: string, actorId: string, state: "RESERVED" | "CONSUMED", operationId: string | null = null, target?: string) {
  const eligible = await financeEligibility(tx, partnerId, currency, sourceType === "OFFSET", amount);
  if (eligible.eligible < amount) fail("FINANCE_UNAVAILABLE", eligible.debt > 0n ? "Resolve same-currency Finance debts before moving or withdrawing credit." : "There is not enough verified, unreserved Finance credit.");
  let remaining = amount;
  for (const credit of eligible.credits) {
    const n = min(cents(credit.amount), remaining); if (n === 0n) break;
    await tx.financeAllocation.create({ data: { partnerCompanyId: partnerId, sourceLedgerEntryId: credit.id, targetLedgerEntryId: target ?? null, currencyCode: currency, amount: money(n), sourceType, sourceId, actorId, state, operationId, reason: sourceType === "OFFSET" ? "Explicit Admin Finance offset" : "Partner-authorized Finance credit allocation" } }); remaining -= n;
  }
}
export async function financeBridge(tx: WalletTx, partnerId: string, sourceId: string, operationId: string, actorId: string, type: "FINANCE_TO_WALLET" | "FINANCE_WITHDRAWAL" | "PAYOUT_FEE", fee = 0n) {
  const rows = await tx.financeAllocation.findMany({ where: { partnerCompanyId: partnerId, sourceId, state: { in: ["RESERVED", "CONSUMED"] } }, include: { sourceEntry: { select: { bookingId: true } } }, orderBy: { id: "asc" } });
  let remainingFee = fee;
  for (const allocation of rows) {
    const n = cents(allocation.amount), f = min(remainingFee, n); remainingFee -= f;
    for (const [kind, amount] of [[type, n - f], ["PAYOUT_FEE", f]] as const) if (amount > 0n) await postLedgerEntry(tx, { data: { partnerCompanyId: partnerId, bookingId: allocation.sourceEntry.bookingId, currencyCode: allocation.currencyCode, signedAmount: money(amount), type: kind, sourceEntityType: "FINANCE_ALLOCATION", sourceEntityId: allocation.id, origin: "PLATFORM_ADMIN", createdByUserId: actorId, idempotencyKey: `wallet:${operationId}:${allocation.id}:${kind}`, memo: "Finance credit allocated to wallet or offline payout", postedAt: new Date() } });
    if (allocation.state === "RESERVED") await tx.financeAllocation.update({ where: { id: allocation.id }, data: { state: "CONSUMED", operationId } });
  }
}
type TransferQuote = { amount: string; currency: string; usd: string; fx: Awaited<ReturnType<typeof fx>> };
async function transferCredit(tx: WalletTx, partnerId: string, actorId: string, requestId: string, sourceId: string, q: TransferQuote, fields: readonly unknown[]) {
  await assertOutgoing(tx, partnerId);
  if (!await tx.settlementCurrency.findFirst({ where: { code: q.currency, isEnabled: true } })) fail("INVALID_CURRENCY", "Choose an enabled currency for this transfer.", 422);
  const n = cents(q.amount), usd = cents(q.usd);
  const lines = q.currency === "USD" ? [{ account: "FINANCE_CLEARING", currency: "USD", amount: -n }, { account: "WALLET", currency: "USD", amount: usd }] : [{ account: "FINANCE_CLEARING", currency: q.currency, amount: -n }, { account: "FX_CLEARING", currency: q.currency, amount: n }, { account: "FX_CLEARING", currency: "USD", amount: -usd }, { account: "WALLET", currency: "USD", amount: usd }];
  const op = await operation(tx, { partnerId, action: "FINANCE_TRANSFER", requestId, fields, actorId, sourceType: "WALLET_TRANSFER", sourceId, reason: "Eligible Finance credit transferred into Wallet", details: q }, lines);
  await allocateCredit(tx, partnerId, q.currency, n, "TRANSFER", sourceId, actorId, "CONSUMED", op.id);
  await financeBridge(tx, partnerId, sourceId, op.id, actorId, "FINANCE_TO_WALLET");
  await notify(tx, partnerId, op.id, "Finance credit moved to Wallet", `${q.usd} USD was added to Wallet. The same Finance credit is no longer available for withdrawal.`);
  return op;
}
export class WalletFinanceService {
  async previewTransfer(partnerId: string, currency: string, amount: string) {
    return walletTransaction(partnerId, async tx => {
      await assertOutgoing(tx, partnerId); const n = cents(amount), available = await financeEligibility(tx, partnerId, currency), conversion = await fx(tx, currency);
      if (!await tx.settlementCurrency.findFirst({ where: { code: currency, isEnabled: true } })) fail("INVALID_CURRENCY", "Choose an enabled currency for this transfer.", 422);
      if (available.eligible < n) fail("FINANCE_UNAVAILABLE", available.debt > 0n ? "Resolve same-currency Finance debts before moving or withdrawing credit." : "There is not enough verified, unreserved Finance credit.");
      if (toUsd(n, conversion.unitsPerUsd) === 0n) fail("AMOUNT_TOO_SMALL", "The wallet credit rounds to zero. Choose a larger transfer amount.", 422);
      return quote(tx, partnerId, "FINANCE_TRANSFER", { amount: money(n), currency, usd: money(toUsd(n, conversion.unitsPerUsd)), fx: conversion } satisfies TransferQuote);
    });
  }
  async transfer(partnerId: string, actorId: string, requestId: string, quoteId: string) {
    return walletTransaction(partnerId, async tx => {
      const fields = [quoteId], old = await existingOperation(tx, partnerId, "FINANCE_TRANSFER", requestId, fields); if (old) return old;
      await assertOutgoing(tx, partnerId); const q = await readQuote<TransferQuote>(tx, partnerId, quoteId, "FINANCE_TRANSFER"), n = cents(q.amount), usd = cents(q.usd);
      if ((await fx(tx, q.currency)).versionId !== q.fx.versionId) fail("QUOTE_CHANGED", "The exchange rate changed. Review a fresh preview.");
      return transferCredit(tx, partnerId, actorId, requestId, uuid(quoteId), { ...q, amount: money(n), usd: money(usd) }, fields);
    });
  }
  async verifyCredit(partnerId: string, actorId: string, entryId: string, note: string) {
    return walletTransaction(partnerId, async tx => {
      const row = await tx.ledgerEntry.findFirst({ where: { id: uuid(entryId), partnerCompanyId: partnerId, signedAmount: { lt: 0 } } });
      if (!row) return fail("NOT_FOUND", "Finance credit not found.", 404);
      if (await tx.financeAllocation.findFirst({ where: { sourceLedgerEntryId: row.id, state: "VERIFIED" } })) return { verified: true };
      const a = await tx.financeAllocation.create({ data: { partnerCompanyId: partnerId, sourceLedgerEntryId: row.id, currencyCode: row.currencyCode, amount: row.signedAmount.negated(), state: "VERIFIED", sourceType: "VERIFY", sourceId: row.id, actorId, reason: reason(note) } });
      await event(tx, partnerId, "LEDGER_ENTRY", row.id, "FINANCE_CREDIT_VERIFIED", actorId, note, { allocationId: a.id }); return a;
    });
  }
  async offset(partnerId: string, actorId: string, requestId: string, targetId: string, amount: string, note: string) {
    return walletTransaction(partnerId, async tx => {
      const fields = [targetId, money(cents(amount)), reason(note)], prior = await existingOperation(tx, partnerId, "FINANCE_OFFSET", requestId, fields); if (prior) return prior;
      const target = await tx.ledgerEntry.findFirst({ where: { id: uuid(targetId), partnerCompanyId: partnerId, signedAmount: { gt: 0 } } });
      if (!target || await tx.ledgerEntry.findFirst({ where: { reversalOfId: targetId } })) return fail("INVALID_DEBT", "Choose an outstanding Finance debt.");
      const assigned = await tx.financeAllocation.aggregate({ where: { targetLedgerEntryId: targetId, state: "CONSUMED" }, _sum: { amount: true } });
      const outstanding = await tx.$queryRawUnsafe<{ amount: string }[]>(`WITH ${financeGroupsSql()} SELECT greatest(g.n+coalesce(off.n,0),0)::text amount FROM g LEFT JOIN off USING(k) WHERE g.k=(SELECT group_key FROM entries WHERE id=$3::uuid)`, partnerId, target.currencyCode, targetId);
      if (cents(amount) > cents(outstanding[0]?.amount ?? "0", true)) fail("INVALID_OFFSET", "This debt has already been settled or allocated. Review its current outstanding balance.");
      const n = cents(amount); if (n > cents(target.signedAmount) - cents(assigned._sum.amount ?? "0", true)) fail("INVALID_OFFSET", "The offset exceeds this outstanding debt.");
      // Different clearing accounts describe allocation only; no second ledger payment is created.
      const op = await operation(tx, { partnerId, action: "FINANCE_OFFSET", requestId, fields, actorId, sourceType: "LEDGER_ENTRY", sourceId: targetId, reason: note }, [{ account: "FINANCE_CLEARING", currency: target.currencyCode, amount: -n }, { account: "RECOVERY", currency: target.currencyCode, amount: n }]);
      await allocateCredit(tx, partnerId, target.currencyCode, n, "OFFSET", op.id, actorId, "CONSUMED", op.id, targetId); return op;
    });
  }
}

/** Compensations never consume reservations or automatically spend future top-ups. */
export async function recoverFunds(tx: WalletTx, partnerId: string, sourceKey: string, amount: bigint, actorId: string, note: string, existingDebtId?: string, reversalOfId?: string, existingDebtUnits = "1.00000000", identity?: { requestId: string; fields: readonly unknown[] }) {
  if (identity) await existingOperation(tx, partnerId, "RECOVERY_OPENED", identity.requestId, identity.fields);
  const old = await tx.walletRecoveryCase.findUnique({ where: { sourceKey } }); if (old) return old;
  const available = max((await balance(tx, partnerId)).available, 0n), recovered = min(available, amount), outstanding = amount - recovered, id = newId();
  const op = await operation(tx, { partnerId, action: "RECOVERY_OPENED", requestId: identity?.requestId ?? id, fields: identity?.fields ?? [sourceKey, money(amount)], businessKey: sourceKey, actorId, sourceType: "WALLET_RECOVERY", sourceId: id, reason: note, ...(reversalOfId ? { reversalOfId } : {}) }, [{ account: "WALLET", currency: "USD", amount: -recovered }, { account: "RECOVERY", currency: "USD", amount: -outstanding }, { account: "OFFLINE_CLEARING", currency: "USD", amount }]);
  let debtId = existingDebtId ?? null;
  if (outstanding > 0n && !debtId) { const debt = await postLedgerEntry(tx, { data: { partnerCompanyId: partnerId, currencyCode: "USD", signedAmount: money(outstanding), type: "WALLET_RECOVERY_DEBT", sourceEntityType: "WALLET_RECOVERY", sourceEntityId: id, origin: "PLATFORM_ADMIN", createdByUserId: actorId, postedAt: new Date(), idempotencyKey: `wallet:${id}:debt`, memo: note.slice(0, 500) } }); debtId = debt.id; }
  const debt = debtId ? await tx.ledgerEntry.findUniqueOrThrow({ where: { id: debtId } }) : null;
  const debtCurrency = debt?.currencyCode ?? "USD", units = existingDebtId ? existingDebtUnits : "1.00000000";
  const debtAmount = existingDebtId ? convert(amount, "1.00000000", units) : outstanding;
  const recoveredDebt = existingDebtId ? min(convert(recovered, "1.00000000", units), debtAmount) : 0n;
  if (existingDebtId && recoveredDebt > 0n) await postLedgerEntry(tx, { data: { partnerCompanyId: partnerId, bookingId: debt!.bookingId, currencyCode: debtCurrency, signedAmount: money(-recoveredDebt), type: "WALLET_RECOVERY_PAYMENT", sourceEntityType: "WALLET_RECOVERY", sourceEntityId: id, origin: "PLATFORM_ADMIN", createdByUserId: actorId, postedAt: new Date(), idempotencyKey: `wallet:${id}:initial-recovery`, memo: note.slice(0, 500) } });
  const item = await tx.walletRecoveryCase.create({ data: { id, partnerCompanyId: partnerId, sourceKey, recoveredUsd: money(recovered), outstandingUsd: money(outstanding), status: outstanding > 0n ? "OPEN" : "RESOLVED", debtLedgerEntryId: debtId, debtCurrencyCode: debtCurrency, debtAmount: money(debtAmount), settledDebtAmount: money(recoveredDebt), debtUnitsPerUsd: units, reason: note, details: json({ operationId: op.id, originalAmountUsd: money(amount), existingDebt: Boolean(existingDebtId) }) } });
  await notify(tx, partnerId, id, "Wallet recovery recorded", outstanding > 0n ? "Outgoing funds are restricted until Admin explicitly resolves the recovery debt. Existing booking and payout reservations remain protected." : "A verified correction was recovered from available wallet funds."); return item;
}
export async function guardCreditReversal(tx: WalletTx, entryId: string) {
  if (!await walletInstalled(tx)) return;
  if (await tx.financeAllocation.count({ where: { sourceLedgerEntryId: entryId, state: { in: ["RESERVED", "CONSUMED"] } } })) fail("ALLOCATED_CREDIT", "This credit already funds a wallet transfer or payout. Use the Wallet recovery workflow before reversing the source.");
}
export class WalletRecoveryService {
  async reverseFinanceCredit(partnerId: string, actorId: string, entryId: string, requestId: string, note: string) {
    const fields = [entryId, reason(note)]; financialRequestHash(uuid(requestId), fields);
    return walletTransaction(partnerId, async tx => {
      const previous = await existingOperation(tx, partnerId, "RECOVERY_OPENED", requestId, fields);
      if (previous) return tx.walletRecoveryCase.findUniqueOrThrow({ where: { sourceKey: `credit-recovery:${entryId}` } });
      const oldCase = await tx.walletRecoveryCase.findUnique({ where: { sourceKey: `credit-recovery:${entryId}` } }); if (oldCase) return oldCase;
      const entry = await tx.ledgerEntry.findFirst({ where: { id: uuid(entryId), partnerCompanyId: partnerId, signedAmount: { lt: 0 }, type: { in: ["MANUAL_ADJUSTMENT", "PARTNER_PAYMENT"] } }, include: { reversal: true } });
      if (!entry || entry.reversal) return fail("INVALID_CORRECTION", "Choose an unreversed manual Finance credit or Partner payment. Booking collections must use their reconciliation workflow.");
      const rows = await tx.financeAllocation.findMany({ where: { sourceLedgerEntryId: entry.id, state: { in: ["RESERVED", "CONSUMED"] } }, include: { operation: true } });
      if (rows.some(r => r.state === "RESERVED")) fail("ALLOCATED_CREDIT", "Cancel or reconcile pending withdrawals before correcting this credit.");
      const consumed = rows.filter(r => r.state === "CONSUMED" && ["TRANSFER", "PAYOUT"].includes(r.sourceType));
      if (!consumed.length) fail("NO_WALLET_RECOVERY", "This credit has not funded a wallet transfer or payout. Use the existing Finance reversal action.");
      let usd = 0n, sourceAmount = 0n;
      for (const allocation of consumed) {
        const details = allocation.operation?.details as { fx?: { unitsPerUsd?: string }; terms?: { sourceFx?: { unitsPerUsd?: string } } } | null;
        const units = entry.currencyCode === "USD" ? "1.00000000" : details?.fx?.unitsPerUsd ?? details?.terms?.sourceFx?.unitsPerUsd;
        if (!units) fail("RECOVERY_FX_MISSING", "The original transfer's frozen exchange rate needs Admin investigation before correction.");
        sourceAmount += cents(allocation.amount); usd += toUsd(cents(allocation.amount), units);
      }
      const reversal = await postLedgerEntry(tx, { data: { partnerCompanyId: partnerId, bookingId: entry.bookingId, currencyCode: entry.currencyCode, signedAmount: entry.signedAmount.negated(), type: "REVERSAL", sourceEntityType: "LEDGER_ENTRY", sourceEntityId: entry.id, origin: "PLATFORM_ADMIN", createdByUserId: actorId, postedAt: new Date(), idempotencyKey: `wallet-credit-reversal:${entry.id}`, reversalOfId: entry.id, memo: note.slice(0, 500) } });
      const scaled = (sourceAmount * 100000000n + usd / 2n) / usd, units = `${scaled / 100000000n}.${String(scaled % 100000000n).padStart(8, "0")}`;
      return recoverFunds(tx, partnerId, `credit-recovery:${entry.id}`, usd, actorId, note, reversal.id, undefined, units, { requestId, fields });
    });
  }
  async reverseTopUp(partnerId: string, actorId: string, topUpId: string, note: string, requestId = topUpId) {
    return walletTransaction(partnerId, async tx => {
      const row = await tx.walletTopUpRequest.findFirst({ where: { id: uuid(topUpId), partnerCompanyId: partnerId, status: "APPROVED" } });
      if (!row?.creditedUsd || !row.decisionOperationId) return fail("INVALID_CORRECTION", "Choose an approved top-up to correct.");
      const original=await tx.financialOperation.findUniqueOrThrow({where:{id:row.decisionOperationId},include:{postings:true}});
      const prior=await tx.financialOperation.findFirst({where:{reversalOfId:original.id}});if(prior)return prior;
      return operation(tx,{partnerId,action:"MONTHLY_TOP_UP_REVERSED",requestId,fields:[row.id,note],actorId,sourceType:"WALLET_TOP_UP",sourceId:row.id,reversalOfId:original.id,reason:reason(note)},original.postings.map(p=>({account:p.account,currency:p.currencyCode,amount:-signedCents(p.signedAmount.toFixed(2))})));
    });
  }
  async apply(partnerId: string, actorId: string, caseId: string, input: { requestId: string; expectedVersion: number; amount: string; reason: string }) {
    return walletTransaction(partnerId, async tx => {
      return applyRecoveryInTransaction(tx, partnerId, actorId, caseId, input);
    });
  }
}

export async function applyRecoveryInTransaction(tx: WalletTx, partnerId: string, actorId: string, caseId: string, input: { requestId: string; expectedVersion: number; amount: string; reason: string }) {
      const n = cents(input.amount), note = reason(input.reason), fields = [caseId, input.expectedVersion, money(n), note];
      const old = await existingOperation(tx, partnerId, "RECOVERY_APPLIED", input.requestId, fields); if (old) return old;
      const row = await tx.walletRecoveryCase.findFirst({ where: { id: uuid(caseId), partnerCompanyId: partnerId } });
      if (!row) return fail("NOT_FOUND", "Recovery case not found.", 404); version(row.version, input.expectedVersion);
      if (row.status !== "OPEN" || n > cents(row.outstandingUsd) || n > (await balance(tx, partnerId)).available) fail("RECOVERY_UNAVAILABLE", "Choose an amount within the recovery debt and unreserved wallet funds.");
      const op = await operation(tx, { partnerId, action: "RECOVERY_APPLIED", requestId: input.requestId, fields, actorId, sourceType: "WALLET_RECOVERY", sourceId: row.id, reason: note }, [{ account: "WALLET", currency: "USD", amount: -n }, { account: "RECOVERY", currency: "USD", amount: n }]);
      if (row.debtLedgerEntryId) {
        const debt = await tx.ledgerEntry.findUniqueOrThrow({ where: { id: row.debtLedgerEntryId } });
        const remainingDebt = cents(row.debtAmount, true) - cents(row.settledDebtAmount, true);
        const paid = n === cents(row.outstandingUsd) ? remainingDebt : min(convert(n, "1.00000000", row.debtUnitsPerUsd.toFixed(8)), remainingDebt);
        if (paid > 0n) await postLedgerEntry(tx, { data: { partnerCompanyId: partnerId, bookingId: debt.bookingId, currencyCode: debt.currencyCode, signedAmount: money(-paid), type: "WALLET_RECOVERY_PAYMENT", sourceEntityType: "FINANCIAL_OPERATION", sourceEntityId: op.id, origin: "PLATFORM_ADMIN", createdByUserId: actorId, postedAt: new Date(), idempotencyKey: `wallet:${op.id}:payment`, memo: note.slice(0, 500) } });
        await tx.walletRecoveryCase.update({ where: { id: row.id }, data: { settledDebtAmount: { increment: money(paid) }, version: { increment: 1 } } });
      }
      const remaining = cents(row.outstandingUsd) - n;
      await tx.walletRecoveryCase.update({ where: { id: row.id }, data: { outstandingUsd: money(remaining), recoveredUsd: { increment: money(n) }, status: remaining === 0n ? "RESOLVED" : "OPEN", version: { increment: 1 } } }); return op;
}

export async function autoAllocateAvailableToRecovery(
  tx: WalletTx,
  partnerId: string,
  actorId: string,
  triggerReason: string
): Promise<Array<{ caseId: string; amount: string; operationId: string }>> {
  let available = (await balance(tx, partnerId)).available;
  if (available <= 0n) return [];

  const openCases = await tx.walletRecoveryCase.findMany({
    where: { partnerCompanyId: partnerId, status: "OPEN" },
    orderBy: { createdAt: "asc" },
  });
  if (!openCases.length) return [];

  const allocations: Array<{ caseId: string; amount: string; operationId: string }> = [];

  for (const row of openCases) {
    if (available <= 0n) break;
    const outstanding = cents(row.outstandingUsd);
    if (outstanding <= 0n) continue;

    const toApply = min(available, outstanding);
    if (toApply <= 0n) continue;

    const op = await applyRecoveryInTransaction(tx, partnerId, actorId, row.id, {
      requestId: newId(),
      expectedVersion: row.version,
      amount: money(toApply),
      reason: `Automatic allocation to recovery debt: ${triggerReason}`,
    });

    const remainingDebt = outstanding - toApply;
    allocations.push({ caseId: row.id, amount: money(toApply), operationId: op.id });
    available -= toApply;

    await notify(
      tx,
      partnerId,
      row.id,
      "Recovery debt payment applied",
      `Automatic allocation: ${money(toApply)} USD was applied to open recovery case (${row.sourceKey}). Remaining recovery debt: ${money(remainingDebt)} USD.`
    );
  }

  return allocations;
}

export type TourSettlementResult = {
  totalEarned: string;
  debtOffset: string;
  walletDeposited: string;
  walletUsd: string;
  status: "DEBT_OFFSET_ONLY" | "PARTIAL_OFFSET_AND_WALLET" | "WALLET_DEPOSIT_ONLY";
  operationId: string | null;
};

export async function settleTourExcessEarnings(tx: WalletTx, input: import("./booking-earnings.js").EarningsInput): Promise<TourSettlementResult> {
  return (await import("./booking-earnings.js")).reconcileTourEarnings(tx, input);
}

type SweepResult = { sweptCredits: number; totalSweptUsd: string; partnerId: string; skipped: { currency: string; reason: string }[] };
function sweepIdentity(requestId: string, scope: string) {
  const h = digest(`${uuid(requestId)}:${scope}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
/** Same eligibility, source allocations and journal bridge as the regular Wallet transfer. */
export async function sweepPartnerCommercialCredits(tx: WalletTx, partnerCompanyId: string, actorId: string, requestId: string): Promise<SweepResult> {
  const auditId = sweepIdentity(requestId, partnerCompanyId);
  const saved = await tx.administrativeAuditEvent.findUnique({ where: { id: auditId } });
  if (saved) {
    if (saved.action !== "FINANCE_CREDIT_SWEEP_COMPLETED" || saved.actorId !== actorId || saved.partnerCompanyId !== partnerCompanyId) fail("REQUEST_REUSED", "This request identifier belongs to a different operation.");
    return JSON.parse(saved.detail!).result as SweepResult;
  }
  await assertOutgoing(tx, partnerCompanyId);
  const totals = await tx.ledgerDailyTotal.groupBy({ by: ["currencyCode"], where: { partnerCompanyId }, _sum: { signedAmount: true }, orderBy: { currencyCode: "asc" } });
  const result: SweepResult = { sweptCredits: 0, totalSweptUsd: "0.00", partnerId: partnerCompanyId, skipped: [] };
  let total = 0n;
  for (const row of totals) {
    if (!row._sum.signedAmount?.lt(0)) continue;
    const currency = row.currencyCode.trim(), available = await financeEligibility(tx, partnerCompanyId, currency);
    if (!available.eligible) { result.skipped.push({ currency, reason: "FINANCE_UNAVAILABLE" }); continue; }
    if (!await tx.settlementCurrency.findFirst({ where: { code: currency, isEnabled: true } })) { result.skipped.push({ currency, reason: "INVALID_CURRENCY" }); continue; }
    let conversion: Awaited<ReturnType<typeof fx>>;
    try { conversion = await fx(tx, currency); } catch (error) {
      if ((error as { code?: string }).code !== "FX_UNAVAILABLE") throw error;
      result.skipped.push({ currency, reason: "FX_UNAVAILABLE" }); continue;
    }
    const usd = toUsd(available.eligible, conversion.unitsPerUsd);
    if (!usd) { result.skipped.push({ currency, reason: "AMOUNT_TOO_SMALL" }); continue; }
    const id = sweepIdentity(requestId, `${partnerCompanyId}:${currency}`);
    await transferCredit(tx, partnerCompanyId, actorId, id, id, { currency, amount: money(available.eligible), usd: money(usd), fx: conversion }, [requestId, partnerCompanyId, currency]);
    total += usd; result.sweptCredits++;
  }
  result.totalSweptUsd = money(total);
  await tx.administrativeAuditEvent.create({ data: { id: auditId, actorId, partnerCompanyId, category: "FINANCE", entityType: "PARTNER_COMPANY", entityId: partnerCompanyId, action: "FINANCE_CREDIT_SWEEP_COMPLETED", detail: JSON.stringify({ requestId, result }) } });
  return result;
}
export async function sweepAllCommercialCredits(actorId: string, requestId: string) {
  uuid(requestId);
  // Persist the selected companies once. A retry never sweeps newly-arrived credits.
  const partnerIds = await walletTransaction("global", async tx => {
    const old = await tx.administrativeAuditEvent.findUnique({ where: { id: requestId } });
    if (old) {
      if (old.action !== "FINANCE_CREDIT_SWEEP_STARTED" || old.actorId !== actorId) fail("REQUEST_REUSED", "This request identifier belongs to a different operation.");
      return JSON.parse(old.detail!).partnerIds as string[];
    }
    const rows = await tx.ledgerDailyTotal.groupBy({ by: ["partnerCompanyId", "currencyCode"], _sum: { signedAmount: true }, having: { signedAmount: { _sum: { lt: 0 } } } });
    const ids = [...new Set(rows.map(r => r.partnerCompanyId))].sort();
    await tx.administrativeAuditEvent.create({ data: { id: requestId, actorId, category: "FINANCE", entityType: "FINANCE_SWEEP", entityId: requestId, action: "FINANCE_CREDIT_SWEEP_STARTED", detail: JSON.stringify({ partnerIds: ids }) } });
    return ids;
  });
  const details: SweepResult[] = [], failures: { partnerId: string; reason: string }[] = [];
  for (const partnerId of partnerIds) {
    try { details.push(await walletTransaction(partnerId, tx => sweepPartnerCommercialCredits(tx, partnerId, actorId, requestId))); }
    catch (error) {
      const code = (error as { code?: string }).code;
      if (!["FUNDS_RESTRICTED", "NOT_FOUND"].includes(code ?? "")) throw error;
      failures.push({ partnerId, reason: code! });
    }
  }
  return { partnersSweptCount: details.filter(r => r.sweptCredits > 0).length, totalSweptUsd: money(details.reduce((n, r) => n + cents(r.totalSweptUsd, true), 0n)), details, failures };
}
