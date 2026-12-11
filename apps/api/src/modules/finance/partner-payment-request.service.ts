import { database } from "../../database.js";
import { env } from "../../env.js";
import { mailDeliveryConfigured } from "../../mail.js";
import { prepareLocalizedTransactionalEmail } from "../localization/localized-email.js";
import { permittedRecipients } from "../access/notification-access.js";
import { PartnerMoneyTransferService } from "./partner-money-transfer.service.js";

export class PartnerPaymentRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PartnerPaymentRequestError";
  }
}

export class PartnerPaymentRequestNotFoundError extends PartnerPaymentRequestError {
  constructor(message = "The payment request was not found.") {
    super(message);
    this.name = "PartnerPaymentRequestNotFoundError";
  }
}

export class PartnerPaymentRequestConflictError extends PartnerPaymentRequestError {
  constructor(message: string) {
    super(message);
    this.name = "PartnerPaymentRequestConflictError";
  }
}

export type CreatePaymentRequestInput = Readonly<{
  partnerCompanyId: string;
  requestId: string;
  amount: string;
  currencyCode: string;
  methodCode: string;
  paymentDate: Date;
  reference: string;
  note?: string | null;
  receiptId?: string | null;
  submittedByUserId: string;
}>;

type Transaction = Pick<
  typeof database,
  "user" | "notification" | "notificationPreference" | "outboundMail" | "partnerCompany" | "platformLanguage" | "uiTranslation"
>;

async function dispatchFinanceNotification(
  tx: Transaction,
  recipients: { id: string; email: string }[],
  eventId: string,
  title: string,
  body: string,
  deepLink: string,
  badgeText: string = "FINANCE"
) {
  if (!recipients.length) return;

  const inAppDisabled = new Set(
    (
      await tx.notificationPreference.findMany({
        where: {
          userId: { in: recipients.map((u) => u.id) },
          category: "FINANCE",
          enabled: false,
        },
        select: { userId: true },
      })
    ).map((p) => p.userId)
  );

  const activeInAppRecipients = recipients.filter((u) => !inAppDisabled.has(u.id));

  if (activeInAppRecipients.length > 0) {
    await tx.notification.createMany({
      data: activeInAppRecipients.map((user) => ({
        recipientUserId: user.id,
        category: "FINANCE",
        priority: "HIGH",
        title,
        body,
        deepLink,
        sourceEntityType: "partner_payment_request",
        sourceEntityId: eventId,
      })),
      skipDuplicates: true,
    });
  }

  if (mailDeliveryConfigured()) {
    try {
      const emailDisabled = new Set(
        (
          await tx.notificationPreference.findMany({
            where: {
              userId: { in: recipients.map((u) => u.id) },
              category: "FINANCE",
              enabled: false,
            },
            select: { userId: true },
          })
        ).map((p) => p.userId)
      );

      const activeEmailRecipients = recipients.filter((u) => !emailDisabled.has(u.id));

      for (const user of activeEmailRecipients) {
        await tx.outboundMail.create({
          data: await prepareLocalizedTransactionalEmail(
            user.email,
            user.id,
            title,
            body,
            {},
            new Date(Date.now() + 24 * 3600000),
            {
              reader: tx,
              businessCategory: "FINANCE",
              ctaUrl: new URL(deepLink, env.WEB_ORIGIN).toString(),
              ctaLabel: "View Finance Ledger",
              badge: badgeText,
            }
          ),
        });
      }
    } catch {
      // Outbound email failure must not abort finance transactions
    }
  }
}

export class PartnerPaymentRequestService {
  private readonly transfers = new PartnerMoneyTransferService();

