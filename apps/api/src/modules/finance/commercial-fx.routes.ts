import { sendPrivateFile } from "../../storage/private-preview.js";
import { requestedBusinessLocale, withPaymentMethodNames, withTransferMethodNames } from "../localization/business-labels.js";
import {sendFinanceCsv} from "./finance-export.js";
import { monthlyFinanceSummary, previewMonthlyCutover } from "./monthly-finance.service.js";
import { periodInput } from "./finance-period.js";
import { bankEvidenceQuery, bankPaymentEvidencePage } from "./bank-payment-evidence.js";
import { financeOverview } from "./finance-overview.js";
import { bufferedDocumentTransfer } from "../../buffered-document-transfer.js";
import { Router, raw, type NextFunction, type Response } from "express";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";
import { requestRateLimit } from "../../request-rate-limit.js";
import { CommercialFxService, FxConfigurationError, FxCurrencyNotFoundError } from "./commercial-fx.service.js";
import { PrismaCommercialFxRepository } from "./prisma-commercial-fx.repository.js";
import { CustomerCollectionConflictError, PaymentMethodAuditReasonError, PaymentMethodService, PaymentMethodVersionConflictError } from "./customer-collection.service.js";
import { PartnerMoneyTransferConflictError, PartnerMoneyTransferNotFoundError,
  PartnerMoneyTransferService } from "./partner-money-transfer.service.js";
import { database } from "../../database.js";
import { ManualAdjustmentConflictError, ManualAdjustmentNotFoundError,
  ManualAdjustmentService } from "./manual-adjustment.service.js";
import { LedgerConflictError } from "./partner-ledger.service.js";
import { ledgerPage } from "./finance-history.js";
import { createFinanceReceiptStorage, DocumentStorageUnavailableError } from "../bookings/booking-document-storage.js";
import { FinanceReceiptConflictError, FinanceReceiptNotFoundError,
  FinanceReceiptService } from "./finance-receipt.service.js";
import { PartnerPaymentTermsService, PaymentTermConflictError,
  PaymentTermNotFoundError } from "./partner-payment-terms.service.js";
import { sweepAllCommercialCredits, sweepPartnerCommercialCredits } from "../wallet/wallet-finance.js";
import { walletTransaction } from "../wallet/wallet-core.js";
import { PartnerPaymentRequestService, PartnerPaymentRequestConflictError, PartnerPaymentRequestNotFoundError } from "./partner-payment-request.service.js";

export const commercialFxRoutes = Router();
const service = new CommercialFxService(new PrismaCommercialFxRepository());
const methods = new PaymentMethodService();
const transfers = new PartnerMoneyTransferService();
const paymentRequests = new PartnerPaymentRequestService();
const adjustments = new ManualAdjustmentService();
const receipts = new FinanceReceiptService(createFinanceReceiptStorage());
const paymentTerms = new PartnerPaymentTermsService();
commercialFxRoutes.use(requireRole("PLATFORM_ADMIN"));

const currencyCode = z.string().regex(/^[A-Za-z]{3}$/);
const rate = z.string().trim().regex(/^\d{1,10}(\.\d{1,8})?$/);
const newRate = z.object({
  confirmed: z.literal(true), expectedRateId: z.uuid().nullable(), reason: z.string().trim().min(10).max(1000),
  unitsPerUsd: rate,
  referenceRate: rate.nullable(),
  referenceSource: z.string().trim().min(1).max(160).nullable(),
}).strict();
const enabledChange = z.object({ isEnabled: z.boolean(), reason: z.string().trim().max(1000).optional() }).strict();

function invalid(response: Response, message = "The financial request is invalid. Check the provided fields."): void {
  response.status(400).json({ error: "VALIDATION_ERROR", message });
}

