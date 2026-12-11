import { lockBookingFinance } from "../wallet/wallet-booking.js";
import { database } from "../../database.js";
import { auditEntityId,recordAudit } from "../audit/audit-recording.js";
import { financialRequestHash } from "./financial-request.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";
import { collectionFxInclude, settlementCollections, convertMinorAtRate, amountMinor, formatMinor } from "./collection-fx.service.js";
import { parseRateScaled } from "./commercial-fx.service.js";
import { LiveFxService } from "./live-fx.service.js";
import { requestAccess } from "../../access-context.js";
import { hasPermission } from "@fourth-piramida/access";
import { reconcileCompletedCollectionsInTransaction } from "./booking-completion.service.js";
import { retryableFinancialConflict, type WalletTx } from "../wallet/wallet-core.js";

export class CustomerCollectionConflictError extends Error {
  constructor(message: string) { super(message); this.name = "CustomerCollectionConflictError"; }
}
export class PaymentMethodVersionConflictError extends CustomerCollectionConflictError {
  constructor(message = "This payment method was modified by another user. Reload the latest settings before making changes.") {
    super(message);
    this.name = "PaymentMethodVersionConflictError";
  }
}
export class PaymentMethodAuditReasonError extends CustomerCollectionConflictError {
  constructor() {
    super("Provide a documented audit reason of at least 10 characters when disabling receipt or reference verification requirements.");
    this.name = "PaymentMethodAuditReasonError";
  }
}
export class CustomerCollectionNotFoundError extends Error {
  constructor() { super("The customer collection was not found."); this.name = "CustomerCollectionNotFoundError"; }
}

export type CollectionInput = Readonly<{
  requestId: string;
  bookingId: string; scopePartnerCompanyId: string | null;
  collector: "PARTNER" | "FOURTH_PIRAMIDA";
  kind: "PAYMENT" | "REFUND"; amount: string; currencyCode: string;
  methodCode: string; occurredAt: Date; reference: string | null; note: string | null;
  actorId: string; receiptId?: string | null | undefined;
  fxRateOverride?: { unitsPerSource: string; reason: string } | null | undefined;
}>;

const parseNonnegativeCents = (value: string): bigint => {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) throw new CustomerCollectionConflictError("Enter a positive amount with at most two decimals.");
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
};
const cents = (value: string): bigint => {
  const result = parseNonnegativeCents(value);
  if (result <= 0n) throw new CustomerCollectionConflictError("The amount must be greater than zero.");
  return result;
};
const money = (value: bigint) => `${value < 0n ? "-" : ""}${(value < 0n ? -value : value) / 100n}.${String((value < 0n ? -value : value) % 100n).padStart(2, "0")}`;

export class PaymentMethodService {
  async list(forUse?: "customer" | "partner-payment" | "partner-payout") {
    return database.paymentMethod.findMany({ where: { code: { not: "AUTO_COMPLETION" }, ...(forUse ? { isActive: true,
      ...(forUse === "customer" ? { forCustomerCollection: true } :
        forUse === "partner-payment" ? { forPartnerPayment: true } : { forPartnerPayout: true }) } : {}) },
    orderBy: { name: "asc" } });
  }