  async create(input: CreatePaymentRequestInput) {
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(input.amount)) {
      throw new PartnerPaymentRequestConflictError("Enter a valid amount with up to 2 decimal places.");
    }
    const numAmount = Number(input.amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      throw new PartnerPaymentRequestConflictError("Payment amount must be greater than 0.00.");
    }
    const currencyCode = input.currencyCode.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currencyCode)) {
      throw new PartnerPaymentRequestConflictError("Invalid currency code.");
    }
    if (!input.reference?.trim()) {
      throw new PartnerPaymentRequestConflictError("A payment reference or transaction ID is required.");
    }

    const partner = await database.partnerCompany.findUnique({
      where: { id: input.partnerCompanyId },
      select: { id: true, status: true, displayName: true, legalName: true },
    });
    if (!partner) throw new PartnerPaymentRequestNotFoundError("Partner not found.");
    if (partner.status !== "ACTIVE") {
      throw new PartnerPaymentRequestConflictError("The partner account must be active to submit payment requests.");
    }

    const currency = await database.settlementCurrency.findUnique({
      where: { code: currencyCode },
      select: { code: true, isEnabled: true },
    });
    if (!currency || !currency.isEnabled) {
      throw new PartnerPaymentRequestConflictError(`Currency ${currencyCode} is not an active settlement currency.`);
    }

    const method = await database.paymentMethod.findUnique({
      where: { code: input.methodCode },
      select: { code: true, name: true, isActive: true, forPartnerPayment: true, requiresReceipt: true, requiresReference: true },
    });
    if (!method || !method.isActive || !method.forPartnerPayment) {
      throw new PartnerPaymentRequestConflictError("Please select a valid, active payment method.");
    }
    if (method.requiresReceipt && !input.receiptId) {
      throw new PartnerPaymentRequestConflictError("This payment method requires uploading bank transfer proof/receipt.");
    }

    if (input.receiptId) {
      const receipt = await database.financeReceipt.findFirst({
        where: {
          id: input.receiptId,
          partnerCompanyId: input.partnerCompanyId,
          purpose: "TRANSFER",
        },
      });
      if (!receipt) {
        throw new PartnerPaymentRequestConflictError("The uploaded receipt is invalid or expired. Please upload it again.");
      }
    }

    // Check idempotency
    const existing = await database.partnerPaymentRequest.findUnique({
      where: {
        partnerCompanyId_requestId: {
          partnerCompanyId: input.partnerCompanyId,
          requestId: input.requestId,
        },
      },
      include: {
        method: { select: { code: true, name: true } },
        receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
      },
    });
    if (existing) return existing;

    const created = await database.$transaction(async (tx) => {
      const record = await tx.partnerPaymentRequest.create({
        data: {
          partnerCompanyId: input.partnerCompanyId,
          requestId: input.requestId,
          amount: input.amount,
          currencyCode,
          methodCode: input.methodCode,
          paymentDate: input.paymentDate,
          reference: input.reference.trim(),
          note: input.note?.trim() || null,
          receiptId: input.receiptId ?? null,
          submittedByUserId: input.submittedByUserId,
          status: "PENDING_REVIEW",
        },
        include: {
          method: { select: { code: true, name: true } },
          receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
        },
      });

      // Dispatch notification to Platform Admins
      const admins = await permittedRecipients(
        tx,
        await tx.user.findMany({
          where: { role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } },
          select: { id: true, email: true },
        }),
        "finance.record",
        null
      );

      const partnerName = partner.displayName || partner.legalName;
      await dispatchFinanceNotification(
        tx,
        admins,
        record.id,
        "New Partner Finance Payment Request",
        `${partnerName} submitted a payment request of ${input.amount} ${currencyCode} (Ref: ${input.reference.trim()}) awaiting verification.`,
        `/finance?partnerId=${input.partnerCompanyId}&tab=requests`,
        "FINANCE PAYMENT"
      );

      return record;
    });

    return created;
  }

  async listForPartner(
    partnerCompanyId: string,
    query: { status?: string | undefined; cursor?: string | undefined; limit?: number | undefined } = {}
  ) {
    const limit = Math.max(1, Math.min(100, query.limit ?? 50));
    const where = {
      partnerCompanyId,
      ...(query.status && query.status !== "ALL" ? { status: query.status } : {}),
    };

    const items = await database.partnerPaymentRequest.findMany({
      where,
      take: limit + 1,
      ...(query.cursor
        ? {
            cursor: { id: query.cursor },
            skip: 1,
          }
        : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: {
        method: { select: { code: true, name: true } },
        receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
        submittedByUser: { select: { id: true, name: true, email: true } },
        decisionByUser: { select: { id: true, name: true, email: true } },
        transfer: { select: { id: true, occurredAt: true, reference: true } },
      },
    });

    const hasMore = items.length > limit;
    const records = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore ? records[records.length - 1]?.id ?? null : null;

    const counts = await database.partnerPaymentRequest.groupBy({
      by: ["status"],
      where: { partnerCompanyId },
      _count: true,
    });
    const byStatus: Record<string, number> = { ALL: 0, PENDING_REVIEW: 0, APPROVED: 0, DECLINED: 0 };
    for (const c of counts) {
      byStatus[c.status] = c._count;
      byStatus["ALL"] = (byStatus["ALL"] ?? 0) + c._count;
    }

    return {
      items: records,
      nextCursor,
      total: byStatus["ALL"] ?? 0,
      byStatus,
    };
  }

  async listForAdmin(
    query: {
      partnerCompanyId?: string | undefined;
      status?: string | undefined;
      search?: string | undefined;
      cursor?: string | undefined;
      limit?: number | undefined;
    } = {}
  ) {
    const limit = Math.max(1, Math.min(100, query.limit ?? 50));
    const where: Record<string, unknown> = {
      ...(query.partnerCompanyId ? { partnerCompanyId: query.partnerCompanyId } : {}),
      ...(query.status && query.status !== "ALL" ? { status: query.status } : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { reference: { contains: query.search.trim(), mode: "insensitive" } },
              { note: { contains: query.search.trim(), mode: "insensitive" } },
              { partnerCompany: { legalName: { contains: query.search.trim(), mode: "insensitive" } } },
              { partnerCompany: { displayName: { contains: query.search.trim(), mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const items = await database.partnerPaymentRequest.findMany({
      where,
      take: limit + 1,
      ...(query.cursor
        ? {
            cursor: { id: query.cursor },
            skip: 1,
          }
        : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: {
        partnerCompany: { select: { id: true, legalName: true, displayName: true } },
        method: { select: { code: true, name: true } },
        receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
        submittedByUser: { select: { id: true, name: true, email: true } },
        decisionByUser: { select: { id: true, name: true, email: true } },
        transfer: { select: { id: true, occurredAt: true, reference: true } },
      },
    });

    const hasMore = items.length > limit;
    const records = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore ? records[records.length - 1]?.id ?? null : null;

    const counts = await database.partnerPaymentRequest.groupBy({
      by: ["status"],
      where: query.partnerCompanyId ? { partnerCompanyId: query.partnerCompanyId } : {},
      _count: true,
    });
    const byStatus: Record<string, number> = { ALL: 0, PENDING_REVIEW: 0, APPROVED: 0, DECLINED: 0 };
    for (const c of counts) {
      byStatus[c.status] = c._count;
      byStatus["ALL"] = (byStatus["ALL"] ?? 0) + c._count;
    }

    return {
      items: records,
      nextCursor,
      total: byStatus["ALL"] ?? 0,
      byStatus,
    };
  }

  async getById(id: string, scopePartnerCompanyId?: string | null) {
    const record = await database.partnerPaymentRequest.findFirst({
      where: {
        id,
        ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}),
      },
      include: {
        partnerCompany: { select: { id: true, legalName: true, displayName: true } },
        method: { select: { code: true, name: true } },
        receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
        submittedByUser: { select: { id: true, name: true, email: true } },
        decisionByUser: { select: { id: true, name: true, email: true } },
        transfer: { select: { id: true, occurredAt: true, reference: true } },
      },
    });
    if (!record) throw new PartnerPaymentRequestNotFoundError();
    return record;
  }

  async approve(id: string, adminUserId: string) {
    const request = await database.partnerPaymentRequest.findUnique({
      where: { id },
      include: {
        partnerCompany: { select: { id: true, legalName: true, displayName: true } },
      },
    });
    if (!request) throw new PartnerPaymentRequestNotFoundError();
    if (request.status !== "PENDING_REVIEW") {
      throw new PartnerPaymentRequestConflictError(`This payment request is already ${request.status.toLowerCase()}.`);
    }

    // Record the verified transfer using the authoritative ledger double-entry system
    const transferRequestId = request.id;
    const transferNote = request.note
      ? `[Partner Request Ref: ${request.reference}] ${request.note}`
      : `Partner payment request verified: ${request.reference}`;

    const transfer = await this.transfers.record({
      requestId: transferRequestId,
      partnerCompanyId: request.partnerCompanyId,
      bookingId: null,
      kind: "PAYMENT",
      amount: request.amount.toFixed(2),
      currencyCode: request.currencyCode,
      methodCode: request.methodCode,
      occurredAt: request.paymentDate,
      reference: request.reference,
      note: transferNote,
      receiptId: request.receiptId,
      actorId: adminUserId,
    });

    const updated = await database.$transaction(async (tx) => {
      const record = await tx.partnerPaymentRequest.update({
        where: { id: request.id },
        data: {
          status: "APPROVED",
          decisionByUserId: adminUserId,
          decisionAt: new Date(),
          transferId: transfer.id,
          version: { increment: 1 },
        },
        include: {
          partnerCompany: { select: { id: true, legalName: true, displayName: true } },
          method: { select: { code: true, name: true } },
          receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
          submittedByUser: { select: { id: true, name: true, email: true } },
          decisionByUser: { select: { id: true, name: true, email: true } },
          transfer: { select: { id: true, occurredAt: true, reference: true } },
        },
      });

      // Notify the Partner finance team
      const partnerRecipients = await permittedRecipients(
        tx,
        await tx.user.findMany({
          where: {
            partnerCompanyId: request.partnerCompanyId,
            role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] },
          },
          select: { id: true, email: true },
        }),
        "finance.view",
        null
      );

      await dispatchFinanceNotification(
        tx,
        partnerRecipients,
        record.id,
        "Payment Verified & Added to Wallet",
        `Your payment request of ${request.amount} ${request.currencyCode} (Ref: ${request.reference}) was approved by accounting and added to your Wallet.`,
        "/partner/wallet",
        "PAYMENT APPROVED"
      );

      return record;
    });

    return { request: updated, transfer };
  }

  async decline(id: string, adminUserId: string, reason: string) {
    if (!reason || reason.trim().length < 5) {
      throw new PartnerPaymentRequestConflictError("Please provide a clear reason for declining (minimum 5 characters).");
    }

    const request = await database.partnerPaymentRequest.findUnique({
      where: { id },
      include: {
        partnerCompany: { select: { id: true, legalName: true, displayName: true } },
      },
    });
    if (!request) throw new PartnerPaymentRequestNotFoundError();
    if (request.status !== "PENDING_REVIEW") {
      throw new PartnerPaymentRequestConflictError(`This payment request is already ${request.status.toLowerCase()}.`);
    }

    const updated = await database.$transaction(async (tx) => {
      const record = await tx.partnerPaymentRequest.update({
        where: { id: request.id },
        data: {
          status: "DECLINED",
          declineReason: reason.trim(),
          decisionByUserId: adminUserId,
          decisionAt: new Date(),
          version: { increment: 1 },
        },
        include: {
          partnerCompany: { select: { id: true, legalName: true, displayName: true } },
          method: { select: { code: true, name: true } },
          receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
          submittedByUser: { select: { id: true, name: true, email: true } },
          decisionByUser: { select: { id: true, name: true, email: true } },
        },
      });

      // Notify the Partner finance team
      const partnerRecipients = await permittedRecipients(
        tx,
        await tx.user.findMany({
          where: {
            partnerCompanyId: request.partnerCompanyId,
            role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] },
          },
          select: { id: true, email: true },
        }),
        "finance.view",
        null
      );

      await dispatchFinanceNotification(
        tx,
        partnerRecipients,
        record.id,
        "Finance Payment Request Declined",
        `Your payment request of ${request.amount} ${request.currencyCode} (Ref: ${request.reference}) was declined. Reason: ${reason.trim()}`,
        "/partner/finance?tab=requests",
        "PAYMENT DECLINED"
      );

      return record;
    });

    return updated;
  }
}