async function send(operation: Promise<unknown>, response: Response, next: NextFunction, status = 200): Promise<void> {
  try {
    response.status(status).json({ data: await operation });
  } catch (error) {
    if (error instanceof FxCurrencyNotFoundError) {
      response.status(404).json({ error: "CURRENCY_NOT_FOUND", message: error.message });
    } else if (error instanceof FxConfigurationError) {
      response.status(400).json({ error: "FX_CONFIGURATION_ERROR", message: error.message });
    } else if (error instanceof PaymentMethodVersionConflictError) {
      response.status(409).json({ error: "PAYMENT_METHOD_VERSION_CONFLICT", code: "PAYMENT_METHOD_VERSION_CONFLICT", message: error.message });
    } else if (error instanceof PaymentMethodAuditReasonError) {
      response.status(409).json({ error: "PAYMENT_METHOD_AUDIT_REASON_REQUIRED", message: error.message });
    } else if (error instanceof CustomerCollectionConflictError) {
      response.status(409).json({ error: "PAYMENT_METHOD_CONFLICT", code: "PAYMENT_METHOD_CONFLICT", message: error.message });
    } else if (error instanceof PartnerMoneyTransferConflictError) {
      response.status(409).json({ error: "PARTNER_TRANSFER_CONFLICT", message: error.message });
    } else if (error instanceof PartnerMoneyTransferNotFoundError) {
      response.status(404).json({ error: "PARTNER_TRANSFER_NOT_FOUND", message: error.message });
    } else if (error instanceof FinanceReceiptConflictError) {
      response.status(409).json({ error: "FINANCE_RECEIPT_CONFLICT", message: error.message });
    } else if (error instanceof FinanceReceiptNotFoundError) {
      response.status(404).json({ error: "FINANCE_RECEIPT_NOT_FOUND", message: error.message });
    } else if (error instanceof DocumentStorageUnavailableError) {
      response.status(503).json({ error: "RECEIPT_STORAGE_UNAVAILABLE", message: error.message });
    } else if (error instanceof PaymentTermNotFoundError) {
      response.status(404).json({ error: "PARTNER_NOT_FOUND", message: error.message });
    } else if (error instanceof PaymentTermConflictError) {
      response.status(409).json({ error: "PAYMENT_TERMS_CONFLICT", message: error.message });
    } else if (error instanceof ManualAdjustmentNotFoundError) {
      response.status(404).json({ error: "ADJUSTMENT_TARGET_NOT_FOUND", message: error.message });
    } else if (error instanceof ManualAdjustmentConflictError || error instanceof LedgerConflictError) {
      response.status(409).json({ error: "ADJUSTMENT_CONFLICT", message: error.message });
    } else if (error instanceof PartnerPaymentRequestConflictError) {
      response.status(409).json({ error: "PAYMENT_REQUEST_CONFLICT", message: error.message });
    } else if (error instanceof PartnerPaymentRequestNotFoundError) {
      response.status(404).json({ error: "PAYMENT_REQUEST_NOT_FOUND", message: error.message });
    } else {
      next(error);
    }
  }
}

commercialFxRoutes.get("/currencies", (_request, response, next) =>
  send(service.listCurrencies(), response, next));

commercialFxRoutes.get("/payment-methods", (request, response, next) =>
  send(methods.list().then(rows => withPaymentMethodNames(rows, requestedBusinessLocale(request.query["locale"], request.headers.cookie))), response, next));

commercialFxRoutes.put("/payment-methods/:code", (request, response, next) => {
  const code = z.string().regex(/^[A-Z][A-Z0-9_]{1,49}$/).safeParse(request.params["code"]);
  const body = z.object({
    name: z.string().trim().min(2).max(100),
    isActive: z.boolean(),
    forCustomerCollection: z.boolean(),
    forPartnerPayment: z.boolean(),
    forPartnerPayout: z.boolean(),
    requiresReference: z.boolean(),
    requiresReceipt: z.boolean(),
    expectedUpdatedAt: z.string().datetime({ offset: true }).nullable().optional(),
    auditReason: z.string().trim().max(1000).optional(),
  }).strict().safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!code.success || !body.success || !session?.user.id) return invalid(response);
  return send(methods.put({ code: code.data, ...body.data }, session.user.id), response, next);
});

commercialFxRoutes.get("/partners/:partnerId/monthly-export", bufferedDocumentTransfer(async(request,response,next)=>{
 const id=z.uuid().safeParse(request.params["partnerId"]);if(!id.success)return invalid(response);try{await sendFinanceCsv(request,response,id.data,periodInput(request.query));}catch(e){next(e);}
}));
commercialFxRoutes.get("/partners/:partnerId/monthly-summary", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["partnerId"]); if (!id.success) return invalid(response);
  try { return send(monthlyFinanceSummary(id.data, periodInput(request.query)), response, next); } catch (e) { next(e); }
});
commercialFxRoutes.get("/partners/:partnerId/monthly-cutover-preview", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["partnerId"]); if (!id.success) return invalid(response);
  return send(previewMonthlyCutover(id.data), response, next);
});
commercialFxRoutes.get("/partners/:partnerId/balances", (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  if (!partnerId.success) return invalid(response);
  return send(transfers.balances(partnerId.data), response, next);
});

