import { Router } from "express";
import * as z from "zod";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { requireRole } from "../../authorization.js";
import { database } from "../../database.js";
import { AuditCenterService, AuditFilterError } from "./audit-center.service.js";

const service = new AuditCenterService();
const filterSchema = z.object({
  from: z.iso.date().optional(), to: z.iso.date().optional(),
  category: z.enum(["BOOKING", "FINANCE", "PICKUP", "CAPACITY", "PRICING", "STATEMENT", "DISPUTE", "CATALOG", "SETTINGS", "SECURITY", "PARTNER", "LOCALIZATION", "MESSAGES", "COMMUNICATIONS", "SEED"]).optional(),
  actor: z.string().trim().max(100).optional(),
  partnerCompanyId: z.uuid().optional(), bookingId: z.uuid().optional(),
  entityType: z.string().trim().regex(/^[A-Za-z_]{1,60}$/).optional(),
  action: z.string().trim().max(100).optional(),
  outcome: z.enum(["REQUESTED", "APPLIED", "APPROVED", "COMPLETED", "REJECTED", "WITHDRAWN", "CLOSED", "REVIEWING", "RECORDED", "SYSTEM"]).optional(),
  productId: z.uuid().optional(),
  format: z.enum(["json", "csv"]).default("json"),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  cursorPage: z.literal("1").optional(), cursor: z.string().min(1).max(1000).optional(),
}).strict();

export const auditCenterRoutes = Router();
auditCenterRoutes.use(requireRole("PLATFORM_ADMIN"));
auditCenterRoutes.get("/events", async (request, response, next) => {
  const parsed = filterSchema.safeParse(request.query);
  if (!parsed.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The audit filters are invalid." });
    return;
  }
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  try {
    const filter = {
      from: parsed.data.from ?? from, to: parsed.data.to ?? today,
      category: parsed.data.category ?? null, actor: parsed.data.actor ?? null,
      partnerCompanyId: parsed.data.partnerCompanyId ?? null, bookingId: parsed.data.bookingId ?? null,
      entityType: parsed.data.entityType ?? null, action: parsed.data.action ?? null,
      outcome: parsed.data.outcome ?? null, productId: parsed.data.productId ?? null,
      page: parsed.data.page,
    };
    if (parsed.data.format === "csv") {
      const csv = await service.csvStream(filter);
      response.setHeader("cache-control", "private, no-store");
      response.setHeader("content-type", "text/csv; charset=utf-8");
      response.setHeader("content-disposition", `attachment; filename="audit-events-${today}.csv"`);
      await pipeline(Readable.from(csv), response);
      return;
    }
    const [result, seedEvent] = await Promise.all([
      service.list(filter, 50, parsed.data.cursorPage ? parsed.data.cursor ?? null : undefined),
      database.administrativeAuditEvent.findFirst({
        where: { entityType: "LOCAL_DEMO_DATASET", category: "SEED" },
        select: { id: true },
      }),
    ]);
    response.setHeader("cache-control", "private, no-store");
    response.json({ data: { ...result, hasSeedEvents: seedEvent !== null || Boolean(result.stats["SEED"]) } });
  } catch (error) {
    if (error instanceof AuditFilterError) {
      response.status(400).json({ error: "AUDIT_FILTER_ERROR", message: error.message });
    } else next(error);
  }
});
