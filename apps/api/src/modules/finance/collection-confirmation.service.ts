import { database } from "../../database.js";
import { requestAccess } from "../../access-context.js";
import { hasPermission } from "@fourth-piramida/access";
import { CustomerCollectionService, CustomerCollectionConflictError, CustomerCollectionNotFoundError, type CollectionInput } from "./customer-collection.service.js";
import { financialRequestHash } from "./financial-request.js";
import { lockBookingFinance } from "../wallet/wallet-booking.js";
import { retryableFinancialConflict, type WalletTx } from "../wallet/wallet-core.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";
import { reconcileCompletedCollectionsInTransaction } from "./booking-completion.service.js";
import { notifyBookingEvent } from "../bookings/booking-notifications.js";
import { LiveFxService } from "./live-fx.service.js";

type Input = Omit<CollectionInput, "scopePartnerCompanyId">;
const include = { method: { select: { code: true, name: true } },
  requestedByUser: { select: { id: true, name: true } }, approvedByUser: { select: { id: true, name: true } } } as const;
function conflict(message: string): never { throw new CustomerCollectionConflictError(message); }
const signature = (value: Input) => financialRequestHash(value.requestId, [value.bookingId, value.actorId,
  value.collector, value.kind, Number(value.amount).toFixed(2), value.currencyCode, value.methodCode,
  value.occurredAt.toISOString(), value.reference?.trim() ?? null, value.note?.trim() ?? null, value.receiptId ?? null]);

async function transaction<T>(run: (tx: WalletTx) => Promise<T>) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await database.$transaction(run, { isolationLevel: "Serializable", timeout: 20000 }); }
    catch (error) {
      if ((retryableFinancialConflict(error) || (error as { code?: string }).code === "P2002") && attempt < 2) continue;
      if ((error as { code?: string }).code === "P2002") conflict("This operation ID was already used with different collection details.");
      throw error;
    }
  }
  return conflict("The collection changed concurrently. Reload and retry with the current amount.");
}

async function actor(tx: WalletTx, actorId: string, side: "PLATFORM" | "PARTNER", companyId?: string, bookingId?: string) {
  const access = requestAccess.getStore();
  if (access && (access.userId !== actorId || access.workspace !== side || !hasPermission(access, "collections.view") || !hasPermission(access, "collections.record")))
    conflict("Only authorized staff can manage collection confirmations.");
  const row = await tx.user.findUnique({ where: { id: actorId }, select: { role: true, partnerCompanyId: true, suspendedAt: true, accessExpiresAt: true,
    emailVerified: true, mustChangePassword: true, accessRole: { select: { archivedAt: true, permissions: true, bookingScope: true } } } });
  if (!row || row.suspendedAt || row.accessExpiresAt && row.accessExpiresAt <= new Date()
    || ![`${side}_ADMIN`, `${side}_STAFF`].includes(row.role ?? "")
    || side === "PARTNER" && row.partnerCompanyId !== companyId)
    conflict("Only authorized staff can manage collection confirmations.");
  if (row.role?.endsWith("_STAFF") && (!row.emailVerified || row.mustChangePassword || !row.accessRole || row.accessRole.archivedAt
    || !row.accessRole.permissions.includes("collections.view") || !row.accessRole.permissions.includes("collections.record")
    || row.accessRole.bookingScope === "ASSIGNED" && (!bookingId || !await tx.bookingStaffAssignment.count({ where: { bookingId, userId: actorId } }))))
    conflict("Only authorized staff can manage collection confirmations.");
}

async function notice(tx: WalletTx, booking: { id: string; partnerCompanyId: string; officialReference: string | null }, eventId: string, approved: boolean, kind: "RECORD" | "REVERSAL" | "CORRECTION" = "RECORD") {
  const isReversal = kind === "REVERSAL";
  const isCorrection = kind === "CORRECTION";
  return notifyBookingEvent(tx, booking, eventId,
    approved
      ? (isReversal ? "Collection Reversal Confirmed by Partner" : isCorrection ? "Collection Correction Confirmed by Partner" : "Collection Confirmed by Partner")
      : (isReversal ? "Collection Reversal Confirmation Requested" : isCorrection ? "Collection Correction Confirmation Requested" : "Collection Confirmation Requested"),
    approved ? "ADMIN" : "PARTNER",
    approved
      ? (isReversal ? "The partner confirmed a collection reversal. Open the booking to review its financial details." : isCorrection ? "The partner confirmed a collection correction. Open the booking to review its financial details." : "The partner confirmed a collection. Open the booking to review its financial details.")
      : (isReversal ? "A collection reversal needs your confirmation. Open the booking to review and confirm." : isCorrection ? "A collection correction needs your confirmation. Open the booking to review and confirm." : "A collection needs your confirmation. Open the booking to review the amount and payment details."),
    false, "BOOKING", { platform: `/bookings?collectionBookingId=${booking.id}`, partner: `/partner/bookings?collectionBookingId=${booking.id}` },
    { permission: "collections.view", sourceType: "booking_collection_confirmation" });
}

