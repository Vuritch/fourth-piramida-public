import { sendPrivateFile } from "../../storage/private-preview.js";
import {sendFinanceCsv} from "../finance/finance-export.js";
import { monthlyFinanceSummary } from "../finance/monthly-finance.service.js";
import { periodInput } from "../finance/finance-period.js";
import { bufferedDocumentTransfer } from "../../buffered-document-transfer.js";
import { requestAccess } from "../../access-context.js";
import { hasPermission } from "@fourth-piramida/access";
import { BookingCancellationRevisionService } from "./booking-cancellation-revision.service.js";
import { readCancellationReview } from "./booking-cancellation-review.js";
import { bookingValidation } from "./booking-validation.js";
import { BookingStatusCorrectionService } from "./booking-status-correction.service.js";
import { bookingExtraServiceDetails } from "./booking-extra-service-details.js";
import { bookingPriceBreakdown } from "./booking-price-breakdown.js";
import { markExtraServiceConsumed } from "./booking-extra-service-consumption.service.js";
import { Router, raw, type NextFunction, type Request, type Response } from "express";
import { requestRateLimit } from "../../request-rate-limit.js";
import { bookingContentionMessage } from "./booking-contention.js";
import { sendDocumentPdf } from "../documents/document-pdf.service.js";
import * as z from "zod";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { bookingListFilterSchema } from "./booking-list-filter.js";
import { bookingCalendarCounts, bookingCalendarQuery } from "./booking-calendar.service.js";
import { partnerCanBookProduct } from "../catalog/product-partner-access.js";
import { readPartnerBookingDates } from "../catalog/partner-booking-dates.service.js";
import { bookingDatesRangeSchema } from "../catalog/partner-date-rule.schemas.js";
import { scheduledLanguageAvailability } from "../catalog/unlimited-guide-schedule.js";
import { GuideConflictError } from "../catalog/guide.service.js";
import { BookingAmendmentConflictError, BookingAmendmentService, BookingHistoryInputError, bookingAmendmentFields, roomNumberSchema } from "./booking-amendment.service.js";
import { BookingWaitingEditService } from "./booking-waiting-edit.service.js";
import { BookingActivityService, BookingActivityInputError, bookingActivityCategories } from "./booking-activity.service.js";
import { BookingReadinessDashboardService, readinessDashboardFilters, ReadinessDashboardInputError, ReadinessDashboardChangedError, ReadinessDashboardLimitError } from "./booking-readiness-dashboard.service.js";
import { isBookingSerializationConflict } from "./booking-amendment-state.js";
import { BookingRequirementsConflictError, BookingRequirementsService } from "./booking-requirements.service.js";
import { ReadinessInvalidInputError } from "./booking-readiness-work.js";
import { LiveFxUnavailableError } from "../finance/live-fx.provider.js";
import { bookingAllocationLookup } from "./booking-allocation-lookup.js";

import { requireRole, type RequestSession } from "../../authorization.js";
import { requirePartnerOperationalAccess } from "../partner-workspace/partner-company-access.middleware.js";
import { PartnerCompanyAccessService, type PartnerCompanyAccessView } from "../partner-workspace/partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "../partner-workspace/prisma-partner-company-context.repository.js";
import { BookingDraftConflictError, BookingDraftNotFoundError, BookingDraftService } from "./booking-draft.service.js";
import { PrismaBookingDraftRepository } from "./prisma-booking-draft.repository.js";
import { CommercialFxService } from "../finance/commercial-fx.service.js";
import { PrismaCommercialFxRepository } from "../finance/prisma-commercial-fx.repository.js";
import { AvailabilityNotFoundError, ProductAvailabilityService } from "../catalog/product-availability.service.js";
import { PrismaProductAvailabilityRepository } from "../catalog/prisma-product-availability.repository.js";
import { BookingCapacityService, BookingCapacityConflictError, capacityState } from "./booking-capacity.service.js";
import { ProductDocumentRequirementService } from "../catalog/product-document-requirements.service.js";
import { BookingDocumentConflictError, BookingDocumentNotFoundError, BookingDocumentService } from "./booking-document.service.js";
import { createBookingDocumentStorage, createFinanceReceiptStorage, DocumentStorageUnavailableError } from "./booking-document-storage.js";
import { BookingDuplicateNotFoundError, BookingDuplicateService } from "./booking-duplicate.service.js";
import { BookingLifecycleConflictError, BookingLifecycleNotFoundError, BookingLifecycleService } from "./booking-lifecycle.service.js";
import { BookingQuoteConflictError, BookingQuoteService } from "./booking-quote.service.js";
import { applyBookingAdjustment, BookingAdjustmentError } from "./booking-adjustment.js";
import { PrismaProductOptionRepository } from "../catalog/prisma-product-options.repository.js";
import { CustomerCollectionConflictError, CustomerCollectionNotFoundError, CustomerCollectionService,
  PaymentMethodService } from "../finance/customer-collection.service.js";
import { BookingCompletionConflictError, BookingCompletionService } from "../finance/booking-completion.service.js";
import { CollectionFxConflictError, CollectionFxService } from "../finance/collection-fx.service.js";
import { selectedOptionQuantitiesSchema, selectedOptionPassengerQuantitiesSchema } from "./booking-extra-services.js";
import { database,databaseSchemaSql } from "../../database.js";
import { PartnerMoneyTransferService } from "../finance/partner-money-transfer.service.js";
import { requestedBusinessLocale, withPaymentMethodNames, withTransferMethodNames } from "../localization/business-labels.js";
import { PartnerPaymentRequestService, PartnerPaymentRequestConflictError, PartnerPaymentRequestNotFoundError } from "../finance/partner-payment-request.service.js";
import { ledgerPage } from "../finance/finance-history.js";
import { BookingExceptionConflictError, BookingExceptionNotFoundError,
  BookingExceptionService } from "./booking-exception.service.js";
import { BookingPickupAssignmentConflictError, BookingPickupAssignmentNotFoundError,
  BookingPickupAssignmentService } from "./booking-pickup-assignment.service.js";
import { BookingAdminCorrectionConflictError, BookingAdminCorrectionNotFoundError,
  BookingAdminCorrectionService, type CorrectableBookingFields } from "./booking-admin-correction.service.js";
import { FinanceReceiptConflictError, FinanceReceiptNotFoundError,
  FinanceReceiptService } from "../finance/finance-receipt.service.js";
import { PartnerPaymentTermsService, PaymentTermNotFoundError } from "../finance/partner-payment-terms.service.js";
import { BookingPassengerConflictError, normalizeBookingPassengers, redactPassengerIdentities } from "./booking-passengers.js";
import { CollectionConfirmationService } from "../finance/collection-confirmation.service.js";
import { paymentInstructions } from "../finance/payment-instructions.js";
import { auth } from "../../auth.js";
import { fromNodeHeaders } from "better-auth/node";
import { consumeRateLimit } from "../../auth-rate-limit.js";

const service = new BookingDraftService(new PrismaBookingDraftRepository());
const partnerAccess = new PartnerCompanyAccessService(new PrismaPartnerCompanyContextRepository());
const fx = new CommercialFxService(new PrismaCommercialFxRepository());
const availability = new ProductAvailabilityService(new PrismaProductAvailabilityRepository());
const bookingRepository = new PrismaBookingDraftRepository();
const capacity = new BookingCapacityService();
const documents = new ProductDocumentRequirementService();
const bookingDocuments = new BookingDocumentService(createBookingDocumentStorage());
const financeReceipts = new FinanceReceiptService(createFinanceReceiptStorage());
const paymentTerms = new PartnerPaymentTermsService();
const duplicates = new BookingDuplicateService();
const lifecycle = new BookingLifecycleService();
const optionRepository = new PrismaProductOptionRepository();
const collections = new CustomerCollectionService();
const confirmations = new CollectionConfirmationService(collections);
const paymentMethods = new PaymentMethodService();
const completion = new BookingCompletionService();
const collectionFx = new CollectionFxService();
const transfers = new PartnerMoneyTransferService();
const paymentRequests = new PartnerPaymentRequestService();
const exceptions = new BookingExceptionService();
const pickupAssignments = new BookingPickupAssignmentService();
const adminCorrections = new BookingAdminCorrectionService();
const amendments = new BookingAmendmentService();
const waitingEdits = new BookingWaitingEditService();
const requirements = new BookingRequirementsService();
const uuid = z.uuid();
const cancellationCounts = z.object({ adultCount: z.number().int().min(0).max(10000), childCount: z.number().int().min(0).max(10000), infantCount: z.number().int().min(0).max(10000) }).strict();
const cancellationFee = z.object({ mode: z.enum(["POLICY", "FREE", "FIXED", "PERCENTAGE", "FULL", "CUSTOM", "REDUCTION", "AGE_FEES"]),
  value: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/).optional(), adultFeeUsd: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/).optional(),
  childFeeUsd: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/).optional(), infantFeeUsd: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/).optional() }).strict();
const correctionFields = z.object({ operation: z.enum(["RESTORE_GUESTS", "CHANGE_STATUS"]), targetStatus: z.enum(["CONFIRMED", "COMPLETED", "CANCELLED"]),
  expectedVersion: z.number().int().nonnegative(), restorations: z.array(z.object({ caseId: uuid, travelerKeys: z.array(z.string().min(1).max(150)).min(1).max(30000),
    extraQuantities: selectedOptionPassengerQuantitiesSchema.optional() }).strict()).max(100).optional(),
  waiverKeys: z.array(z.string().min(1).max(200)).max(1000).optional(), fee: cancellationFee.optional() }).strict();
const correctionCommand = correctionFields.extend({ requestId: uuid, reason: z.string().trim().min(10).max(1000), previewToken: z.string().min(20).max(1000) }).strict();
const passengerFields = z.array(z.object({
  ordinal: z.number().int().min(0).max(29999),
  name: z.string().trim().min(1).max(200).nullable(),
  nationality: z.string().regex(/^[A-Z]{2}$/).nullable(),
  birthDate: z.iso.date().nullable(),
  identityNumber: z.string().trim().min(1).max(80).nullable(),
  identityExpiry: z.iso.date().nullable(),
  ageYears: z.number().int().min(0).max(120).optional(),
}).strict()).max(100);
const draftFields = z.object({
  productId: uuid.nullable(),
  serviceDate: z.iso.date().nullable(),
  departureLocalTime: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/).nullable(),
  guestLanguageCode: z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/).optional(),
  adultCount: z.number().int().min(0).max(10000),
  childCount: z.number().int().min(0).max(10000),
  infantCount: z.number().int().min(0).max(10000),
  passengers: passengerFields.optional(),
  leadGuestName: z.string().trim().min(1).max(200).nullable(),
  leadGuestPhone: z.string().trim().min(1).max(50).nullable(),
  leadGuestEmail: z.email().max(320).nullable(),
  partnerReference: z.string().trim().min(1).max(100).nullable(),
  notes: z.string().trim().min(1).max(10000).nullable(),
  tagIds: z.array(uuid).max(50).optional(), customTags: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  customerCurrencyCode: z.string().regex(/^[A-Z]{3}$/).nullable(),
  customerSellingAmount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).nullable(),
  declaredPartnerCollectionAmount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).nullable().default(null),
  expectedFpCollectionAmount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).nullable().default(null),
  settlementCurrencyCode: z.string().regex(/^[A-Z]{3}$/).nullable(),
  customerCollectionMode: z.enum(["PARTNER", "FOURTH_PIRAMIDA"]).default("PARTNER"),
  pickupHotelName: z.string().trim().min(1).max(200).nullable().default(null),
  roomNumber: z.string().trim().min(1).max(50).regex(/^(?=.*[\p{Nd}\d])[\p{L}\p{Nd}\d\s\-#./]+$/u, "Enter a valid room number containing numbers (e.g. 402, 12B, Suite 301).").nullable().default(null),
  requestedCapacityUnits: z.number().int().min(1).max(10000).nullable().default(null),
  selectedOptionChoiceIds: z.array(uuid).max(100).default([]),
  selectedOptionQuantities: selectedOptionQuantitiesSchema.default({}),
  selectedOptionPassengerQuantities: selectedOptionPassengerQuantitiesSchema.nullable().optional(),
  promotionCode: z.string().trim().min(1).max(50).nullable().default(null),
}).strict();
const createPlatformDraft = draftFields.extend({ partnerCompanyId: uuid });
const updateDraft = draftFields.extend({ version: z.number().int().min(0) });
const quotePreviewFields = draftFields.pick({ productId: true, serviceDate: true,
  adultCount: true, childCount: true, infantCount: true, settlementCurrencyCode: true,
  requestedCapacityUnits: true, selectedOptionChoiceIds: true, selectedOptionQuantities: true, selectedOptionPassengerQuantities: true, promotionCode: true });
