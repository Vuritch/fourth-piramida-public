import { Router, type NextFunction, type Request, type Response } from "express";
import * as z from "zod";
import { requireRole, type RequestSession } from "../../authorization.js";
import { consumeMemoryRateLimit } from "../../memory-rate-limit.js";
import { requirePartnerOperationalAccess } from "../partner-workspace/partner-company-access.middleware.js";
import { PartnerCompanyAccessService, type PartnerCompanyAccessView } from "../partner-workspace/partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "../partner-workspace/prisma-partner-company-context.repository.js";
import { searchKinds } from "@fourth-piramida/access";
import { SearchService, SearchValidationError } from "./search.service.js";
import { SearchBusyError } from "./search-budget.js";

const service = new SearchService();
const access = new PartnerCompanyAccessService(new PrismaPartnerCompanyContextRepository());
function handler(isPartner: boolean) {
  return async (request: Request, response: Response, next: NextFunction) => {
    const input = request.method === "POST" ? request.body : request.query;
    const paging = z.object({ paged: z.literal("1").optional(), limit: z.coerce.number().int().min(1).max(100).default(25), kind: z.enum(["ALL", ...searchKinds]).default("ALL"), cursor: z.string().min(1).max(2048).optional() }).safeParse(input);
    const q = z.string().trim().min(1).max(100).safeParse(input?.q);
    const scope = isPartner ? (response.locals["partnerAccess"] as PartnerCompanyAccessView | undefined)?.partnerCompanyId : null;
    if (!q.success || !paging.success || isPartner && !scope) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "Search for 1 to 100 characters." }); return;
    }
    try {
      const userId = (response.locals["authSession"] as NonNullable<RequestSession>).user.id;
      const limit = consumeMemoryRateLimit("search", userId, { window: 60, max: 120 });
      if (!limit.allowed) {
        response.setHeader("retry-after", String(limit.retryAfter ?? 60));
        response.status(429).json({ error: "RATE_LIMITED", message: "Search is busy. Try again shortly." });
        return;
      }
      response.setHeader("cache-control", "private, no-store");
      response.status(200).json({ data: paging.data.paged ? await service.search(q.data, scope ?? null, { limit: paging.data.limit, kind: paging.data.kind, cursor: paging.data.cursor ?? null }) : await service.search(q.data, scope ?? null) });
    } catch (error) {
      if (error instanceof SearchBusyError) { response.setHeader("retry-after", "1"); response.status(503).json({ error: "SEARCH_BUSY", message: error.message }); return; }
      if (error instanceof SearchValidationError) { response.status(400).json({ error: "VALIDATION_ERROR", message: error.message }); return; }
      next(error);
    }
  };
}
export const platformSearchRoutes = Router();
platformSearchRoutes.use(requireRole("PLATFORM_ADMIN"));
platformSearchRoutes.get("/", handler(false));
platformSearchRoutes.post("/", handler(false));
export const partnerSearchRoutes = Router();
partnerSearchRoutes.use(requireRole("PARTNER_ADMIN"));
partnerSearchRoutes.use(requirePartnerOperationalAccess(access));
partnerSearchRoutes.get("/", handler(true));
partnerSearchRoutes.post("/", handler(true));
