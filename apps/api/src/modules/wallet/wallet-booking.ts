import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";
import { postLedgerEntry } from "../finance/ledger-posting.js";
import { balance, notify, convert, cents, fail, lockPartnerFinance, max, min, money, newId, operation, reserve, signedCents, toUsd, walletInstalled, type WalletTx } from "./wallet-core.js";

export async function lockBookingFinance(tx: WalletTx, bookingId: string) {
  const row = await tx.booking.findUnique({ where: { id: bookingId }, select: { partnerCompanyId: true } });
  if (row) await lockPartnerFinance(tx, row.partnerCompanyId);
}
export async function submitWalletFunding(tx: WalletTx, bookingId: string, partnerId: string, amount: string, actorId: string, requestedSource?: "ACCOUNT" | "WALLET") {
  if (!await walletInstalled(tx)) { if (requestedSource === "WALLET") fail("WALLET_SETUP_REQUIRED", "Wallet setup is awaiting the approved database migration."); return; }
  const old = await tx.bookingWalletFunding.findUnique({ where: { bookingId } });
  if (old && cents(old.capturedUsd, true) > 0n) return;
  if (old) {
    await reserve(tx, partnerId, "BOOKING", bookingId, 0n, actorId, "Uncaptured booking funding moved to monthly Finance");
    await tx.bookingWalletFunding.update({ where: { bookingId }, data: { source: "ACCOUNT", version: { increment: 1 } } });
  }
  // Monthly submissions never reserve cash or depend on warning/legacy policy.
}
export async function adjustWalletBooking(tx: WalletTx, bookingId: string, amount: string, actorId: string) {
  if (!await walletInstalled(tx)) return;
  const row = await tx.bookingWalletFunding.findUnique({ where: { bookingId } });
  if (row) await submitWalletFunding(tx,bookingId,row.partnerCompanyId,amount,actorId,"ACCOUNT");
}
export async function releaseWalletBooking(tx: WalletTx, bookingId: string, actorId: string | null, note: string) {
  if (!await walletInstalled(tx)) return;
  const row = await tx.bookingWalletFunding.findUnique({ where: { bookingId } });
  if (row) await reserve(tx, row.partnerCompanyId, "BOOKING", bookingId, 0n, actorId, note);
}
export async function confirmWalletBooking(tx: WalletTx, bookingId: string, amount: string, actorId: string) {
  if (!await walletInstalled(tx)) return;
  const row = await tx.bookingWalletFunding.findUnique({ where: { bookingId } });
  if (row?.source !== "WALLET" || cents(row.capturedUsd, true) > 0n) return;
  await reserve(tx, row.partnerCompanyId, "BOOKING", bookingId, 0n, actorId, "Booking confirmation uses monthly Finance");
  await tx.bookingWalletFunding.update({ where: { bookingId }, data: { source: "ACCOUNT", version: { increment: 1 } } });
}
export async function reserveWalletAmendment(tx: WalletTx, bookingId: string, amendmentId: string, totalUsd: string, actorId: string) {
  if (!await walletInstalled(tx)) return;
  const row = await tx.bookingWalletFunding.findUnique({ where: { bookingId } }); if (row?.source !== "WALLET") return;
  await reserve(tx,row.partnerCompanyId,"AMENDMENT",amendmentId,0n,actorId,"Amendment increases use monthly Finance; historical captured funding is preserved");
}
export async function closeWalletAmendment(tx: WalletTx, bookingId: string, amendmentId: string, actorId: string | null, approved = false) {
  if (!await walletInstalled(tx)) return;
  const row = await tx.bookingWalletFunding.findUnique({ where: { bookingId } }); if (row?.source !== "WALLET") return;
  if (approved && actorId) { await reserve(tx,row.partnerCompanyId,"AMENDMENT",amendmentId,0n,actorId,"Monthly amendment approved"); await reconcileWalletBooking(tx, bookingId, actorId); }
  else await reserve(tx, row.partnerCompanyId, "AMENDMENT", amendmentId, 0n, actorId, "Pending amendment closed; confirmed funding retained");
}
/** Called only after recognized Finance postings in the same locked transaction. */
export async function reconcileWalletBooking(tx: WalletTx, bookingId: string, actorId: string) {
  if (!await walletInstalled(tx)) return;
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
  const snapshot = effectiveCommercialSnapshot(booking); if (!snapshot) return;

  // Account-funded obligations and earnings remain in Finance. Only explicit
  // Wallet funding participates in the cash journal, preserving other holds.
  const funding = await tx.bookingWalletFunding.findUnique({ where: { bookingId } });
  if (funding?.source !== "WALLET") return;

  const entries = await tx.ledgerEntry.findMany({ where: { bookingId, currencyCode: snapshot.settlementCurrencyCode }, select: { id: true, type: true, signedAmount: true, reversalOfId: true } });
  const reversedIds = new Set(entries.map(entry => entry.reversalOfId).filter(Boolean));
  const sum = (types: string[]) => entries.filter(e => types.includes(e.type) && !reversedIds.has(e.id)).reduce((n, e) => n + signedCents(e.signedAmount), 0n);
  const recognized = sum(["BOOKING_B2B_CHARGE", "CANCELLATION_CHARGE", "NO_SHOW_CHARGE"]);
  const collected = -sum(["FP_COLLECTION_APPLIED_TO_B2B", "FP_COLLECTION_APPLIED_TO_EXCEPTION", "PARTNER_CREDIT", "COLLECTION_RECONCILIATION"]);

  const remainingService = !booking.financialPostedAt && booking.exceptionStatus !== "CANCELLED" && booking.exceptionStatus !== "NO_SHOW" ? max(cents(snapshot.settlementAmount, true) - cents(booking.cancelledEntitlementAmount, true), 0n) : 0n;
  const budgetSettlement = max(recognized + remainingService - collected, 0n);
  const budgetUsd = toUsd(budgetSettlement, snapshot.unitsPerUsd.toFixed(8));
  const captured = cents(funding.capturedUsd, true), refunded = cents(funding.refundedUsd, true), applied = cents(funding.appliedUsd, true), oldSettlement = cents(funding.appliedSettlementAmount, true), net = captured - refunded;
  const targetAppliedUsd = min(min(toUsd(max(recognized-collected,0n),snapshot.unitsPerUsd.toFixed(8)),budgetUsd),net);
  const targetSettlement = min(max(recognized-collected,0n),convert(targetAppliedUsd,"1.00000000",snapshot.unitsPerUsd.toFixed(8)));
  const refund = max(net - budgetUsd, 0n), additional = 0n;
  if (!refund && !additional && applied === targetAppliedUsd && oldSettlement === targetSettlement) return;
  const id = newId(), key = `booking-wallet:${bookingId}:${funding.version}`, lines: { account: string; currency: string; amount: bigint; bookingId?: string }[] = [];
  const appliedDelta = targetAppliedUsd - applied;
  if (appliedDelta) lines.push({ account: "BOOKING_FUNDING", currency: "USD", amount: -appliedDelta, bookingId }, { account: "FINANCE_CLEARING", currency: "USD", amount: appliedDelta, bookingId });
  if (refund) lines.push({ account: "BOOKING_FUNDING", currency: "USD", amount: -refund, bookingId }, { account: "WALLET", currency: "USD", amount: refund });
  const settlementDelta = targetSettlement - oldSettlement;
  if (lines.length) await operation(tx, { partnerId: booking.partnerCompanyId, action: "BOOKING_RECONCILED", requestId: id, fields: [key, money(budgetUsd), money(targetAppliedUsd), money(refund)], businessKey: key, actorId, sourceType: "BOOKING", sourceId: bookingId, reason: "Wallet funding reconciled against accepted service, exception charges and financially recognized collections", details: { budgetUsd: money(budgetUsd), appliedUsd: money(targetAppliedUsd), restoredUsd: money(refund), financeCollection: money(collected), settlementCurrency: snapshot.settlementCurrencyCode } }, lines);
  if (settlementDelta) await postLedgerEntry(tx, { data: { partnerCompanyId: booking.partnerCompanyId, bookingId, currencyCode: snapshot.settlementCurrencyCode, signedAmount: money(-settlementDelta), type: settlementDelta > 0n && oldSettlement === 0n ? "WALLET_SETTLEMENT" : "WALLET_SETTLEMENT_CORRECTION", sourceEntityType: "BOOKING_WALLET_FUNDING", sourceEntityId: bookingId, origin: "SYSTEM", postedAt: new Date(), idempotencyKey: `${key}:settlement`, memo: "Wallet-funded portion of the recognized booking obligation" } });
  await tx.bookingWalletFunding.update({ where: { bookingId }, data: { capturedUsd: money(captured + additional), refundedUsd: money(refunded + refund), appliedUsd: money(targetAppliedUsd), appliedSettlementAmount: money(targetSettlement), version: { increment: 1 } } });
  const bal = await balance(tx, booking.partnerCompanyId);
  if (bal.total < 0n) {
    await notify(
      tx,
      booking.partnerCompanyId,
      bookingId,
      "Outstanding Wallet Balance Notice",
      `Your wallet balance is -$${money(-bal.total)} USD following tour completion reconciliation. Please top up your wallet or settle the balance.`
    );
  }
}
