import { recoverFunds, type TourSettlementResult } from "./wallet-finance.js";
import { balance, cents, fail, max, money, newId, notify, operation, signedCents, toUsd, type WalletTx } from "./wallet-core.js";
import { postLedgerEntry } from "../finance/ledger-posting.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";

export type EarningsInput = {
  bookingId: string; partnerCompanyId: string; currencyCode: string; excessMinor: bigint;
  creditLedgerEntryId?: string | null; officialReference: string; actorId: string | null;
  sourceKey?: string; now?: Date;
};

/** Reconcile a target, rather than crediting the same expected earnings twice. Caller holds the company finance lock. */
export async function reconcileTourEarnings(tx: WalletTx, input: EarningsInput): Promise<TourSettlementResult> {
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: input.bookingId }, include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
  if (booking.partnerCompanyId !== input.partnerCompanyId) fail("INVALID_BOOKING", "The booking does not belong to this partner.");
  const snapshot = effectiveCommercialSnapshot(booking);
  if (!snapshot || snapshot.settlementCurrencyCode.trim() !== input.currencyCode) fail("EARNINGS_CURRENCY", "The confirmed booking currency is required.");
  const actor = input.actorId ?? booking.updatedByUserId ?? booking.createdByUserId;
  await tx.partnerWallet.upsert({ where: { partnerCompanyId: input.partnerCompanyId }, create: { partnerCompanyId: input.partnerCompanyId }, update: {} });
  // Read prior automatic transfers at their frozen rate, including the previous implementation.
  const prior = await tx.financialOperation.findMany({ where: { partnerCompanyId: input.partnerCompanyId,
    sourceType: "BOOKING", sourceId: input.bookingId, action: { in: ["COMMERCIAL_SETTLEMENT_CREDIT", "TOUR_EARNINGS_CORRECTED"] } }, orderBy: { createdAt: "asc" }, select: { id: true, details: true } });
  const legacy = prior.filter(row => (row.details as { settlementType?: string })?.settlementType === "AUTO_TOUR_COMPLETION");
  if (legacy.length && await tx.financeAllocation.count({ where: { operationId: { in: legacy.map(row => row.id) }, sourceType: "OFFSET", state: "CONSUMED" } }))
    fail("LEGACY_SETTLEMENT_REVIEW", "This booking previously offset another Finance debt. Admin must review that allocation before correcting its collection.");
  const [legacyAmounts, changes] = await Promise.all([
    tx.financeAllocation.aggregate({ where: { operationId: { in: legacy.map(row => row.id) }, sourceType: "TRANSFER", state: "CONSUMED" }, _sum: { amount: true } }),
    tx.ledgerEntry.aggregate({ where: { bookingId: input.bookingId, currencyCode: input.currencyCode, sourceEntityType: "AUTO_TOUR_EARNINGS" }, _sum: { signedAmount: true } }),
  ]);
  const current = signedCents(legacyAmounts._sum.amount ?? "0") + signedCents(changes._sum.signedAmount ?? "0");
  const frozen = prior.map(row => (row.details as { fx?: { unitsPerUsd?: string } })?.fx?.unitsPerUsd).find(Boolean)
    ?? snapshot.unitsPerUsd.toFixed(8);
  const target = max(input.excessMinor, 0n), delta = target - current;
  const targetUsd = toUsd(target, frozen), usdDelta = targetUsd - toUsd(current, frozen);
  const result = (id: string | null): TourSettlementResult => ({ totalEarned: money(target), debtOffset: "0.00",
    walletDeposited: money(target), walletUsd: money(targetUsd), status: "WALLET_DEPOSIT_ONLY", operationId: id });
  if (!delta || current === 0n && targetUsd === 0n) return result(null);
  const key = `tour-earnings:${input.bookingId}:${input.sourceKey ?? `completion-${booking.settlementGeneration}`}`;
  const at = input.now ?? new Date();
  let op;
  if (delta > 0n) {
    const credit = input.creditLedgerEntryId ? await tx.ledgerEntry.findUnique({ where: { id: input.creditLedgerEntryId } })
      : await tx.ledgerEntry.findFirst({ where: { bookingId: input.bookingId, currencyCode: input.currencyCode,
        signedAmount: { lt: 0 }, reversal: null, type: { in: ["PARTNER_CREDIT", "COLLECTION_RECONCILIATION"] } }, orderBy: { postedAt: "desc" } });
    if (!credit || credit.bookingId !== input.bookingId || credit.partnerCompanyId !== input.partnerCompanyId || !credit.signedAmount.lt(0)) fail("EARNINGS_CREDIT", "A recognized collection credit is required.");
    const lines = input.currencyCode === "USD"
      ? [{ account: "FINANCE_CLEARING", currency: "USD", amount: -delta }, { account: "WALLET", currency: "USD", amount: usdDelta }]
      : [{ account: "FINANCE_CLEARING", currency: input.currencyCode, amount: -delta }, { account: "FX_CLEARING", currency: input.currencyCode, amount: delta },
        { account: "FX_CLEARING", currency: "USD", amount: -usdDelta }, { account: "WALLET", currency: "USD", amount: usdDelta }];
    op = await operation(tx, { partnerId: input.partnerCompanyId, action: "COMMERCIAL_SETTLEMENT_CREDIT", requestId: newId(),
      fields: [key, money(target), money(targetUsd)], businessKey: key, actorId: actor, sourceType: "BOOKING", sourceId: input.bookingId,
      reason: `Completed tour earnings for ${input.officialReference}`, details: { bookingId: input.bookingId, amount: money(delta), usd: money(usdDelta),
        fx: { unitsPerUsd: frozen }, settlementType: "RECONCILABLE_TOUR_COMPLETION" } }, lines);
    await tx.financeAllocation.create({ data: { partnerCompanyId: input.partnerCompanyId, sourceLedgerEntryId: credit.id,
      currencyCode: input.currencyCode, amount: money(delta), sourceType: "TRANSFER", sourceId: op.id,
      actorId: actor, state: "CONSUMED", operationId: op.id, reason: `Completed tour earnings for ${input.officialReference}` } });
  } else {
    if (usdDelta < 0n) await recoverFunds(tx, input.partnerCompanyId, key, -usdDelta, actor,
      `Collection correction for ${input.officialReference}; previously credited earnings adjusted`);
    const lines = input.currencyCode === "USD"
      ? [{ account: "FINANCE_CLEARING", currency: "USD", amount: -delta }, { account: "OFFLINE_CLEARING", currency: "USD", amount: usdDelta }]
      : [{ account: "FINANCE_CLEARING", currency: input.currencyCode, amount: -delta }, { account: "FX_CLEARING", currency: input.currencyCode, amount: delta },
        { account: "FX_CLEARING", currency: "USD", amount: -usdDelta }, { account: "OFFLINE_CLEARING", currency: "USD", amount: usdDelta }];
    op = await operation(tx, { partnerId: input.partnerCompanyId, action: "TOUR_EARNINGS_CORRECTED", requestId: newId(),
      fields: [key, money(target), money(targetUsd)], businessKey: `${key}:journal`, actorId: actor, sourceType: "BOOKING", sourceId: input.bookingId,
      reason: `Collection correction for ${input.officialReference}`, details: { bookingId: input.bookingId, amount: money(delta), usd: money(usdDelta),
        fx: { unitsPerUsd: frozen }, settlementType: "RECONCILABLE_TOUR_COMPLETION" } }, lines);
  }
  await postLedgerEntry(tx, { data: { partnerCompanyId: input.partnerCompanyId, bookingId: input.bookingId,
    currencyCode: input.currencyCode, signedAmount: money(delta), type: delta > 0n ? "FINANCE_TO_WALLET" : "WALLET_SETTLEMENT_CORRECTION",
    sourceEntityType: "AUTO_TOUR_EARNINGS", sourceEntityId: op.id, origin: "SYSTEM", createdByUserId: null,
    postedAt: at, idempotencyKey: `${key}:ledger`, memo: `Automatic earnings reconciled for ${input.officialReference}` } });
  await notify(tx, input.partnerCompanyId, op.id, delta > 0n ? "Money added to wallet" : "Wallet collection corrected",
    `Booking ${input.officialReference}: wallet earnings adjusted by ${money(usdDelta)} USD.`);
  await notify(tx, input.partnerCompanyId, op.id, delta > 0n ? "Money added to wallet" : "Wallet collection corrected",
    `Booking ${input.officialReference}: wallet earnings adjusted by ${money(usdDelta)} USD.`, true);
  return result(op.id);
}

/** Only credits from this correction repay its related recoveries; future top-ups are never swept. */
export async function applyCorrectionRecoveryCredits(tx: WalletTx, bookingId: string, partnerId: string, actorId: string, limit: bigint) {
  if (limit <= 0n) return;
  const rows = await tx.walletRecoveryCase.findMany({ where: { partnerCompanyId: partnerId, status: "OPEN", OR: [
    { sourceKey: { startsWith: `tour-earnings:${bookingId}:` } }, { sourceKey: { startsWith: `booking-wallet:${bookingId}:` } },
  ] }, orderBy: { createdAt: "asc" } });
  for (const row of rows) {
    const amount = [limit, cents(row.outstandingUsd), max((await balance(tx, partnerId)).available, 0n)].reduce((a, b) => a < b ? a : b);
    if (!amount) continue;
    const { applyRecoveryInTransaction } = await import("./wallet-finance.js");
    await applyRecoveryInTransaction(tx, partnerId, actorId, row.id, { requestId: newId(), expectedVersion: row.version,
      amount: money(amount), reason: "Restored collection credit applied to its booking correction recovery" });
    limit -= amount;
    if (!limit) break;
  }
}
