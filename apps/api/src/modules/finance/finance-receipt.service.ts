import { isReadableUpload } from "../../storage/private-preview.js";
import { receiptFingerprint } from "../finance/bank-payment-evidence.js";
import { randomUUID } from "node:crypto";
import { basename } from "node:path";

import { database } from "../../database.js";
import { type BookingDocumentStorage, identifyDocumentMimeType } from "../bookings/booking-document-storage.js";

export class FinanceReceiptConflictError extends Error {
  constructor(message: string) { super(message); this.name = "FinanceReceiptConflictError"; }
}
export class FinanceReceiptNotFoundError extends Error {
  constructor() { super("The finance receipt was not found."); this.name = "FinanceReceiptNotFoundError"; }
}

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

function cleanName(value: string): string {
  const name = basename(value.replaceAll("\\", "/")).replace(/[\x00-\x1f\x7f]/g, "").trim();
  if (!name || name.length > 255) throw new FinanceReceiptConflictError("Provide a valid receipt file name.");
  return name;
}

export class FinanceReceiptService {
  constructor(private readonly storage: BookingDocumentStorage) {}

  private async upload(input: Readonly<{ partnerCompanyId: string; bookingId: string | null;
    purpose: "COLLECTION" | "TRANSFER"; collector: "PARTNER" | "FOURTH_PIRAMIDA" | null;
    actorId: string; fileName: string; declaredMimeType: string; bytes: Buffer }>) {
    const actualMimeType = identifyDocumentMimeType(input.bytes);
    if (!actualMimeType || actualMimeType !== input.declaredMimeType ||
      input.bytes.length < 1 || input.bytes.length > MAX_RECEIPT_BYTES) {
      throw new FinanceReceiptConflictError("Upload a PDF, JPEG, PNG, or WebP receipt up to 5 MB.");
    }
    if (!await isReadableUpload(input.bytes, actualMimeType)) throw new FinanceReceiptConflictError("The receipt image is damaged or exceeds the supported image dimensions.");
    const storageKey = `${randomUUID()}.blob`;
    await this.storage.put(storageKey, input.bytes, { partnerCompanyId: input.partnerCompanyId });
    try {
      const receipt = await database.financeReceipt.create({ data: {
        partnerCompanyId: input.partnerCompanyId, bookingId: input.bookingId,
        purpose: input.purpose, collector: input.collector, fingerprint: receiptFingerprint(input.bytes),
        originalFileName: cleanName(input.fileName), mimeType: actualMimeType,
        byteSize: input.bytes.length, storageKey, uploadedByUserId: input.actorId,
      } });
      return { id: receipt.id, originalFileName: receipt.originalFileName,
        mimeType: receipt.mimeType, byteSize: receipt.byteSize, createdAt: receipt.createdAt };
    } catch (error) {
      await this.storage.remove(storageKey);
      throw error;
    }
  }

  async uploadCollection(input: Readonly<{ bookingId: string; scopePartnerCompanyId: string | null;
    collector: "PARTNER" | "FOURTH_PIRAMIDA"; actorId: string;
    fileName: string; declaredMimeType: string; bytes: Buffer }>) {
    if (input.scopePartnerCompanyId && input.collector !== "PARTNER") {
      throw new FinanceReceiptConflictError("Partners may upload receipts only for their own collections.");
    }
    const booking = await database.booking.findFirst({ where: { id: input.bookingId,
      approvalStatus: { not: "DRAFT" },
      ...(input.scopePartnerCompanyId ? { partnerCompanyId: input.scopePartnerCompanyId } : {}) },
    select: { partnerCompanyId: true } });
    if (!booking) throw new FinanceReceiptNotFoundError();
    return this.upload({ ...input, partnerCompanyId: booking.partnerCompanyId,
      purpose: "COLLECTION", bookingId: input.bookingId });
  }

  async uploadTransfer(input: Readonly<{ partnerCompanyId: string; actorId: string;
    fileName: string; declaredMimeType: string; bytes: Buffer }>) {
    const partner = await database.partnerCompany.findUnique({ where: { id: input.partnerCompanyId },
      select: { status: true } });
    if (!partner) throw new FinanceReceiptNotFoundError();
    if (partner.status !== "ACTIVE") throw new FinanceReceiptConflictError("The Partner must be active.");
    return this.upload({ ...input, bookingId: null, purpose: "TRANSFER", collector: null });
  }

  async downloadCollection(bookingId: string, collectionId: string, scopePartnerCompanyId: string | null) {
    const collection = await database.bookingCustomerCollection.findFirst({ where: { id: collectionId, bookingId,
      ...(scopePartnerCompanyId ? { booking: { partnerCompanyId: scopePartnerCompanyId } } : {}) },
    select: { receiptStorageKey: true, booking: { select: { partnerCompanyId: true, businessRulesVersion: true } } } });
    if (scopePartnerCompanyId && collection && collection.booking.businessRulesVersion >= 2) throw new FinanceReceiptNotFoundError();
    if (!collection?.receiptStorageKey) throw new FinanceReceiptNotFoundError();
    const receipt = await database.financeReceipt.findUnique({ where: { storageKey: collection.receiptStorageKey } });
    if (!receipt || !receipt.claimedAt || receipt.purpose !== "COLLECTION" ||
      receipt.bookingId !== bookingId || receipt.partnerCompanyId !== collection.booking.partnerCompanyId) {
      throw new FinanceReceiptNotFoundError();
    }
    return { receipt, bytes: await this.storage.get(receipt.storageKey) };
  }

  async downloadTransfer(partnerCompanyId: string, transferId: string) {
    const transfer = await database.partnerMoneyTransfer.findFirst({
      where: { id: transferId, partnerCompanyId }, select: { receiptStorageKey: true } });
    if (!transfer?.receiptStorageKey) throw new FinanceReceiptNotFoundError();
    const receipt = await database.financeReceipt.findUnique({ where: { storageKey: transfer.receiptStorageKey } });
    if (!receipt || !receipt.claimedAt || receipt.purpose !== "TRANSFER" ||
      receipt.partnerCompanyId !== partnerCompanyId) throw new FinanceReceiptNotFoundError();
    return { receipt, bytes: await this.storage.get(receipt.storageKey) };
  }

  async downloadPaymentRequest(partnerCompanyId: string | null, requestId: string) {
    const paymentReq = await database.partnerPaymentRequest.findFirst({
      where: {
        id: requestId,
        ...(partnerCompanyId ? { partnerCompanyId } : {}),
      },
      include: { receipt: true },
    });
    if (!paymentReq?.receipt?.storageKey) throw new FinanceReceiptNotFoundError();
    return { receipt: paymentReq.receipt, bytes: await this.storage.get(paymentReq.receipt.storageKey) };
  }
}