commercialFxRoutes.get("/partners/:partnerId/payment-terms", (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  const cursor = z.uuid().nullable().safeParse(request.query["cursor"] ?? null);
  if (!partnerId.success || !cursor.success) return invalid(response);
  return send(paymentTerms.current(partnerId.data, cursor.data), response, next);
});
commercialFxRoutes.put("/partners/:partnerId/payment-terms", (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  const body = z.object({ mode: z.enum(["WEEKLY", "EVERY_14_DAYS", "MONTHLY",
    "DAYS_AFTER_STATEMENT", "DAYS_AFTER_COMPLETION"]),
    offsetDays: z.number().int().min(1).max(365).nullable(),
    reason: z.string().trim().min(10).max(500) }).strict().safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!partnerId.success || !body.success || !session?.user.id) return invalid(response);
  return send(paymentTerms.set(partnerId.data, body.data.mode, body.data.offsetDays,
    session.user.id, body.data.reason), response, next);
});
commercialFxRoutes.get("/partners/:partnerId/dues", (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  if (!partnerId.success) return invalid(response);
  return send(paymentTerms.dues(partnerId.data), response, next);
});

commercialFxRoutes.get("/partners/:partnerId/transfers", (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  if (!partnerId.success) return invalid(response);
  const locale = requestedBusinessLocale(request.query["locale"], request.headers.cookie);
  if (request.query["paged"] === "1") {
    const page = z.object({ cursor: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(50),
      kind: z.enum(["ALL", "PAYMENT", "PAYOUT"]).optional(),
      search: z.string().trim().max(100).optional() })
      .safeParse(request.query);
    if (!page.success) return invalid(response);
    return send(transfers.page(partnerId.data, page.data.cursor ?? null, page.data.limit,
      { ...page.data, ...periodInput(request.query) }).then(async result => ({ ...result, items: await withTransferMethodNames(result.items, locale) })), response, next);
  }
  return send(transfers.list(partnerId.data).then(rows => withTransferMethodNames(rows, locale)), response, next);
});

commercialFxRoutes.post("/partners/:partnerId/receipts", requestRateLimit("partner-receipt-upload", 60, 3600), bufferedDocumentTransfer(async (request, response, next) => {
    const partnerId = z.uuid().safeParse(request.params["partnerId"]);
    const session = response.locals["authSession"] as RequestSession;
    let fileName = "";
    try { fileName = decodeURIComponent(String(request.headers["x-file-name"] ?? "")); }
    catch { return invalid(response); }
    if (!partnerId.success || !session?.user.id || !fileName || !Buffer.isBuffer(request.body) ||
      typeof request.headers["content-type"] !== "string") return invalid(response);
    return send(receipts.uploadTransfer({ partnerCompanyId: partnerId.data,
      actorId: session.user.id, fileName, declaredMimeType: request.headers["content-type"],
      bytes: request.body as Buffer }), response, next, 201);
  }, raw({ type: "*/*", limit: "5mb" })));

commercialFxRoutes.get("/partners/:partnerId/transfers/:transferId/receipt", bufferedDocumentTransfer(async (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  const transferId = z.uuid().safeParse(request.params["transferId"]);
  if (!partnerId.success || !transferId.success) return invalid(response);
  try {
    const { receipt, bytes } = await receipts.downloadTransfer(partnerId.data, transferId.data);
    await sendPrivateFile(request, response, bytes, receipt.mimeType, receipt.originalFileName);
  } catch (error) { void send(Promise.reject(error), response, next); }
}));

commercialFxRoutes.get("/overview", (request, response, next) => { try { return send(financeOverview(periodInput(request.query)), response, next); } catch(e) { next(e); } });

commercialFxRoutes.get("/partners/:partnerId/payment-evidence", (request,response,next)=>{ const id=z.uuid().safeParse(request.params["partnerId"]),query=bankEvidenceQuery.safeParse(request.query); if(!id.success || !query.success)return invalid(response);return send(bankPaymentEvidencePage(id.data,query.data),response,next); });

commercialFxRoutes.get("/partners/:partnerId/ledger", (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  if (!partnerId.success) return invalid(response);
  if (request.query["paged"] === "1") {
    const page = z.object({ cursor: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(50),
      kind: z.enum(["ALL", "CHARGE", "PAYMENT", "PAYOUT", "ADJUSTMENT", "REVERSAL"]).optional(),
      search: z.string().trim().max(100).optional() })
      .safeParse(request.query);
    if (!page.success) return invalid(response, "The ledger filters are invalid. Choose a supported category and search term.");
    return send(ledgerPage(partnerId.data, page.data.cursor ?? null, page.data.limit,
      { ...page.data, ...periodInput(request.query) }), response, next);
  }
  return send(database.ledgerEntry.findMany({ where: { partnerCompanyId: partnerId.data },
    select: { id: true, currencyCode: true, signedAmount: true, type: true, bookingId: true,
      sourceEntityType: true, sourceEntityId: true, postedAt: true, memo: true, reversalOfId: true },
    orderBy: { postedAt: "desc" }, take: 200 }), response, next);
});

