import { Router, type NextFunction, type Request, type Response } from "express";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";
import { requirePartnerOperationalAccess } from "../partner-workspace/partner-company-access.middleware.js";
import { PartnerCompanyAccessService, type PartnerCompanyAccessView } from "../partner-workspace/partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "../partner-workspace/prisma-partner-company-context.repository.js";
import { BusinessMessageConflictError, BusinessMessageNotFoundError,
  BusinessMessageService, type MessageTarget } from "./business-message.service.js";

const service = new BusinessMessageService();
const access = new PartnerCompanyAccessService(new PrismaPartnerCompanyContextRepository());
const uuid = z.uuid();
const createSchema = z.object({ bookingId: uuid.nullable(), statementId: uuid.nullable(),
  disputeId: uuid.nullable().optional(), requestId: uuid.optional(),
  visibility: z.enum(["SHARED", "INTERNAL"]), body: z.string().trim().min(1).max(5000) }).strict();

function scope(response: Response): string | null {
  return (response.locals["partnerAccess"] as PartnerCompanyAccessView | undefined)?.partnerCompanyId ?? null;
}
function actor(response: Response): string | null {
  return (response.locals["authSession"] as RequestSession | undefined)?.user.id ?? null;
}
function invalid(response: Response): void {
  response.status(400).json({ error: "VALIDATION_ERROR", message: "The message request is invalid." });
}
async function send(operation: Promise<unknown>, response: Response, next: NextFunction, status = 200) {
  try { response.status(status).json({ data: await operation }); }
  catch (error) {
    if (error instanceof BusinessMessageNotFoundError) response.status(404).json({ error: "MESSAGE_TARGET_NOT_FOUND", message: error.message });
    else if (error instanceof BusinessMessageConflictError) response.status(409).json({ error: "MESSAGE_CONFLICT", message: error.message });
    else next(error);
  }
}
function register(router: Router, isPartner: boolean): void {
  router.get("/", (request: Request, response: Response, next: NextFunction) => {
    const bookingId = request.query["bookingId"];
    const statementId = request.query["statementId"];
    const disputeId = request.query["disputeId"];
    if ([bookingId, statementId, disputeId].filter(Boolean).length !== 1 ||
      bookingId && !uuid.safeParse(bookingId).success ||
      statementId && !uuid.safeParse(statementId).success ||
      disputeId && !uuid.safeParse(disputeId).success || isPartner && !scope(response)) return invalid(response);
    const target: MessageTarget = { bookingId: typeof bookingId === "string" ? bookingId : null,
      statementId: typeof statementId === "string" ? statementId : null,
      disputeId: typeof disputeId === "string" ? disputeId : null };
    const actorId = actor(response);
    if (actorId) {
      void service.markRead(target, actorId, isPartner ? scope(response) : null);
    }
    if (request.query["paged"] === "1") {
      const page = z.object({ cursor: z.uuid().optional(), focusId: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) })
        .safeParse(request.query);
      if (!page.success) return invalid(response);
      return send(service.page(target, isPartner ? scope(response) : null,
        page.data.cursor ?? null, page.data.limit, page.data.focusId ?? null), response, next);
    }
    return send(service.list(target, isPartner ? scope(response) : null), response, next);
  });
  router.post("/", (request: Request, response: Response, next: NextFunction) => {
    const body = createSchema.safeParse(request.body);
    const actorId = actor(response);
    if (!body.success || !actorId || isPartner && !scope(response)) return invalid(response);
    return send(service.create({ bookingId: body.data.bookingId, statementId: body.data.statementId,
      disputeId: body.data.disputeId ?? null },
      isPartner ? scope(response) : null, body.data.visibility, body.data.body, actorId, body.data.requestId), response, next, 201);
  });
}

export const platformBusinessMessageRoutes = Router();
platformBusinessMessageRoutes.use(requireRole("PLATFORM_ADMIN"));
register(platformBusinessMessageRoutes, false);

export const partnerBusinessMessageRoutes = Router();
partnerBusinessMessageRoutes.use(requireRole("PARTNER_ADMIN"));
partnerBusinessMessageRoutes.use(requirePartnerOperationalAccess(access));
register(partnerBusinessMessageRoutes, true);
