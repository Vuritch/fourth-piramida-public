import { Router, type NextFunction, type Request, type Response } from "express";
import * as z from "zod";
import { sendDocumentPdf } from "../documents/document-pdf.service.js";
import { requestRateLimit } from "../../request-rate-limit.js";

import { requireRole, type RequestSession } from "../../authorization.js";
import { requirePartnerOperationalAccess } from "../partner-workspace/partner-company-access.middleware.js";
import { PartnerCompanyAccessService, type PartnerCompanyAccessView } from "../partner-workspace/partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "../partner-workspace/prisma-partner-company-context.repository.js";
import { PartnerStatementConflictError, PartnerStatementNotFoundError,
  PartnerStatementService } from "./partner-statement.service.js";

const service = new PartnerStatementService();
const uuid = z.uuid();
const partnerAccess = new PartnerCompanyAccessService(new PrismaPartnerCompanyContextRepository());
const prepareSchema = z.object({ partnerCompanyId: uuid, currencyCode: z.string().regex(/^[A-Z]{3}$/),
  periodStart: z.iso.date(), periodEnd: z.iso.date() }).strict();
const actionSchema = z.object({ note: z.string().trim().max(1000).nullable().default(null) }).strict();
const actions = z.enum(["ISSUE", "VOID", "ACCEPT", "DISPUTE", "RESOLVE", "RECONCILE"]);

function scope(response: Response): string | null {
  const access = response.locals["partnerAccess"] as PartnerCompanyAccessView | undefined;
  return access?.partnerCompanyId ?? null;
}
function actor(response: Response): string | null {
  return (response.locals["authSession"] as RequestSession | undefined)?.user.id ?? null;
}
function invalid(response: Response): void {
  response.status(400).json({ error: "VALIDATION_ERROR", message: "The statement request is invalid." });
}
async function send(operation: Promise<unknown>, response: Response, next: NextFunction, status = 200) {
  try { response.status(status).json({ data: await operation }); }
  catch (error) {
    if (error instanceof PartnerStatementNotFoundError) response.status(404).json({ error: "STATEMENT_NOT_FOUND", message: error.message });
    else if (error instanceof PartnerStatementConflictError) response.status(409).json({ error: "STATEMENT_CONFLICT", message: error.message });
    else next(error);
  }
}

function register(router: Router, isPartner: boolean): void {
  router.post("/:statementId/pdf-download", requestRateLimit("pdf-download", 30, 300), (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["statementId"]), actorId = actor(response);
    if (!id.success || !actorId || isPartner && !scope(response)) return invalid(response);
    return sendDocumentPdf("statement", id.data, isPartner ? scope(response) : null, actorId, request, response, next, true);
  });
  router.get("/:statementId/pdf", requestRateLimit("pdf-download", 30, 300), (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["statementId"]), actorId = actor(response);
    if (!id.success || !actorId || isPartner && !scope(response)) return invalid(response);
    return sendDocumentPdf("statement", id.data, isPartner ? scope(response) : null, actorId, request, response, next);
  });
  router.get("/", (request: Request, response: Response, next: NextFunction) => {
    const partnerId = isPartner ? scope(response) : request.query["partnerCompanyId"];
    if (isPartner && !partnerId || partnerId && !uuid.safeParse(partnerId).success) return invalid(response);
    if (request.query["paged"] === "1") {
      const query = z.object({ paged: z.literal("1"), partnerCompanyId: uuid.optional(),
        cursor: uuid.optional(), limit: z.coerce.number().int().min(1).max(100).default(50),
        status: z.enum(["ALL", "PREPARED", "VOIDED", "AWAITING_PARTNER_REVIEW",
          "DISPUTED", "RESOLVED", "CLOSED"]).optional(),
        search: z.string().trim().max(100).optional() })
        .safeParse(request.query);
      if (!query.success) return invalid(response);
      return send(service.page(typeof partnerId === "string" ? partnerId : null,
        isPartner, query.data.cursor ?? null, query.data.limit, query.data), response, next);
    }
    return send(service.list(typeof partnerId === "string" ? partnerId : null, isPartner), response, next);
  });
  router.get("/:statementId", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["statementId"]);
    if (!id.success || isPartner && !scope(response)) return invalid(response);
    if (request.query["pagedLines"] === "1") {
      const filter = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(25),
        view: z.enum(["EXCURSIONS", "COLLECTIONS", "OTHER", "WALLET", "LEDGER"]).default("EXCURSIONS"),
        search: z.string().trim().max(200).default("") }).safeParse(request.query);
      if (!filter.success) return invalid(response);
      return send(service.detailPage(id.data, isPartner ? scope(response) : null, filter.data), response, next);
    }
    return send(service.detail(id.data, isPartner ? scope(response) : null), response, next);
  });
  router.post("/:statementId/actions/:action", (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["statementId"]);
    const action = actions.safeParse(request.params["action"]);
    const body = actionSchema.safeParse(request.body);
    const actorId = actor(response);
    if (!id.success || !action.success || !body.success || !actorId || isPartner && !scope(response)) return invalid(response);
    if (action.data === "RECONCILE") {
      if (isPartner) { response.status(403).json({ error: "FORBIDDEN", message: "Only an admin can reconcile a statement." }); return; }
      return send(service.reconcile(id.data, actorId, body.data.note), response, next);
    }
    return send(service.transition(id.data, isPartner ? scope(response) : null,
      action.data, actorId, body.data.note), response, next);
  });
}

export const platformStatementRoutes = Router();
platformStatementRoutes.use(requireRole("PLATFORM_ADMIN"));
platformStatementRoutes.post("/", (request: Request, response: Response, next: NextFunction) => {
  const body = prepareSchema.safeParse(request.body);
  const actorId = actor(response);
  if (!body.success || !actorId) return invalid(response);
  return send(service.prepare({ ...body.data,
    periodStart: new Date(`${body.data.periodStart}T00:00:00.000Z`),
    periodEnd: new Date(`${body.data.periodEnd}T00:00:00.000Z`), actorId }), response, next, 201);
});
register(platformStatementRoutes, false);

export const partnerStatementRoutes = Router();
partnerStatementRoutes.use(requireRole("PARTNER_ADMIN"));
partnerStatementRoutes.use(requirePartnerOperationalAccess(partnerAccess));
register(partnerStatementRoutes, true);