export class CollectionConfirmationService {
  constructor(private readonly collections = new CustomerCollectionService()) {}

  private async foreignFx(bookingId: string, currency: string, requestId: string) {
    const booking = await database.booking.findUnique({ where: { id: bookingId }, include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
    if (booking?.businessRulesVersion === 2 && currency !== "USD" && currency !== effectiveCommercialSnapshot(booking)?.settlementCurrencyCode.trim()
      && !await database.bookingCustomerCollection.findUnique({ where: { bookingId_requestId: { bookingId, requestId } } })) await new LiveFxService().ensureRate(currency);
  }

  private async review(tx: WalletTx, bookingId: string) {
    const review = await tx.bookingFinancialReview.findUnique({ where: { bookingId } });
    if (review?.status === "PENDING" && (!review.reasonCodes.length || review.reasonCodes.some(code => !code.startsWith("POST_COMPLETION_COLLECTION") && !code.startsWith("POST_EXCEPTION_COLLECTION"))))
      conflict("Resolve the existing financial review before correcting this collection.");
  }

  async recordDirect(input: Input) {
    if (!input.fxRateOverride) await this.foreignFx(input.bookingId, input.currencyCode, input.requestId);
    return transaction(async tx => {
      await actor(tx, input.actorId, "PLATFORM", undefined, input.bookingId); await lockBookingFinance(tx, input.bookingId);
      if (await tx.bookingCollectionConfirmationRequest.findUnique({ where: { bookingId_requestId: { bookingId: input.bookingId, requestId: input.requestId } } }))
        conflict("This operation ID was already used with different collection details.");
      const prior = await tx.bookingCustomerCollection.findUnique({ where: { bookingId_requestId: { bookingId: input.bookingId, requestId: input.requestId } } });
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: input.bookingId } });
      if (!prior && booking.financialPostedAt) {
        await this.review(tx, booking.id);
        if (input.kind === "PAYMENT" && input.collector === "FOURTH_PIRAMIDA" && await tx.bookingCustomerCollection.findFirst({ where: { bookingId: booking.id, recordingSource: "AUTO_COMPLETION", reversedBy: null } }))
          conflict("Use Correct amount to change an automatic completion collection.");
      }
      const collection = await this.collections.record({ ...input, scopePartnerCompanyId: null }, tx);
      if (!prior) {
        if (booking.financialPostedAt) await reconcileCompletedCollectionsInTransaction(tx, booking.id, input.actorId, input.note?.trim() && input.note.trim().length >= 10 ? input.note.trim() : "Admin recorded a verified actual collection without partner confirmation");
        await tx.administrativeAuditEvent.create({ data: { actorId: input.actorId, partnerCompanyId: booking.partnerCompanyId, category: "FINANCE", entityType: "BOOKING_CUSTOMER_COLLECTION",
          entityId: collection.id, action: "COLLECTION_CONFIRMATION_BYPASSED" } });
      }
      return collection;
    });
  }

  async list(bookingId: string, companyId: string | null) {
    const booking = await database.booking.findFirst({ where: { id: bookingId, ...(companyId ? { partnerCompanyId: companyId } : {}) }, select: { id: true } });
    if (!booking) throw new CustomerCollectionNotFoundError();
    return database.bookingCollectionConfirmationRequest.findMany({ where: { bookingId, ...(companyId ? { partnerCompanyId: companyId } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], include });
  }

  async create(input: Input) {
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(input.amount) || Number(input.amount) <= 0
      || !Number.isFinite(input.occurredAt.getTime()) || input.occurredAt.getTime() > Date.now() + 300000
      || input.kind === "REFUND" && (input.note?.trim().length ?? 0) < 10)
      conflict("Check the currency, payment method, date, and refund reason.");
    return transaction(async tx => {
      await actor(tx, input.actorId, "PLATFORM", undefined, input.bookingId);
      await lockBookingFinance(tx, input.bookingId);
      const booking = await tx.booking.findFirst({ where: { id: input.bookingId, approvalStatus: { not: "DRAFT" } },
        include: { partnerCompany: { select: { status: true } }, commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
      if (!booking) throw new CustomerCollectionNotFoundError();
      const prior = await tx.bookingCollectionConfirmationRequest.findUnique({ where: { bookingId_requestId: { bookingId: input.bookingId, requestId: input.requestId } }, include });
      if (prior) {
        const hash = signature({ ...prior, amount: prior.amount.toFixed(2), kind: prior.kind === "REFUND" ? "REFUND" : "PAYMENT", actorId: prior.requestedByUserId });
        if (signature(input) !== hash) conflict("This operation ID was already used with different collection details.");
        return { pendingConfirmation: prior.status === "PENDING", request: prior };
      }
      if (await tx.bookingCustomerCollection.findUnique({ where: { bookingId_requestId: { bookingId: input.bookingId, requestId: input.requestId } } }))
        conflict("This operation ID was already used with different collection details.");
      if (booking.partnerCompany.status !== "ACTIVE") conflict("The partner company must be active to confirm a collection.");
      if (booking.financialPostedAt && input.kind === "PAYMENT" && input.collector === "FOURTH_PIRAMIDA"
        && await tx.bookingCustomerCollection.findFirst({ where: { bookingId: booking.id, recordingSource: "AUTO_COMPLETION", reversedBy: null } }))
        conflict("Use Correct amount to change an automatic completion collection.");
      const currency = booking.customerCurrencyCode?.trim() ?? effectiveCommercialSnapshot(booking)?.settlementCurrencyCode.trim() ?? booking.settlementCurrencyCode?.trim() ?? "USD";
      if (input.currencyCode !== currency) conflict("Customer collections must use the booking's customer selling currency.");
      const method = await tx.paymentMethod.findUnique({ where: { code: input.methodCode } });
      if (!method?.isActive || !method.forCustomerCollection) conflict("Choose an active customer collection method.");
      if (method.requiresReference && !input.reference?.trim()) conflict("This payment method requires a reference.");
      if (method.requiresReceipt && !input.receiptId) conflict("This payment method requires a receipt.");
      let receiptStorageKey: string | null = null;
      if (input.receiptId) {
        const receipt = await tx.financeReceipt.findFirst({ where: { id: input.receiptId, bookingId: booking.id, partnerCompanyId: booking.partnerCompanyId,
          purpose: "COLLECTION", collector: input.collector, uploadedByUserId: input.actorId, claimedAt: null, expiredAt: null, createdAt: { gte: new Date(Date.now()-86400000) } } });
        if (!receipt) conflict("The receipt is unavailable, expired, or already used. Select the file again.");
        const claimed = await tx.financeReceipt.updateMany({ where: { id: receipt.id, claimedAt: null, expiredAt: null }, data: { claimedAt: new Date() } });
        if (claimed.count !== 1) conflict("The receipt was already used.");
        receiptStorageKey = receipt.storageKey;
      }
      const request = await tx.bookingCollectionConfirmationRequest.create({ data: { bookingId: booking.id, partnerCompanyId: booking.partnerCompanyId,
        requestId: input.requestId, collector: input.collector, kind: input.kind, amount: input.amount, currencyCode: input.currencyCode,
        methodCode: input.methodCode, occurredAt: input.occurredAt, reference: input.reference?.trim() ?? null, note: input.note?.trim() ?? null,
        receiptId: input.receiptId ?? null, receiptStorageKey, requestedByUserId: input.actorId }, include });
      await tx.administrativeAuditEvent.create({ data: { actorId: input.actorId, partnerCompanyId: booking.partnerCompanyId, category: "FINANCE",
        entityType: "COLLECTION_CONFIRMATION", entityId: request.id, action: "COLLECTION_CONFIRMATION_REQUESTED", detail: JSON.stringify({ requestHash: signature(input) }) } });
      await notice(tx, booking, request.id, false, "RECORD");
      return { pendingConfirmation: true, request };
    });
  }

  async createReversal(bookingId: string, collectionId: string, actorId: string, reason: string, requestId: string) {
    if (reason.trim().length < 10 || reason.length > 1000) conflict("A reversal needs a clear reason (10 to 1000 characters).");
    return transaction(async tx => {
      await actor(tx, actorId, "PLATFORM", undefined, bookingId);
      await lockBookingFinance(tx, bookingId);
      const booking = await tx.booking.findFirst({ where: { id: bookingId, approvalStatus: { not: "DRAFT" } },
        include: { partnerCompany: { select: { status: true } } } });
      if (!booking) throw new CustomerCollectionNotFoundError();
      const original = await tx.bookingCustomerCollection.findFirst({ where: { id: collectionId, bookingId }, include: { reversedBy: { select: { id: true } } } });
      if (!original) throw new CustomerCollectionNotFoundError();
      if (original.kind === "REVERSAL") conflict("A reversal cannot be reversed again.");
      const priorReversal = await tx.bookingCustomerCollection.findUnique({ where: { reversalOfId: collectionId } });
      if (priorReversal) conflict("This collection was already reversed.");
      const pendingReq = await tx.bookingCollectionConfirmationRequest.findFirst({
        where: { bookingId, collectionId, kind: "REVERSAL", status: "PENDING" },
        include
      });
      if (pendingReq) return { pendingConfirmation: true, request: pendingReq };
      if (booking.partnerCompany.status !== "ACTIVE") conflict("The partner company must be active to confirm a collection reversal.");

      const amountStr = original.signedAmount.isNegative()
        ? original.signedAmount.negated().toFixed(2)
        : original.signedAmount.toFixed(2);

      const request = await tx.bookingCollectionConfirmationRequest.create({
        data: {
          bookingId: booking.id,
          partnerCompanyId: booking.partnerCompanyId,
          requestId,
          collector: original.collector,
          kind: "REVERSAL",
          amount: amountStr,
          currencyCode: original.currencyCode,
          methodCode: original.methodCode,
          occurredAt: new Date(),
          reference: original.reference,
          note: reason.trim(),
          collectionId: original.id,
          requestedByUserId: actorId,
        },
        include
      });
      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          partnerCompanyId: booking.partnerCompanyId,
          category: "FINANCE",
          entityType: "COLLECTION_CONFIRMATION",
          entityId: request.id,
          action: "COLLECTION_REVERSAL_CONFIRMATION_REQUESTED",
          detail: JSON.stringify({ collectionId: original.id, reason: reason.trim() })
        }
      });
      await notice(tx, booking, request.id, false, "REVERSAL");
      return { pendingConfirmation: true, request };
    });
  }

  async createCorrection(bookingId: string, collectionId: string, actorId: string, amount: string, reason: string, requestId: string) {
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(amount)) conflict("Enter a valid corrected amount.");
    if (reason.trim().length < 10 || reason.length > 1000) conflict("A correction needs a clear reason (10 to 1000 characters).");
    return transaction(async tx => {
      await actor(tx, actorId, "PLATFORM", undefined, bookingId);
      await lockBookingFinance(tx, bookingId);
      const booking = await tx.booking.findFirst({ where: { id: bookingId, approvalStatus: { not: "DRAFT" } },
        include: { partnerCompany: { select: { status: true } } } });
      if (!booking) throw new CustomerCollectionNotFoundError();
      const original = await tx.bookingCustomerCollection.findFirst({ where: { id: collectionId, bookingId }, include: { reversedBy: { select: { id: true } } } });
      if (!original || original.kind !== "PAYMENT" || original.collector !== "FOURTH_PIRAMIDA") throw new CustomerCollectionNotFoundError();
      if (original.reversedBy) conflict("This collection changed. Reload its latest amount before correcting it.");
      if (original.signedAmount.toFixed(2) === Number(amount).toFixed(2)) conflict("Enter a different actual collected amount.");
      const pendingReq = await tx.bookingCollectionConfirmationRequest.findFirst({
        where: { bookingId, collectionId, status: "PENDING" },
        include
      });
      if (pendingReq) return { pendingConfirmation: true, request: pendingReq };
      if (booking.partnerCompany.status !== "ACTIVE") conflict("The partner company must be active to confirm a collection correction.");

      const request = await tx.bookingCollectionConfirmationRequest.create({
        data: {
          bookingId: booking.id,
          partnerCompanyId: booking.partnerCompanyId,
          requestId,
          collector: original.collector,
          kind: "PAYMENT",
          amount: Number(amount).toFixed(2),
          currencyCode: original.currencyCode,
          methodCode: original.methodCode,
          occurredAt: original.occurredAt,
          reference: original.reference,
          note: reason.trim(),
          collectionId: original.id,
          requestedByUserId: actorId,
        },
        include
      });
      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          partnerCompanyId: booking.partnerCompanyId,
          category: "FINANCE",
          entityType: "COLLECTION_CONFIRMATION",
          entityId: request.id,
          action: "COLLECTION_CORRECTION_CONFIRMATION_REQUESTED",
          detail: JSON.stringify({ collectionId: original.id, correctedAmount: Number(amount).toFixed(2), reason: reason.trim() })
        }
      });
      await notice(tx, booking, request.id, false, "CORRECTION");
      return { pendingConfirmation: true, request };
    });
  }

  async approve(bookingId: string, requestId: string, companyId: string, actorId: string) {
    const preliminary = await database.bookingCollectionConfirmationRequest.findFirst({ where: { id: requestId, bookingId, partnerCompanyId: companyId }, include: { booking: { select: { businessRulesVersion: true, settlementCurrencyCode: true } } } });
    if (!preliminary) throw new CustomerCollectionNotFoundError();
    if (preliminary.status === "PENDING") await this.foreignFx(bookingId, preliminary.currencyCode.trim(), preliminary.requestId);
    return transaction(async tx => {
      await actor(tx, actorId, "PARTNER", companyId, bookingId);
      await lockBookingFinance(tx, bookingId);
      const request = await tx.bookingCollectionConfirmationRequest.findFirst({ where: { id: requestId, bookingId, partnerCompanyId: companyId }, include: { booking: { include: { partnerCompany: { select: { status: true } } } } } });
      if (!request) throw new CustomerCollectionNotFoundError();
      if (request.booking.partnerCompany.status !== "ACTIVE") conflict("The partner company must be active to confirm a collection.");
      if (request.status === "APPROVED" && request.collectionId) return { approved: true, request, collection: await tx.bookingCustomerCollection.findUniqueOrThrow({ where: { id: request.collectionId } }) };
      if (request.status !== "PENDING") conflict("This collection request is no longer pending.");
      if (request.booking.financialPostedAt) await this.review(tx, bookingId);
      let collection: { id: string };
      if (request.kind === "REVERSAL" && request.collectionId) {
        collection = await this.collections.reverse(request.collectionId, null, request.requestedByUserId, request.note ?? "Partner confirmed collection reversal", tx);
      } else if (request.collectionId) {
        const result = await this.collections.correct(bookingId, request.collectionId, request.requestedByUserId, {
          requestId: request.requestId,
          amount: request.amount.toFixed(2),
          reason: request.note ?? "Partner confirmed collection correction",
        }, tx);
        collection = { id: result.replacementCollectionId ?? result.reversalId };
      } else {
        collection = await this.collections.record({ bookingId, scopePartnerCompanyId: null, requestId: request.requestId,
          collector: request.collector, kind: request.kind === "REFUND" ? "REFUND" : "PAYMENT", amount: request.amount.toFixed(2), currencyCode: request.currencyCode.trim(),
          methodCode: request.methodCode, occurredAt: request.occurredAt, reference: request.reference, note: request.note,
          receiptId: request.receiptId, actorId: request.requestedByUserId }, tx, request.id);
      }
      if (request.booking.financialPostedAt) await reconcileCompletedCollectionsInTransaction(tx, bookingId, actorId,
        request.kind === "REVERSAL" ? "Partner confirmed the customer collection reversal"
        : request.collectionId ? "Partner confirmed the customer collection correction"
        : "Partner confirmed the actual customer collection payment", "PARTNER_ADMIN");
      const updated = await tx.bookingCollectionConfirmationRequest.update({ where: { id: request.id }, data: { status: "APPROVED", approvedByUserId: actorId, approvedAt: new Date(), collectionId: collection.id } });
      const audit = await tx.administrativeAuditEvent.create({ data: { actorId, partnerCompanyId: companyId, category: "FINANCE", entityType: "COLLECTION_CONFIRMATION",
        entityId: request.id, action: "COLLECTION_CONFIRMATION_APPROVED", detail: JSON.stringify({ collectionId: collection.id }) } });
      await notice(tx, request.booking, audit.id, true, request.kind === "REVERSAL" ? "REVERSAL" : request.collectionId ? "CORRECTION" : "RECORD");
      const resolvedCollection = await tx.bookingCustomerCollection.findUniqueOrThrow({ where: { id: collection.id } });
      return { approved: true, request: updated, collection: resolvedCollection };
    });
  }

  async cancel(bookingId: string, requestId: string, actorId: string) {
    return transaction(async tx => {
      await actor(tx, actorId, "PLATFORM", undefined, bookingId); await lockBookingFinance(tx, bookingId);
      const request = await tx.bookingCollectionConfirmationRequest.findFirst({ where: { id: requestId, bookingId } });
      if (!request) throw new CustomerCollectionNotFoundError();
      if (request.status === "CANCELLED") return { cancelled: true, request };
      if (request.status !== "PENDING") conflict("This collection request is no longer pending.");
      const updated = await tx.bookingCollectionConfirmationRequest.update({ where: { id: requestId }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      await tx.administrativeAuditEvent.create({ data: { actorId, partnerCompanyId: request.partnerCompanyId, category: "FINANCE",
        entityType: "COLLECTION_CONFIRMATION", entityId: request.id, action: "COLLECTION_CONFIRMATION_CANCELLED" } });
      return { cancelled: true, request: updated };
    });
  }
}
