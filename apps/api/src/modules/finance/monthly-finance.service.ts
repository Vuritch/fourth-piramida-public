import { randomUUID } from "node:crypto";
import { financeMonth, financePeriod, type FinancePeriodInput } from "@fourth-piramida/access";
import { database, databaseSchemaSql as s } from "../../database.js";
import { getDueProjection } from "./partner-payment-terms.service.js";
import { postMonthlyLedgerEntries } from "./ledger-posting.js";
import { balance, cents, signedCents, money, min, max, operation, walletTransaction, toUsd, event, retryableFinancialConflict, type WalletTx } from "../wallet/wallet-core.js";
import { financeEligibility } from "../wallet/wallet-finance.js";

type Bucket = { ledgerEntryId: string; bookingId: string | null; remaining: string; postedAt: Date; currencyCode: string; type: string };
export type MonthlyOverdue = { id: string; billingMonth: string; currencyCode: string; amount: string; amountUsd: string; remainingUsd: string; remainingOriginal: string; unitsPerUsd: string };

async function openBuckets(tx: WalletTx, partnerId: string, allowRebuild = true): Promise<Bucket[]> {
  const { dues } = await getDueProjection(tx, partnerId);
  const items = dues.flatMap(account => account.items.map(item => ({ ...item, currencyCode: account.currencyCode })));
  const result: Bucket[] = [];
  let hasMissingSource = false;
  // Only outstanding sources need their dates/types, never the settled history.
  for (let offset = 0; offset < items.length; offset += 500) {
    const batch = items.slice(offset, offset + 500);
    const rows = await tx.ledgerEntry.findMany({ where: { partnerCompanyId: partnerId, id: { in: batch.map(item => item.ledgerEntryId) } },
      select: { id: true, bookingId: true, postedAt: true, type: true } });
    const byId = new Map(rows.map(row => [row.id, row]));
    for (const item of batch) {
      const source = byId.get(item.ledgerEntryId);
      if (!source) {
        hasMissingSource = true;
        console.warn(`[monthly-finance] Missing source ledger entry ${item.ledgerEntryId} for partner ${partnerId}`);
        continue;
      }
      result.push({ ledgerEntryId: source.id, bookingId: source.bookingId, remaining: item.remainingAmount, postedAt: source.postedAt, currencyCode: item.currencyCode, type: source.type });
    }
  }
  if (hasMissingSource) {
    if (allowRebuild) {
      await tx.partnerDueState.update({ where: { partnerCompanyId: partnerId }, data: { requiresRebuild: true } });
      return openBuckets(tx, partnerId, false);
    }
    throw new Error("MONTHLY_RECONCILIATION_REQUIRED: Inconsistent source ledger entry detected.");
  }
  return result;
}

export class MonthlyFxRequiredError extends Error {
  constructor(readonly currency: string) { super(`MONTHLY_FX_REQUIRED: Confirm a general ${currency} FX rate before retrying settlement.`); }
}
export async function generalSettlementRate(tx: WalletTx, currency: string) {
  if (currency === "USD") return { unitsPerUsd: "1.00000000", versionId: null as string | null };
  const at = new Date();
  const rate = await tx.commercialFxRate.findFirst({ where: { currencyCode: currency, effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }] }, orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }] });
  if (!rate) throw new MonthlyFxRequiredError(currency);
  return { unitsPerUsd: rate.unitsPerUsd.toFixed(8), versionId: rate.id };
}

export async function monthlyOverdue(tx: WalletTx, partnerId: string): Promise<MonthlyOverdue[]> {
  const rows = await tx.$queryRawUnsafe<Omit<MonthlyOverdue, "remainingOriginal">[]>(`SELECT id,billing_month "billingMonth",currency_code "currencyCode",
    amount::text amount,amount_usd::text "amountUsd",remaining_overdue_usd::text "remainingUsd",units_per_usd::text "unitsPerUsd"
    FROM ${s}.monthly_finance_settlements WHERE partner_company_id=$1::uuid AND remaining_overdue_usd>0 ORDER BY billing_month,currency_code,id`, partnerId);
  return rows.map(row => ({ ...row, remainingOriginal: cents(row.remainingUsd, true) === cents(row.amountUsd, true) ? row.amount :
    money(cents(row.amount, true) * cents(row.remainingUsd, true) / max(cents(row.amountUsd, true), 1n)) }));
}

