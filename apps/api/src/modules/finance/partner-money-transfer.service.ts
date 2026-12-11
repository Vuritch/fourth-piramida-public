import { generalSettlementRate } from "./monthly-finance.service.js";
import type { FinancePeriodInput } from "@fourth-piramida/access";
import { periodDateWhere } from "./finance-period.js";
import { allocateBankPayment, PaymentEvidenceConflictError, type EvidenceInput } from "./bank-payment-evidence.js";
import { lockPartnerFinance, walletInstalled, fail, operation, toUsd, signedCents } from "../wallet/wallet-core.js";
import { financeEligibility, guardCreditReversal } from "../wallet/wallet-finance.js";
import { postLedgerEntry } from "./ledger-posting.js";
import { database } from "../../database.js";
import { financialRequestHash } from "./financial-request.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";

export class PartnerMoneyTransferConflictError extends Error {
  constructor(message: string) { super(message); this.name = "PartnerMoneyTransferConflictError"; }
}
export class PartnerMoneyTransferNotFoundError extends Error {
  constructor() { super("The Partner money transfer was not found."); this.name = "PartnerMoneyTransferNotFoundError"; }
}

const minor = (value: string): bigint => {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) throw new PartnerMoneyTransferConflictError("Use a positive amount with at most two decimals.");
  const [whole = "0", fraction = ""] = value.split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (amount <= 0n) throw new PartnerMoneyTransferConflictError("The transfer amount must be positive.");
  return amount;
};
const money = (value: bigint) => {
  const abs = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
};

export type TransferInput = Readonly<{ partnerCompanyId: string; bookingId: string | null;
  requestId: string;
  kind: "PAYMENT" | "PAYOUT"; amount: string; currencyCode: string; methodCode: string;
  occurredAt: Date; reference: string | null; note: string | null; actorId: string;
  receiptId?: string | null }> & EvidenceInput;

export class PartnerMoneyTransferService {
  async list(partnerCompanyId: string) {
    const rows = await database.partnerMoneyTransfer.findMany({ where: { partnerCompanyId },
      orderBy: { occurredAt: "desc" }, take: 200, include: { method: { select: { name: true } } } });
    return rows.map(({ method, ...row }) => ({ ...row, methodName: method.name }));
  }