  async put(input: Readonly<{ code: string; name: string; isActive: boolean;
    forCustomerCollection: boolean; forPartnerPayment: boolean; forPartnerPayout: boolean;
    requiresReference: boolean; requiresReceipt: boolean;
    expectedUpdatedAt?: string | Date | null | undefined;
    auditReason?: string | undefined;
  }>, actorId: string) {
    if (input.code === "AUTO_COMPLETION" || !/^[A-Z][A-Z0-9_]{1,49}$/.test(input.code) || input.name.trim().length < 2 ||
      ![input.forCustomerCollection, input.forPartnerPayment, input.forPartnerPayout].some(Boolean)) {
      throw new CustomerCollectionConflictError("Enter a valid payment method code, name, and at least one use.");
    }
    return database.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(917312, 1)::text AS lock`;
      const before = await tx.paymentMethod.findUnique({ where: { code: input.code } });

      // FS-02: Optimistic concurrency check
      if (before) {
        if (input.expectedUpdatedAt === undefined || input.expectedUpdatedAt === null) {
          throw new CustomerCollectionConflictError(
            "This payment method already exists. Reload the latest settings before making changes."
          );
        }
        if (typeof input.expectedUpdatedAt === "string" && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(input.expectedUpdatedAt)) {
          throw new CustomerCollectionConflictError(
            "Provide a valid expected timestamp to update this payment method."
          );
        }
        const expectedDate = new Date(input.expectedUpdatedAt);
        if (isNaN(expectedDate.getTime())) {
          throw new CustomerCollectionConflictError(
            "Provide a valid expected timestamp to update this payment method."
          );
        }
        const actualTime = before.updatedAt.getTime();
        const expectedTime = expectedDate.getTime();
        if (actualTime !== expectedTime) {
          throw new PaymentMethodVersionConflictError(
            "This payment method was modified by another user. Reload the latest settings before making changes."
          );
        }
      } else if (input.expectedUpdatedAt) {
        throw new CustomerCollectionConflictError(
          "This payment method does not exist. It may have been removed."
        );
      }

      // FS-06: Weakening verification safeguard
      const isWeakening = before && ((before.requiresReceipt && !input.requiresReceipt) || (before.requiresReference && !input.requiresReference));
      const isBankMethod = input.code.includes("BANK") || input.code.includes("WIRE") || input.code.includes("TRANSFER") || input.name.toUpperCase().includes("BANK") || input.name.toUpperCase().includes("TRANSFER");
      const isBankWithoutEvidence = !before && isBankMethod && (!input.requiresReceipt || !input.requiresReference);

      if (isWeakening || isBankWithoutEvidence) {
        if (!input.auditReason || input.auditReason.trim().length < 10) {
          throw new PaymentMethodAuditReasonError();
        }
      }

      let row;
      if (before) {
        const updated = await tx.paymentMethod.updateMany({
          where: { code: input.code, updatedAt: before.updatedAt },
          data: {
            name: input.name.trim(),
            isActive: input.isActive,
            forCustomerCollection: input.forCustomerCollection,
            forPartnerPayment: input.forPartnerPayment,
            forPartnerPayout: input.forPartnerPayout,
            requiresReference: input.requiresReference,
            requiresReceipt: input.requiresReceipt,
          },
        });
        if (updated.count !== 1) {
          throw new PaymentMethodVersionConflictError(
            "This payment method was modified by another user. Reload the latest settings before making changes."
          );
        }
        row = await tx.paymentMethod.findUniqueOrThrow({ where: { code: input.code } });
      } else {
        row = await tx.paymentMethod.create({
          data: {
            code: input.code,
            name: input.name.trim(),
            isActive: input.isActive,
            forCustomerCollection: input.forCustomerCollection,
            forPartnerPayment: input.forPartnerPayment,
            forPartnerPayout: input.forPartnerPayout,
            requiresReference: input.requiresReference,
            requiresReceipt: input.requiresReceipt,
            createdByUserId: actorId,
          },
        });
      }
      await recordAudit(tx, {
        category: 'SETTINGS',
        entityType: 'PAYMENT_METHOD',
        entityId: auditEntityId('payment-method:' + input.code),
        action: before ? 'PAYMENT_METHOD_UPDATED' : 'PAYMENT_METHOD_CREATED',
        before,
        after: row,
        reason: input.auditReason?.trim() || undefined
      });
      return row;
    });
  }
}

export class CustomerCollectionService {
  constructor(private readonly liveFx = new LiveFxService()) {}
  async correct(bookingId: string, collectionId: string, actorId: string,
    input: { requestId: string; amount: string; reason: string }, transaction?: WalletTx) {
    const amount = parseNonnegativeCents(input.amount), reason = input.reason.trim();
    if (reason.length < 10 || reason.length > 1000) throw new CustomerCollectionConflictError("Explain the collection correction in 10 to 1000 characters.");
    const access = requestAccess.getStore();
    if (!transaction && access && (access.workspace !== "PLATFORM" || !hasPermission(access, "collections.record") || !hasPermission(access, "collections.reverse")))
      throw new CustomerCollectionConflictError("Only authorized platform staff can correct actual collections.");
    const hash = financialRequestHash(input.requestId, [bookingId, collectionId, actorId, money(amount), reason]);
    const run = async (tx: WalletTx) => {
      await lockBookingFinance(tx, bookingId);
      const booking = await tx.booking.findUnique({ where: { id: bookingId } });
      if (!booking) throw new CustomerCollectionNotFoundError();
      const actor = await tx.user.findUnique({ where: { id: actorId }, select: { role: true } });
      if (!actor || !["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(actor.role ?? "")) throw new CustomerCollectionConflictError("Only platform staff can correct actual collections.");
      const prior = await tx.administrativeAuditEvent.findUnique({ where: { id: input.requestId } });
      if (prior) {
        if (prior.action !== "COLLECTION_AMOUNT_CORRECTED" || prior.actorId !== actorId)
          throw new CustomerCollectionConflictError("This operation ID belongs to a different correction.");
        const saved = JSON.parse(prior.detail ?? "{}") as { requestHash?: string; result?: unknown };
        if (saved.requestHash !== hash)
          throw new CustomerCollectionConflictError("This operation ID belongs to a different correction.");
        return saved.result as { bookingId: string; originalCollectionId: string; reversalId: string; replacementCollectionId: string | null; amount: string; currencyCode: string; reconciliation: any };
      }
      if (!booking.financialPostedAt || booking.completionStatus !== "COMPLETED" || booking.exceptionStatus !== "NONE")
        throw new CustomerCollectionConflictError("Use this correction for a financially posted completed booking.");
      const review = await tx.bookingFinancialReview.findUnique({ where: { bookingId } });
      if (review?.status === "PENDING" && (!review.reasonCodes.length || review.reasonCodes.some(code => !code.startsWith("POST_COMPLETION_COLLECTION"))))
        throw new CustomerCollectionConflictError("Resolve the existing financial review before correcting this collection.");
      const original = await tx.bookingCustomerCollection.findFirst({ where: { id: collectionId, bookingId }, include: collectionFxInclude });
      if (!original || original.kind !== "PAYMENT" || original.collector !== "FOURTH_PIRAMIDA") throw new CustomerCollectionNotFoundError();
      if (original.reversedBy) throw new CustomerCollectionConflictError("This collection changed. Reload its latest amount before correcting it.");
      if (original.signedAmount.toFixed(2) === money(amount)) throw new CustomerCollectionConflictError("Enter a different actual collected amount.");
      const reversal = await tx.bookingCustomerCollection.create({ data: { bookingId, collector: original.collector, kind: "REVERSAL",
        recordingSource: "CORRECTION", signedAmount: original.signedAmount.negated(), currencyCode: original.currencyCode,
        methodCode: original.methodCode, occurredAt: new Date(), reference: original.reference, note: reason,
        reversalOfId: original.id, recordedByUserId: actorId } });
      const replacement = amount > 0n ? await tx.bookingCustomerCollection.create({ data: { bookingId,
        requestId: input.requestId, requestHash: hash, collector: original.collector, kind: "PAYMENT", recordingSource: "CORRECTION",
        signedAmount: money(amount), currencyCode: original.currencyCode, methodCode: original.methodCode,
        occurredAt: original.occurredAt, reference: original.reference, note: reason,
        receiptStorageKey: original.receiptStorageKey, recordedByUserId: actorId } }) : null;
      if (replacement && original.conversion) {
        const fx = original.conversion;
        const converted = convertMinorAtRate(amount, fx.unitsPerSource.toFixed(8));
        if (converted <= 0n) throw new CustomerCollectionConflictError("The corrected amount is too small for the frozen exchange rate.");
        await tx.bookingCustomerCollectionConversion.create({ data: { collectionId: replacement.id,
          liveFxObservationId: fx.liveFxObservationId, sourceSignedAmount: replacement.signedAmount,
          sourceCurrencyCode: fx.sourceCurrencyCode, settlementSignedAmount: money(converted), settlementCurrencyCode: fx.settlementCurrencyCode,
          unitsPerSource: fx.unitsPerSource, reason: `Original collection rate retained: ${reason}`.slice(0, 1000), approvedByUserId: actorId } });
      }
      await tx.bookingFinancialReview.upsert({ where: { bookingId }, create: { bookingId, reasonCodes: ["POST_COMPLETION_COLLECTION_CORRECTION"] },
        update: { status: "PENDING", reasonCodes: ["POST_COMPLETION_COLLECTION_CORRECTION"], resolvedAt: null, resolvedByUserId: null } });
      const reconciliation = await reconcileCompletedCollectionsInTransaction(tx, bookingId, actorId, reason);
      const result = { bookingId, originalCollectionId: original.id, reversalId: reversal.id,
        replacementCollectionId: replacement?.id ?? null, amount: money(amount), currencyCode: original.currencyCode.trim(), reconciliation };
      await tx.administrativeAuditEvent.create({ data: { id: input.requestId, actorId, partnerCompanyId: booking.partnerCompanyId,
        category: "FINANCE", entityType: "BOOKING_CUSTOMER_COLLECTION", entityId: original.id,
        action: "COLLECTION_AMOUNT_CORRECTED", detail: JSON.stringify({ requestHash: hash, before: original.signedAmount.toFixed(2), reason, result }) } });
      return result;
    };
    if (transaction) return run(transaction);
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await database.$transaction(run, { isolationLevel: "Serializable", timeout: 20000 }); }
      catch (error) {
        if (retryableFinancialConflict(error) && attempt < 2) continue;
        if (retryableFinancialConflict(error) || (error as { code?: string }).code === "P2002")
          throw new CustomerCollectionConflictError("The collection changed concurrently. Reload and retry with the current amount.");
        throw error;
      }
    }
    throw new CustomerCollectionConflictError("The collection correction could not be completed.");
  }
  async list(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await database.booking.findFirst({ where: { id: bookingId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) }, select: { id: true } });
    if (!booking) throw new CustomerCollectionNotFoundError();
    const records = await database.bookingCustomerCollection.findMany({ where: { bookingId },
      orderBy: [{ occurredAt: "asc" }, { createdAt: "asc" }], include: collectionFxInclude });
    if (scopePartnerCompanyId) {
      return records.map((record) => ({
        ...record,
        note: record.collector === "PARTNER" ? record.note : null,
        receiptStorageKey: record.collector === "PARTNER" ? record.receiptStorageKey : null,
      }));
    }
    return records;
  }

  async summary(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await database.booking.findFirst({ where: { id: bookingId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision, financialReview: true,
        exceptionCases: { orderBy: { requestedAt: "desc" }, take: 1 } } });
    if (!booking) throw new CustomerCollectionNotFoundError();
    const records = await database.bookingCustomerCollection.findMany({ where: { bookingId }, include: collectionFxInclude });
    const totals = new Map<string, bigint>();
    for (const record of records) {
      const key = `${record.collector}:${record.currencyCode.trim()}`;
      totals.set(key, (totals.get(key) ?? 0n) + BigInt(record.signedAmount.mul(100).toFixed(0)));
    }
    const actual = [...totals.entries()].map(([key, value]) => {
      const [collector, currencyCode] = key.split(":");
      return { collector, currencyCode, amount: money(value) };
    });
    const snapshot = effectiveCommercialSnapshot(booking);
    const settlementCurrency = snapshot?.settlementCurrencyCode.trim() ?? (booking.settlementCurrencyCode?.trim() ?? "USD");
    const customerCurrencyCode = booking.customerCurrencyCode?.trim() ?? settlementCurrency;
    const selling = scopePartnerCompanyId ? null : booking.customerSellingAmount?.toFixed(2) ?? null;
    const sameCurrency = customerCurrencyCode && actual.every((item) => item.currencyCode === customerCurrencyCode);
    const totalCustomer = [...totals.values()].reduce((a, b) => a + b, 0n);
    const outstanding = sameCurrency && selling !== null ? money(parseNonnegativeCents(selling) - totalCustomer) : null;
    const entitlement = snapshot?.settlementAmount.minus(booking.cancelledEntitlementAmount).toFixed(2) ?? null;
    const exceptionCharge = booking.exceptionStatus !== "NONE" ?
      booking.exceptionCases[0]?.finalAmount?.toFixed(2) ?? null : null;
    const settlementEntitlement = exceptionCharge ?? entitlement;
    const converted = customerCurrencyCode && settlementCurrency &&
      actual.every((item) => item.currencyCode === customerCurrencyCode) ?
      settlementCollections(records, customerCurrencyCode, settlementCurrency) : null;
    const signedSettlement = settlementEntitlement !== null && converted &&
      converted.missingConversionIds.length === 0 ?
      money(parseNonnegativeCents(settlementEntitlement) - converted.fpSettlementMinor) : null;

    let companyLedgerBalance: string | null = null;
    if (settlementCurrency && booking.partnerCompanyId) {
      const partnerLedgerAgg = await database.ledgerEntry.aggregate({
        where: { partnerCompanyId: booking.partnerCompanyId, currencyCode: settlementCurrency },
        _sum: { signedAmount: true },
      });
      companyLedgerBalance = partnerLedgerAgg._sum.signedAmount ? partnerLedgerAgg._sum.signedAmount.toFixed(2) : "0.00";
    }

    const isFullySettled = signedSettlement === "0.00";
    const netRemainingSettlement = signedSettlement;

    return {
      businessRulesVersion: booking.businessRulesVersion,
      completionStatus: booking.completionStatus,
      financialPostedAt: booking.financialPostedAt,
      customerCollectionMode: booking.customerCollectionMode,
      customerSellingAmount: selling, customerCurrencyCode,
      declaredPartnerCollectionAmount: scopePartnerCompanyId ? null : booking.declaredPartnerCollectionAmount?.toFixed(2) ?? null,
      expectedFpCollectionAmount: booking.expectedFpCollectionAmount?.toFixed(2) ?? null,
      actualCollections: actual, customerOutstanding: outstanding,
      fpCollectionInSettlementCurrency: converted && !converted.missingConversionIds.length ?
        money(converted.fpSettlementMinor) : null,
      pendingFxConversionIds: converted?.missingConversionIds ?? [],
      confirmedB2bEntitlement: entitlement, settlementCurrencyCode: settlementCurrency,
      exceptionStatus: booking.exceptionStatus, exceptionChargeAmount: exceptionCharge,
      bookingSettlementBeforeTransfers: signedSettlement,
      isFullySettled,
      netRemainingSettlement,
      companyLedgerBalance,
      financialReviewStatus: scopePartnerCompanyId ? null : booking.financialReview?.status ?? null,
      financialReviewReasons: scopePartnerCompanyId ? [] : booking.financialReview?.reasonCodes ?? [],
      direction: isFullySettled
        ? "SETTLED"
        : signedSettlement === null
        ? null
        : signedSettlement.startsWith("-")
        ? "FP_OWES_PARTNER"
        : signedSettlement === "0.00"
        ? "SETTLED"
        : "PARTNER_OWES_FP",
    };
  }

  async record(input: CollectionInput, transaction?: WalletTx, confirmationRequestId?: string) {
    const amount = cents(input.amount);
    if (input.scopePartnerCompanyId && input.collector !== "PARTNER") {
      throw new CustomerCollectionConflictError("Partners may record only money their own company collected.");
    }
    if (!/^[A-Z]{3}$/.test(input.currencyCode) || !input.methodCode || !Number.isFinite(input.occurredAt.getTime()) ||
      input.occurredAt.getTime() > Date.now() + 300000 ||
      input.kind === "REFUND" && (!input.note || input.note.trim().length < 10)) {
      throw new CustomerCollectionConflictError("Check the currency, payment method, date, and refund reason.");
    }
    const requestHash = financialRequestHash(input.requestId, [input.bookingId, input.scopePartnerCompanyId,
      input.collector, input.kind, money(amount), input.currencyCode, input.methodCode,
      input.occurredAt.toISOString(), input.reference?.trim() ?? null, input.note?.trim() ?? null,
      input.actorId, input.receiptId ?? null]);
    const preflight = await (transaction ?? database).booking.findFirst({
      where: {
        id: input.bookingId,
        ...(input.scopePartnerCompanyId ? { partnerCompanyId: input.scopePartnerCompanyId } : {}),
      },
      include: {
        commercialSnapshot: true,
        commercialRevisions: latestCommercialRevision,
      },
    });
    if (preflight?.businessRulesVersion === 2 && input.scopePartnerCompanyId) {
      throw new CustomerCollectionConflictError("Customer collection is managed by Platform Admin.");
    }
    if (
      preflight &&
      preflight.businessRulesVersion >= 2 &&
      preflight.customerCollectionMode &&
      preflight.customerCollectionMode !== input.collector
    ) {
      throw new CustomerCollectionConflictError(
        `This booking is configured for ${preflight.customerCollectionMode === "FOURTH_PIRAMIDA" ? "Fourth Piramida" : "Partner"} collection only.`,
      );
    }
    const preflightSnapshot = preflight ? effectiveCommercialSnapshot(preflight) : null;
    const effectiveSettlementCurrencyPreflight = preflightSnapshot?.settlementCurrencyCode?.trim() ?? "USD";
    const sameCurrencyPreflight = input.currencyCode === effectiveSettlementCurrencyPreflight;
    if (preflight?.businessRulesVersion === 2 && input.collector === "FOURTH_PIRAMIDA" && input.currencyCode !== "USD") {
      if (!sameCurrencyPreflight) {
        // A retried operation must use its original immutable conversion, even if
        // the provider or cached rates are no longer available today.
        const previous = await (transaction ?? database).bookingCustomerCollection.findUnique({
          where: { bookingId_requestId: { bookingId: input.bookingId, requestId: input.requestId } },
        });
        if (!previous && !transaction && !input.fxRateOverride) await this.liveFx.ensureRate(input.currencyCode);
      }
    }
    const write = async (tx: WalletTx) => {
      await lockBookingFinance(tx, input.bookingId);
      const locked = await tx.booking.updateMany({ where: { id: input.bookingId,
        approvalStatus: { not: "DRAFT" },
        ...(input.scopePartnerCompanyId ? { partnerCompanyId: input.scopePartnerCompanyId } : {}) },
      data: { updatedAt: new Date() } });
      if (locked.count !== 1) throw new CustomerCollectionNotFoundError();
      const previous = await tx.bookingCustomerCollection.findUnique({ where: {
        bookingId_requestId: { bookingId: input.bookingId, requestId: input.requestId },
      } });
      if (previous) {
        if (previous.requestHash !== requestHash) {
          throw new CustomerCollectionConflictError("This operation ID was already used with different collection details.");
        }
        return previous;
      }
      const booking = await tx.booking.findUniqueOrThrow({
        where: { id: input.bookingId },
        include: {
          commercialSnapshot: true,
          commercialRevisions: latestCommercialRevision,
        },
      });
      const snapshot = effectiveCommercialSnapshot(booking);
      if (
        booking.businessRulesVersion >= 2 &&
        booking.customerCollectionMode &&
        booking.customerCollectionMode !== input.collector
      ) {
        throw new CustomerCollectionConflictError(
          `This booking is configured for ${booking.customerCollectionMode === "FOURTH_PIRAMIDA" ? "Fourth Piramida" : "Partner"} collection only.`,
        );
      }
      const effectiveCustomerCurrency = (booking.customerCurrencyCode?.trim() ?? snapshot?.settlementCurrencyCode?.trim() ?? booking.settlementCurrencyCode?.trim() ?? "USD");
      if (input.currencyCode !== effectiveCustomerCurrency) {
        throw new CustomerCollectionConflictError("Customer collections must use the booking's customer selling currency.");
      }
      if (!booking.customerCurrencyCode) {
        await tx.booking.update({
          where: { id: input.bookingId },
          data: { customerCurrencyCode: effectiveCustomerCurrency },
        });
      }
      const method = await tx.paymentMethod.findUnique({ where: { code: input.methodCode } });
      if (!method?.isActive || !method.forCustomerCollection) {
        throw new CustomerCollectionConflictError("Choose an active customer collection method.");
      }
      if (method.requiresReference && !input.reference?.trim()) {
        throw new CustomerCollectionConflictError("This payment method requires a reference.");
      }
      if (method.requiresReceipt && !input.receiptId) {
        throw new CustomerCollectionConflictError("This payment method requires a receipt.");
      }
      let receiptStorageKey: string | null = null;
      if (input.receiptId) {
        const reserved = confirmationRequestId ? await tx.bookingCollectionConfirmationRequest.findFirst({ where: {
          id: confirmationRequestId, bookingId: input.bookingId, requestedByUserId: input.actorId,
          receiptId: input.receiptId, status: "PENDING" }, select: { id: true } }) : null;
        const receiptCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const receipt = await tx.financeReceipt.findFirst({ where: { id: input.receiptId,
          partnerCompanyId: booking.partnerCompanyId, bookingId: input.bookingId,
          purpose: "COLLECTION", collector: input.collector,
          uploadedByUserId: input.actorId, claimedAt: reserved ? { not: null } : null, expiredAt: null,
          ...(!reserved ? { createdAt: { gte: receiptCutoff } } : {}) } });
        if (!receipt) throw new CustomerCollectionConflictError("The receipt is unavailable, expired, or already used. Select the file again.");
        const claimed = reserved ? { count: 1 } : await tx.financeReceipt.updateMany({ where: { id: receipt.id, claimedAt: null,
          expiredAt: null, createdAt: { gte: receiptCutoff } },
          data: { claimedAt: new Date() } });
        if (claimed.count !== 1) throw new CustomerCollectionConflictError("The receipt was already used.");
        receiptStorageKey = receipt.storageKey;
      }
      const record = await tx.bookingCustomerCollection.create({ data: {
        requestId: input.requestId, requestHash,
        bookingId: input.bookingId, collector: input.collector, kind: input.kind,
        signedAmount: input.kind === "REFUND" ? money(-amount) : money(amount),
        currencyCode: input.currencyCode, methodCode: input.methodCode,
        occurredAt: input.occurredAt, reference: input.reference?.trim() ?? null,
        note: input.note?.trim() ?? null, recordedByUserId: input.actorId, receiptStorageKey,
      } });
      const effectiveSettlementCurrency = snapshot?.settlementCurrencyCode?.trim() ?? "USD";
      const sameCurrency = input.currencyCode === effectiveSettlementCurrency;
      if (booking.businessRulesVersion === 2 && input.collector === "FOURTH_PIRAMIDA" && input.currencyCode !== "USD") {
        if (!sameCurrency && effectiveSettlementCurrency !== "USD") throw new CustomerCollectionConflictError("Confirm this booking in USD before recording a cross-currency collection.");
        if (!sameCurrency) {
          if (input.fxRateOverride) {
            const fxReason = input.fxRateOverride.reason.trim();
            if (fxReason.length < 10 || fxReason.length > 1000) {
              throw new CustomerCollectionConflictError("Explain the rate source and approval in at least ten characters.");
            }
            try {
              parseRateScaled(input.fxRateOverride.unitsPerSource);
            } catch {
              throw new CustomerCollectionConflictError("Enter a positive conversion rate with at most eight decimal places.");
            }
            const sourceMinor = amountMinor(record.signedAmount);
            const convertedMinor = convertMinorAtRate(sourceMinor, input.fxRateOverride.unitsPerSource);
            const convertedAbsolute = convertedMinor < 0n ? -convertedMinor : convertedMinor;
            if (convertedAbsolute === 0n || convertedAbsolute > 99999999999999n) {
              throw new CustomerCollectionConflictError("The converted amount is outside the supported money range.");
            }
            await tx.bookingCustomerCollectionConversion.create({ data: {
              collectionId: record.id,
              sourceSignedAmount: record.signedAmount,
              sourceCurrencyCode: input.currencyCode,
              settlementSignedAmount: formatMinor(convertedMinor),
              settlementCurrencyCode: effectiveSettlementCurrency,
              unitsPerSource: input.fxRateOverride.unitsPerSource,
              reason: fxReason,
              approvedByUserId: input.actorId,
              approvedAt: input.occurredAt,
            } });
          } else {
            await this.liveFx.freezeCollection(tx, record, input.actorId);
          }
        }
      }
      if (booking.financialPostedAt || booking.exceptionStatus !== "NONE") {
        const reviewReason = booking.exceptionStatus === "NONE" ?
          "POST_COMPLETION_COLLECTION" : "POST_EXCEPTION_COLLECTION";
        await tx.bookingFinancialReview.upsert({ where: { bookingId: input.bookingId },
          create: { bookingId: input.bookingId, reasonCodes: [reviewReason] },
          update: { status: "PENDING", reasonCodes: { set: [reviewReason] },
            resolvedAt: null, resolvedByUserId: null } });
      }
      return record;
    };
    return transaction ? write(transaction) : database.$transaction(write);
  }

  async reverse(collectionId: string, scopePartnerCompanyId: string | null, actorId: string, reason: string, transaction?: WalletTx) {
    if (reason.trim().length < 10 || reason.length > 1000) {
      throw new CustomerCollectionConflictError("A reversal needs a clear reason.");
    }
    const write = async (tx: WalletTx) => {
      const original = await tx.bookingCustomerCollection.findFirst({ where: { id: collectionId,
        ...(scopePartnerCompanyId ? { booking: { partnerCompanyId: scopePartnerCompanyId } } : {}) } });
      if (!original) throw new CustomerCollectionNotFoundError();
      if (scopePartnerCompanyId && original.collector !== "PARTNER") {
        throw new CustomerCollectionConflictError("Partners may reverse only collections recorded for their own company.");
      }
      await lockBookingFinance(tx, original.bookingId);
      await tx.booking.update({ where: { id: original.bookingId }, data: { updatedAt: new Date() } });
      if (original.kind === "REVERSAL") throw new CustomerCollectionConflictError("A reversal cannot be reversed again.");
      const previous = await tx.bookingCustomerCollection.findUnique({ where: { reversalOfId: collectionId } });
      if (previous) throw new CustomerCollectionConflictError("This collection was already reversed.");
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: original.bookingId } });
      if (scopePartnerCompanyId && booking.businessRulesVersion >= 2) throw new CustomerCollectionConflictError("Only Platform Admin manages actual customer collections.");
      const reversed = await tx.bookingCustomerCollection.create({ data: {
        bookingId: original.bookingId, collector: original.collector, kind: "REVERSAL",
        signedAmount: original.signedAmount.negated(), currencyCode: original.currencyCode,
        methodCode: original.methodCode, occurredAt: new Date(),
        reference: original.reference, note: reason.trim(), reversalOfId: original.id,
        recordedByUserId: actorId,
      } });
      if (booking.financialPostedAt || booking.exceptionStatus !== "NONE") {
        const reviewReason = booking.exceptionStatus === "NONE" ?
          "POST_COMPLETION_COLLECTION_REVERSAL" : "POST_EXCEPTION_COLLECTION_REVERSAL";
        await tx.bookingFinancialReview.upsert({ where: { bookingId: original.bookingId },
          create: { bookingId: original.bookingId, reasonCodes: [reviewReason] },
          update: { status: "PENDING", reasonCodes: { set: [reviewReason] },
            resolvedAt: null, resolvedByUserId: null } });
      }
      return reversed;
    };
    return transaction ? write(transaction) : database.$transaction(write);
  }
}
