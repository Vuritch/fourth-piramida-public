import { database } from "../../database.js";
import { sealData } from "../../sealed-data.js";
import { readDestinationDetails } from "./wallet-destination-details.js";
import { financialRequestHash } from "../finance/financial-request.js";
import { postLedgerEntry } from "../finance/ledger-posting.js";
import { allocateCredit, financeBridge, financeEligibility } from "./wallet-finance.js";
import { claimProof } from "./wallet-funding.js";
import { notifyPayoutPaid } from "./wallet-notifications.js";
import { assertOutgoing, balance, cents, convert, digest, event, existingOperation, fail, fx, json, max, min, money, newId, notify, operation, quote, rate, readQuote, reason, reserve, round, uuid, version, walletTransaction, type WalletTx } from "./wallet-core.js";

export type PayoutTerms = { fundingSource: "WALLET" | "FINANCE"; sourceAmount: string; sourceCurrency: string; payoutAmount: string; payoutCurrency: string; feeAmount: string; destinationRevisionId: string; routeRevisionId: string; sourceFx: Awaited<ReturnType<typeof fx>>; payoutFx: Awaited<ReturnType<typeof fx>>; destinationMasked: string; routeName: string; routeVersion: number; existingPayoutId?: string; proposalDigest?: string };
async function safeDestination(tx: WalletTx, partnerId: string, id: string, currency: string) {
  const row = await tx.walletDestinationRevision.findUnique({ where: { id }, include: { destination: true } });
  if (!row || row.destination.partnerCompanyId !== partnerId || row.destination.safetyRevoked || row.status !== "VERIFIED" || !row.currencies.includes(currency)) return fail("DESTINATION_UNVERIFIED", "Choose a verified destination that supports the payout currency.");
  readDestinationDetails(partnerId,row.id,row.encryptedDetails);
  return row;
}
export class WalletDestinationService {
  async save(partnerId: string, actorId: string, input: { id?: string | undefined; expectedVersion?: number | undefined; label: string; currencies: string[]; accountName: string; accountNumber: string; bankName: string; instructions?: string | undefined; reason: string }, notifyAdmin = true) {
    const note = reason(input.reason);
    if (!input.label.trim() || input.label.length > 100 || !input.accountName.trim() || !input.accountNumber.trim() || !input.bankName.trim() || [input.accountName, input.accountNumber, input.bankName, input.instructions ?? ""].some(s => s.length > 1000)) fail("INVALID_DESTINATION", "Provide the account holder, bank, account number and a destination label.", 422);
    return walletTransaction(partnerId, async tx => {
      const currencies = [...new Set(input.currencies)];
      if (!currencies.length || currencies.length > 30 || await tx.settlementCurrency.count({ where: { code: { in: currencies }, isEnabled: true } }) !== currencies.length) fail("INVALID_CURRENCY", "Choose enabled payout currencies.", 422);
      const old = input.id ? await tx.walletDestination.findFirst({ where: { id: input.id, partnerCompanyId: partnerId } }) : null;
      if (input.id && !old) fail("NOT_FOUND", "Destination not found.", 404); if (old) version(old.version, input.expectedVersion ?? -1);
      if (old?.safetyRevoked) fail("DESTINATION_REVOKED", "Create a new destination after resolving the safety revocation.");
      const destination = old ? await tx.walletDestination.update({ where: { id: old.id }, data: { label: input.label.trim(), version: { increment: 1 } } }) : await tx.walletDestination.create({ data: { partnerCompanyId: partnerId, label: input.label.trim(), version: 1 } });
      const id = newId(), masked = `${input.bankName.trim().slice(0, 80)} · •••• ${input.accountNumber.replace(/\s/g, "").slice(-4)}`;
      const details = { accountName: input.accountName.trim(), accountNumber: input.accountNumber.trim(), bankName: input.bankName.trim(), instructions: input.instructions?.trim() ?? "" };
      await tx.walletDestinationRevision.create({ data: { id, destinationId: destination.id, version: destination.version, maskedLabel: masked, currencies, encryptedDetails: sealData(JSON.stringify(details), `wallet-destination:${partnerId}:${id}`) } });
      await event(tx, partnerId, "WALLET_DESTINATION", destination.id, "DESTINATION_SUBMITTED", actorId, note, { revisionId: id, masked, version: destination.version });
      if (notifyAdmin) {
        await notify(
          tx,
          partnerId,
          destination.id,
          "Partner bank account awaiting verification",
          "A partner added bank details. Verify this bank account before sending wire transfers.",
          true,
          "NORMAL",
          `/wallets?partnerId=${partnerId}&tab=destinations&destinationId=${destination.id}&revisionId=${id}&action=verify`
        );
      }
      return { ...destination, revisionId: id, maskedLabel: masked, status: "PENDING" };
    });
  }
  async review(partnerId: string, actorId: string, revisionId: string, action: "VERIFY" | "REVOKE", note: string) {
    return walletTransaction(partnerId, async tx => {
      const r = await tx.walletDestinationRevision.findFirst({ where: { id: uuid(revisionId), destination: { partnerCompanyId: partnerId } }, include: { destination: true } });
      if (!r) return fail("NOT_FOUND", "Destination not found.", 404);
      if (r.status === "REVOKED") fail("DESTINATION_REVOKED", "This destination is safety revoked.");
      if (action === "VERIFY" && (r.version !== r.destination.version || r.destination.safetyRevoked || !r.destination.isActive)) fail("DESTINATION_CHANGED", "Verify the latest active destination revision.");
      if (action === "VERIFY") readDestinationDetails(partnerId,r.id,r.encryptedDetails);
      await tx.walletDestinationRevision.update({ where: { id: r.id }, data: { status: action === "VERIFY" ? "VERIFIED" : "REVOKED", verifiedById: actorId, verifiedAt: new Date(), verificationNote: reason(note) } });
      if (action === "REVOKE") {
        await tx.walletDestination.update({ where: { id: r.destinationId }, data: { safetyRevoked: true, version: { increment: 1 } } });
        const processing = await tx.walletPayoutRequest.findMany({ where: { partnerCompanyId: partnerId, destinationRevision: { destinationId: r.destinationId }, status: "PROCESSING" }, include: { attempt: true } });
        for (const payout of processing) {
          if (payout.attempt) await tx.walletPaymentAttempt.update({ where: { id: payout.attempt.id }, data: { status: "UNKNOWN", version: { increment: 1 } } });
          await tx.walletPayoutRequest.update({ where: { id: payout.id }, data: { status: "RECONCILIATION_REQUIRED", version: { increment: 1 } } });
          await event(tx, partnerId, "WALLET_PAYOUT", payout.id, "PAYOUT_RECONCILIATION_REQUIRED", actorId, "Destination safety revoked; verify any bank outcome before finalizing");
        }
      }
      await event(tx, partnerId, "WALLET_DESTINATION", r.destinationId, `DESTINATION_${action === "VERIFY" ? "VERIFIED" : "REVOKED"}`, actorId, note, { revisionId }); await notify(tx, partnerId, r.destinationId, "Payout destination updated", note); return { status: action };
    });
  }
  async archive(partnerId: string, actorId: string, id: string, expectedVersion: number, note: string) {
    return walletTransaction(partnerId, async tx => {
      const d = await tx.walletDestination.findFirst({ where: { id: uuid(id), partnerCompanyId: partnerId } }); if (!d) return fail("NOT_FOUND", "Destination not found.", 404); version(d.version, expectedVersion);
      const r = await tx.walletDestination.update({ where: { id }, data: { isActive: false, version: { increment: 1 } } });
      await event(tx, partnerId, "WALLET_DESTINATION", id, "DESTINATION_ARCHIVED", actorId, reason(note)); return r;
    });
  }
  async reveal(partnerId: string, actorId: string, revisionId: string, note: string) {
    return walletTransaction(partnerId, async tx => {
      const r = await tx.walletDestinationRevision.findFirst({
        where: { id: uuid(revisionId), destination: { partnerCompanyId: partnerId } },
        include: { destination: true },
      });
      if (!r) return fail("NOT_FOUND", "Destination not found.", 404);
      const details=readDestinationDetails(partnerId,r.id,r.encryptedDetails);
      await event(tx, partnerId, "WALLET_DESTINATION", r.destinationId, "BANK_DETAILS_REVEALED", actorId, reason(note), { revisionId });
      return details;
    });
  }
}
export class WalletPayoutService {
  async route(partnerId: string, actorId: string, input: { id?: string | undefined; expectedVersion?: number | undefined; name: string; isActive: boolean; sourceCurrency: string; payoutCurrency: string; fixedFee: string; percentFee: string; zeroFeesConfirmed: boolean; reason: string }) {
    if (!input.name.trim() || input.name.length > 100) fail("INVALID_ROUTE", "Provide a payout route name.", 422);
    const fee = cents(input.fixedFee, true), percent = rate(input.percentFee === "0" || Number(input.percentFee) === 0 ? "0.00000001" : input.percentFee);
    if (percent >= 100n * 100000000n || fee === 0n && Number(input.percentFee) === 0 && !input.zeroFeesConfirmed || !/^\d{1,2}(?:\.\d{1,4})?$/.test(input.percentFee)) fail("INVALID_FEE", "Use a fee below 100 percent and explicitly confirm zero fees.", 422);
    return walletTransaction(partnerId, async tx => {
      const currencies = [...new Set([input.sourceCurrency, input.payoutCurrency])];
      if (await tx.settlementCurrency.count({ where: { code: { in: currencies }, isEnabled: true } }) !== currencies.length) fail("INVALID_CURRENCY", "Choose enabled route currencies.", 422);
      const old = input.id ? await tx.walletPayoutRoute.findUnique({ where: { id: input.id } }) : null; if (input.id && !old) fail("NOT_FOUND", "Payout route not found.", 404); if (old) version(old.version, input.expectedVersion ?? -1);
      const route = old ? await tx.walletPayoutRoute.update({ where: { id: old.id }, data: { name: input.name, isActive: input.isActive, version: { increment: 1 } } }) : await tx.walletPayoutRoute.create({ data: { name: input.name, isActive: input.isActive, version: 1 } });
      await tx.walletPayoutRouteRevision.create({ data: { routeId: route.id, version: route.version, sourceCurrency: input.sourceCurrency, payoutCurrency: input.payoutCurrency, fixedFee: money(fee), percentFee: input.percentFee, zeroFeesConfirmed: input.zeroFeesConfirmed, actorId, reason: reason(input.reason) } });
      await event(tx, null, "WALLET_PAYOUT_ROUTE", route.id, "PAYOUT_ROUTE_CHANGED", actorId, input.reason, { version: route.version, sourceCurrency: input.sourceCurrency, payoutCurrency: input.payoutCurrency }); return route;
    });
  }
  async preview(partnerId: string, input: { fundingSource: "WALLET" | "FINANCE"; amount: string; sourceCurrency: string; routeId: string; destinationRevisionId: string; existingPayoutId?: string | undefined; proposalDigest?: string | undefined }) {
    return walletTransaction(partnerId, async tx => {
      await assertOutgoing(tx, partnerId); const n = cents(input.amount);
      const route = await tx.walletPayoutRoute.findUnique({ where: { id: uuid(input.routeId) }, include: { revisions: { orderBy: { version: "desc" }, take: 1 } } }), r = route?.revisions[0];
      if (!route?.isActive || !r || r.sourceCurrency !== input.sourceCurrency || input.fundingSource === "WALLET" && input.sourceCurrency !== "USD") fail("INVALID_ROUTE", "Choose a current payout route for the funding currency.");
      const routeCurrencies = [...new Set([input.sourceCurrency, r!.payoutCurrency])];
      if (await tx.settlementCurrency.count({ where: { code: { in: routeCurrencies }, isEnabled: true } }) !== routeCurrencies.length) fail("INVALID_CURRENCY", "Choose enabled payout route currencies.", 422);
      const d = await safeDestination(tx, partnerId, input.destinationRevisionId, r!.payoutCurrency);
      const existing = input.existingPayoutId ? await tx.walletPayoutRequest.findFirst({ where: { id: uuid(input.existingPayoutId), partnerCompanyId: partnerId, fundingSource: input.fundingSource, sourceCurrency: input.sourceCurrency, status: { in: ["PENDING_REVIEW", "APPROVED", "AWAITING_PARTNER_CONFIRMATION"] } } }) : null;
      if (input.existingPayoutId && !existing) fail("PAYOUT_STATE_CONFLICT", "This withdrawal cannot receive revised terms.");
      const retainedDestination = existing?.destinationRevisionId === d.id;
      if ((!d.destination.isActive || d.version !== d.destination.version) && !retainedDestination) fail("DESTINATION_CHANGED", "Choose the latest active verified payout destination.");
      let available = input.fundingSource === "WALLET" ? (await balance(tx, partnerId)).available : (await financeEligibility(tx, partnerId, input.sourceCurrency)).eligible;
      if (existing) {
        available += cents(existing.sourceAmount);
      }
      if (n > available) fail("INSUFFICIENT_FUNDS", "The requested withdrawal exceeds your eligible available funds.");
      const percentage = BigInt(r!.percentFee.toFixed(4).replace(".", "")), fees = cents(r!.fixedFee, true) + round(n * percentage, 1000000n);
      if (fees >= n) fail("FEE_EXCEEDS_PAYOUT", "The withdrawal must exceed the payout fees.", 422);
      const sourceFx = await fx(tx, input.sourceCurrency), payoutFx = await fx(tx, r!.payoutCurrency), net = convert(n - fees, sourceFx.unitsPerUsd, payoutFx.unitsPerUsd);
      if (net === 0n) fail("AMOUNT_TOO_SMALL", "The payout amount rounds to zero.", 422);
      return quote(tx, partnerId, "PAYOUT", { fundingSource: input.fundingSource, sourceAmount: money(n), sourceCurrency: input.sourceCurrency, payoutAmount: money(net), payoutCurrency: r!.payoutCurrency, feeAmount: money(fees), destinationRevisionId: d.id, destinationMasked: d.maskedLabel, routeRevisionId: r!.id, routeName: route!.name, routeVersion: route!.version, sourceFx, payoutFx, ...(input.existingPayoutId ? { existingPayoutId: input.existingPayoutId } : {}), ...(input.proposalDigest ? { proposalDigest: input.proposalDigest } : {}) } satisfies PayoutTerms);
    });
  }
  async request(partnerId: string, actorId: string, requestId: string, quoteId: string, note = "") {
    const fields = [quoteId, note], hash = financialRequestHash(uuid(requestId), fields);
    return walletTransaction(partnerId, async tx => {
      const old = await tx.walletPayoutRequest.findUnique({ where: { partnerCompanyId_requestId: { partnerCompanyId: partnerId, requestId } } }); if (old) { if (old.requestHash !== hash) fail("REQUEST_REUSED", "This request identifier belongs to a different operation."); return old; }
      await assertOutgoing(tx, partnerId); const q = await readQuote<PayoutTerms>(tx, partnerId, quoteId, "PAYOUT"); await this.validateTerms(tx, partnerId, q);
      if (q.existingPayoutId) fail("INVALID_QUOTE", "A revision preview cannot create a second withdrawal.");
      const row = await tx.walletPayoutRequest.create({ data: { partnerCompanyId: partnerId, requestId, requestHash: hash, fundingSource: q.fundingSource, sourceAmount: q.sourceAmount, sourceCurrency: q.sourceCurrency, payoutAmount: q.payoutAmount, payoutCurrency: q.payoutCurrency, feeAmount: q.feeAmount, destinationRevisionId: q.destinationRevisionId, terms: json(q), submittedById: actorId, note: note || null } });
      if (q.fundingSource === "WALLET") await reserve(tx, partnerId, "PAYOUT", row.id, cents(q.sourceAmount), actorId, "Withdrawal funds reserved"); else await allocateCredit(tx, partnerId, q.sourceCurrency, cents(q.sourceAmount), "PAYOUT", row.id, actorId, "RESERVED");
      await event(tx, partnerId, "WALLET_PAYOUT", row.id, "PAYOUT_REQUESTED", actorId, "Partner requested an offline payout", q); await notify(tx, partnerId, row.id, "Withdrawal awaiting review", "Review the reserved funds, destination, fees and frozen conversion before paying offline.", true); return row;
    });
  }
  private async validateTerms(tx: WalletTx, partnerId: string, q: PayoutTerms) {
    const routeCurrencies = [...new Set([q.sourceCurrency, q.payoutCurrency])];
    if (await tx.settlementCurrency.count({ where: { code: { in: routeCurrencies }, isEnabled: true } }) !== routeCurrencies.length) {
      fail("CURRENCY_DISABLED", "A currency involved in this withdrawal is currently disabled for new requests.", 422);
    }
    await safeDestination(tx, partnerId, q.destinationRevisionId, q.payoutCurrency);
    const r = await tx.walletPayoutRouteRevision.findUnique({ where: { id: q.routeRevisionId }, include: { route: true } });
    if (!r?.route.isActive || r.version !== r.route.version || (await fx(tx, q.sourceCurrency)).versionId !== q.sourceFx.versionId || (await fx(tx, q.payoutCurrency)).versionId !== q.payoutFx.versionId) fail("QUOTE_CHANGED", "The payout terms changed. Review a fresh preview.");
  }
  async transition(partnerId: string, actorId: string, id: string, input: { expectedVersion: number; action: "APPROVE" | "REJECT" | "CANCEL" | "START" | "UNKNOWN" | "FAIL" | "HANDOFF"; reason: string; ownerId?: string | undefined; verifiedNoPayment?: boolean | undefined }) {
    return walletTransaction(partnerId, async tx => {
      const row = await tx.walletPayoutRequest.findFirst({ where: { id: uuid(id), partnerCompanyId: partnerId }, include: { attempt: true } }); if (!row) return fail("NOT_FOUND", "Withdrawal not found.", 404); version(row.version, input.expectedVersion); const note = reason(input.reason);
      const action = input.action;
      if (action === "HANDOFF") {
        if (!row.attempt || !["PROCESSING", "RECONCILIATION_REQUIRED"].includes(row.status)) fail("PAYOUT_NOT_PROCESSING", "Only an active payment attempt can be handed over.");
        const ownerId = uuid(input.ownerId); if (!await tx.user.findFirst({ where: { id: ownerId, suspendedAt: null, OR: [{ role: "PLATFORM_ADMIN" }, { role: "PLATFORM_STAFF", accessRole: { permissions: { has: "wallet.release" }, bookingScope: "ALL" }, emailVerified: true, mustChangePassword: false }], AND: [{ OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: new Date() } }] }] } })) fail("INVALID_OWNER", "Choose an active platform user with payment release access.", 422);
        await tx.walletPaymentAttempt.update({ where: { id: row.attempt!.id }, data: { ownerId, version: { increment: 1 } } });
        await event(tx, partnerId, "WALLET_PAYOUT", id, "PAYOUT_OWNER_CHANGED", actorId, note, { ownerId }); return row;
      }
      let status: string;
      if (action === "APPROVE" && row.status === "PENDING_REVIEW") {
        await assertOutgoing(tx, partnerId);
        await safeDestination(tx, partnerId, row.destinationRevisionId, row.payoutCurrency);
        if (!row.attempt) {
          await tx.walletPaymentAttempt.create({ data: { payoutRequestId: row.id, ownerId: actorId } });
        } else if (row.attempt.ownerId !== actorId) {
          await tx.walletPaymentAttempt.update({ where: { id: row.attempt.id }, data: { ownerId: actorId, version: { increment: 1 } } });
        }
        status = "APPROVED";
      }
      else if (action === "REJECT" && ["PENDING_REVIEW", "APPROVED", "AWAITING_PARTNER_CONFIRMATION"].includes(row.status)) status = "REJECTED";
      else if (action === "CANCEL" && ["PENDING_REVIEW", "AWAITING_PARTNER_CONFIRMATION"].includes(row.status)) status = "CANCELLED";
      else if (action === "START" && row.status === "APPROVED") {
        await assertOutgoing(tx, partnerId);
        await safeDestination(tx, partnerId, row.destinationRevisionId, row.payoutCurrency);
        if (!row.attempt) {
          await tx.walletPaymentAttempt.create({ data: { payoutRequestId: row.id, ownerId: actorId } });
        } else if (row.attempt.ownerId !== actorId) {
          await tx.walletPaymentAttempt.update({ where: { id: row.attempt.id }, data: { ownerId: actorId, version: { increment: 1 } } });
        }
        status = "PROCESSING";
      } else if (action === "UNKNOWN" && row.status === "PROCESSING" && row.attempt?.ownerId === actorId) {
        status = "RECONCILIATION_REQUIRED"; await tx.walletPaymentAttempt.update({ where: { id: row.attempt.id }, data: { status: "UNKNOWN", version: { increment: 1 } } });
      } else if (action === "FAIL" && ["PROCESSING", "RECONCILIATION_REQUIRED"].includes(row.status) && row.attempt?.ownerId === actorId && input.verifiedNoPayment === true) {
        status = "FAILED"; await tx.walletPaymentAttempt.update({ where: { id: row.attempt.id }, data: { status: "FAILED", version: { increment: 1 } } });
      } else return fail("PAYOUT_STATE_CONFLICT", "This action is unavailable. Only the payment owner can resolve a processing attempt, using verified bank evidence.");
      if (["APPROVE", "START"].includes(action) && row.fundingSource === "FINANCE" && (await financeEligibility(tx, partnerId, row.sourceCurrency)).debt > 0n) fail("FINANCE_UNAVAILABLE", "Resolve same-currency Finance debts before moving or withdrawing credit.");
      if (["APPROVE", "START"].includes(action) && row.fundingSource === "WALLET") {
        const hold = await tx.walletReservation.findFirst({ where: { partnerCompanyId: partnerId, sourceType: "PAYOUT", sourceId: id, status: "ACTIVE" } });
        const cash = await balance(tx, partnerId);
        if (!hold || cents(hold.amount) !== cents(row.sourceAmount) || cash.total < cash.reserved) fail("INSUFFICIENT_PAYOUT_BACKING", "The withdrawal hold is no longer fully backed. Reconcile or top up the Wallet before starting a bank payment.");
      }
      if (["REJECTED", "CANCELLED", "FAILED"].includes(status)) {
        if (row.fundingSource === "WALLET") await reserve(tx, partnerId, "PAYOUT", id, 0n, actorId, note); else await tx.financeAllocation.updateMany({ where: { partnerCompanyId: partnerId, sourceId: id, sourceType: "PAYOUT", state: "RESERVED" }, data: { state: "RELEASED" } });
      }
      const updated = await tx.walletPayoutRequest.update({
        where: { id },
        data: { status, version: { increment: 1 } },
        include: { attempt: true, destinationRevision: true },
      });
      await event(tx, partnerId, "WALLET_PAYOUT", id, `PAYOUT_${status}`, actorId, note);
      if (status === "PROCESSING") {
        await notify(tx, partnerId, id, "Withdrawal processing", "Platform administration accepted your withdrawal request. Bank transfer is now in progress.");
      } else if (status === "REJECTED") {
        await notify(tx, partnerId, id, "Withdrawal rejected", note || "Your withdrawal request was rejected and reserved funds have been returned to your available balance.");
      } else {
        await notify(tx, partnerId, id, "Withdrawal updated", note);
      }
      return updated;
    });
  }
  async revise(partnerId: string, actorId: string, id: string, expectedVersion: number, quoteId: string, note: string, consent: boolean) {
    return walletTransaction(partnerId, async tx => {
      const row = await tx.walletPayoutRequest.findFirst({ where: { id: uuid(id), partnerCompanyId: partnerId } }); if (!row) return fail("NOT_FOUND", "Withdrawal not found.", 404); version(row.version, expectedVersion);
      const q = await readQuote<PayoutTerms>(tx, partnerId, quoteId, "PAYOUT");
      if (q.fundingSource !== row.fundingSource || q.sourceCurrency !== row.sourceCurrency) fail("FUNDING_SOURCE_FROZEN", "Cancel the withdrawal before changing its funding source or currency.");
      if (consent) {
        const actor = await tx.user.findUnique({
          where: { id: actorId },
          select: { id: true, partnerCompanyId: true },
        });
        if (!actor || actor.partnerCompanyId !== partnerId) {
          fail("FORBIDDEN", "Only an authorized partner user can accept revised withdrawal terms.", 403);
        }
        if (row.status !== "AWAITING_PARTNER_CONFIRMATION" || q.existingPayoutId !== row.id || q.proposalDigest !== digest(row.proposedTerms)) fail("TERMS_CHANGED", "Review the Admin's latest proposed terms before accepting.");
        await assertOutgoing(tx, partnerId); await this.validateTerms(tx, partnerId, q);
        if (row.fundingSource === "WALLET") await reserve(tx, partnerId, "PAYOUT", id, cents(q.sourceAmount), actorId, "Partner accepted revised withdrawal terms"); else { await tx.financeAllocation.updateMany({ where: { sourceId: id, sourceType: "PAYOUT", state: "RESERVED" }, data: { state: "RELEASED" } }); await allocateCredit(tx, partnerId, q.sourceCurrency, cents(q.sourceAmount), "PAYOUT", id, actorId, "RESERVED"); }
        await tx.walletPayoutRequest.update({ where: { id }, data: { sourceAmount: q.sourceAmount, payoutAmount: q.payoutAmount, payoutCurrency: q.payoutCurrency, feeAmount: q.feeAmount, destinationRevisionId: q.destinationRevisionId, terms: json(q), proposedTerms: json(null), status: "PENDING_REVIEW", version: { increment: 1 } } });
      } else {
        const actor = await tx.user.findUnique({
          where: { id: actorId },
          select: { id: true, partnerCompanyId: true },
        });
        if (actor?.partnerCompanyId) {
          fail("FORBIDDEN", "Only platform administrators can propose revised payout terms.", 403);
        }
        if (q.existingPayoutId !== row.id) fail("INVALID_QUOTE", "Review a revision preview for this withdrawal.");
        if (!["PENDING_REVIEW", "APPROVED"].includes(row.status)) fail("PAYOUT_STATE_CONFLICT", "Only an unpaid withdrawal can receive revised terms.");
        await tx.walletPayoutRequest.update({ where: { id }, data: { proposedTerms: json(q), status: "AWAITING_PARTNER_CONFIRMATION", version: { increment: 1 } } });
      }
      await event(tx, partnerId, "WALLET_PAYOUT", id, consent ? "PAYOUT_TERMS_ACCEPTED" : "PAYOUT_TERMS_PROPOSED", actorId, reason(note), { quoteId, terms: q }); await notify(tx, partnerId, id, "Withdrawal terms updated", consent ? "The revised terms were accepted. Admin will review the withdrawal again." : "Admin proposed revised terms. Your funds remain reserved until you accept or cancel."); return tx.walletPayoutRequest.findUniqueOrThrow({ where: { id } });
    });
  }
  async consentPreview(partnerId: string, id: string, expectedVersion: number) {
    const row = await database.walletPayoutRequest.findFirst({ where: { id: uuid(id), partnerCompanyId: partnerId } });
    if (!row || row.status !== "AWAITING_PARTNER_CONFIRMATION" || !row.proposedTerms) return fail("TERMS_CHANGED", "This withdrawal has no pending revised terms.");
    version(row.version, expectedVersion); const proposed = row.proposedTerms as unknown as PayoutTerms;
    const revision = await database.walletPayoutRouteRevision.findUniqueOrThrow({ where: { id: proposed.routeRevisionId } });
    return this.preview(partnerId, { fundingSource: row.fundingSource as "WALLET" | "FINANCE", sourceCurrency: row.sourceCurrency, amount: proposed.sourceAmount, destinationRevisionId: proposed.destinationRevisionId, routeId: revision.routeId, existingPayoutId: row.id, proposalDigest: digest(row.proposedTerms) });
  }
  async paid(partnerId: string, actorId: string, id: string, input: { requestId: string; expectedVersion: number; attemptId: string; receiptId: string; externalReference: string; occurredAt: string; paidAmount: string; paidCurrency: string; feeDeducted?: string | null | undefined; feeReason?: string | null | undefined; reason: string; varianceConfirmed?: boolean | undefined; overpaymentApproved?: boolean | undefined }) {
    const note = reason(input.reason), actual = cents(input.paidAmount);
    const feeDeducted = input.feeDeducted ? cents(input.feeDeducted, true) : 0n;
    const feeReason = input.feeReason?.trim() || null;
    const fields = [id, input.expectedVersion, input.attemptId, input.receiptId, input.externalReference.trim(), input.occurredAt, money(actual), input.paidCurrency, note, input.varianceConfirmed ?? false, input.overpaymentApproved ?? false, money(feeDeducted)];
    return walletTransaction(partnerId, async tx => {
      const old = await existingOperation(tx, partnerId, "PAYOUT_PAID", input.requestId, fields); if (old) return tx.walletPayoutRequest.findUnique({ where: { id } });
      const row = await tx.walletPayoutRequest.findFirst({ where: { id: uuid(id), partnerCompanyId: partnerId }, include: { attempt: true } }); if (!row) return fail("NOT_FOUND", "Withdrawal not found.", 404); version(row.version, input.expectedVersion);
      if (!["PROCESSING", "RECONCILIATION_REQUIRED"].includes(row.status) || !row.attempt || row.attempt.id !== uuid(input.attemptId) || row.attempt.ownerId !== actorId) fail("PAYOUT_NOT_OWNED", "Only the owner of this payment attempt may record the verified outcome.");
      const date = new Date(input.occurredAt), ref = input.externalReference.trim(), q = row.terms as unknown as PayoutTerms;
      if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now() + 86400000 || date.getTime() < (row.attempt?.createdAt ?? row.createdAt).getTime() - 86400000 || ref.length < 3 || ref.length > 160 || input.paidCurrency !== row.payoutCurrency) fail("INVALID_PAYMENT", "Provide the actual payment time, reference, amount and agreed payout currency.", 422);
      const agreed = cents(row.payoutAmount);
      if (feeDeducted < 0n) fail("INVALID_FEE", "Deducted bank fee cannot be negative.", 422);
      if (feeDeducted > agreed) fail("INVALID_FEE", "Deducted bank fee cannot exceed payout amount.", 422);
      if (actual > agreed) {
        const caller = await tx.user.findUnique({
          where: { id: actorId },
          select: { id: true, role: true },
        });
        if (caller?.role !== "PLATFORM_ADMIN") {
          fail("FORBIDDEN", "Payouts exceeding the agreed amount require explicit Platform Owner approval.", 403);
        }
        if (!input.overpaymentApproved) {
          fail("OVERPAYMENT_RECONCILIATION_REQUIRED", "Payouts exceeding the agreed quote require explicit Platform Owner authorization.", 409);
        }
      }
      const isFeeMatch = feeDeducted > 0n && (actual + feeDeducted === agreed);
      if (actual !== agreed && !input.varianceConfirmed && !isFeeMatch) fail("PAYMENT_VARIANCE", "The actual payment differs from the agreed amount. Explicitly verify the discrepancy and explain the bank outcome.");
      await claimProof(tx, partnerId, input.receiptId, "WALLET_PAYOUT");
      const n = cents(row.sourceAmount), fee = cents(row.feeAmount, true), source = row.fundingSource === "WALLET" ? "WALLET" : "FINANCE_CLEARING";
      const op = await operation(tx, { partnerId, action: "PAYOUT_PAID", requestId: input.requestId, fields, actorId, sourceType: "WALLET_PAYOUT", sourceId: id, reason: note, reservedChange: row.fundingSource === "WALLET" ? -n : 0n, details: { terms: q, actualPaid: money(actual), currency: input.paidCurrency, reference: ref, receiptId: input.receiptId, variance: actual !== agreed, overpayment: actual > agreed, feeDeducted: feeDeducted > 0n ? money(feeDeducted) : undefined, feeReason: feeDeducted > 0n ? (feeReason || "Bank wire fee") : undefined } }, [{ account: source, currency: row.sourceCurrency, amount: -n }, { account: "FEE_CLEARING", currency: row.sourceCurrency, amount: fee }, { account: "FX_CLEARING", currency: row.sourceCurrency, amount: n - fee }, { account: "FX_CLEARING", currency: row.payoutCurrency, amount: -actual - feeDeducted }, { account: "FEE_CLEARING", currency: row.payoutCurrency, amount: feeDeducted }, { account: "OFFLINE_CLEARING", currency: row.payoutCurrency, amount: actual }]);
      if (row.fundingSource === "WALLET") {
        const hold = await tx.walletReservation.findFirst({ where: { sourceType: "PAYOUT", sourceId: id, status: "ACTIVE" } }); if (!hold || cents(hold.amount) !== n) fail("RESERVATION_MISSING", "The withdrawal reservation is missing. Reconcile it before finalization.");
        await tx.walletReservation.update({ where: { id: hold.id }, data: { status: "CAPTURED", version: { increment: 1 } } }); await tx.walletReservationEvent.create({ data: { reservationId: hold.id, action: "CAPTURE", beforeAmount: hold.amount, afterAmount: "0.00", actorId, reason: note } });
      } else await financeBridge(tx, partnerId, id, op.id, actorId, "FINANCE_WITHDRAWAL", fee);
      await tx.walletPaymentAttempt.update({ where: { id: row.attempt!.id }, data: { status: "PAID", externalReference: ref.toUpperCase().replace(/\s/g, ""), occurredAt: date, paidAmount: money(actual), paidCurrency: input.paidCurrency, feeDeducted: feeDeducted > 0n ? money(feeDeducted) : null, feeReason: feeDeducted > 0n ? (feeReason || "Bank wire fee") : null, receiptId: input.receiptId, operationId: op.id, version: { increment: 1 } } });
      const result = await tx.walletPayoutRequest.update({ where: { id }, data: { status: "PAID", version: { increment: 1 } } });
      // Underpayments remain owed; intentional bank wire fees are already deducted and not a shortfall to be restored.
      const shortfall = cents(row.payoutAmount) - actual - feeDeducted;
      if (shortfall > 0n) {
        const restored = min(convert(shortfall, q.payoutFx.unitsPerUsd, q.sourceFx.unitsPerUsd), n - fee);
        if (restored > 0n) {
          await operation(tx, { partnerId, action: "PAYOUT_SHORTFALL", requestId: row.id, fields: [op.id, money(restored)], actorId, sourceType: "WALLET_PAYOUT", sourceId: id, reason: note }, [{ account: "FX_CLEARING", currency: row.sourceCurrency, amount: -restored }, { account: source, currency: row.sourceCurrency, amount: restored }]);
          if (row.fundingSource === "FINANCE") await postLedgerEntry(tx, { data: { partnerCompanyId: partnerId, currencyCode: row.sourceCurrency, signedAmount: money(-restored), type: "FINANCE_RETURN_CREDIT", sourceEntityType: "WALLET_PAYOUT", sourceEntityId: id, origin: "PLATFORM_ADMIN", createdByUserId: actorId, postedAt: new Date(), idempotencyKey: `wallet:${id}:shortfall`, memo: note.slice(0, 500) } });
        }
      }
      await notifyPayoutPaid(tx, partnerId, id, money(actual), input.paidCurrency, ref.toUpperCase().replace(/\s/g, ""), feeDeducted > 0n ? money(feeDeducted) : null, feeReason);
      return result;
    });
  }
  async returned(partnerId: string, actorId: string, id: string, input: { requestId: string; receiptId: string; amount: string; currency: string; externalReference: string; occurredAt: string; reason: string }) {
    const amount = cents(input.amount), note = reason(input.reason), reference = input.externalReference.trim(), fields = [id, input.receiptId, money(amount), input.currency, reference, input.occurredAt, note];
    return walletTransaction(partnerId, async tx => {
      const old = await existingOperation(tx, partnerId, "PAYOUT_RETURN", input.requestId, fields); if (old) return old;
      const row = await tx.walletPayoutRequest.findFirst({ where: { id: uuid(id), partnerCompanyId: partnerId, status: "PAID" }, include: { attempt: true } });
      if (!row?.attempt?.paidAmount || !row.attempt.operationId || row.payoutCurrency !== input.currency) return fail("INVALID_RETURN", "Choose a paid withdrawal and its original bank payout currency.");
      const at = new Date(input.occurredAt); if (!Number.isFinite(at.getTime()) || at.getTime() > Date.now() + 300000 || at.getTime() < (row.attempt.occurredAt?.getTime() ?? row.createdAt.getTime()) - 300000 || reference.length < 3 || reference.length > 160) fail("INVALID_RETURN", "Provide the verified return date and bank reference.", 422);
      const prior = await tx.financialPosting.aggregate({ where: { account: "OFFLINE_CLEARING", currencyCode: input.currency, operation: { partnerCompanyId: partnerId, action: "PAYOUT_RETURN", sourceId: row.id } }, _sum: { signedAmount: true } });
      const returnedBefore = prior._sum.signedAmount ? cents(prior._sum.signedAmount.negated(), true) : 0n;
      if (returnedBefore + amount > cents(row.attempt.paidAmount)) fail("RETURN_EXCEEDS_PAYMENT", "Returned funds cannot exceed the verified bank payment.");
      const q = row.terms as unknown as PayoutTerms;
      const priorCredit = await tx.financialPosting.aggregate({ where: { account: row.fundingSource === "WALLET" ? "WALLET" : "FINANCE_CLEARING", signedAmount: { gt: 0 }, currencyCode: row.sourceCurrency, operation: { partnerCompanyId: partnerId, sourceId: id, action: { in: ["PAYOUT_SHORTFALL", "PAYOUT_RETURN"] } } }, _sum: { signedAmount: true } });
      const creditCap = max(cents(row.sourceAmount) - cents(row.feeAmount, true) - cents(priorCredit._sum.signedAmount ?? "0", true), 0n);
      // Returning a company-funded overpayment never creates extra Partner credit.
      const restored = min(convert(amount, q.payoutFx.unitsPerUsd, q.sourceFx.unitsPerUsd), creditCap);
      await claimProof(tx, partnerId, input.receiptId, "WALLET_PAYOUT");
      const sourceAccount = row.fundingSource === "WALLET" ? "WALLET" : "FINANCE_CLEARING";
      const op = await operation(tx, { partnerId, action: "PAYOUT_RETURN", requestId: input.requestId, fields, businessKey: `bank-return:${digest(reference.toLowerCase().replace(/\s/g, ""))}`, actorId, sourceType: "WALLET_PAYOUT", sourceId: row.id, reversalOfId: row.attempt.operationId, reason: note, details: { returnedAmount: money(amount), returnedCurrency: input.currency, restoredAmount: money(restored), sourceCurrency: row.sourceCurrency, receiptId: input.receiptId, externalReference: reference, occurredAt: at.toISOString() } }, [{ account: "OFFLINE_CLEARING", currency: input.currency, amount: -amount }, { account: "FX_CLEARING", currency: input.currency, amount }, { account: "FX_CLEARING", currency: row.sourceCurrency, amount: -restored }, { account: sourceAccount, currency: row.sourceCurrency, amount: restored }]);
      if (row.fundingSource === "FINANCE" && restored > 0n) await postLedgerEntry(tx, { data: { partnerCompanyId: partnerId, currencyCode: row.sourceCurrency, signedAmount: money(-restored), type: "FINANCE_RETURN_CREDIT", sourceEntityType: "FINANCIAL_OPERATION", sourceEntityId: op.id, origin: "PLATFORM_ADMIN", createdByUserId: actorId, postedAt: new Date(), idempotencyKey: `wallet:${op.id}:returned`, memo: note.slice(0, 500) } });
      await notify(tx, partnerId, op.id, "Returned bank funds recorded", "Admin verified returned bank funds. Review the separate compensating transaction and receipt in Wallet."); return op;
    });
  }
}