  async page(partnerCompanyId: string, cursor: string | null, limit = 50,
    filter: Readonly<{ kind?: "ALL" | "PAYMENT" | "PAYOUT" | undefined;
      search?: string | undefined }> & FinancePeriodInput = {}) {
    const search = filter.search?.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search ?? "");
    const dateWhere = isUuid ? undefined : periodDateWhere(filter);
    const baseWhere = { partnerCompanyId, ...(dateWhere ? {occurredAt:dateWhere} : {}) };
    const where = { ...baseWhere,
      ...(filter.kind && filter.kind !== "ALL" ? { kind: filter.kind } : {}),
      ...(search ? { OR: [
        ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search) ? [{ id: search }] : []),
        { reference: { contains: search, mode: "insensitive" as const } },
        { note: { contains: search, mode: "insensitive" as const } },
        { methodCode: { contains: search, mode: "insensitive" as const } },
        { currencyCode: { contains: search, mode: "insensitive" as const } },
        ...(/^\d{1,12}(?:\.\d{1,2})?$/.test(search) ? [{ amount: search }] : []),
      ] } : {}) };
    const [found, total, byKind] = await Promise.all([
      database.partnerMoneyTransfer.findMany({ where, include: { method: { select: { name: true } } },
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
      database.partnerMoneyTransfer.count({ where }),
      database.partnerMoneyTransfer.groupBy({ by: ["kind"], where: baseWhere,
        _count: { _all: true } }),
    ]);
    const page = found.slice(0, limit);
    const postings = page.length ? await database.ledgerEntry.findMany({ where: {
      partnerCompanyId, sourceEntityType: "PARTNER_MONEY_TRANSFER",
      sourceEntityId: { in: page.map((item) => item.id) }, type: { not: "REVERSAL" },
    }, select: { sourceEntityId: true, reversal: { select: { id: true } } } }) : [];
    const reversed = new Set(postings.filter((entry) => entry.reversal !== null)
      .map((entry) => entry.sourceEntityId));
    const reversedWalletPayments=page.length?await database.financialOperation.findMany({where:{partnerCompanyId,sourceType:"PARTNER_MONEY_TRANSFER",sourceId:{in:page.map(p=>p.id)},action:"VERIFIED_PARTNER_WALLET_PAYMENT",reversals:{some:{}}},select:{sourceId:true}}):[];
    for(const row of reversedWalletPayments)reversed.add(row.sourceId);
    const walletPayments=page.length?await database.financialOperation.findMany({where:{partnerCompanyId,sourceType:"PARTNER_MONEY_TRANSFER",sourceId:{in:page.map(p=>p.id)},action:"VERIFIED_PARTNER_WALLET_PAYMENT"},select:{sourceId:true,details:true}}):[];
    const credited=new Map(walletPayments.map(p=>[p.sourceId,(p.details as {usd?:string}|null)?.usd]));
    const items = page.map(({ method, ...item }) => ({ ...item, methodName: method.name, isReversed: reversed.has(item.id),walletCredited:credited.has(item.id),walletCreditUsd:credited.get(item.id)??null }));
    return { items, total, byKind: Object.fromEntries(byKind.map((row) =>
      [row.kind, row._count._all])),
      nextCursor: found.length > limit ? items[items.length - 1]?.id ?? null : null };
  }

  async balances(partnerCompanyId: string) {
    const rows = await database.ledgerDailyTotal.groupBy({ by: ["currencyCode"],
      where: { partnerCompanyId }, _sum: { signedAmount: true }, orderBy: { currencyCode: "asc" } });
    const installed = await walletInstalled();
    const hasCredit = rows.some(r=>r._sum.signedAmount?.lessThan(0));
    const [openCases,pendingReviews,wallet,recovery] = installed && hasCredit ? await Promise.all([database.dispute.count({where:{partnerCompanyId,status:{in:["OPEN","UNDER_REVIEW","WAITING_FOR_PARTNER"]}}}),database.bookingFinancialReview.count({where:{status:"PENDING",booking:{partnerCompanyId}}}),database.partnerWallet.findUnique({where:{partnerCompanyId},select:{status:true,partnerCompany:{select:{status:true}}}}),database.walletRecoveryCase.findFirst({where:{partnerCompanyId,status:"OPEN"},select:{id:true}})]) : [0,0,null,null] as const;
    return Promise.all(rows.map(async (row) => {
      const signed = row._sum.signedAmount?.toFixed(2) ?? "0.00";
      const value = BigInt(row._sum.signedAmount?.mul(100).toFixed(0) ?? "0");
      const netCredit = value < 0n ? -value : 0n;
      const eligible = installed ? await financeEligibility(database, partnerCompanyId, row.currencyCode.trim()) : null;
      const held = installed ? await database.financeAllocation.aggregate({ where: { partnerCompanyId, currencyCode: row.currencyCode, state: "RESERVED" }, _sum: { amount: true } }) : null;
      const rawEligible = eligible?.eligible ?? 0n;
      const clampedEligible = rawEligible > netCredit ? netCredit : rawEligible;
      const unavailable = netCredit > clampedEligible ? netCredit - clampedEligible : 0n;
      const availabilityReasons = [...(eligible && eligible.debt>0n ? ["Resolve outstanding same-currency Finance allocations."] : []), ...(openCases ? ["Open disputes restrict Finance credit."] : []), ...(pendingReviews ? ["Some bookings have pending financial reviews."] : []), ...(held?._sum.amount?.greaterThan(0) ? ["Some Finance credit is reserved."] : []), ...(wallet && (wallet.status!=="ACTIVE" || wallet.partnerCompany.status!=="ACTIVE") || recovery ? ["Outgoing funds are restricted by account review."] : [])];
      if(unavailable>0n && !availabilityReasons.length)availabilityReasons.push("Review verification and posting status for this credit.");
      return { unavailableNetCredit: eligible ? money(unavailable) : null, availabilityReasons, eligibleCredit: eligible ? money(clampedEligible) : null, reservedCredit: held?._sum.amount?.toFixed(2) ?? "0.00", currencyCode: row.currencyCode.trim(), signedBalance: signed,
        direction: value > 0n ? "PARTNER_OWES_FP" : value < 0n ? "FP_OWES_PARTNER" : "SETTLED",
        displayAmount: money(value < 0n ? -value : value) };
    }));
  }

  async record(input: TransferInput) {
    const amount = minor(input.amount);
    if (!/^[A-Z]{3}$/.test(input.currencyCode) || !Number.isFinite(input.occurredAt.getTime()) ||
      input.occurredAt.getTime() > Date.now() + 300000) {
      throw new PartnerMoneyTransferConflictError("Check the currency and transfer date.");
    }
    const requestHash = financialRequestHash(input.requestId, [input.partnerCompanyId, input.bookingId,
      input.kind, money(amount), input.currencyCode, input.methodCode, input.occurredAt.toISOString(),
      input.reference?.trim() ?? null, input.note?.trim() ?? null, input.actorId, input.receiptId ?? null, ...(input.paymentEvidenceId || input.bankReceivedAmount || input.separatePaymentNote || input.duplicatesVerified ? [input.paymentEvidenceId ?? null, input.bankReceivedAmount ?? null, input.separatePaymentNote ?? null, String(Boolean(input.duplicatesVerified))] : [])]);
    return database.$transaction(async (tx) => {
      await lockPartnerFinance(tx, input.partnerCompanyId);
      const partnerLock = await tx.partnerCompany.updateMany({ where: { id: input.partnerCompanyId },
        data: { updatedAt: new Date() } });
      if (partnerLock.count !== 1) throw new PartnerMoneyTransferNotFoundError();
      const previous = await tx.partnerMoneyTransfer.findUnique({ where: {
        partnerCompanyId_requestId: { partnerCompanyId: input.partnerCompanyId, requestId: input.requestId },
      } });
      if (previous) {
        if (previous.requestHash !== requestHash) {
          throw new PartnerMoneyTransferConflictError("This operation ID was already used with different transfer details.");
        }
        return previous;
      }
      if (input.kind === "PAYOUT" && await walletInstalled(tx)) fail("USE_WALLET_WITHDRAWAL", "Use the Wallet withdrawal workflow to reserve eligible Finance credit and record the verified bank payout.");
      const partner = await tx.partnerCompany.findUniqueOrThrow({ where: { id: input.partnerCompanyId } });
      if (partner.status !== "ACTIVE") throw new PartnerMoneyTransferConflictError("The Partner must be active.");
      const currency = await tx.settlementCurrency.findUnique({ where: { code: input.currencyCode } });
      if (!currency) throw new PartnerMoneyTransferConflictError("The transfer currency is unknown.");
      const method = await tx.paymentMethod.findUnique({ where: { code: input.methodCode } });
      if (!method?.isActive || input.kind === "PAYMENT" && !method.forPartnerPayment ||
        input.kind === "PAYOUT" && !method.forPartnerPayout) {
        throw new PartnerMoneyTransferConflictError("Choose a method enabled for this transfer type.");
      }
      if (method.requiresReference && !input.reference?.trim()) throw new PartnerMoneyTransferConflictError("This method requires a reference.");
      if (method.requiresReceipt && !input.receiptId) {
        throw new PartnerMoneyTransferConflictError("This payment method requires a receipt.");
      }
      if (input.bookingId) {
        const booking = await tx.booking.findFirst({
          where: { id: input.bookingId, partnerCompanyId: input.partnerCompanyId },
          include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision },
        });
        const snapshot = booking ? effectiveCommercialSnapshot(booking) : null;
        if (!snapshot || snapshot.settlementCurrencyCode.trim() !== input.currencyCode) {
          throw new PartnerMoneyTransferConflictError("The booking must have a confirmed snapshot in the transfer currency.");
        }
      }
      const balance = await tx.ledgerEntry.aggregate({ where: { partnerCompanyId: input.partnerCompanyId,
        currencyCode: input.currencyCode, ...(input.bookingId ? { bookingId: input.bookingId } : {}) },
        _sum: { signedAmount: true } });
      const signed = BigInt(balance._sum.signedAmount?.mul(100).toFixed(0) ?? "0");
      if (input.kind === "PAYOUT" && (signed >= 0n || amount > -signed)) {
        throw new PartnerMoneyTransferConflictError("The payout exceeds the credit owed to this Partner in this currency and allocation.");
      }
      let receiptStorageKey: string | null = null;
      if (input.receiptId) {
        const receiptCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const receipt = await tx.financeReceipt.findFirst({ where: { id: input.receiptId,
          partnerCompanyId: input.partnerCompanyId, purpose: "TRANSFER",
          claimedAt: null, expiredAt: null,
          OR: [{uploadedByUserId:input.actorId,createdAt:{gte:receiptCutoff}}, {paymentRequests:{some:{partnerCompanyId:input.partnerCompanyId,status:"PENDING_REVIEW"}}}] } });
        if (!receipt) throw new PartnerMoneyTransferConflictError("The receipt is unavailable, expired, or already used. Select the file again.");
        const claimed = await tx.financeReceipt.updateMany({ where: { id: receipt.id, claimedAt: null,
          expiredAt: null },
          data: { claimedAt: new Date() } });
        if (claimed.count !== 1) throw new PartnerMoneyTransferConflictError("The receipt was already used.");
        receiptStorageKey = receipt.storageKey;
      }
      const transfer = await tx.partnerMoneyTransfer.create({ data: {
        requestId: input.requestId, requestHash,
        partnerCompanyId: input.partnerCompanyId, bookingId: input.bookingId,
        kind: input.kind, amount: money(amount), currencyCode: input.currencyCode,
        methodCode: input.methodCode, occurredAt: input.occurredAt,
        reference: input.reference?.trim() ?? null, note: input.note?.trim() ?? null,
        recordedByUserId: input.actorId, receiptStorageKey,
      } });
      if (input.kind === "PAYMENT") {
        try { await allocateBankPayment(tx, { ...input, partnerId: input.partnerCompanyId, currency: input.currencyCode, amount: money(amount), reference: input.reference ?? "", sourceType: "FINANCE_TRANSFER", sourceId: transfer.id }); }
        catch (e) { if (e instanceof PaymentEvidenceConflictError) throw new PartnerMoneyTransferConflictError(e.message); throw e; }
      }
      if (input.kind === "PAYMENT") {
        await tx.partnerWallet.upsert({where:{partnerCompanyId:input.partnerCompanyId},create:{partnerCompanyId:input.partnerCompanyId},update:{}});
        const rate = await generalSettlementRate(tx,input.currencyCode), usd=toUsd(amount,rate.unitsPerUsd);
        if (usd===0n) throw new PartnerMoneyTransferConflictError("The verified Wallet credit rounds to zero.");
        const lines=input.currencyCode==="USD"?[{account:"OFFLINE_CLEARING",currency:"USD",amount:-amount},{account:"WALLET",currency:"USD",amount:usd}]:[{account:"OFFLINE_CLEARING",currency:input.currencyCode,amount:-amount},{account:"FX_CLEARING",currency:input.currencyCode,amount},{account:"FX_CLEARING",currency:"USD",amount:-usd},{account:"WALLET",currency:"USD",amount:usd}];
        await operation(tx,{partnerId:input.partnerCompanyId,action:"VERIFIED_PARTNER_WALLET_PAYMENT",requestId:input.requestId,fields:[transfer.id],actorId:input.actorId,sourceType:"PARTNER_MONEY_TRANSFER",sourceId:transfer.id,reason:input.note?.trim()||"Verified Partner payment added to Wallet",details:{transferId:transfer.id,reference:input.reference,amount:money(amount),currency:input.currencyCode,usd:money(usd),fx:rate}},lines);
        return transfer;
      }
      await postLedgerEntry(tx, { data: { partnerCompanyId: input.partnerCompanyId,
        currencyCode: input.currencyCode, signedAmount: money(amount),
        type: "PARTNER_PAYOUT",
        sourceEntityType: "PARTNER_MONEY_TRANSFER", sourceEntityId: transfer.id,
        bookingId: input.bookingId, postedAt: input.occurredAt, origin: "PLATFORM_ADMIN",
        createdByUserId: input.actorId, memo: input.note?.trim() ?? null,
        idempotencyKey: `partner-transfer:${transfer.id}` } });
      return transfer;
    }, { timeout: 15000 });
  }

  async reverse(transferId: string, actorId: string, reason: string) {
    if (reason.trim().length < 10 || reason.length > 500) throw new PartnerMoneyTransferConflictError("Give a clear reversal reason.");
    return database.$transaction(async (tx) => {
      const transfer = await tx.partnerMoneyTransfer.findUnique({ where: { id: transferId } });
      if (!transfer) throw new PartnerMoneyTransferNotFoundError();
      await lockPartnerFinance(tx, transfer.partnerCompanyId);
      await tx.partnerCompany.update({ where: { id: transfer.partnerCompanyId }, data: { updatedAt: new Date() } });
      const original = await tx.ledgerEntry.findUnique({ where: { idempotencyKey: `partner-transfer:${transferId}` } });
      if (!original) {
        const payment=await tx.financialOperation.findFirst({where:{partnerCompanyId:transfer.partnerCompanyId,sourceType:"PARTNER_MONEY_TRANSFER",sourceId:transferId,action:"VERIFIED_PARTNER_WALLET_PAYMENT"},include:{postings:true}});
        if(!payment) throw new PartnerMoneyTransferConflictError("The original payment is missing.");
        const previous=await tx.financialOperation.findFirst({where:{reversalOfId:payment.id}});if(previous)return previous;
        const reversal=await operation(tx,{partnerId:transfer.partnerCompanyId,action:"VERIFIED_WALLET_PAYMENT_REVERSED",requestId:transfer.id,fields:[payment.id],actorId,sourceType:"PARTNER_MONEY_TRANSFER",sourceId:transfer.id,reversalOfId:payment.id,reason},payment.postings.map(p=>({account:p.account,currency:p.currencyCode,amount:-signedCents(p.signedAmount.toFixed(2))})));
        const allocation=await tx.bankPaymentAllocation.findUnique({where:{sourceType_sourceId:{sourceType:"FINANCE_TRANSFER",sourceId:transferId}}});
        if(allocation)await tx.bankPaymentAllocation.create({data:{evidenceId:allocation.evidenceId,sourceType:"FINANCE_TRANSFER_REVERSAL",sourceId:reversal.id,amount:allocation.amount.negated(),allocatedByUserId:actorId,reversalOfId:allocation.id}});
        return reversal;
      }
      if (await tx.ledgerEntry.findUnique({ where: { reversalOfId: original.id } })) {
        throw new PartnerMoneyTransferConflictError("This transfer has already been reversed.");
      }
      await guardCreditReversal(tx, original.id);
      const reversal = await postLedgerEntry(tx, { data: { partnerCompanyId: transfer.partnerCompanyId,
        currencyCode: transfer.currencyCode, signedAmount: original.signedAmount.negated(),
        type: "REVERSAL", sourceEntityType: "LEDGER_ENTRY", sourceEntityId: original.id,
        bookingId: transfer.bookingId, postedAt: new Date(), origin: "PLATFORM_ADMIN",
        createdByUserId: actorId, memo: reason.trim(), reversalOfId: original.id,
        idempotencyKey: `partner-transfer:${transferId}:reversal` } });
      const allocation = await tx.bankPaymentAllocation.findUnique({where:{sourceType_sourceId:{sourceType:"FINANCE_TRANSFER",sourceId:transferId}}});
      if(allocation) await tx.bankPaymentAllocation.create({data:{evidenceId:allocation.evidenceId,sourceType:"FINANCE_TRANSFER_REVERSAL",sourceId:reversal.id,amount:allocation.amount.negated(),allocatedByUserId:actorId,reversalOfId:allocation.id}});
      return reversal;
    });
  }
}