const platformQuotePreviewFields = quotePreviewFields.extend({ partnerCompanyId: uuid });

function invalid(response: Response, detail?: string | z.ZodError): void {
  response.status(400).json(typeof detail === "string" ? bookingValidation(undefined, detail) : bookingValidation(detail));
}

function actorId(response: Response): string | null {
  const session = response.locals["authSession"] as RequestSession;
  return session?.user.id ?? null;
}

function partnerId(response: Response): string | null {
  const access = response.locals["partnerAccess"] as PartnerCompanyAccessView | undefined;
  return access?.partnerCompanyId ?? null;
}

async function accessibleProduct(productId: string, response: Response, isPartner: boolean, serviceDate?: string, departureLocalTime?: string) {
  return isPartner ? partnerCanBookProduct(productId, partnerId(response)!, serviceDate ? new Date(`${serviceDate}T00:00:00Z`) : undefined, departureLocalTime) :
    bookingRepository.productIsPublished(productId);
}

async function send(operation: Promise<unknown>, response: Response, next: NextFunction, status = 200): Promise<void> {
  try {
    const result = await operation;
    if (status === 204) response.status(204).end();
    else response.status(status).json({ data: result });
  } catch (error) {
    const busy = bookingContentionMessage(error);
    if (busy) { response.setHeader("retry-after", "1"); response.status(409).json({ error: "BOOKING_BUSY", message: busy }); return; }
    if (error instanceof ReadinessDashboardInputError) { response.status(400).json({ error: "READINESS_FILTERS_INVALID", message: error.message }); return; }
    if (error instanceof ReadinessDashboardChangedError) { response.status(409).json({ error: "READINESS_PAGE_CHANGED", message: error.message }); return; }
    if (error instanceof ReadinessDashboardLimitError) { response.status(503).json({ error: "READINESS_POPULATION_LIMIT", message: error.message }); return; }
    if (error instanceof BookingActivityInputError || error instanceof BookingHistoryInputError) { response.status(400).json({ error: "BOOKING_HISTORY_INPUT", message: error.message }); return; }
    if (error instanceof ReadinessInvalidInputError) { response.status(409).json({ error: error.code, message: error.message }); return; }
    if (error instanceof LiveFxUnavailableError) { response.status(503).json({ error: "LIVE_FX_UNAVAILABLE", message: error.message }); return; }
    if (isBookingSerializationConflict(error)) {
      response.status(409).json({ error: "BOOKING_CONCURRENT_CHANGE", message: "The booking changed concurrently. Reload and try again." });
    } else if (error instanceof BookingDraftNotFoundError) {
      response.status(404).json({ error: "BOOKING_DRAFT_NOT_FOUND", message: error.message });
    } else if (error instanceof BookingDraftConflictError) {
      response.status(409).json({ error: "BOOKING_DRAFT_CONFLICT", message: error.message });
    } else if (error instanceof BookingAdjustmentError) {
      response.status(409).json({ error: "BOOKING_ADJUSTMENT_CONFLICT", message: error.message });
    } else if (error instanceof BookingLifecycleNotFoundError) {
      response.status(404).json({ error: "BOOKING_NOT_FOUND", message: error.message });
    } else if (error instanceof BookingLifecycleConflictError || error instanceof BookingQuoteConflictError ||
      error instanceof BookingPassengerConflictError || error instanceof GuideConflictError || error instanceof BookingAmendmentConflictError || error instanceof BookingCapacityConflictError || error instanceof BookingRequirementsConflictError) {
      response.status(409).json({ error: "BOOKING_CONFLICT", message: error.message });
    } else if (error instanceof CustomerCollectionNotFoundError) {
      response.status(404).json({ error: "CUSTOMER_COLLECTION_NOT_FOUND", message: error.message });
    } else if (error instanceof CustomerCollectionConflictError) {
      response.status(409).json({ error: "CUSTOMER_COLLECTION_CONFLICT", message: error.message });
    } else if (error instanceof BookingCompletionConflictError) {
      response.status(409).json({ error: "BOOKING_COMPLETION_CONFLICT", message: error.message });
    } else if (error instanceof CollectionFxConflictError) {
      response.status(409).json({ error: "COLLECTION_FX_CONFLICT", message: error.message });
    } else if (error instanceof BookingExceptionNotFoundError) {
      response.status(404).json({ error: "BOOKING_EXCEPTION_NOT_FOUND", message: error.message });
    } else if (error instanceof BookingExceptionConflictError) {
      response.status(409).json({ error: "BOOKING_EXCEPTION_CONFLICT", message: error.message });
    } else if (error instanceof BookingPickupAssignmentNotFoundError) {
      response.status(404).json({ error: "PICKUP_ASSIGNMENT_NOT_FOUND", message: error.message });
    } else if (error instanceof BookingPickupAssignmentConflictError) {
      response.status(409).json({ error: "PICKUP_ASSIGNMENT_CONFLICT", message: error.message });
    } else if (error instanceof BookingAdminCorrectionNotFoundError) {
      response.status(404).json({ error: "BOOKING_NOT_FOUND", message: error.message });
    } else if (error instanceof BookingAdminCorrectionConflictError) {
      response.status(409).json({ error: "BOOKING_CORRECTION_CONFLICT", message: error.message });
    } else if (error instanceof PaymentTermNotFoundError) {
      response.status(404).json({ error: "PARTNER_NOT_FOUND", message: error.message });
    } else if (error instanceof PartnerPaymentRequestConflictError) {
      response.status(409).json({ error: "PAYMENT_REQUEST_CONFLICT", message: error.message });
    } else if (error instanceof PartnerPaymentRequestNotFoundError) {
      response.status(404).json({ error: "PAYMENT_REQUEST_NOT_FOUND", message: error.message });
    } else {
      next(error);
    }
  }
}

function documentError(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof ReadinessInvalidInputError) response.status(409).json({ error: error.code, message: error.message });
  else if (error instanceof BookingDocumentNotFoundError) response.status(404).json({ error: "BOOKING_DOCUMENT_NOT_FOUND", message: error.message });
  else if (error instanceof BookingDocumentConflictError) response.status(409).json({ error: "BOOKING_DOCUMENT_CONFLICT", message: error.message });
  else if (error instanceof DocumentStorageUnavailableError) response.status(503).json({ error: "DOCUMENT_STORAGE_UNAVAILABLE", message: error.message });
  else next(error);
}

function receiptError(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof FinanceReceiptNotFoundError) response.status(404).json({ error: "FINANCE_RECEIPT_NOT_FOUND", message: error.message });
  else if (error instanceof FinanceReceiptConflictError) response.status(409).json({ error: "FINANCE_RECEIPT_CONFLICT", message: error.message });
  else if (error instanceof DocumentStorageUnavailableError) response.status(503).json({ error: "RECEIPT_STORAGE_UNAVAILABLE", message: error.message });
  else next(error);
}