commercialFxRoutes.get("/partners/:partnerId/ledger/:entryId", async (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  const entryId = z.uuid().safeParse(request.params["entryId"]);
  if (!partnerId.success || !entryId.success) return invalid(response);
  try {
    const entry = await database.ledgerEntry.findFirst({
      where: { id: entryId.data, partnerCompanyId: partnerId.data },
      select: {
        id: true, currencyCode: true, signedAmount: true, type: true,
        bookingId: true, sourceEntityType: true, sourceEntityId: true,
        postedAt: true, memo: true, reversalOfId: true, reversal: { select: { id: true } },
        booking: {
          select: {
            officialReference: true,
            leadGuestName: true,
            adultCount: true,
            childCount: true,
            infantCount: true,
            departureLocalTime: true,
            serviceDate: true,
            serviceStartsAt: true,
            product: { select: { name: true } },
          },
        },
      },
    });
    if (!entry) return response.status(404).json({ error: "Ledger entry not found" });
    const { reversal, booking, ...rest } = entry;
    return response.json({
      ...rest,
      booking: booking ? {
        officialReference: booking.officialReference,
        leadGuestName: booking.leadGuestName,
        adultCount: booking.adultCount,
        childCount: booking.childCount,
        infantCount: booking.infantCount,
        departureLocalTime: booking.departureLocalTime,
        serviceDate: booking.serviceDate ? booking.serviceDate.toISOString() : null,
        serviceStartsAt: booking.serviceStartsAt ? booking.serviceStartsAt.toISOString() : null,
        product: booking.product ? { name: booking.product.name } : null,
      } : null,
      isReversed: reversal !== null,
    });
  } catch (error) { next(error); }
});

commercialFxRoutes.get("/partners/:partnerId/transfers/:transferId", async (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  const transferId = z.uuid().safeParse(request.params["transferId"]);
  if (!partnerId.success || !transferId.success) return invalid(response);
  try {
    const item = await database.partnerMoneyTransfer.findFirst({
      where: { id: transferId.data, partnerCompanyId: partnerId.data },
    });
    if (!item) return response.status(404).json({ error: "Transfer not found" });
    const postings = await database.ledgerEntry.findMany({
      where: { partnerCompanyId: partnerId.data, sourceEntityType: "PARTNER_MONEY_TRANSFER", sourceEntityId: item.id, type: { not: "REVERSAL" } },
      select: { reversal: { select: { id: true } } },
    });
    const isReversed = postings.some((p) => p.reversal !== null);
    const walletPayment = await database.financialOperation.findFirst({
      where: { partnerCompanyId: partnerId.data, sourceType: "PARTNER_MONEY_TRANSFER", sourceId: item.id, action: "VERIFIED_PARTNER_WALLET_PAYMENT" },
      select: { details: true },
    });
    return response.json({
      ...item,
      isReversed,
      walletCredited: Boolean(walletPayment),
      walletCreditUsd: (walletPayment?.details as { usd?: string } | null)?.usd ?? null,
    });
  } catch (error) { next(error); }
});

commercialFxRoutes.post("/partners/:partnerId/transfers", (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  const body = z.object({ requestId: z.uuid(), bookingId: z.uuid().nullable(), kind: z.enum(["PAYMENT", "PAYOUT"]),
    amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/), currencyCode: z.string().regex(/^[A-Z]{3}$/),
    methodCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,49}$/), occurredAt: z.iso.datetime(),
    reference: z.string().trim().min(1).max(160).nullable(), note: z.string().trim().min(1).max(1000).nullable(),
    receiptId: z.uuid().nullable().optional(), paymentEvidenceId: z.uuid().optional(), bankReceivedAmount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).optional(), separatePaymentNote: z.string().trim().min(5).max(1000).optional(), duplicatesVerified: z.boolean().optional() }).strict().safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!partnerId.success || !body.success || !session?.user.id) return invalid(response);
  return send(transfers.record({ partnerCompanyId: partnerId.data, ...body.data,
    receiptId: body.data.receiptId ?? null,
    occurredAt: new Date(body.data.occurredAt), actorId: session.user.id }), response, next, 201);
});

commercialFxRoutes.post("/transfers/:transferId/reverse", (request, response, next) => {
  const transferId = z.uuid().safeParse(request.params["transferId"]);
  const body = z.object({ reason: z.string().trim().min(10).max(500) }).strict().safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!transferId.success || !body.success || !session?.user.id) return invalid(response);
  return send(transfers.reverse(transferId.data, session.user.id, body.data.reason), response, next, 201);
});

