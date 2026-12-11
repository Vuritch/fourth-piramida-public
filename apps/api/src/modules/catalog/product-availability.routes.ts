import { Router, type Response, type NextFunction } from "express";
import { catalogValidation } from "./catalog-validation.js";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";
import { mutationContext } from "../../mutation-context.js";
import { database } from "../../database.js";
import { PrismaProductAvailabilityRepository } from "./prisma-product-availability.repository.js";
import {
  AvailabilityConflictError,
  AvailabilityNotFoundError,
  ProductAvailabilityService,
} from "./product-availability.service.js";

const service = new ProductAvailabilityService(new PrismaProductAvailabilityRepository());
export const productAvailabilityRoutes = Router();
productAvailabilityRoutes.use(requireRole("PLATFORM_ADMIN"));

const date = z.iso.date();
const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
const weekdays = z.array(z.number().int().min(0).max(6)).min(1).max(7);
const capacity = z.number().int().min(1).max(1000000).nullable();
const season = z.object({
  startDate: date, endDate: date.nullable(), weekdays, isActive: z.boolean(),
}).strict();
const dateOverride = z.object({
  serviceDate: date,
  state: z.enum(["OPEN", "BLOCKED", "ON_REQUEST", "CANCELLED"]),
  capacityLimit: capacity,
  reason: z.string().trim().max(500).nullable(),
}).strict();
const departureRule = z.object({
  startDate: date, endDate: date.nullable(), weekdays,
  localTime: time,
  capacityLimit: capacity,
  onRequest: z.boolean(),
  isActive: z.boolean(),
}).strict();
const departureException = z.object({
  serviceDate: date,
  localTime: time,
  state: z.enum(["OPEN", "ON_REQUEST", "CLOSED", "CANCELLED"]),
  capacityLimit: capacity,
  reason: z.string().trim().max(500).nullable(),
}).strict();
const configSchema = z.object({
  policy: z.object({
    serviceMode: z.enum(["DATE_ONLY", "SCHEDULED"]),
    timeZone: z.string().trim().min(1).max(64),
    localStartTime: time,
    minLeadMinutes: z.number().int().min(0).max(525600),
    maxAdvanceDays: z.number().int().min(1).max(3650).nullable(),
    onRequestDefault: z.boolean(),
    isSuspended: z.boolean(),
    capacityMode: z.literal("UNLIMITED").default("UNLIMITED"),
    defaultCapacity: z.null().default(null),
    fewLeftThreshold: z.number().int().min(1).max(1000000),
  }).strict(),
  seasons: z.array(season).max(100),
  dateOverrides: z.array(dateOverride).max(1000),
  departureRules: z.array(departureRule).max(500),
  departureExceptions: z.array(departureException).max(1000),
  expectedUpdatedAt: z.iso.datetime().nullable().optional(),
  reason: z.string().trim().max(500).optional(),
}).strict();

function send(operation: Promise<unknown>, response: Response, next: NextFunction) {
  return operation.then((data) => response.status(200).json({ data })).catch((error: unknown) => {
    if (error instanceof AvailabilityNotFoundError) {
      response.status(404).json({ error: "CATALOG_NOT_FOUND", message: error.message });
    } else if (error instanceof AvailabilityConflictError) {
      response.status(409).json({ error: "AVAILABILITY_CONFLICT", message: error.message });
    } else {
      next(error);
    }
  });
}

productAvailabilityRoutes.get("/products/:productId/availability", (request, response, next) => {
  const productId = z.uuid().safeParse(request.params["productId"]);
  if (!productId.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The product id is invalid." });
    return;
  }
  return send(service.get(productId.data), response, next);
});

productAvailabilityRoutes.get("/products/:productId/availability/confirmed-usage", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]);
  if (!id.success) { response.sendStatus(400); return; }
  try {
    const rows = await database.booking.groupBy({ by: ["departureLocalTime"], where: { productId: id.data, approvalStatus: "CONFIRMED", exceptionStatus: "NONE", completionStatus: { not: "COMPLETED" },
      OR: [{ serviceStartsAt: { gt: new Date() } }, { serviceStartsAt: null, serviceDate: { gte: new Date(new Date().toISOString().slice(0, 10)) } }] }, _count: { _all: true } });
    response.json({ data: rows.map((row) => ({ localTime: row.departureLocalTime, bookingCount: row._count._all })) });
  } catch (error) { next(error); }
});

productAvailabilityRoutes.put("/products/:productId/availability", (request, response, next) => {
  const productId = z.uuid().safeParse(request.params["productId"]);
  const body = configSchema.safeParse(request.body);
  if (!productId.success || !body.success) {
    response.status(400).json(catalogValidation(body.success ? undefined : body.error, "Select a valid tour before editing its schedule."));
    return;
  }
  const { expectedUpdatedAt, reason, ...config } = body.data;
  return send(service.replace(productId.data, config, {
    ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {}), context: mutationContext(response, reason),
  }), response, next);
});

productAvailabilityRoutes.get("/products/:productId/availability/window", (request, response, next) => {
  const productId = z.uuid().safeParse(request.params["productId"]);
  const serviceDate = date.safeParse(request.query["date"]);
  if (!productId.success || !serviceDate.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "A valid product and service date are required." });
    return;
  }
  return send(service.preview(productId.data, serviceDate.data, new Date(), request.query["existing"] === "1"), response, next);
});

productAvailabilityRoutes.patch("/products/:productId/availability/suspension", (request, response, next) => {
  const productId = z.uuid().safeParse(request.params["productId"]);
  const body = z.object({
    isSuspended: z.boolean(),
    reason: z.string().trim().min(5).max(500),
  }).strict().safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!productId.success || !body.success || !session?.user.id) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "A suspension state and reason are required." });
    return;
  }
  return send(service.setSuspended(productId.data, body.data.isSuspended, body.data.reason, session.user.id), response, next);
});

productAvailabilityRoutes.get("/products/:productId/availability/suspension", (request, response, next) => {
  const productId = z.uuid().safeParse(request.params["productId"]);
  if (!productId.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The product id is invalid." });
    return;
  }
  return send(service.suspensionHistory(productId.data), response, next);
});

productAvailabilityRoutes.get("/products/:productId/availability/stop-sell", (request, response, next) => {
  const productId = z.uuid().safeParse(request.params["productId"]);
  if (!productId.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The product id is invalid." });
    return;
  }
  return send(service.stopSellHistory(productId.data), response, next);
});

productAvailabilityRoutes.post("/products/:productId/availability/stop-sell", (request, response, next) => {
  const productId = z.uuid().safeParse(request.params["productId"]);
  const body = z.object({
    serviceDate: date,
    localTime: time.nullable(),
    isStopped: z.boolean(),
    reason: z.string().trim().max(500).optional(),
  }).strict().safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!productId.success || !body.success || !session?.user.id) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "A service date and stop-sell state are required." });
    return;
  }
  return send(service.changeStopSell(
    productId.data, body.data.serviceDate, body.data.localTime,
    body.data.isStopped, body.data.reason || (body.data.isStopped ? "Stop-sell activated" : "Stop-sell removed"), session.user.id,
  ), response, next);
});