function registerRoutes(router: Router, isPartner: boolean): void {
  const corrections = new BookingStatusCorrectionService();
  router.get("/restoration-requests", (request: Request,response: Response,next: NextFunction) => {
    const query = z.object({
      cursor: uuid.optional(),
      partnerCompanyId: uuid.optional(),
      requestId: uuid.optional(),
      search: z.string().trim().max(200).optional(),
    }).safeParse(request.query);
    if (isPartner || !query.success) return invalid(response);
    const { cursor, ...filters } = query.data;
    response.setHeader("cache-control", "private, no-store");
    return send(corrections.queue(cursor ?? null, new Date(), filters), response, next);
  });
  router.get("/submitted/:bookingId/status-context", (request: Request,response: Response,next: NextFunction) => {
    const id=uuid.safeParse(request.params["bookingId"]), actor=actorId(response),scope=isPartner?partnerId(response):null;
    if(!id.success||!actor||isPartner&&!scope)return invalid(response);
    return send(corrections.context(id.data,scope,actor),response,next);
  });
  router.post("/submitted/:bookingId/status-preview",(request:Request,response:Response,next:NextFunction)=>{
    const id=uuid.safeParse(request.params["bookingId"]),body=correctionFields.safeParse(request.body),actor=actorId(response),scope=isPartner?partnerId(response):null;
    if(!id.success||!body.success||!actor||isPartner&&!scope)return invalid(response, body.success ? undefined : body.error);
    return send(corrections.preview(id.data,scope,actor,body.data),response,next);
  });
  router.post("/submitted/:bookingId/status-corrections",(request:Request,response:Response,next:NextFunction)=>{
    const id=uuid.safeParse(request.params["bookingId"]),body=correctionCommand.safeParse(request.body),actor=actorId(response);
    if(isPartner||!id.success||!body.success||!actor)return invalid(response, body.success ? undefined : body.error);
    return send(corrections.correct(id.data,actor,body.data),response,next,201);
  });
  router.post("/submitted/:bookingId/restoration-requests",(request:Request,response:Response,next:NextFunction)=>{
    const id=uuid.safeParse(request.params["bookingId"]),body=correctionCommand.safeParse(request.body),actor=actorId(response),scope=isPartner?partnerId(response):null;
    if(!isPartner||!id.success||!body.success||!actor||!scope)return invalid(response, body.success ? undefined : body.error);
    return send(corrections.request(id.data,scope,actor,body.data),response,next,201);
  });
  router.post("/submitted/:bookingId/restoration-requests/:requestId/withdraw",(request:Request,response:Response,next:NextFunction)=>{
    const id=uuid.safeParse(request.params["bookingId"]),rid=uuid.safeParse(request.params["requestId"]),body=z.object({expectedVersion:z.number().int().nonnegative()}).strict().safeParse(request.body),actor=actorId(response),scope=isPartner?partnerId(response):null;
    if(!isPartner||!id.success||!rid.success||!body.success||!actor||!scope)return invalid(response, body.success ? undefined : body.error);
    return send(corrections.withdraw(id.data,rid.data,scope,actor,body.data.expectedVersion),response,next);
  });
  router.post("/submitted/:bookingId/restoration-requests/:requestId/decision",(request:Request,response:Response,next:NextFunction)=>{
    const id=uuid.safeParse(request.params["bookingId"]),rid=uuid.safeParse(request.params["requestId"]),body=z.object({decision:z.enum(["APPROVE","REJECT"]),expectedVersion:z.number().int().nonnegative(),reason:z.string().trim().min(10).max(1000),command:correctionCommand.optional()}).strict().safeParse(request.body),actor=actorId(response);
    if(isPartner||!id.success||!rid.success||!body.success||!actor)return invalid(response, body.success ? undefined : body.error);
    return send(corrections.decide(id.data,rid.data,actor,body.data.decision,body.data.expectedVersion,body.data.reason,body.data.command),response,next);
  });
  if (!isPartner) router.get("/readiness", (request: Request, response: Response, next: NextFunction) => {
    const query = readinessDashboardFilters.safeParse(request.query);
    if (!query.success) return invalid(response, query.success ? undefined : query.error);
    response.setHeader("cache-control", "private, no-store");
    return send(new BookingReadinessDashboardService().list(query.data), response, next);
  });
  router.post("/quote-preview", requestRateLimit("booking-quote", 120), (request: Request, response: Response, next: NextFunction) => {
    const parsed = (isPartner ? quotePreviewFields : platformQuotePreviewFields).safeParse(request.body);
    const scope = isPartner ? partnerId(response) : null;
    if (!parsed.success || isPartner && !scope) return invalid(response, parsed.success ? undefined : parsed.error);
    const companyId = scope ?? (parsed.data as z.infer<typeof platformQuotePreviewFields>).partnerCompanyId;
    response.setHeader("cache-control", "no-store");
    send(new BookingQuoteService().preview({ ...parsed.data, partnerCompanyId: companyId,
      serviceDate: parsed.data.serviceDate ? new Date(`${parsed.data.serviceDate}T00:00:00.000Z`) : null }, scope), response, next);
  });
  router.post("/submitted/:bookingId/voucher-download", requestRateLimit("pdf-download", 30, 300), (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), actor = actorId(response);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || !actor || isPartner && !scope) return invalid(response);
    return sendDocumentPdf("voucher", id.data, scope, actor, request, response, next, true);
  });
  router.get("/submitted/:bookingId/voucher.pdf", requestRateLimit("pdf-download", 30, 300), (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), actor = actorId(response);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || !actor || isPartner && !scope) return invalid(response);
    return sendDocumentPdf("voucher", id.data, scope, actor, request, response, next);
  });
  router.use((_request, response, next) => {
    const original = response.json.bind(response);
    response.json = (value) => original(response.locals["revealedIdentities"] ? value : redactPassengerIdentities(value));
    next();
  });
  router.post("/:bookingId/passenger-identities/reveal", async (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const body = z.object({ password: z.string().min(1).max(128), reason: z.string().trim().min(10).max(500) }).strict().safeParse(request.body);
    const scope = isPartner ? partnerId(response) : null;
    const actor = actorId(response);
    if (!id.success || !body.success || !actor || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    try {
      const rate = await consumeRateLimit("passenger_reveal", actor, { window: 60, max: 5 });
      if (!rate.allowed) {
        response.setHeader("retry-after", String(rate.retryAfter ?? 60));
        response.status(429).json({ error: "RATE_LIMITED", message: "Too many identity reveal attempts. Try again shortly." }); return;
      }
      const booking = await database.booking.findFirst({ where: { id: id.data,
        ...(scope ? { partnerCompanyId: scope } : {}) }, select: { id: true, partnerCompanyId: true, passengers: true } });
      if (!booking) { response.status(404).json({ error: "BOOKING_NOT_FOUND" }); return; }
      const credential = await database.account.findFirst({ where: { userId: actor, providerId: "credential" }, select: { password: true } });
      if (!credential?.password) {
        response.status(409).json({ error: "PASSWORD_SETUP_REQUIRED", message: "Set an account password using the password reset email before revealing passenger identities." }); return;
      }
      try {
        const proof = await auth.api.verifyPassword({ headers: fromNodeHeaders(request.headers), body: { password: body.data.password } });
        if (!proof.status) throw new Error("Verification failed");
      } catch {
        response.status(403).json({ error: "REAUTHENTICATION_REQUIRED", message: "Your current password could not be verified." }); return;
      }
      const passengers = normalizeBookingPassengers(booking.passengers);
      await database.administrativeAuditEvent.create({ data: { actorId: actor, requestId: response.locals["requestId"] ?? null,
        partnerCompanyId: booking.partnerCompanyId, category: "SECURITY", entityType: "BOOKING", entityId: booking.id,
        action: "PASSENGER_IDENTITIES_REVEALED", detail: body.data.reason } });
      response.setHeader("cache-control", "no-store"); response.locals["revealedIdentities"] = true;
      response.json({ data: passengers });
    } catch (error) { next(error); }
  });
  router.get("/payment-terms", (request: Request, response: Response, next: NextFunction) => {
    const parsed = uuid.safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    const cursor = uuid.nullable().safeParse(request.query["cursor"] ?? null);
    if (!parsed.success || !cursor.success) return invalid(response, parsed.success ? undefined : parsed.error);
    return send(paymentTerms.current(parsed.data, cursor.data), response, next);
  });
  router.get("/dues", (request: Request, response: Response, next: NextFunction) => {
    const parsed = uuid.safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    if (!parsed.success) return invalid(response, parsed.success ? undefined : parsed.error);
    return send(paymentTerms.dues(parsed.data), response, next);
  });
  router.get("/submitted/:bookingId/price-breakdown", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    response.setHeader("cache-control", "private, no-store");
    return send(bookingPriceBreakdown(id.data, scope), response, next);
  });
  router.get("/submitted/:bookingId/extra-services", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    response.setHeader("cache-control", "no-store");
    return send(bookingExtraServiceDetails(id.data, scope), response, next);
  });
  router.get("/submitted/:bookingId/admin-corrections", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    const cursor = uuid.nullable().safeParse(request.query["cursor"] ?? null);
    if (!cursor.success) return invalid(response);
    return send(request.query["paged"] === "1" ? adminCorrections.historyPage(id.data, scope, cursor.data) :
      adminCorrections.history(id.data, scope), response, next);
  });
  router.get("/submitted/:bookingId/amendments", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    const query = z.object({ paged: z.literal("1").optional(), limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().max(2000).optional() }).strict().safeParse(request.query);
    if (!query.success) return invalid(response, query.success ? undefined : query.error);
    response.setHeader("cache-control", "private, no-store");
    return send(query.data.paged ? amendments.history(id.data, scope, { limit: query.data.limit, ...(query.data.cursor ? { cursor: query.data.cursor } : {}) }) : amendments.history(id.data, scope), response, next);
  });
  router.get("/submitted/:bookingId/activity", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    const query = z.object({ paged: z.literal("1").optional(), limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().max(2000).optional(), category: z.enum(bookingActivityCategories).default("ALL") }).strict().safeParse(request.query);
    if (!id.success || !query.success || isPartner && !scope) return invalid(response, query.success ? undefined : query.error);
    response.setHeader("cache-control", "private, no-store");
    return send(new BookingActivityService().list(id.data, scope, query.data.cursor, query.data.limit, query.data.category), response, next);
  });
  router.get("/submitted/:bookingId/requirements", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(requirements.context(id.data, scope), response, next);
  });
  router.post("/submitted/:bookingId/requirements/retry", requestRateLimit("booking-readiness-retry", 30, 3600), (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(requirements.retry(id.data, scope), response, next);
  });
  if (!isPartner) router.post("/submitted/:bookingId/requirements/waive", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), actor = actorId(response);
    const body = z.object({ key: z.string().min(1).max(140), reason: z.string().trim().min(10).max(1000) }).strict().safeParse(request.body);
    if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
    return send(requirements.waive(id.data, body.data.key, actor, body.data.reason), response, next, 201);
  });
  router.get("/submitted/:bookingId/amendment-options", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    const query = z.object({ productId: uuid, serviceDate: z.iso.date() }).strict().safeParse(request.query);
    if (!id.success || !query.success || isPartner && !scope) return invalid(response, query.success ? undefined : query.error);
    return send((async () => {
      const booking = await database.booking.findFirst({ where: { id: id.data, ...(scope ? { partnerCompanyId: scope } : {}) }, select: { partnerCompanyId: true } });
      if (!booking) throw new BookingLifecycleNotFoundError();
      if (!await partnerCanBookProduct(query.data.productId, booking.partnerCompanyId, new Date(`${query.data.serviceDate}T00:00:00Z`)))
        throw new BookingAmendmentConflictError("This partner does not have tour access on the selected service date.");
      const window = await availability.preview(query.data.productId, query.data.serviceDate, new Date(), true);
      const product = await database.product.findUniqueOrThrow({ where: { id: query.data.productId }, select: { guestLanguageCodes: true, guideLanguageMode: true, availabilityPolicy: true,
        guideAssignments: { where: { serviceDate: new Date(`${query.data.serviceDate}T00:00:00Z`), guide: { isActive: true } }, select: { languageCode: true, departureLocalTime: true } } } });
      const bands = await database.productAgeBand.findMany({ where: { productId: query.data.productId }, select: { code: true, minAgeYears: true, maxAgeYears: true } });
      const groups = (await optionRepository.list(query.data.productId, booking.partnerCompanyId)).filter((group) => group.isActive);
    return { capacityMode: window.capacityMode, serviceMode: product.availabilityPolicy!.serviceMode, defaultDeparture: product.availabilityPolicy!.localStartTime, departures: window.departures.length ? window.departures.map((departure) => departure.localTime) : window.state !== "CLOSED" ? [product.availabilityPolicy!.localStartTime] : [], languages: product.guestLanguageCodes, guideLanguageMode: "NONE", assignments: await scheduledLanguageAvailability(database, query.data.productId, new Date(`${query.data.serviceDate}T00:00:00Z`)), bands,
        groups: groups.map((group) => ({ id: group.id, label: group.label, selectionMode: group.selectionMode,
          choices: group.choices.filter((choice) => choice.isActive && (!choice.extraPricingUnit || choice.partnerSelectable)).map((choice) => ({ id: choice.id, label: choice.label, extraPricingUnit: choice.extraPricingUnit, description: choice.description, minQuantity: choice.minQuantity, maxQuantity: choice.maxQuantity,
            eligibleAdults: choice.eligibleAdults, eligibleChildren: choice.eligibleChildren, eligibleInfants: choice.eligibleInfants,
            prices: choice.prices.map(price => ({ unit: price.unit, amount: price.effectiveAmount })) })) })) };
    })(), response, next);
  });
  if (isPartner) {
    router.post("/submitted/:bookingId/amendments/:requestId/withdraw", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]), requestId = uuid.safeParse(request.params["requestId"]),
        body = z.object({ version: z.number().int().nonnegative() }).strict().safeParse(request.body);
      const actor = actorId(response), scope = partnerId(response);
      if (!id.success || !requestId.success || !body.success || !actor || !scope) return invalid(response, body.success ? undefined : body.error);
      return send(amendments.withdrawRequest(id.data, requestId.data, scope, body.data.version, actor), response, next);
    });
    for (const action of ["preview", "save"] as const) router.post(`/submitted/:bookingId/edit/${action}`, (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]), body = z.object({ version: z.number().int().nonnegative(), fields: bookingAmendmentFields,
        reason: z.string().trim().max(1000).optional(), previewToken: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict().safeParse(request.body);
      const actor = actorId(response), scope = partnerId(response);
      if (!id.success || !body.success || !actor || !scope) return invalid(response, body.success ? undefined : body.error);
      return send(action === "preview" ? waitingEdits.preview(id.data, scope, body.data.version, body.data.fields) :
        waitingEdits.save(id.data, scope, body.data.version, body.data.fields, actor, body.data.reason, body.data.previewToken), response, next);
    });
    router.post("/submitted/:bookingId/amendments/:requestId/revise", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]), requestId = uuid.safeParse(request.params["requestId"]),
        body = z.object({ version: z.number().int().nonnegative(), fields: bookingAmendmentFields, reason: z.string().trim().max(1000).optional(), previewToken: z.string().regex(/^[a-f0-9]{64}$/) }).strict().safeParse(request.body);
      const actor = actorId(response), scope = partnerId(response);
      if (!id.success || !requestId.success || !body.success || !actor || !scope) return invalid(response, body.success ? undefined : body.error);
      return send(amendments.revise(id.data, requestId.data, scope, body.data.version, body.data.fields, actor, body.data.reason, body.data.previewToken), response, next);
    });
  }
  for (const action of ["preview", "apply"] as const) router.post(`/submitted/:bookingId/amendments/${action}`, (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null, actor = actorId(response);
    const body = z.object({ version: z.number().int().min(0), fields: bookingAmendmentFields,
      previewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
      reason: action === "apply" ? z.string().trim().max(1000).optional() : z.string().optional() }).strict().safeParse(request.body);
    if (!id.success || !body.success || !actor || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    if (action === "preview") return send(amendments.preview(id.data, scope, body.data.version, body.data.fields), response, next);
    if (isPartner && body.data.fields.priceAdjustment !== undefined) return invalid(response);
    if (isPartner) {
      return send(amendments.request(id.data, scope!, body.data.version, body.data.fields, actor, body.data.reason ?? null, body.data.previewToken), response, next, 201);
    }
    return send(amendments.apply(id.data, body.data.version, body.data.fields, actor, body.data.reason ?? null, undefined, body.data.previewToken, scope).then(async (result) => {
      await requirements.processSafely(id.data);
      return result;
    }), response, next, 201);
  });
  if (!isPartner) router.get("/submitted/:bookingId/amendments/:requestId/impact", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), requestId = uuid.safeParse(request.params["requestId"]);
    if (!id.success || !requestId.success) return invalid(response);
    return send(amendments.impact(id.data, requestId.data), response, next);
  });
  if (!isPartner) router.post("/submitted/:bookingId/amendments/:requestId/decision", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), requestId = uuid.safeParse(request.params["requestId"]), actor = actorId(response);
    const body = z.object({ approve: z.boolean(), reason: z.string().trim().min(10).max(1000), impactToken: z.string().regex(/^[a-f0-9]{64}$/).optional() })
      .strict().refine((value) => !value.approve || Boolean(value.impactToken)).safeParse(request.body);
    if (!id.success || !requestId.success || !actor || !body.success) return invalid(response, body.success ? undefined : body.error);
    return send(amendments.decide(id.data, requestId.data, actor, body.data.approve, body.data.reason, body.data.impactToken), response, next);
  });
  if (!isPartner) router.post("/submitted/:bookingId/extra-services/:choiceId/consumed", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), choice = uuid.safeParse(request.params["choiceId"]), actor = actorId(response);
    const body = z.object({ version: z.number().int().min(0), reason: z.string().trim().min(10).max(1000) }).strict().safeParse(request.body);
    if (!id.success || !choice.success || !actor || !body.success) return invalid(response, body.success ? undefined : body.error);
    return send(markExtraServiceConsumed(id.data, choice.data, body.data.version, actor, body.data.reason), response, next);
  });
  if (!isPartner) router.post("/submitted/:bookingId/admin-corrections", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const body = z.object({ version: z.number().int().min(0), reason: z.string().trim().min(10).max(1000),
      fields: z.object({ leadGuestName: z.string().trim().min(1).max(200).optional(),
        leadGuestPhone: z.string().trim().min(1).max(50).nullable().optional(),
        leadGuestEmail: z.email().max(320).nullable().optional(),
        partnerReference: z.string().trim().min(1).max(100).nullable().optional(),
        notes: z.string().trim().min(1).max(10000).nullable().optional(),
        roomNumber: roomNumberSchema,
        pickupHotelName: z.string().trim().min(1).max(200).nullable().optional() }).strict() }).strict().safeParse(request.body);
    const actor = actorId(response);
    if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
    const fields = Object.fromEntries(Object.entries(body.data.fields).filter(([, value]) => value !== undefined)) as CorrectableBookingFields;
    return send(adminCorrections.correct(id.data, body.data.version, fields,
      actor, body.data.reason), response, next, 201);
  });
  router.get("/partner-wallet-warnings", (request: Request, response: Response, next: NextFunction) => {
    if (isPartner) { response.status(403).json({error:"FORBIDDEN"}); return; }
    const ids = z.array(z.uuid()).max(100).safeParse(typeof request.query["ids"] === "string" ? request.query["ids"].split(",").filter(Boolean) : []);
    if (!ids.success) return invalid(response);
    const access=requestAccess.getStore();
    const visible=access&&!access.owner&&access.bookingScope==="ASSIGNED"?database.booking.findMany({where:{partnerCompanyId:{in:ids.data}},select:{partnerCompanyId:true}}).then(rows=>[...new Set(rows.map(r=>r.partnerCompanyId))]):Promise.resolve(ids.data);
    return send(visible.then(visibleIds=>database.$queryRawUnsafe<{partnerId:string;warningEnabled:boolean;warningActive:boolean;positiveActive:boolean}[]>(`SELECT p.id "partnerId",p.negative_wallet_warning_enabled "warningEnabled",p.negative_wallet_warning_enabled AND coalesce(sum(f.signed_amount),0)<0 "warningActive",p.negative_wallet_warning_enabled AND coalesce(sum(f.signed_amount),0)>0 "positiveActive"
      FROM ${databaseSchemaSql}.partner_companies p LEFT JOIN ${databaseSchemaSql}.financial_operations o ON o.partner_company_id=p.id
      LEFT JOIN ${databaseSchemaSql}.financial_postings f ON f.operation_id=o.id AND f.account='WALLET'
      WHERE p.id=ANY($1::uuid[]) GROUP BY p.id`,visibleIds)),response,next);
  });
  router.get("/monthly-export", bufferedDocumentTransfer(async(request:Request,response:Response,next:NextFunction)=>{
    const id=z.uuid().safeParse(isPartner?partnerId(response):request.query["partnerCompanyId"]);if(!id.success)return invalid(response);try{await sendFinanceCsv(request,response,id.data,periodInput(request.query));}catch(e){next(e);}
  }));
  router.get("/monthly-summary", (request: Request, response: Response, next: NextFunction) => {
    const id = z.uuid().safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    if (!id.success) return invalid(response);
    try { return send(monthlyFinanceSummary(id.data, periodInput(request.query)), response, next); } catch(e) { next(e); }
  });
  router.get("/partner-balances", (request: Request, response: Response, next: NextFunction) => {
    const parsed = z.uuid().safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    if (!parsed.success) return invalid(response, parsed.success ? undefined : parsed.error);
    return send(transfers.balances(parsed.data), response, next);
  });
  router.get("/partner-transfers", (request: Request, response: Response, next: NextFunction) => {
    const parsed = z.uuid().safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    if (!parsed.success) return invalid(response, parsed.success ? undefined : parsed.error);
    const locale = requestedBusinessLocale(request.query["locale"], request.headers.cookie);
    if (request.query["paged"] === "1") {
      const page = z.object({ cursor: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(50),
        kind: z.enum(["ALL", "PAYMENT", "PAYOUT"]).optional(),
        search: z.string().trim().max(100).optional() })
        .safeParse(request.query);
      if (!page.success) return invalid(response);
      return send(transfers.page(parsed.data, page.data.cursor ?? null, page.data.limit,
        { ...page.data, ...periodInput(request.query) }).then(async result => ({ ...result, items: await withTransferMethodNames(result.items, locale) })), response, next);
    }
    return send(transfers.list(parsed.data).then(rows => withTransferMethodNames(rows, locale)), response, next);
  });
  router.get("/partner-transfers/:transferId", async (request: Request, response: Response, next: NextFunction) => {
    const parsed = z.uuid().safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    const transferId = z.uuid().safeParse(request.params["transferId"]);
    if (!parsed.success || !transferId.success) return invalid(response);
    try {
      const item = await database.partnerMoneyTransfer.findFirst({
        where: { id: transferId.data, partnerCompanyId: parsed.data },
        include: { method: { select: { name: true } } },
      });
      if (!item) return response.status(404).json({ error: "Transfer not found" });
      const postings = await database.ledgerEntry.findMany({
        where: { partnerCompanyId: parsed.data, sourceEntityType: "PARTNER_MONEY_TRANSFER", sourceEntityId: item.id, type: { not: "REVERSAL" } },
        select: { reversal: { select: { id: true } } },
      });
      const isReversed = postings.some((p) => p.reversal !== null);
      const walletPayment = await database.financialOperation.findFirst({
        where: { partnerCompanyId: parsed.data, sourceType: "PARTNER_MONEY_TRANSFER", sourceId: item.id, action: "VERIFIED_PARTNER_WALLET_PAYMENT" },
        select: { details: true },
      });
      const { method, ...transfer } = item;
      const [localized] = await withTransferMethodNames([{ ...transfer, methodName: method.name }],
        requestedBusinessLocale(request.query["locale"], request.headers.cookie));
      return response.json({
        ...localized,
        isReversed,
        walletCredited: Boolean(walletPayment),
        walletCreditUsd: (walletPayment?.details as { usd?: string } | null)?.usd ?? null,
      });
    } catch (error) { next(error); }
  });
  router.get("/partner-transfers/:transferId/receipt", bufferedDocumentTransfer(async (request: Request, response: Response, next: NextFunction) => {
    const parsed = uuid.safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    const transferId = uuid.safeParse(request.params["transferId"]);
    if (!parsed.success || !transferId.success) return invalid(response, parsed.success ? undefined : parsed.error);
    try {
      const { receipt, bytes } = await financeReceipts.downloadTransfer(parsed.data, transferId.data);
      await sendPrivateFile(request, response, bytes, receipt.mimeType, receipt.originalFileName);
    } catch (error) { receiptError(error, response, next); }
  }));

  router.get("/payment-requests", (request: Request, response: Response, next: NextFunction) => {
    const pId = isPartner ? partnerId(response) : String(request.query["partnerCompanyId"] ?? "");
    const parsed = z.uuid().safeParse(pId);
    if (!parsed.success) return invalid(response);
    const query = z.object({
      status: z.enum(["ALL", "PENDING_REVIEW", "APPROVED", "DECLINED"]).optional(),
      cursor: z.uuid().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }).safeParse(request.query);
    if (!query.success) return invalid(response);
    return send(paymentRequests.listForPartner(parsed.data, query.data), response, next);
  });

  router.post("/payment-requests", (_request: Request, response: Response) => {
    response.status(410).json({ error: "FINANCE_PROOFS_RETIRED", message: "Add funds through Wallet to repay your balance." });
  });

  router.post("/receipts", requestRateLimit("partner-finance-receipt-upload", 60, 3600), bufferedDocumentTransfer(async (request: Request, response: Response, next: NextFunction) => {
    const pId = isPartner ? partnerId(response) : String(request.query["partnerCompanyId"] ?? "");
    const parsed = z.uuid().safeParse(pId);
    const session = response.locals["authSession"] as RequestSession;
    let fileName = "";
    try { fileName = decodeURIComponent(String(request.headers["x-file-name"] ?? "")); }
    catch { return invalid(response); }
    if (!parsed.success || !session?.user.id || !fileName || !Buffer.isBuffer(request.body) ||
      typeof request.headers["content-type"] !== "string") return invalid(response);
    return send(financeReceipts.uploadTransfer({
      partnerCompanyId: parsed.data,
      actorId: session.user.id,
      fileName,
      declaredMimeType: request.headers["content-type"],
      bytes: request.body as Buffer,
    }), response, next, 201);
  }, raw({ type: "*/*", limit: "5mb" })));

  router.get("/payment-requests/:requestId/receipt", bufferedDocumentTransfer(async (request: Request, response: Response, next: NextFunction) => {
    const pId = isPartner ? partnerId(response) : String(request.query["partnerCompanyId"] ?? "");
    const parsed = z.uuid().safeParse(pId);
    const reqId = z.uuid().safeParse(request.params["requestId"]);
    if (!parsed.success || !reqId.success) return invalid(response);
    try {
      const { receipt, bytes } = await financeReceipts.downloadPaymentRequest(parsed.data, reqId.data);
      await sendPrivateFile(request, response, bytes, receipt.mimeType, receipt.originalFileName);
    } catch (error) { receiptError(error, response, next); }
  }));

  router.get("/partner-ledger", (request: Request, response: Response, next: NextFunction) => {
    const parsed = z.uuid().safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    if (!parsed.success) return invalid(response, parsed.success ? undefined : parsed.error);
    if (request.query["paged"] === "1") {
      const page = z.object({ cursor: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(50),
        kind: z.enum(["ALL", "CHARGE", "PAYMENT", "PAYOUT", "ADJUSTMENT", "REVERSAL"]).optional(),
        search: z.string().trim().max(100).optional() })
        .safeParse(request.query);
      if (!page.success) return invalid(response);
      return send(ledgerPage(parsed.data, page.data.cursor ?? null, page.data.limit,
        { ...page.data, ...periodInput(request.query) }), response, next);
    }
    return send(database.ledgerEntry.findMany({ where: { partnerCompanyId: parsed.data },
      select: { id: true, currencyCode: true, signedAmount: true, type: true,
        bookingId: true, sourceEntityType: true, sourceEntityId: true, postedAt: true,
        memo: true, reversalOfId: true }, orderBy: { postedAt: "desc" }, take: 200 }), response, next);
  });
  router.get("/partner-ledger/:entryId", async (request: Request, response: Response, next: NextFunction) => {
    const parsed = z.uuid().safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    const entryId = z.uuid().safeParse(request.params["entryId"]);
    if (!parsed.success || !entryId.success) return invalid(response);
    try {
      const entry = await database.ledgerEntry.findFirst({
        where: { id: entryId.data, partnerCompanyId: parsed.data },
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
  router.get("/payment-methods", (request: Request, response: Response, next: NextFunction) => {
    const use = z.enum(["customer", "partner-payment", "partner-payout"]).optional().safeParse(request.query["use"]);
    if (!use.success) return invalid(response);
    return send(paymentMethods.list(use.data ?? "customer").then(rows => withPaymentMethodNames(rows, requestedBusinessLocale(request.query["locale"], request.headers.cookie))), response, next);
  });
  router.get("/payment-instructions", (request: Request, response: Response, next: NextFunction) => {
    const currency = z.string().regex(/^[A-Z]{3}$/).default("USD").safeParse(request.query["currency"]);
    if (!currency.success) return invalid(response);
    return send(paymentInstructions(currency.data), response, next);
  });

  router.get("/submitted/:bookingId/collections", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(collections.list(id.data, scope), response, next);
  });

  router.get("/submitted/:bookingId/collection-summary", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(collections.summary(id.data, scope), response, next);
  });

  router.get("/submitted/:bookingId/collection-requests", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(confirmations.list(id.data, scope), response, next);
  });

  router.post("/submitted/:bookingId/collection-receipts", requestRateLimit("collection-receipt-upload", 60, 3600), bufferedDocumentTransfer(async (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const collector = z.enum(["PARTNER", "FOURTH_PIRAMIDA"]).safeParse(request.headers["x-collector"]);
      const actor = actorId(response);
      const scope = isPartner ? partnerId(response) : null;
      let fileName = "";
      try { fileName = decodeURIComponent(String(request.headers["x-file-name"] ?? "")); }
      catch { return invalid(response); }
      if (!id.success || !collector.success || !actor || isPartner && !scope || !fileName ||
        !Buffer.isBuffer(request.body) || typeof request.headers["content-type"] !== "string") return invalid(response);
      try {
        response.status(201).json({ data: await financeReceipts.uploadCollection({
          bookingId: id.data, scopePartnerCompanyId: scope, collector: collector.data,
          actorId: actor, fileName, declaredMimeType: request.headers["content-type"],
          bytes: request.body as Buffer }) });
      } catch (error) { receiptError(error, response, next); }
    }, raw({ type: "*/*", limit: "5mb" })));

  router.get("/submitted/:bookingId/collections/:collectionId/receipt",
    bufferedDocumentTransfer(async (request: Request, response: Response, next: NextFunction) => {
      const bookingId = uuid.safeParse(request.params["bookingId"]);
      const collectionId = uuid.safeParse(request.params["collectionId"]);
      const scope = isPartner ? partnerId(response) : null;
      if (!bookingId.success || !collectionId.success || isPartner && !scope) return invalid(response);
      try {
        const { receipt, bytes } = await financeReceipts.downloadCollection(bookingId.data, collectionId.data, scope);
        await sendPrivateFile(request, response, bytes, receipt.mimeType, receipt.originalFileName);
      } catch (error) { receiptError(error, response, next); }
    }));

  router.post("/submitted/:bookingId/collections", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const body = z.object({
      requestId: uuid,
      collector: z.enum(["PARTNER", "FOURTH_PIRAMIDA"]),
      kind: z.enum(["PAYMENT", "REFUND"]),
      amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
      currencyCode: z.string().regex(/^[A-Z]{3}$/),
      methodCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,49}$/),
      occurredAt: z.iso.datetime(),
      reference: z.string().trim().min(1).max(160).nullable(),
      note: z.string().trim().min(1).max(1000).nullable(),
      receiptId: uuid.nullable().optional(),
      bypassPartnerConfirmation: z.boolean().optional(),
      fxRateOverride: z.object({
        unitsPerSource: z.string().regex(/^\d{1,8}(\.\d{1,8})?$/),
        reason: z.string().trim().min(10).max(1000),
      }).nullable().optional(),
    }).strict().safeParse(request.body);
    const scope = isPartner ? partnerId(response) : null;
    const actor = actorId(response);
    if (!id.success || !body.success || !actor || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    const input = { ...body.data, bookingId: id.data, actorId: actor, occurredAt: new Date(body.data.occurredAt), receiptId: body.data.receiptId ?? null };
    return send(isPartner ? collections.record({ ...input, scopePartnerCompanyId: scope })
      : body.data.bypassPartnerConfirmation ? confirmations.recordDirect(input) : confirmations.create(input), response, next, 201);
  });

  router.post("/submitted/:bookingId/collection-requests/:requestId/approve", (request: Request, response: Response, next: NextFunction) => {
    if (!isPartner) { response.status(403).json({ error: "FORBIDDEN", message: "Only the partner can approve a collection confirmation." }); return; }
    const bookingId = uuid.safeParse(request.params["bookingId"]), id = uuid.safeParse(request.params["requestId"]);
    const scope = partnerId(response), actor = actorId(response);
    if (!bookingId.success || !id.success || !scope || !actor) return invalid(response);
    return send(confirmations.approve(bookingId.data, id.data, scope, actor), response, next);
  });

  router.post("/submitted/:bookingId/collection-requests/:requestId/cancel", (request: Request, response: Response, next: NextFunction) => {
    if (isPartner) { response.status(403).json({ error: "FORBIDDEN", message: "Only Platform Admin can cancel a collection confirmation." }); return; }
    const bookingId = uuid.safeParse(request.params["bookingId"]), id = uuid.safeParse(request.params["requestId"]), actor = actorId(response);
    if (!bookingId.success || !id.success || !actor) return invalid(response);
    return send(confirmations.cancel(bookingId.data, id.data, actor), response, next);
  });

  router.post("/submitted/:bookingId/collections/:collectionId/correct", (request: Request, response: Response, next: NextFunction) => {
    const access = requestAccess.getStore();
    if (isPartner || !access || !hasPermission(access, "collections.record") || !hasPermission(access, "collections.reverse")) {
      response.status(403).json({ error: "FORBIDDEN", message: "Only authorized platform staff can correct actual collections." }); return;
    }
    const bookingId = uuid.safeParse(request.params["bookingId"]), collectionId = uuid.safeParse(request.params["collectionId"]);
    const body = z.object({
      requestId: uuid,
      amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
      reason: z.string().trim().min(10).max(1000),
      bypassPartnerConfirmation: z.boolean().optional(),
    }).strict().safeParse(request.body);
    const actor = actorId(response);
    if (!bookingId.success || !collectionId.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);

    return send((async () => {
      if (body.data.bypassPartnerConfirmation) {
        return collections.correct(bookingId.data, collectionId.data, actor, body.data);
      }
      return confirmations.createCorrection(bookingId.data, collectionId.data, actor, body.data.amount, body.data.reason, body.data.requestId);
    })(), response, next, 201);
  });

  router.post("/submitted/:bookingId/collections/:collectionId/reverse", (request: Request, response: Response, next: NextFunction) => {
    const bookingId = uuid.safeParse(request.params["bookingId"]);
    const collectionId = uuid.safeParse(request.params["collectionId"]);
    const body = z.object({
      requestId: uuid.optional(),
      reason: z.string().trim().min(10).max(1000),
      bypassPartnerConfirmation: z.boolean().optional(),
    }).strict().safeParse(request.body);
    const scope = isPartner ? partnerId(response) : null;
    const actor = actorId(response);
    if (!bookingId.success || !collectionId.success || !body.success || !actor || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    return send((async () => {
      const rows = await collections.list(bookingId.data, scope);
      if (!rows.some((row) => row.id === collectionId.data)) throw new CustomerCollectionNotFoundError();

      if (isPartner || body.data.bypassPartnerConfirmation) {
        const record = await collections.reverse(collectionId.data, scope, actor, body.data.reason);
        if (!isPartner) {
          const b = await database.booking.findUnique({
            where: { id: bookingId.data },
            select: { financialPostedAt: true, completionStatus: true, exceptionStatus: true },
          });
          if (b && (b.financialPostedAt || b.exceptionStatus !== "NONE")) {
            const autoReason = body.data.reason?.trim() && body.data.reason.trim().length >= 10
              ? body.data.reason.trim()
              : `Automatic reconciliation for reversal of collection`;
            try {
              await completion.reconcileCompletedCollections(bookingId.data, actor, autoReason);
            } catch (cause) {
              console.warn(`[AutoReconcile] Reversal deferred for booking ${bookingId.data}:`, cause);
            }
          }
        }
        return record;
      }

      const opId = body.data.requestId ?? crypto.randomUUID();
      return confirmations.createReversal(bookingId.data, collectionId.data, actor, body.data.reason, opId);
    })(), response, next, 201);
  });

  router.get("/products/:productId/guest-languages", async (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["productId"]), date = z.iso.date().optional().safeParse(request.query["serviceDate"]);
    if (!id.success || !date.success) return invalid(response);
    try {
      if (!await accessibleProduct(id.data, response, isPartner, date.data)) { response.sendStatus(404); return; }
      const product = await database.product.findUniqueOrThrow({ where: { id: id.data }, select: { guestLanguageCodes: true, availabilityPolicy: { select: { localStartTime: true } },
        guideLanguageMode: true,
        guideAssignments: { where: date.data ? { serviceDate: new Date(`${date.data}T00:00:00Z`), guide: { isActive: true } } : { id: { in: [] } },
          select: { languageCode: true, departureLocalTime: true, guide: { select: { name: true } } } } } });
      response.json({ data: {
        guideLanguageMode: "NONE",
        defaultDeparture: product.availabilityPolicy?.localStartTime,
        languages: product.guestLanguageCodes,
        assignments: date.data ? (await scheduledLanguageAvailability(database, id.data, new Date(`${date.data}T00:00:00Z`))).map((a) => ({
          ...a, guideName: product.guideAssignments.find((row) => row.languageCode === a.languageCode && row.departureLocalTime === a.departureLocalTime)?.guide.name ?? null,
        })) : [],
      } });
    } catch (error) { next(error); }
  });
  router.get("/products/:productId/options", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["productId"]);
    const partnerCompanyId = isPartner ? partnerId(response) : request.query["partnerCompanyId"];
    const partnerParse = z.uuid().safeParse(partnerCompanyId);
    if (!id.success || !partnerParse.success) return invalid(response);
    return send((async () => {
      if (!await accessibleProduct(id.data, response, isPartner)) throw new BookingDraftConflictError("Select a published product.");
      return (await optionRepository.list(id.data, partnerParse.data)).filter((group) => group.isActive)
        .map((group) => ({ id: group.id, code: group.code, label: group.label,
          isRequired: group.isRequired, selectionMode: group.selectionMode,
          choices: group.choices.filter((choice) => choice.isActive && (!choice.extraPricingUnit || choice.partnerSelectable)).map((choice) => ({
            id: choice.id, code: choice.code, label: choice.label,
            extraPricingUnit: choice.extraPricingUnit, description: choice.description,
            eligibleAdults: choice.eligibleAdults, eligibleChildren: choice.eligibleChildren, eligibleInfants: choice.eligibleInfants,
            minQuantity: choice.minQuantity, maxQuantity: choice.maxQuantity,
            isIncluded: choice.isIncluded, prices: choice.prices.map((price) => ({
              unit: price.unit, amount: price.effectiveAmount, currencyCode: "USD" })),
          })) }));
    })(), response, next);
  });

  router.get("/products/:productId/passenger-fields", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["productId"]);
    if (!id.success) return invalid(response);
    return send((async () => {
      const product = await database.product.findUnique({ where: { id: id.data }, select: {
        status: true, passengerNameMode: true, nationalityMode: true, birthDateMode: true,
        identityNumberMode: true, identityExpiryMode: true } });
      if (!product || !await accessibleProduct(id.data, response, isPartner)) throw new BookingDraftConflictError("Select an accessible published product.");
      const { status: _status, ...policy } = product;
      return policy;
    })(), response, next);
  });

  router.get("/products/:productId/age-bands", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["productId"]);
    if (!id.success) return invalid(response);
    return send((async () => {
      if (!await accessibleProduct(id.data, response, isPartner)) throw new BookingDraftConflictError("Select a published product.");
      return database.productAgeBand.findMany({ where: { productId: id.data },
        select: { code: true, minAgeYears: true, maxAgeYears: true } });
    })(), response, next);
  });

  router.get("/calendar", (request: Request, response: Response, next: NextFunction) => {
    const range = bookingCalendarQuery.safeParse(request.query);
    const platformFilter = !isPartner && request.query["partnerCompanyId"] !== undefined
      ? z.uuid().safeParse(request.query["partnerCompanyId"]) : null;
    const scope = isPartner ? partnerId(response) : platformFilter?.success ? platformFilter.data : null;
    if (!range.success || isPartner && !scope || platformFilter && !platformFilter.success) return invalid(response);
    return send(bookingCalendarCounts(scope, range.data), response, next);
  });
  router.get("/summary", (request: Request, response: Response, next: NextFunction) => {
    const platformFilter = !isPartner && request.query["partnerCompanyId"] !== undefined
      ? z.uuid().safeParse(request.query["partnerCompanyId"]) : null;
    const scope = isPartner ? partnerId(response) : platformFilter?.success ? platformFilter.data : null;
    if (isPartner && !scope || platformFilter && !platformFilter.success) return invalid(response);
    return send(lifecycle.summary(scope, isPartner), response, next);
  });
  router.get("/list", (request: Request, response: Response, next: NextFunction) => {
    const platformFilter = !isPartner && request.query["partnerCompanyId"] !== undefined
      ? z.uuid().safeParse(request.query["partnerCompanyId"]) : null;
    const scope = isPartner ? partnerId(response) : platformFilter?.success ? platformFilter.data : null;
    const paging = z.object({ cursor: z.uuid().optional(), pageSize: z.coerce.number().int().min(1).max(100).default(25) }).safeParse(request.query);
    const filter = bookingListFilterSchema.safeParse(request.query);
    if (isPartner && !scope || platformFilter && !platformFilter.success || !paging.success || !filter.success) return invalid(response);
    return send(lifecycle.unifiedPage(scope, paging.data.cursor ?? null, paging.data.pageSize, filter.data, !isPartner, actorId(response), isPartner), response, next);
  });
  router.get("/submitted", (request: Request, response: Response, next: NextFunction) => {
    const platformFilter = !isPartner && request.query["partnerCompanyId"] !== undefined
      ? z.uuid().safeParse(request.query["partnerCompanyId"]) : null;
    const scope = isPartner ? partnerId(response) : platformFilter?.success ? platformFilter.data : null;
    if (isPartner && !scope || platformFilter && !platformFilter.success) return invalid(response);
    if (request.query["cursorPage"] === "1") {
      const cursor = z.uuid().optional().safeParse(request.query["cursor"]);
      const pageSize = z.coerce.number().int().min(1).max(100).safeParse(request.query["pageSize"] ?? "50");
      const tab = z.enum(["ALL", "ACTION_REQUIRED", "RESUBMITTED", "URGENT", "UNDER_REVIEW", "CANCELLATIONS", "RESTORATIONS"])
        .optional().safeParse(request.query["tab"]);
      const filter = bookingListFilterSchema.safeParse(request.query);
      if (!cursor.success || !pageSize.success || request.query["queue"] !== undefined &&
        request.query["queue"] !== "1" || !tab.success || !filter.success) return invalid(response);
      return send(lifecycle.cursorPage(scope, cursor.data ?? null, pageSize.data,
        request.query["queue"] === "1", { tab: tab.data, ...filter.data }), response, next);
    }
    if (request.query["page"] !== undefined) {
      const page = z.coerce.number().int().min(1).max(1000000).safeParse(request.query["page"]);
      const pageSize = z.coerce.number().int().min(1).max(100).safeParse(request.query["pageSize"] ?? "50");
      if (!page.success || !pageSize.success || request.query["queue"] !== undefined && request.query["queue"] !== "1") return invalid(response);
      return send(lifecycle.page(scope, page.data, pageSize.data, request.query["queue"] === "1"), response, next);
    }
    return send(lifecycle.list(scope), response, next);
  });

  router.get("/submitted/:bookingId", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(lifecycle.detail(id.data, scope), response, next);
  });
  router.get("/submitted/:bookingId/pickup-assignment", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    if (!isPartner && request.query["paged"] === "1") {
      const cursor = uuid.nullable().safeParse(request.query["cursor"] ?? null);
      if (!cursor.success) return invalid(response);
      return send(pickupAssignments.historyPage(id.data, cursor.data), response, next);
    }
    return send(pickupAssignments.detail(id.data, scope), response, next);
  });

  router.get("/submitted/:bookingId/exception", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(exceptions.detail(id.data, scope), response, next);
  });
  router.get("/submitted/:bookingId/exception-history", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(exceptions.history(id.data, scope), response, next);
  });
  router.get("/submitted/:bookingId/exception-preview", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const kind = z.literal("CANCELLATION").safeParse(request.query["kind"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || !kind.success || isPartner && !scope || isPartner && kind.data !== "CANCELLATION") return invalid(response);
    const counts = request.query["counts"] ? cancellationCounts.safeParse((() => { try { return JSON.parse(String(request.query["counts"])); } catch { return null; } })()) : null;
    if (counts && !counts.success) return invalid(response, counts.error);
    const selection = request.query["selection"] ? z.object({ travelerOrdinals: z.array(z.number().int().nonnegative()).min(1).max(30000), expectedVersion: z.number().int().nonnegative() }).strict().safeParse((() => { try { return JSON.parse(String(request.query["selection"])); } catch { return null; } })()) : null;
    if (selection && !selection.success) return invalid(response, selection.error);
    const extras = request.query["extraServiceCancellations"] ? selectedOptionPassengerQuantitiesSchema.safeParse((() => { try { return JSON.parse(String(request.query["extraServiceCancellations"])); } catch { return null; } })()) : null;
    if (extras && !extras.success) return invalid(response, extras.error);
    return send(exceptions.preview(id.data, scope, kind.data, new Date(), counts?.data, selection?.data, extras?.data), response, next);
  });
  router.post("/submitted/:bookingId/cancellation-preview", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    const body = z.object({ counts: cancellationCounts.optional(),
      selection: z.object({ travelerOrdinals: z.array(z.number().int().nonnegative()).min(1).max(30000), expectedVersion: z.number().int().nonnegative() }).strict().optional(),
      extraServiceCancellations: selectedOptionPassengerQuantitiesSchema.optional(),
    }).strict().safeParse(request.body);
    if (!id.success || !body.success || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    return send(exceptions.preview(id.data, scope, "CANCELLATION", new Date(), body.data.counts, body.data.selection, body.data.extraServiceCancellations), response, next);
  });
  router.post("/submitted/:bookingId/cancellation-review", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]), scope = isPartner ? partnerId(response) : null;
    const body = z.object({ mode: z.enum(["REQUEST", "DECIDE", "REVISE"]), expectedVersion: z.number().int().nonnegative(), caseId: uuid.optional(),
      fee: cancellationFee.default({ mode: "POLICY" }),
      selection: z.object({ travelerOrdinals: z.array(z.number().int().nonnegative()).min(1).max(30000), expectedVersion: z.number().int().nonnegative() }).strict().optional(),
      extraServiceCancellations: selectedOptionPassengerQuantitiesSchema.optional() }).strict().safeParse(request.body);
    if (!id.success || !body.success || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    return send(readCancellationReview(id.data, scope, body.data), response, next);
  });
  router.post("/submitted/:bookingId/cancellation-request", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const body = z.object({
      note: z.string().trim().max(1000).default(""),
      counts: cancellationCounts.optional(),
      selection: z.object({ travelerOrdinals: z.array(z.number().int().nonnegative()).min(1).max(30000), expectedVersion: z.number().int().nonnegative() }).strict().optional(),
      extraServiceCancellations: selectedOptionPassengerQuantitiesSchema.optional(),
      revisedExpectedFpCollection: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/).nullable().optional(),
      fee: cancellationFee.optional(),
      decision: z.enum(["APPLY", "WAIVE", "OVERRIDE"]).optional(),
      decisionReason: z.string().trim().max(1000).optional(),
      reviewToken: z.string().min(20).max(1000).optional(),
      expectedVersion: z.number().int().nonnegative().optional(),
    }).strict().safeParse(request.body);
    const scope = isPartner ? partnerId(response) : null;
    const actor = actorId(response);
    if (!id.success || !body.success || !actor || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    const expectedVersion = body.data.expectedVersion ?? body.data.selection?.expectedVersion;
    if (expectedVersion === undefined) return invalid(response, "Reload the current booking before submitting a cancellation.");
    return send(exceptions.request(id.data, scope, "CANCELLATION", actor, body.data.note, body.data.counts, new Date(), body.data.revisedExpectedFpCollection, body.data.selection, body.data.fee, body.data.decision, body.data.decisionReason, expectedVersion, body.data.extraServiceCancellations, body.data.reviewToken), response, next, 201);
  });
  router.post("/submitted/:bookingId/cancellation-withdraw", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const body = z.object({ reason: z.string().trim().max(1000).optional(), caseId: uuid, expectedVersion: z.number().int().nonnegative() }).strict().safeParse(request.body ?? {});
    const scope = isPartner ? partnerId(response) : null;
    const actor = actorId(response);
    if (!id.success || !body.success || !actor || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    return send(exceptions.withdraw(id.data, scope, actor, body.data.reason, { caseId: body.data.caseId, expectedVersion: body.data.expectedVersion }), response, next);
  });
  router.post("/submitted/:bookingId/withdraw", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["bookingId"]);
    const body = z.object({ reason: z.string().trim().max(500).optional() }).safeParse(request.body ?? {});
    const scope = isPartner ? partnerId(response) : null;
    const actor = actorId(response);
    if (!id.success || !body.success || !actor || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    return send(lifecycle.withdraw(id.data, actor, body.data.reason, scope), response, next);
  });

  router.get("/drafts/:draftId/quote", requestRateLimit("booking-quote", 120), (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["draftId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(lifecycle.quote(id.data, scope), response, next);
  });

  router.post("/drafts/:draftId/submit", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["draftId"]);
    const body = z.object({ version: z.number().int().min(0),
      acknowledgeDuplicate: z.boolean(), fundingSource: z.enum(["ACCOUNT", "WALLET"]).optional(), quoteToken: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict().safeParse(request.body);
    const scope = isPartner ? partnerId(response) : null;
    const actor = actorId(response);
    if (!id.success || !body.success || !actor || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    return send(lifecycle.submit(id.data, scope, body.data.version,
      body.data.acknowledgeDuplicate, actor, body.data.quoteToken, body.data.fundingSource), response, next);
  });
  router.post("/drafts/:draftId/withdraw", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["draftId"]);
    const body = z.object({ reason: z.string().trim().max(500).optional() }).safeParse(request.body ?? {});
    const scope = isPartner ? partnerId(response) : null;
    const actor = actorId(response);
    if (!id.success || !body.success || !actor || isPartner && !scope) return invalid(response, body.success ? undefined : body.error);
    return send(lifecycle.withdraw(id.data, actor, body.data.reason, scope), response, next);
  });

  if (!isPartner) {
    router.get("/submitted/:bookingId/restore", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      if (!id.success) return invalid(response);
      return send(new BookingCancellationRevisionService().restorationContext(id.data), response, next);
    });
    router.get("/pickup-desk/export", async (request: Request, response: Response, next: NextFunction) => {
      const filter = z.object({ assignment: z.enum(["ALL", "UNASSIGNED", "ASSIGNED"]).optional(),
        date: z.enum(["ALL", "TODAY", "TOMORROW", "WEEK"]).optional(),
        search: z.string().trim().max(100).optional() }).safeParse(request.query);
      if (!filter.success) return invalid(response);
      response.setHeader("content-type", "text/csv; charset=utf-8");
      response.setHeader("content-disposition", `attachment; filename="pickup-manifest-${new Date().toISOString().slice(0, 10)}.csv"`);
      response.setHeader("cache-control", "private, no-store");
      response.setHeader("x-content-type-options", "nosniff");
      try { await pipeline(Readable.from(pickupAssignments.manifest(filter.data)), response); }
      catch (error) { if (!response.destroyed) next(error); }
    });
    router.post("/submitted/:bookingId/adjustment-preview", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const body = z.object({
        adjustment: z.object({
          kind: z.enum(["PERCENT_DISCOUNT", "FIXED_DISCOUNT", "FIXED_SURCHARGE", "FULL_OVERRIDE"]),
          value: z.string().trim().min(1).max(32), reason: z.string().trim().min(10).max(1000),
        }).strict().nullable().optional(),
        fxRateOverride: z.object({
          unitsPerUsd: z.string().regex(/^\d{1,10}(\.\d{1,8})?$/),
          reason: z.string().trim().min(10).max(1000),
        }).strict().nullable().optional(),
      }).strict().safeParse(request.body);
      if (!id.success || !body.success) return invalid(response, body.success ? undefined : body.error);
      return send((async () => {
        const booking = await database.booking.findUnique({ where: { id: id.data }, select: { approvalStatus: true } });
        if (!booking || !["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(booking.approvalStatus)) {
          throw new BookingLifecycleConflictError("Only a submitted booking can preview a confirmation adjustment.");
        }
        return applyBookingAdjustment(await new BookingQuoteService().quote(id.data, null), body.data.adjustment ?? null, body.data.fxRateOverride ?? null);
      })(), response, next);
    });
    router.post("/submitted/:bookingId/collections/:collectionId/fx-conversion", (request: Request, response: Response, next: NextFunction) => {
      const bookingId = uuid.safeParse(request.params["bookingId"]);
      const collectionId = uuid.safeParse(request.params["collectionId"]);
      const body = z.object({ rate: z.string().regex(/^\d{1,8}(\.\d{1,8})?$/),
        reason: z.string().trim().min(10).max(1000) }).strict().safeParse(request.body);
      const actor = actorId(response);
      if (!bookingId.success || !collectionId.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      return send(collectionFx.approve(bookingId.data, collectionId.data, body.data.rate,
        body.data.reason, actor), response, next, 201);
    });
    router.get("/pickup-desk", (request: Request, response: Response, next: NextFunction) => {
      if (request.query["paged"] === "1") {
        const page = z.object({ cursor: z.uuid().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
          assignment: z.enum(["ALL", "UNASSIGNED", "ASSIGNED"]).optional(),
          date: z.enum(["ALL", "TODAY", "TOMORROW", "WEEK"]).optional(),
          search: z.string().trim().max(100).optional() }).safeParse(request.query);
        if (!page.success) return invalid(response);
        return send(pickupAssignments.deskPage(page.data.cursor ?? null, page.data.limit,
          { ...page.data, ...periodInput(request.query) }), response, next);
      }
      return send(pickupAssignments.desk(), response, next);
    });
    router.put("/submitted/:bookingId/pickup-assignment", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const body = z.object({ pickupLocalTime: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
        pickupPartnerNote: z.string().trim().min(1).max(1000).nullable(),
        pickupInternalNote: z.string().trim().min(1).max(1000).nullable().optional(),
        reason: z.string().trim().max(500).optional().default("Pickup schedule updated"), expectedVersion: z.number().int().min(0) }).strict().safeParse(request.body);
      const actor = actorId(response);
      if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      const reason = body.data.reason?.trim() ? body.data.reason.trim() : "Pickup schedule updated";
      return send(pickupAssignments.assign(id.data, actor, { ...body.data, reason }), response, next);
    });
    for (const action of ["cancellation-revisions", "restore"] as const) router.post(`/submitted/:bookingId/${action}`, (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]), actor = actorId(response);
      const body = z.object({ caseId: uuid, expectedVersion: z.number().int().nonnegative(), requestId: uuid,
        reason: z.string().trim().min(10).max(1000), fee: cancellationFee.optional(),
        waiverKeys: z.array(z.string().min(1)).max(30000).optional(), reviewToken: z.string().min(20).max(1000).optional() }).strict().safeParse(request.body);
      if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      if (action === "restore" && body.data.fee || action === "cancellation-revisions" && body.data.waiverKeys) return invalid(response);
      return send(new BookingCancellationRevisionService().revise(id.data, actor, action === "restore" ? "RESTORE" : "FEE_EDIT", body.data), response, next, 201);
    });
    router.get("/submitted/:bookingId/cancellation-revisions", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      if (!id.success) return invalid(response);
      return send(new BookingCancellationRevisionService().history(id.data), response, next);
    });
    router.post("/submitted/:bookingId/exception-decision", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const body = z.object({
        decision: z.enum(["APPLY", "WAIVE", "OVERRIDE", "REJECT"]),
        reason: z.string().trim().min(10).max(1000).nullable(),
        overrideAmount: z.string().regex(/^\d{1,12}\.\d{2}$/).nullable(),
        fee: cancellationFee.optional(),
        caseId: uuid,
        expectedVersion: z.number().int().min(0),
        reviewToken: z.string().min(20).max(1000).optional(),
      }).strict().safeParse(request.body);
      const actor = actorId(response);
      if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      return send(exceptions.decide(id.data, actor, body.data.decision,
          body.data.reason, body.data.overrideAmount, body.data.fee,
          { caseId: body.data.caseId, expectedVersion: body.data.expectedVersion, reviewToken: body.data.reviewToken }), response, next);
    });
    router.post("/submitted/:bookingId/retry-cancellation-finance", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      if (!id.success) return invalid(response);
      return send(exceptions.postAutomaticCancellation(id.data).then(() => ({ posted: true })), response, next);
    });
    router.get("/financial-reviews", (request: Request, response: Response, next: NextFunction) => {
      const page = z.object({ partnerCompanyId: z.uuid().optional(), bookingId: z.uuid().optional(), cursor: z.uuid().optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50) }).safeParse(request.query);
      if (!page.success) return invalid(response);
      return send((async () => {
        const where = { status: "PENDING" as const, ...(page.data.bookingId ? { bookingId: page.data.bookingId } : {}), ...(page.data.partnerCompanyId ? {
          booking: { partnerCompanyId: page.data.partnerCompanyId } } : {}) };
        const unpostedWhere = { approvalStatus: "CONFIRMED" as const, completionStatus: "COMPLETED" as const,
          exceptionStatus: "NONE" as const, financialPostedAt: null,
          exceptionCases: { none: { status: "PENDING" as const } },
          ...(page.data.partnerCompanyId ? { partnerCompanyId: page.data.partnerCompanyId } : {}),
          ...(page.data.bookingId ? { id: page.data.bookingId } : {}) };
        const [found, total, unposted, missingSnapshot, missingEndTime] = await Promise.all([
          database.bookingFinancialReview.findMany({ where,
            include: { booking: { select: { officialReference: true, partnerCompanyId: true,
              serviceDate: true, customerSellingAmount: true, customerCurrencyCode: true } } },
            orderBy: [{ createdAt: "asc" }, { bookingId: "asc" }], take: page.data.limit + 1,
            ...(page.data.cursor ? { cursor: { bookingId: page.data.cursor }, skip: 1 } : {}) }),
          database.bookingFinancialReview.count({ where }),
          database.booking.count({ where: unpostedWhere }),
          database.booking.count({ where: { ...unpostedWhere, commercialSnapshot: { is: null } } }),
          database.booking.count({ where: { ...unpostedWhere, serviceEndsAt: null } }),
        ]);
        const items = found.slice(0, page.data.limit);
        return request.query["paged"] === "1" ? { items, total, processing: { unposted, missingSnapshot, missingEndTime },
          nextCursor: found.length > page.data.limit ? items.at(-1)?.bookingId ?? null : null } : items;
      })(), response, next);
    });
    router.post("/submitted/:bookingId/reconcile-collections", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const body = z.object({ reason: z.string().trim().min(10).max(1000) }).strict().safeParse(request.body);
      const actor = actorId(response);
      if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      return send(completion.reconcileCompletedCollections(id.data, actor, body.data.reason), response, next);
    });
    router.post("/submitted/:bookingId/ready-to-complete", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const actor = actorId(response);
      if (!id.success || !actor) return invalid(response);
      return send(completion.markReady(id.data, actor), response, next);
    });
    router.post("/submitted/:bookingId/complete", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const body = z.object({ approveReviewReason: z.string().trim().min(10).max(1000).nullable().default(null), expectedVersion: z.number().int().nonnegative().optional(), reviewToken: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict()
        .refine(value => !value.approveReviewReason || value.expectedVersion !== undefined && value.reviewToken !== undefined, { message: "Reload and review the booking before approving its financial exception." }).safeParse(request.body);
      const actor = actorId(response);
      if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      return send(completion.complete(id.data, actor, body.data.approveReviewReason, body.data.expectedVersion, body.data.reviewToken), response, next);
    });
    router.post("/bulk-complete", (request: Request, response: Response, next: NextFunction) => {
      const body = z.object({ bookingIds: z.array(z.uuid()).min(1).max(50) }).strict().safeParse(request.body);
      const actor = actorId(response);
      if (!body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      return send(completion.bulkComplete(body.data.bookingIds, actor), response, next);
    });
    router.post("/submitted/:bookingId/confirm", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const body = z.object({ expectedVersion: z.number().int().nonnegative().optional(), adjustment: z.object({
        kind: z.enum(["PERCENT_DISCOUNT", "FIXED_DISCOUNT", "FIXED_SURCHARGE", "FULL_OVERRIDE"]),
        value: z.string().trim().min(1).max(32),
        reason: z.string().trim().min(10).max(1000),
      }).strict().nullable().optional(), expected: z.object({
        finalUsdAmount: z.string().regex(/^\d{1,12}\.\d{2}$/),
        settlementAmount: z.string().regex(/^\d{1,12}\.\d{2}$/),
        fxRateVersionId: uuid.nullable(), quoteToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
      }).strict().nullable().optional(),
      fxRateOverride: z.object({
        unitsPerUsd: z.string().regex(/^\d{1,10}(\.\d{1,8})?$/),
        reason: z.string().trim().min(10).max(1000),
      }).strict().nullable().optional() }).strict().safeParse(request.body);
      const actor = actorId(response);
      if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      return send(lifecycle.confirm(id.data, actor, body.data.adjustment ?? null,
        body.data.expected ?? null, body.data.expectedVersion, body.data.fxRateOverride ?? null), response, next);
    });
    router.post("/submitted/:bookingId/request-changes", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const body = z.object({ expectedVersion: z.number().int().nonnegative().optional(), reason: z.string().trim().min(10).max(1000),
        affectedSections: z.array(z.enum(["CONTEXT", "SERVICE", "GUESTS", "PICKUP", "OPTIONS", "DOCUMENTS", "COMMERCIAL", "NO_AVAILABILITY"])).max(8).default([]) }).strict().safeParse(request.body);
      const actor = actorId(response);
      if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      return send(lifecycle.requestChanges(id.data, actor, body.data.reason,
        body.data.affectedSections, body.data.expectedVersion), response, next);
    });
    router.post("/submitted/:bookingId/reject", (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["bookingId"]);
      const body = z.object({ expectedVersion: z.number().int().nonnegative().optional(), reason: z.string().trim().min(10).max(1000) }).strict().safeParse(request.body);
      const actor = actorId(response);
      if (!id.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
      return send(lifecycle.reject(id.data, actor, body.data.reason, body.data.expectedVersion), response, next);
    });
  }

  router.get("/drafts/:draftId/change-request", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["draftId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    return send(lifecycle.changeRequest(id.data, scope), response, next);
  });

  router.get("/drafts/:draftId/duplicate-check", async (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["draftId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    try { response.json({ data: await duplicates.check(id.data, scope) }); }
    catch (error) {
      if (error instanceof BookingDuplicateNotFoundError) response.status(404).json({ error: "BOOKING_DRAFT_NOT_FOUND", message: error.message });
      else next(error);
    }
  });

  router.get("/drafts/:draftId/documents", async (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["draftId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    try { response.json({ data: await bookingDocuments.list(id.data, scope) }); }
    catch (error) { documentError(error, response, next); }
  });

  router.get("/drafts/:draftId/document-context", async (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["draftId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    try { response.json({ data: await bookingDocuments.context(id.data, scope) }); }
    catch (error) { documentError(error, response, next); }
  });

  if (!isPartner) router.post("/drafts/:draftId/documents/:documentId/review", async (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["draftId"]);
    const documentId = uuid.safeParse(request.params["documentId"]);
    const body = z.object({ action: z.enum(["APPROVE_UPLOAD", "REJECT_UPLOAD", "APPROVE_REMOVAL", "REJECT_REMOVAL"]),
      reason: z.string().trim().min(10).max(1000), reviewVersion: z.number().int().nonnegative().optional() }).strict().safeParse(request.body);
    const actor = actorId(response);
    if (!id.success || !documentId.success || !body.success || !actor) return invalid(response, body.success ? undefined : body.error);
    try {
      const data = await bookingDocuments.review(id.data, documentId.data, actor, body.data.action, body.data.reason, body.data.reviewVersion);
      response.json({ data });
    }
    catch (error) { documentError(error, response, next); }
  });

  router.get("/drafts/:draftId/document-check", async (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["draftId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!id.success || isPartner && !scope) return invalid(response);
    try { response.json({ data: { missingRequired: await bookingDocuments.missingRequired(id.data, scope) } }); }
    catch (error) { documentError(error, response, next); }
  });

  router.post("/drafts/:draftId/documents", requestRateLimit("booking-document-upload", 120, 3600), bufferedDocumentTransfer(async (request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["draftId"]);
      const code = z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/).safeParse(request.headers["x-document-code"]);
      const ordinalValue = request.headers["x-passenger-ordinal"];
      const ordinal = ordinalValue === undefined ? null : z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(29999)).safeParse(ordinalValue);
      const actor = actorId(response);
      const scope = isPartner ? partnerId(response) : null;
      const encodedName = request.headers["x-file-name"];
      let fileName = "";
      try { fileName = typeof encodedName === "string" ? decodeURIComponent(encodedName) : ""; }
      catch { return invalid(response, "Choose a file with a valid file name."); }
      const declaredType = typeof request.headers["content-type"] === "string" && request.headers["content-type"].trim()
        ? request.headers["content-type"]
        : "application/octet-stream";
      if (ordinal !== null && !ordinal.success) return invalid(response, "Choose a valid passenger for this document.");
      if (!code.success) return invalid(response, "Choose a valid document requirement.");
      if (!fileName.trim()) return invalid(response, "Choose a file with a valid file name.");
      if (!id.success || !actor || isPartner && !scope || !Buffer.isBuffer(request.body)) return invalid(response);
      try {
        const document = await bookingDocuments.upload({ bookingId: id.data,
          scopePartnerCompanyId: scope,
          code: code.data, passengerOrdinal: ordinal === null ? null : ordinal.data,
          fileName, declaredMimeType: declaredType,
          bytes: request.body as Buffer, actorId: actor });
        await requirements.processSafely(id.data);
        response.status(201).json({ data: { id: document.id, requirementId: document.requirementId,
          passengerOrdinal: document.passengerOrdinal, originalFileName: document.originalFileName,
          mimeType: document.mimeType, byteSize: document.byteSize, createdAt: document.createdAt, reviewStatus: document.reviewStatus, reviewVersion: document.reviewVersion } });
      } catch (error) { documentError(error, response, next); }
    }, raw({ type: "*/*", limit: "20mb" })));

  router.get("/drafts/:draftId/documents/:documentId", bufferedDocumentTransfer(async (request: Request, response: Response, next: NextFunction) => {
    const draftId = uuid.safeParse(request.params["draftId"]);
    const documentId = uuid.safeParse(request.params["documentId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!draftId.success || !documentId.success || isPartner && !scope) return invalid(response);
    try {
      if (request.query["download"] === "check") {
        await bookingDocuments.checkDownload(draftId.data, documentId.data, scope);
        response.set("cache-control", "private, no-store").json({ data: { available: true } });
        return;
      }
      const { document, bytes } = await bookingDocuments.download(draftId.data, documentId.data,
        scope);
      await sendPrivateFile(request, response, bytes, document.mimeType, document.originalFileName);
    } catch (error) { documentError(error, response, next); }
  }));

  router.delete("/drafts/:draftId/documents/:documentId", async (request: Request, response: Response, next: NextFunction) => {
    const draftId = uuid.safeParse(request.params["draftId"]);
    const documentId = uuid.safeParse(request.params["documentId"]);
    const actor = actorId(response);
    const scope = isPartner ? partnerId(response) : null;
    if (!draftId.success || !documentId.success || !actor || isPartner && !scope) return invalid(response);
    try {
      await bookingDocuments.remove(draftId.data, documentId.data, scope, actor);
      response.status(204).end();
    } catch (error) { documentError(error, response, next); }
  });

  router.get("/products/:productId/document-requirements", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["productId"]);
    if (!id.success) return invalid(response);
    return send((async () => {
      if (!await accessibleProduct(id.data, response, isPartner)) {
        throw new BookingDraftConflictError("Select a published product.");
      }
      const rows = await documents.list(id.data);
      return rows.filter((item) => item.isActive && (!isPartner || item.visibility === "PARTNER_AND_PLATFORM"))
        .map((item) => ({ code: item.code, title: item.title, scope: item.scope,
          isRequired: item.isRequired, allowMultiple: item.allowMultiple,
          adultRequirement: item.adultRequirement, childRequirement: item.childRequirement,
          infantRequirement: item.infantRequirement,
          allowedMimeTypes: item.allowedMimeTypes, maxSizeBytes: item.maxSizeBytes }));
    })(), response, next);
  });


  router.get("/products/:productId/booking-dates", async (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["productId"]);
    const range = bookingDatesRangeSchema.safeParse(request.query);
    const partner = uuid.safeParse(isPartner ? partnerId(response) : request.query["partnerCompanyId"]);
    if (!id.success || !range.success || !partner.success) return invalid(response);
    try {
      // A partner cannot use a supplied company ID to inspect another company.
      if (isPartner && !await partnerCanBookProduct(id.data, partner.data)) { response.sendStatus(404); return; }
      const result = await readPartnerBookingDates(id.data, partner.data, range.data.serviceFrom, range.data.serviceTo);
      if (!result) { response.sendStatus(404); return; }
      response.setHeader("Cache-Control", "private, no-store");
      response.json({ data: result });
    } catch (error) { next(error); }
  });
  router.get("/products/:productId/window", (request: Request, response: Response, next: NextFunction) => {
    const productId = uuid.safeParse(request.params["productId"]);
    const serviceDate = z.iso.date().safeParse(request.query["date"]);
    if (!productId.success || !serviceDate.success) return invalid(response);
    return send((async () => {
      if (!await accessibleProduct(productId.data, response, isPartner, serviceDate.data)) {
        throw new BookingDraftConflictError("Select a published product.");
      }
      if (!isPartner) {
        const company = uuid.safeParse(request.query["partnerCompanyId"]);
        if (!company.success || !await partnerCanBookProduct(productId.data, company.data, new Date(serviceDate.data + "T00:00:00Z")))
          throw new BookingDraftConflictError("This partner is not allowed to book this date.");
      }
      const window = await availability.preview(productId.data, serviceDate.data).catch((error: unknown) => {
        if (error instanceof AvailabilityNotFoundError) {
          throw new BookingDraftConflictError("This product has no configured availability.");
        }
        throw error;
      });
      const config = await availability.get(productId.data);
      const defaultDepartureLocalTime = config?.policy.localStartTime ?? null;
      const fewLeftThreshold = config?.policy.fewLeftThreshold ?? 3;
      const dailyUsage = window.dailyCapacityLimit != null && config?.policy.serviceMode === "SCHEDULED"
        ? await capacity.usage(productId.data, serviceDate.data, undefined, window.dailyCapacityLimit, window.capacityMode) : null;
      const targetPartnerCompanyId = isPartner ? partnerId(response) : (uuid.safeParse(request.query["partnerCompanyId"]).data ?? null);
      const departureUsage = await Promise.all(window.departures.map(async (item) => {
        const partnerAllowed = !targetPartnerCompanyId || await partnerCanBookProduct(productId.data, targetPartnerCompanyId, new Date(serviceDate.data + "T00:00:00Z"), item.localTime);
        const usage = await capacity.usage(productId.data, serviceDate.data, item.localTime, item.capacityLimit, window.capacityMode);
        const remaining = !partnerAllowed ? 0 : (dailyUsage?.remaining != null
          ? Math.min(usage.remaining ?? Infinity, dailyUsage.remaining) : usage.remaining);
        const slotState = !partnerAllowed ? "CLOSED" : item.state;
        return { localTime: item.localTime, state: slotState,
          capacityState: !partnerAllowed ? "CLOSED" : capacityState(item.state, remaining, fewLeftThreshold), remaining,
          ...(isPartner ? {} : { capacityLimit: item.capacityLimit, held: usage.held, confirmed: usage.confirmed }) };
      }));
      const dateUsage = window.departures.length === 0 && config?.policy.serviceMode === "DATE_ONLY"
        ? await capacity.usage(productId.data, serviceDate.data, null, window.capacityLimit, window.capacityMode) : dailyUsage;
      const dateCapacityState = config?.policy.serviceMode === "DATE_ONLY" && dateUsage
        ? capacityState(window.state, dateUsage.remaining, fewLeftThreshold)
        : window.state === "CLOSED" ? "CLOSED"
          : departureUsage.some((item) => item.capacityState === "AVAILABLE") ? "AVAILABLE"
            : departureUsage.some((item) => item.capacityState === "FEW_LEFT") ? "FEW_LEFT"
              : departureUsage.some((item) => item.capacityState === "ON_REQUEST") ? "ON_REQUEST" : "FULL";
      return {
        state: window.state,
        serviceMode: config?.policy.serviceMode,
        defaultDepartureLocalTime,
        capacityMode: window.capacityMode,
        capacityState: dateCapacityState,
        reasons: window.reasons,
        departures: departureUsage,
        ...(dateUsage ? { remaining: dateUsage.remaining } : {}),
        ...(isPartner ? {} : { capacityLimit: window.capacityLimit,
          ...(dateUsage ?? {}),
          departureCapacityLimits: window.departures.map((item) => ({ localTime: item.localTime, capacityLimit: item.capacityLimit })) }),
      };
    })(), response, next);
  });

  router.get("/settlement-currencies", (_request: Request, response: Response, next: NextFunction) => {
    return send(fx.listCurrencies().then((items) => items
      .filter((item) => item.isEnabled && (item.code === "USD" ||
        (item.currentRate !== null && item.currentRate.effectiveFrom <= new Date())))
      .map((item) => ({
        code: item.code, displayName: item.displayName,
        unitsPerUsd: item.code === "USD" ? "1.00000000" : item.currentRate!.unitsPerUsd,
      }))), response, next);
  });

  router.get("/drafts", (request: Request, response: Response, next: NextFunction) => {
    let scope: string | null = null;
    if (isPartner) scope = partnerId(response);
    else if (request.query["partnerCompanyId"] !== undefined) {
      const parsed = uuid.safeParse(request.query["partnerCompanyId"]);
      if (!parsed.success) return invalid(response, parsed.success ? undefined : parsed.error);
      scope = parsed.data;
    }
    if (isPartner && !scope) return invalid(response);
    if (request.query["cursorPage"] === "1") {
      const cursor = z.uuid().optional().safeParse(request.query["cursor"]);
      const pageSize = z.coerce.number().int().min(1).max(100).safeParse(request.query["pageSize"] ?? "50");
      const filter = bookingListFilterSchema.safeParse(request.query);
      if (!cursor.success || !pageSize.success || !filter.success) return invalid(response);
      return send(service.cursorPage(scope, cursor.data ?? null, pageSize.data, filter.data), response, next);
    }
    if (request.query["page"] !== undefined) {
      const page = z.coerce.number().int().min(1).max(1000000).safeParse(request.query["page"]);
      const pageSize = z.coerce.number().int().min(1).max(100).safeParse(request.query["pageSize"] ?? "50");
      if (!page.success || !pageSize.success) return invalid(response);
      return send(service.page(scope, page.data, pageSize.data), response, next);
    }
    return send(service.list(scope), response, next);
  });

  router.post("/drafts", (request: Request, response: Response, next: NextFunction) => {
    const userId = actorId(response);
    if (!userId) return invalid(response);
    if (isPartner) {
      const parsed = draftFields.safeParse(request.body);
      const scope = partnerId(response);
      if (!parsed.success || !scope) return invalid(response, parsed.success ? undefined : parsed.error);
      return send(service.create(scope, parsed.data, userId), response, next, 201);
    }
    const parsed = createPlatformDraft.safeParse(request.body);
    if (!parsed.success) return invalid(response, parsed.success ? undefined : parsed.error);
    const { partnerCompanyId, ...fields } = parsed.data;
    return send(service.create(partnerCompanyId, fields, userId), response, next, 201);
  });

  router.get("/drafts/:draftId", (request: Request, response: Response, next: NextFunction) => {
    const draftId = uuid.safeParse(request.params["draftId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!draftId.success || (isPartner && !scope)) return invalid(response);
    return send(service.get(draftId.data, scope), response, next);
  });

  router.patch("/drafts/:draftId", (request: Request, response: Response, next: NextFunction) => {
    const draftId = uuid.safeParse(request.params["draftId"]);
    const parsed = updateDraft.safeParse(request.body);
    const userId = actorId(response);
    const scope = isPartner ? partnerId(response) : null;
    if (!draftId.success || !parsed.success || !userId || (isPartner && !scope)) return invalid(response, parsed.success ? undefined : parsed.error);
    const { version, ...fields } = parsed.data;
    return send(service.update(draftId.data, scope, version, fields, userId), response, next);
  });

  router.delete("/drafts/:draftId", (request: Request, response: Response, next: NextFunction) => {
    const draftId = uuid.safeParse(request.params["draftId"]);
    const scope = isPartner ? partnerId(response) : null;
    if (!draftId.success || (isPartner && !scope)) return invalid(response);
    return send(service.delete(draftId.data, scope), response, next, 204);
  });
}

export const partnerBookingDraftRoutes = Router();
partnerBookingDraftRoutes.use(requireRole("PARTNER_ADMIN"));
partnerBookingDraftRoutes.use(requirePartnerOperationalAccess(partnerAccess));
registerRoutes(partnerBookingDraftRoutes, true);

export const platformBookingDraftRoutes = Router();
platformBookingDraftRoutes.use(requireRole("PLATFORM_ADMIN"));
platformBookingDraftRoutes.get("/allocation-lookup", async (request, response, next) => {
  const parsed = z.object({ partnerCompanyId: uuid, currencyCode: z.string().regex(/^[A-Z]{3}$/),
    cursor: uuid.optional(), selectedId: uuid.optional(), search: z.string().trim().max(100).default(""),
    limit: z.coerce.number().int().min(1).max(100).default(50) }).safeParse(request.query);
  if (!parsed.success) { response.status(400).json({ error: "VALIDATION_ERROR",
    message: "The booking allocation filters are invalid." }); return; }
  try { response.json({ data: await bookingAllocationLookup(parsed.data.partnerCompanyId,
    parsed.data.currencyCode, parsed.data.cursor ?? null, parsed.data.search,
    parsed.data.selectedId ?? null, parsed.data.limit) }); } catch (error) { next(error); }
});
registerRoutes(platformBookingDraftRoutes, false);
