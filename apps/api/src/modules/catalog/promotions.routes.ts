import { Router, type Response, type NextFunction } from "express";
import * as z from "zod";
import { database } from "../../database.js";
import { cursorQuerySchema, cursorResult } from "../../cursor-pagination.js";

import { requireRole, type RequestSession } from "../../authorization.js";
import { mapPromotion, PrismaPromotionRepository } from "./prisma-promotions.repository.js";
import { PromotionConflictError, PromotionNotFoundError, PromotionService } from "./promotions.service.js";

const service = new PromotionService(new PrismaPromotionRepository());
export const promotionRoutes = Router();
promotionRoutes.use(requireRole("PLATFORM_ADMIN"));

const amount = z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/);
const positiveCount = z.number().int().min(1).max(1000000);
const promotionSchema = z.object({
  code: z.string().trim().min(2).max(50).regex(/^[A-Za-z][A-Za-z0-9_-]*$/),
  name: z.string().trim().min(2).max(160),
  discountKind: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: amount,
  validFrom: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
  validTo: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
  serviceFrom: z.iso.date().nullable(),
  serviceTo: z.iso.date().nullable(),
  minB2BAmount: amount.nullable(),
  minPassengerCount: positiveCount.nullable(),
  earlyBookingMinDays: z.number().int().min(0).max(3650).nullable(),
  usageLimit: positiveCount.nullable(),
  partnerUsageLimit: positiveCount.nullable(),
  allowStacking: z.boolean(),
  appliesToAddons: z.boolean(),
  isEnabled: z.boolean(),
  productIds: z.array(z.uuid()).max(500),
  categoryIds: z.array(z.uuid()).max(100),
}).strict();

function actorId(response: Response): string | null {
  const session = response.locals["authSession"] as RequestSession;
  return session?.user.id ?? null;
}

function invalid(response: Response) {
  response.status(400).json({ error: "VALIDATION_ERROR", message: "The promotion request is invalid." });
}

async function send(operation: Promise<unknown>, response: Response, next: NextFunction, status = 200) {
  try {
    response.status(status).json({ data: await operation });
  } catch (error) {
    if (error instanceof PromotionNotFoundError) {
      response.status(404).json({ error: "PROMOTION_NOT_FOUND", message: error.message });
    } else if (error instanceof PromotionConflictError) {
      response.status(409).json({ error: "PROMOTION_CONFLICT", message: error.message });
    } else {
      next(error);
    }
  }
}

promotionRoutes.get("/promotions", async (request, response, next) => {
  const locale = requestedBusinessLocale(request.query["locale"], request.headers.cookie);
  if (request.query["paged"] !== "1") return send(service.list().then(rows => withBusinessLabel(rows, locale, "promotion-name", "name", "localizedName")), response, next);
  const query = cursorQuerySchema.extend({ status: z.enum(["ALL", "ACTIVE", "UPCOMING", "EXPIRED", "DISABLED"]).default("ALL") }).safeParse(request.query);
  if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  const now = new Date();
  const statusWhere = (status: string) => status === "DISABLED" ? { isEnabled: false } : status === "ACTIVE" ? { isEnabled: true, validFrom: { lte: now }, validTo: { gte: now } } : status === "UPCOMING" ? { isEnabled: true, validFrom: { gt: now } } : status === "EXPIRED" ? { isEnabled: true, validTo: { lt: now } } : {};
  const where = { ...statusWhere(query.data.status), ...(query.data.search ? { OR: [{ name: { contains: query.data.search, mode: "insensitive" as const } }, { code: { contains: query.data.search, mode: "insensitive" as const } }] } : {}) };
  try {
    const [rows, total, active, upcoming, expired, disabled, all] = await Promise.all([
      database.promotion.findMany({ where, include: { products: true, categories: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: query.data.limit + 1, ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}) }),
      database.promotion.count({ where }), ...["ACTIVE", "UPCOMING", "EXPIRED", "DISABLED", "ALL"].map((status) => database.promotion.count({ where: statusWhere(status) })),
    ]);
    const items = await withBusinessLabel(rows.map(mapPromotion), locale, "promotion-name", "name", "localizedName");
    response.json({ data: { ...cursorResult([...items], query.data.limit, total), stats: { total: all, active, upcoming, expired, disabled } } });
  } catch (error) { next(error); }
});

promotionRoutes.post("/promotions", (request, response, next) => {
  const body = promotionSchema.safeParse(request.body);
  const userId = actorId(response);
  if (!body.success || !userId) return invalid(response);
  return send(service.create(body.data, userId), response, next, 201);
});

promotionRoutes.put("/promotions/:promotionId", (request, response, next) => {
  const promotionId = z.uuid().safeParse(request.params["promotionId"]);
  const body = promotionSchema.safeParse(request.body);
  if (!promotionId.success || !body.success) return invalid(response);
  return send(service.update(promotionId.data, body.data), response, next);
});
import { requestedBusinessLocale, withBusinessLabel } from "../localization/business-labels.js";