commercialFxRoutes.post("/partners/:partnerId/adjustments", (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  const body = z.object({ bookingId: z.uuid().nullable(), currencyCode: z.string().regex(/^[A-Z]{3}$/),
    direction: z.enum(["DEBIT_PARTNER", "CREDIT_PARTNER"]),
    amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
    reason: z.string().trim().min(10).max(500), requestId: z.uuid() }).strict().safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!partnerId.success || !body.success || !session?.user.id) return invalid(response);
  return send(adjustments.record({ partnerCompanyId: partnerId.data, ...body.data,
    actorId: session.user.id }), response, next, 201);
});

commercialFxRoutes.post("/adjustments/:entryId/reverse", (request, response, next) => {
  const entryId = z.uuid().safeParse(request.params["entryId"]);
  const body = z.object({ reason: z.string().trim().min(10).max(500) }).strict().safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!entryId.success || !body.success || !session?.user.id) return invalid(response);
  return send(adjustments.reverse(entryId.data, session.user.id, body.data.reason), response, next, 201);
});

commercialFxRoutes.get("/currencies/:code/rates", (request, response, next) => {
  const code = currencyCode.safeParse(request.params["code"]);
  if (!code.success) return invalid(response);
  return send(service.history(code.data), response, next);
});

commercialFxRoutes.post("/currencies/:code/rates", (request, response, next) => {
  const code = currencyCode.safeParse(request.params["code"]);
  const body = newRate.safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!code.success || !body.success || !session?.user.id) return invalid(response);
  return send(service.setRate(
    code.data, body.data.unitsPerUsd, body.data.referenceRate,
    body.data.referenceSource, session.user.id, { expectedRateId: body.data.expectedRateId, reason: body.data.reason },
  ), response, next, 201);
});

commercialFxRoutes.patch("/currencies/:code", (request, response, next) => {
  const code = currencyCode.safeParse(request.params["code"]);
  const body = enabledChange.safeParse(request.body);
  if (!code.success || !body.success) return invalid(response);
  return send(service.setEnabled(code.data, body.data.isEnabled), response, next);
});

commercialFxRoutes.post("/sweep-credits", (request, response, next) => {
  const session = response.locals["authSession"] as RequestSession;
  const body = z.object({ requestId: z.uuid() }).strict().safeParse(request.body);
  if (!session?.user.id || !body.success) return invalid(response);
  return send(sweepAllCommercialCredits(session.user.id, body.data.requestId), response, next, 200);
});

commercialFxRoutes.post("/partners/:partnerId/sweep-credits", (request, response, next) => {
  const partnerId = z.uuid().safeParse(request.params["partnerId"]);
  const session = response.locals["authSession"] as RequestSession;
  const body = z.object({ requestId: z.uuid() }).strict().safeParse(request.body);
  if (!partnerId.success || !session?.user.id || !body.success) return invalid(response);
  return send(walletTransaction(partnerId.data, (tx) => sweepPartnerCommercialCredits(tx, partnerId.data, session.user.id, body.data.requestId)), response, next, 200);
});

commercialFxRoutes.get("/payment-requests", (request, response, next) => {
  const query = z.object({
    partnerCompanyId: z.uuid().optional(),
    status: z.enum(["ALL", "PENDING_REVIEW", "APPROVED", "DECLINED"]).optional(),
    search: z.string().trim().max(100).optional(),
    cursor: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }).safeParse(request.query);
  if (!query.success) return invalid(response);
  return send(paymentRequests.listForAdmin(query.data), response, next);
});

commercialFxRoutes.post("/payment-requests/:id/approve", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]);
  const session = response.locals["authSession"] as RequestSession;
  if (!id.success || !session?.user.id) return invalid(response);
  return send(paymentRequests.approve(id.data, session.user.id), response, next, 200);
});

commercialFxRoutes.post("/payment-requests/:id/decline", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]);
  const body = z.object({ reason: z.string().trim().min(5).max(1000) }).safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!id.success || !body.success || !session?.user.id) return invalid(response);
  return send(paymentRequests.decline(id.data, session.user.id, body.data.reason), response, next, 200);
});

commercialFxRoutes.get("/payment-requests/:id/receipt", bufferedDocumentTransfer(async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]);
  if (!id.success) return invalid(response);
  try {
    const { receipt, bytes } = await receipts.downloadPaymentRequest(null, id.data);
    await sendPrivateFile(request, response, bytes, receipt.mimeType, receipt.originalFileName);
  } catch (error) { void send(Promise.reject(error), response, next); }
}));
