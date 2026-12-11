import { sendPrivateFile } from "../../storage/private-preview.js";
import { permittedRecipients } from "../access/notification-access.js";
import { disputeTarget, disputeTargetTypes, disputeTargetOptions } from "./dispute-targets.js";
import { database } from "../../database.js";
import { bufferedDocumentTransfer } from "../../buffered-document-transfer.js";
import { Router, raw, type NextFunction, type Request, type Response } from "express";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";
import { requestRateLimit } from "../../request-rate-limit.js";
import { requirePartnerOperationalAccess } from "../partner-workspace/partner-company-access.middleware.js";
import { PartnerCompanyAccessService, type PartnerCompanyAccessView } from "../partner-workspace/partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "../partner-workspace/prisma-partner-company-context.repository.js";
import { createDisputeAttachmentStorage, DocumentStorageUnavailableError } from "../bookings/booking-document-storage.js";
import { DisputeConflictError, DisputeNotFoundError, DisputeService } from "./dispute.service.js";

const service = new DisputeService(createDisputeAttachmentStorage());
const access = new PartnerCompanyAccessService(new PrismaPartnerCompanyContextRepository());
const uuid = z.uuid();
const openSchema = z.object({ targetType: z.enum(disputeTargetTypes), targetId: uuid, requestId: uuid.optional(),
  subject: z.string().trim().min(3).max(200), reason: z.string().trim().min(10).max(2000) }).strict();
const actionSchema = z.object({ action: z.enum(["REVIEW", "REQUEST_PARTNER", "RESPOND", "RESOLVE", "REJECT", "ASSIGN", "ESCALATE", "REOPEN", "LINK_CORRECTION"]),
  note: z.string().trim().min(10).max(1800), requestId: uuid.optional(), assignedToUserId: uuid.nullable().optional(), correctionLedgerEntryId: uuid.optional(), resolutionType: z.enum(["NO_CORRECTION_NEEDED", "CORRECTION_LINKED", "EXTERNAL_ACTION_PENDING"]).optional() }).strict();

function scope(response: Response): string | null {
  return (response.locals["partnerAccess"] as PartnerCompanyAccessView | undefined)?.partnerCompanyId ?? null;
}
function actor(response: Response): string | null {
  return (response.locals["authSession"] as RequestSession | undefined)?.user.id ?? null;
}
function invalid(response: Response): void {
  response.status(400).json({ error: "VALIDATION_ERROR", message: "The dispute request is invalid." });
}
function handleError(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof DisputeNotFoundError) response.status(404).json({ error: "DISPUTE_NOT_FOUND", message: error.message });
  else if (error instanceof DisputeConflictError) response.status(409).json({ error: "DISPUTE_CONFLICT", message: error.message });
  else if (error instanceof DocumentStorageUnavailableError) response.status(503).json({ error: "ATTACHMENT_STORAGE_UNAVAILABLE", message: error.message });
  else next(error);
}
async function send(operation: Promise<unknown>, response: Response, next: NextFunction, status = 200): Promise<void> {
  try { response.status(status).json({ data: await operation }); }
  catch (error) { handleError(error, response, next); }
}