export async function monthlyFinanceSummary(partnerId: string, input: FinancePeriodInput = {}, now = new Date()) {
  const period = financePeriod(input, now);
  for (let attempt = 0; ; attempt++) try { return await database.$transaction(async tx => {
    const [buckets, overdue, cash, partner, settlements] = await Promise.all([
      openBuckets(tx, partnerId), monthlyOverdue(tx, partnerId), balance(tx, partnerId),
      tx.partnerCompany.findUniqueOrThrow({ where: { id: partnerId }, select: { negativeWalletWarningEnabled: true } }),
      tx.$queryRawUnsafe<{ id: string; billingMonth: string; currencyCode: string; amount: string; amountUsd: string; unitsPerUsd: string | null; initialOverdueUsd: string | null; remainingOverdueUsd: string | null; createdAt: Date }[]>(
        `SELECT id,billing_month "billingMonth",currency_code "currencyCode",amount::text amount,amount_usd::text "amountUsd",units_per_usd::text "unitsPerUsd",initial_overdue_usd::text "initialOverdueUsd",remaining_overdue_usd::text "remainingOverdueUsd",created_at "createdAt" FROM ${s}.monthly_finance_settlements WHERE partner_company_id=$1::uuid ORDER BY billing_month DESC,currency_code`, partnerId),
    ]);
    const selected = buckets.filter(b => (!period.from || b.postedAt >= period.from) && (!period.to || b.postedAt < period.to));
    const current = buckets.filter(b => financeMonth(b.postedAt) === period.currentMonth);
    const pending = new Map<string,bigint>();
    for(const b of buckets)if(financeMonth(b.postedAt)<period.currentMonth){const key=`${financeMonth(b.postedAt)}:${b.currencyCode}`;pending.set(key,(pending.get(key)??0n)+cents(b.remaining));}
    const pendingClose=[...pending].sort().map(([key,amount])=>({billingMonth:key.slice(0,7),currencyCode:key.slice(8),amount:money(amount)}));
    const summarize = async (items: Bucket[]) => {
      const map = new Map<string, bigint>(); for (const b of items) map.set(b.currencyCode, (map.get(b.currencyCode) ?? 0n) + cents(b.remaining));
      let total = 0n; const currencies = [], missingRates: string[] = [];
      for (const [currencyCode, amount] of [...map].sort()) {
        try {
          const fx = await generalSettlementRate(tx, currencyCode);
          const usd = toUsd(amount, fx.unitsPerUsd); total += usd;
          currencies.push({ currencyCode, amount: money(amount), amountUsd: money(usd), unitsPerUsd: fx.unitsPerUsd });
        } catch (error) {
          if (!(error instanceof MonthlyFxRequiredError)) throw error;
          missingRates.push(currencyCode);
          currencies.push({ currencyCode, amount: money(amount), amountUsd: null, unitsPerUsd: null });
        }
      }
      return { amountUsd: missingRates.length ? null : money(total), convertedAmountUsd: money(total), missingRates, currencies };
    };
    const balances = await tx.ledgerDailyTotal.groupBy({ by: ["currencyCode"], where: { partnerCompanyId: partnerId }, _sum: { signedAmount: true } });
    const financeCredits = [];
    for (const row of balances) if (row._sum.signedAmount?.lt(0)) {
      const credit = -signedCents(row._sum.signedAmount.toFixed(2)), eligible = (await financeEligibility(tx, partnerId, row.currencyCode)).eligible;
      financeCredits.push({ currencyCode: row.currencyCode, amount: money(credit), eligible: money(eligible), unavailable: money(credit - eligible) });
    }
    return { calendar: "Africa/Cairo" as const, activityAttribution: "SOURCE_BILLING_MONTH" as const,
      period, currentMonth: period.currentMonth, selected: await summarize(selected), current: await summarize(current), financeCredits,
      overdueUsd: money(overdue.reduce((n, r) => n + cents(r.remainingUsd), 0n)), overdue, settlements, pendingClose,
      walletUsd: money(cash.total), reservedWalletUsd: money(cash.reserved), warningEnabled: partner.negativeWalletWarningEnabled,
      warningActive: partner.negativeWalletWarningEnabled && cash.total < 0n };
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
  } catch (error) { if (attempt >= 2 || !retryableFinancialConflict(error)) throw error; }
}

/** Read-only preview: no schema changes, payments, holds, or activation. */
export async function previewMonthlyCutover(partnerId: string, now = new Date()) {
  return database.$transaction(async tx => {
    const [buckets, cash, captured, holds, proofs, recoveries] = await Promise.all([
      openBuckets(tx, partnerId), balance(tx, partnerId),
      tx.bookingWalletFunding.count({ where: { partnerCompanyId: partnerId, capturedUsd: { gt: 0 } } }),
      tx.walletReservation.count({ where: { partnerCompanyId: partnerId, status: "ACTIVE", sourceType: { in: ["BOOKING", "AMENDMENT"] } } }),
      tx.partnerPaymentRequest.count({ where: { partnerCompanyId: partnerId, status: "PENDING_REVIEW" } }),
      tx.walletRecoveryCase.count({ where: { partnerCompanyId: partnerId, status: "OPEN" } }),
    ]);
    return { partnerId, currentMonth: financeMonth(now), walletUsd: money(cash.total), capturedBookings: captured, uncapturedHolds: holds,
      pendingProofsForWalletReview: proofs, existingRecoveryCases: recoveries,
      olderFinance: buckets.filter(b => financeMonth(b.postedAt) < financeMonth(now)),
      blocking: [...buckets.filter(b => b.type === "WALLET_RECOVERY_DEBT").map(b => b.ledgerEntryId),...(cash.total<0n?["EXISTING_WALLET_DEFICIT_REQUIRES_RECONCILIATION"]:[]),...(recoveries?["EXISTING_RECOVERY_REQUIRES_RECONCILIATION"]:[])] };
  }, { isolationLevel: "RepeatableRead" });
}

export async function closePartnerFinanceMonth(partnerId: string, billingMonth: string, currencyCode: string, now = new Date()) {
  if (billingMonth >= financeMonth(now)) throw new Error("Only a finished calendar month can be closed.");
  financePeriod({ period: "MONTH", month: billingMonth }, now);
  return walletTransaction(partnerId, async tx => {
    const previous = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM ${s}.monthly_finance_settlements WHERE partner_company_id=$1::uuid AND billing_month=$2 AND currency_code=$3`, partnerId, billingMonth, currencyCode);
    if (previous.length) return { id: previous[0]!.id, existing: true };
    const buckets = (await openBuckets(tx, partnerId)).filter(b => financeMonth(b.postedAt) === billingMonth && b.currencyCode === currencyCode);
    if (!buckets.length) return { id: null, existing: false };
    if (buckets.some(b => b.type === "WALLET_RECOVERY_DEBT")) throw new Error("MONTHLY_RECONCILIATION_REQUIRED: Existing recovery debt needs review before transfer.");
    const amount = buckets.reduce((n, b) => n + cents(b.remaining), 0n), fx = await generalSettlementRate(tx, currencyCode), usd = toUsd(amount, fx.unitsPerUsd);
    const before = await balance(tx, partnerId);
    // Bank withdrawals already promised these funds. Keep this bill in Finance
    // until the hold is resolved; the worker retries without creating a partial bill.
    if (before.reserved > 0n && before.total - usd < before.reserved) {
      return { id: null, existing: false, deferred: "PAYOUT_FUNDS_RESERVED" as const };
    }
    const unpaid = min(usd, max(usd - max(before.total, 0n), 0n)), id = randomUUID();
    const lines = currencyCode === "USD" ? [{ account: "WALLET", currency: "USD", amount: -usd }, { account: "FINANCE_CLEARING", currency: "USD", amount: usd }] :
      [{ account: "WALLET", currency: "USD", amount: -usd }, { account: "FX_CLEARING", currency: "USD", amount: usd }, { account: "FX_CLEARING", currency: currencyCode, amount: -amount }, { account: "FINANCE_CLEARING", currency: currencyCode, amount }];
    if (usd === 0n) throw new Error("MONTHLY_AMOUNT_TOO_SMALL: Review the conversion rounding before settlement.");
    const op = await operation(tx, { partnerId, action: "MONTHLY_FINANCE_TRANSFER", requestId: id,
      businessKey: `monthly:${partnerId}:${currencyCode}:${billingMonth}`, fields: [billingMonth,currencyCode,money(amount),fx], actorId: null,
      sourceType: "MONTHLY_FINANCE", sourceId: id, reason: `Finance for ${billingMonth} transferred to Wallet`,
      details: { billingMonth, currencyCode, amount: money(amount), usd: money(usd), fx, unpaidUsd: money(unpaid), settlementType: "MONTH_END" } }, lines);
    await tx.$executeRawUnsafe(`INSERT INTO ${s}.monthly_finance_settlements
      (id,partner_company_id,billing_month,currency_code,amount,amount_usd,units_per_usd,fx_version_id,operation_id,initial_overdue_usd,remaining_overdue_usd)
      VALUES ($1::uuid,$2::uuid,$3,$4,$5::numeric,$6::numeric,$7::numeric,$8::uuid,$9::uuid,$10::numeric,$10::numeric)`,
      id,partnerId,billingMonth,currencyCode,money(amount),money(usd),fx.unitsPerUsd,fx.versionId,op.id,money(unpaid));
    for (let offset = 0; offset < buckets.length; offset += 500) {
      const batch = buckets.slice(offset, offset + 500).map(bucket => ({ ...bucket, transferId: randomUUID() }));
      await postMonthlyLedgerEntries(tx, batch.map(bucket => ({ id: bucket.transferId, partnerCompanyId: partnerId, bookingId: bucket.bookingId, currencyCode,
        signedAmount: money(-cents(bucket.remaining)), type: "MONTHLY_WALLET_TRANSFER", sourceEntityType: "MONTHLY_FINANCE", sourceEntityId: id,
        origin: "SYSTEM", postedAt: now, idempotencyKey: `monthly:${id}:${bucket.ledgerEntryId}`, memo: `Finance ${billingMonth} transferred to Wallet; not an additional payment` })));
      await tx.$executeRawUnsafe(`INSERT INTO ${s}.monthly_finance_sources (settlement_id,ledger_entry_id,transfer_entry_id,amount)
        SELECT $1::uuid,(r->>'ledgerEntryId')::uuid,(r->>'transferId')::uuid,(r->>'remaining')::numeric FROM jsonb_array_elements($2::jsonb) r`, id, JSON.stringify(batch));
    }
    return { id, existing: false, amount: money(amount), usd: money(usd), overdueUsd: money(unpaid) };
  }, { timeoutMs: 60_000 });
}

export async function runMonthlyFinance(now = new Date(), onlyPartnerId?: string) {
  const currentMonth = financeMonth(now), failures: { partnerId: string; month?: string; currency?: string; error: string }[] = [];
  const deferred = new Set<string>();
  let closed = 0, after: string | undefined;
  while (true) {
    const partners = await database.partnerCompany.findMany({ where: { ...(onlyPartnerId ? { id: onlyPartnerId } : {}) }, select: { id: true }, orderBy: { id: "asc" }, take: 50, ...(after ? { cursor: { id: after }, skip: 1 } : {}) });
    for (const partner of partners) {
      try {
        const status = await database.monthlyFinanceCutover.findUnique({ where: { partnerCompanyId: partner.id } });
        if (status?.completedAt && financeMonth(status.completedAt) === currentMonth) {
          const pastBoundary = financePeriod({ period: "MONTH", month: currentMonth }, now).from!;
          const pastBuckets = await database.$transaction(tx => openBuckets(tx, partner.id), { isolationLevel: "RepeatableRead", timeout: 30000 });
          const hasPastUnclosed = pastBuckets.some(b => b.postedAt < pastBoundary && cents(b.remaining) > 0n);
          if (!hasPastUnclosed) continue;
        }
        await walletTransaction(partner.id, async tx => {
          const initialized = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT partner_company_id id FROM ${s}.monthly_finance_cutovers WHERE partner_company_id=$1::uuid`, partner.id);
          if (initialized.length) return;
          const opening = await balance(tx,partner.id);
          const legacyRecovery = await tx.walletRecoveryCase.count({where:{partnerCompanyId:partner.id,status:"OPEN"}});
          if(opening.total<0n || legacyRecovery) throw new Error("MONTHLY_RECONCILIATION_REQUIRED: Reconcile the existing Wallet deficit/recovery before converting older Finance. No duplicate debit was posted.");
          const funding = await tx.bookingWalletFunding.findMany({ where: { partnerCompanyId: partner.id, source: "WALLET", capturedUsd: 0 } });
          for (const row of funding) {
            const holds = await tx.walletReservation.findMany({ where: { partnerCompanyId: partner.id, sourceId: row.bookingId, status: "ACTIVE", sourceType: "BOOKING" } });
            for (const hold of holds) {
              await tx.walletReservation.update({ where: { id: hold.id }, data: { status: "RELEASED", version: { increment: 1 } } });
              await tx.walletReservationEvent.create({ data: { reservationId: hold.id, action: "RELEASE", beforeAmount: hold.amount, afterAmount: "0.00", reason: "Monthly billing cutover" } });
            }
            await tx.bookingWalletFunding.update({ where: { bookingId: row.bookingId }, data: { source: "ACCOUNT", version: { increment: 1 } } });
          }
          await tx.$executeRawUnsafe(`INSERT INTO ${s}.monthly_finance_cutovers (partner_company_id) VALUES ($1::uuid)`, partner.id);
          await event(tx, partner.id, "PARTNER_COMPANY", partner.id, "MONTHLY_BILLING_CUTOVER", null, "Current-month billing enabled; captured funding and historical evidence preserved");
        });
        const buckets = await database.$transaction(tx => openBuckets(tx, partner.id), { isolationLevel: "RepeatableRead", timeout: 60000 });
        const keys = [...new Set(buckets.filter(b => financeMonth(b.postedAt) < currentMonth).map(b => `${financeMonth(b.postedAt)}:${b.currencyCode}`))].sort();
        for (const key of keys) {
          const [month,currency] = key.split(":") as [string,string];
          try {
            const result = await closePartnerFinanceMonth(partner.id,month,currency,now);
            if (result.id && !result.existing) closed++;
            if (result.deferred) deferred.add(partner.id);
          }
          catch (e) { failures.push({ partnerId: partner.id,month,currency,error: e instanceof Error ? e.message : "Settlement failed" }); }
        }
        if (!deferred.has(partner.id) && !failures.some(f => f.partnerId === partner.id)) await database.$executeRawUnsafe(`UPDATE ${s}.monthly_finance_cutovers SET completed_at=$2 WHERE partner_company_id=$1::uuid`, partner.id,now);
      } catch (e) { failures.push({ partnerId: partner.id,error: e instanceof Error ? e.message : "Cutover failed" }); }
    }
    if (partners.length < 50) break; after = partners.at(-1)!.id;
  }
  return { closed, failures, deferredPartners: [...deferred] };
}