function register(router: Router, isPartner: boolean): void {
  router.get("/target-context", (request,response,next)=>{
    const q=z.object({type:z.enum(disputeTargetTypes),id:uuid}).safeParse(request.query); if(!q.success || isPartner && !scope(response))return invalid(response);
    return send((async()=>{const context=await disputeTarget(q.data.type,q.data.id);if(!context || isPartner && context.partnerCompanyId!==scope(response))throw new DisputeNotFoundError();return context;})(),response,next);
  });
  router.get("/targets", (request, response, next) => {
    const query = z.object({ type: z.enum(disputeTargetTypes), partnerCompanyId: uuid.optional(), search: z.string().trim().max(100).default("") }).safeParse(request.query);
    const company = isPartner ? scope(response) : query.success ? query.data.partnerCompanyId : null;
    if (!query.success || !company) return invalid(response);
    return send(disputeTargetOptions(query.data.type, company, query.data.search), response, next);
  });
  router.get("/assignees", (request, response, next) => {
    if (isPartner) return invalid(response);
    const caseId = uuid.safeParse(request.query["disputeId"]); if (!caseId.success) return invalid(response);
    return send((async () => { const d = await service.detail(caseId.data, null); return permittedRecipients(database, await database.user.findMany({ where: { role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] }, suspendedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 200 }), "disputes.resolve", d.bookingId); })(), response, next);
  });
  router.get("/corrections", (request, response, next) => {
    if (isPartner) return invalid(response);
    const query = z.object({
      partnerCompanyId: uuid.optional(),
      disputeId: uuid,
      search: z.string().trim().max(100).default("")
    }).safeParse(request.query);
    if (!query.success) return invalid(response);

    return send((async () => {
      const disp = await database.dispute.findUnique({
        where: { id: query.data.disputeId },
        select: { id: true, partnerCompanyId: true, targetType: true, targetId: true, bookingId: true }
      });
      if (!disp) {
        throw new DisputeConflictError("Dispute not found.");
      }
      if (query.data.partnerCompanyId && query.data.partnerCompanyId !== disp.partnerCompanyId) {
        throw new DisputeConflictError("Dispute company mismatch.");
      }

      let targetCurrency: string | null = null;
      const targetBookingId: string | null = disp.bookingId;

      if (disp.targetType === "STATEMENT") {
        const stmt = await database.partnerStatement.findUnique({
          where: { id: disp.targetId, partnerCompanyId: disp.partnerCompanyId },
          select: { currencyCode: true }
        });
        if (!stmt) throw new DisputeConflictError("Statement target not found.");
        targetCurrency = stmt.currencyCode;
      } else if (disp.targetType === "STATEMENT_LINE") {
        const line = await database.partnerStatementLine.findUnique({
          where: { id: disp.targetId },
          select: { statement: { select: { partnerCompanyId: true, currencyCode: true } } }
        });
        if (!line?.statement || line.statement.partnerCompanyId !== disp.partnerCompanyId) {
          throw new DisputeConflictError("Statement line target not found.");
        }
        targetCurrency = line.statement.currencyCode;
      } else if (disp.bookingId) {
        const b = await database.booking.findUnique({
          where: { id: disp.bookingId, partnerCompanyId: disp.partnerCompanyId },
          select: { settlementCurrencyCode: true }
        });
        if (!b) throw new DisputeConflictError("Booking target not found.");
        targetCurrency = b.settlementCurrencyCode;
      }

      const conditions: any[] = [
        { partnerCompanyId: disp.partnerCompanyId },
        { type: { in: ["MANUAL_ADJUSTMENT", "REVERSAL", "FINANCE_RETURN_CREDIT"] } },
        { correctedDisputes: { none: { id: { not: disp.id } } } },
      ];
      if (targetCurrency) conditions.push({ currencyCode: targetCurrency });
      if (targetBookingId) conditions.push({ OR: [{ bookingId: targetBookingId }, { bookingId: null }] });
      if (query.data.search) {
        conditions.push({
          OR: [
            { memo: { contains: query.data.search, mode: "insensitive" } },
            ...(uuid.safeParse(query.data.search).success ? [{ id: query.data.search }] : [])
          ]
        });
      }

      const rows = await database.ledgerEntry.findMany({
        where: { AND: conditions },
        select: { id: true, memo: true, signedAmount: true, currencyCode: true, type: true, bookingId: true },
        orderBy: { postedAt: "desc" },
        take: 30
      });

      return rows.map(r => ({
        id: r.id,
        label: `${r.type} · ${r.signedAmount} ${r.currencyCode} · ${r.memo ?? r.id}${r.bookingId ? ' (Booking)' : ''}`
      }));
    })(), response, next);
  });
  router.get("/", (request: Request, response: Response, next: NextFunction) => {
    const partnerCompanyId = isPartner ? scope(response) : request.query["partnerCompanyId"];
    if (isPartner && !partnerCompanyId || partnerCompanyId && !uuid.safeParse(partnerCompanyId).success) return invalid(response);
    if (request.query["paged"] === "1") {
      const query = z.object({ cursor: uuid.optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
        status: z.enum(["ALL", "ACTIVE", "OPEN", "UNDER_REVIEW", "WAITING_FOR_PARTNER",
          "RESOLVED", "REJECTED"]).optional(),
        targetType: z.enum(["ALL", "BOOKING", "COLLECTION", "PAYMENT", "PAYOUT",
          "ADJUSTMENT", "STATEMENT", "STATEMENT_LINE", "WALLET_TOP_UP", "WALLET_OPERATION", "WALLET_PAYOUT"]).optional(),
        search: z.string().trim().max(100).optional() }).safeParse(request.query);
      if (!query.success) return invalid(response);
      return send(service.page(isPartner ? partnerCompanyId as string : null,
        !isPartner && typeof partnerCompanyId === "string" ? partnerCompanyId : null,
        query.data.cursor ?? null, query.data.limit, query.data), response, next);
    }
    return send(service.list(isPartner ? partnerCompanyId as string : null,
      !isPartner && typeof partnerCompanyId === "string" ? partnerCompanyId : null), response, next);
  });
  router.post("/", (request: Request, response: Response, next: NextFunction) => {
    const body = openSchema.safeParse(request.body);
    const actorId = actor(response);
    const partnerCompanyId = isPartner ? scope(response) : null;
    if (!body.success || !actorId || isPartner && !partnerCompanyId) return invalid(response);
    return send(service.open({ ...body.data, actorId, scopePartnerCompanyId: partnerCompanyId }), response, next, 201);
  });
  router.get("/:disputeId", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["disputeId"]);
    if (!id.success || isPartner && !scope(response)) return invalid(response);
    return send(service.detail(id.data, isPartner ? scope(response) : null), response, next);
  });
  router.post("/:disputeId/actions", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["disputeId"]);
    const body = actionSchema.safeParse(request.body);
    const actorId = actor(response);
    if (!id.success || !body.success || !actorId || isPartner && !scope(response)) return invalid(response);
    return send(service.transition(id.data, isPartner ? scope(response) : null,
      body.data.action, actorId, body.data.note, body.data), response, next);
  });
  router.post("/:disputeId/attachments", requestRateLimit("dispute-attachment-upload", 60, 3600), bufferedDocumentTransfer((request: Request, response: Response, next: NextFunction) => {
      const id = uuid.safeParse(request.params["disputeId"]);
      const visibility = z.enum(["SHARED", "INTERNAL"]).safeParse(request.headers["x-visibility"]);
      const actorId = actor(response);
      if(request.headers["x-upload-request-id"] && !uuid.safeParse(request.headers["x-upload-request-id"]).success)return invalid(response);
      let fileName = "";
      try { fileName = decodeURIComponent(String(request.headers["x-file-name"] ?? "")); }
      catch { return invalid(response); }
      if (!id.success || !visibility.success || !actorId || isPartner && !scope(response) ||
        !fileName || !Buffer.isBuffer(request.body) || typeof request.headers["content-type"] !== "string") return invalid(response);
      return send(service.uploadAttachment({ disputeId: id.data,
        scopePartnerCompanyId: isPartner ? scope(response) : null, visibility: visibility.data,
        fileName, declaredMimeType: request.headers["content-type"],
        bytes: request.body as Buffer, uploadRequestId: uuid.safeParse(request.headers["x-upload-request-id"]).success ? String(request.headers["x-upload-request-id"]) : undefined, actorId }), response, next, 201);
    }, raw({ type: "*/*", limit: "5mb" })));
  router.get("/:disputeId/attachments/:attachmentId", bufferedDocumentTransfer(async (request: Request, response: Response, next: NextFunction) => {
    const disputeId = uuid.safeParse(request.params["disputeId"]);
    const attachmentId = uuid.safeParse(request.params["attachmentId"]);
    if (!disputeId.success || !attachmentId.success || isPartner && !scope(response)) return invalid(response);
    try {
      const { attachment, bytes } = await service.downloadAttachment(disputeId.data, attachmentId.data,
        isPartner ? scope(response) : null);
      await sendPrivateFile(request, response, bytes, attachment.mimeType, attachment.originalFileName);
    } catch (error) { handleError(error, response, next); }
  }));
}

export const platformDisputeRoutes = Router();
platformDisputeRoutes.use(requireRole("PLATFORM_ADMIN"));
register(platformDisputeRoutes, false);

export const partnerDisputeRoutes = Router();
partnerDisputeRoutes.use(requireRole("PARTNER_ADMIN"));
partnerDisputeRoutes.use(requirePartnerOperationalAccess(access));
register(partnerDisputeRoutes, true);
