import { Router, type Response } from "express";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";

import { PrismaProductPriceComponentRepository } from "./prisma-product-price-components.repository.js";
import {
  createPriceComponentSchema,
  setComponentPriceSchema,
  updatePriceComponentSchema,
} from "./product-price-components.schemas.js";
import {
  PriceComponentConflictError,
  PriceComponentNotFoundError,
  ProductPriceComponentService,
} from "./product-price-components.service.js";

const service = new ProductPriceComponentService(new PrismaProductPriceComponentRepository());
export const productPriceComponentRoutes = Router();
productPriceComponentRoutes.use(requireRole("PLATFORM_ADMIN"));

function readId(params: Record<string, unknown>, key: string): string | null {
  const parsed = z.uuid().safeParse(params[key]);
  return parsed.success ? parsed.data : null;
}

function partnerIdFromQuery(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  const parsed = z.uuid().safeParse(value);
  return parsed.success ? parsed.data : null;
}

function actorId(response: Response): string | null {
  const session = response.locals["authSession"] as RequestSession;
  return session?.user.id ?? null;
}

function sendError(error: unknown, response: Response): boolean {
  if (error instanceof PriceComponentNotFoundError) {
    response.status(404).json({ error: "PRICING_NOT_FOUND", message: error.message });
    return true;
  }
  if (error instanceof PriceComponentConflictError) {
    response.status(409).json({ error: "PRICING_CONFLICT", message: error.message });
    return true;
  }
  return false;
}

productPriceComponentRoutes.get("/products/:productId/price-components", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const partnerId = partnerIdFromQuery(request.query["partnerCompanyId"]);
  if (!productId || partnerId === null) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The product or partner id is invalid." });
    return;
  }
  try {
    const rows = await service.list(productId, partnerId);
    const locale = requestedBusinessLocale(request.query["locale"], request.headers.cookie);
    response.status(200).json({ data: await withBusinessLabel(rows, locale, "price-component", "label", "localizedLabel") });
  } catch (error) {
    if (!sendError(error, response)) next(error);
  }
});

productPriceComponentRoutes.post("/products/:productId/price-components", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const body = createPriceComponentSchema.safeParse(request.body);
  if (!productId || !body.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The price component is invalid." });
    return;
  }
  try {
    response.status(201).json({ data: await service.create(productId, body.data) });
  } catch (error) {
    if (!sendError(error, response)) next(error);
  }
});

productPriceComponentRoutes.patch("/products/:productId/price-components/:componentId", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const componentId = readId(request.params, "componentId");
  const body = updatePriceComponentSchema.safeParse(request.body);
  if (!productId || !componentId || !body.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The price component update is invalid." });
    return;
  }
  try {
    response.status(200).json({ data: await service.update(productId, componentId, {
      ...(body.data.label !== undefined ? { label: body.data.label } : {}),
      ...(body.data.minGuests !== undefined ? { minGuests: body.data.minGuests } : {}),
      ...(body.data.maxGuests !== undefined ? { maxGuests: body.data.maxGuests } : {}),
      ...(body.data.isActive !== undefined ? { isActive: body.data.isActive } : {}),
      ...(body.data.sortOrder !== undefined ? { sortOrder: body.data.sortOrder } : {}),
    }) });
  } catch (error) {
    if (!sendError(error, response)) next(error);
  }
});

productPriceComponentRoutes.post("/products/:productId/price-components/:componentId/base-prices", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const componentId = readId(request.params, "componentId");
  const body = setComponentPriceSchema.safeParse(request.body);
  const userId = actorId(response);
  if (!productId || !componentId || !body.success || !userId) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The component price is invalid." });
    return;
  }
  try {
    const price = await service.setBasePrice(productId, componentId, body.data.amount, userId);
    response.status(201).json({ data: price });
  } catch (error) {
    if (!sendError(error, response)) next(error);
  }
});

productPriceComponentRoutes.post("/products/:productId/price-components/:componentId/partner-prices/:partnerCompanyId", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const componentId = readId(request.params, "componentId");
  const partnerCompanyId = readId(request.params, "partnerCompanyId");
  const body = setComponentPriceSchema.safeParse(request.body);
  const userId = actorId(response);
  if (!productId || !componentId || !partnerCompanyId || !body.success || !userId) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The Partner component price is invalid." });
    return;
  }
  try {
    const price = await service.setPartnerPrice(
      productId, componentId, partnerCompanyId, body.data.amount, userId,
    );
    response.status(201).json({ data: price });
  } catch (error) {
    if (!sendError(error, response)) next(error);
  }
});

productPriceComponentRoutes.delete("/products/:productId/price-components/:componentId/partner-prices/:partnerCompanyId", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const componentId = readId(request.params, "componentId");
  const partnerCompanyId = readId(request.params, "partnerCompanyId");
  if (!productId || !componentId || !partnerCompanyId) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The price component or Partner id is invalid." });
    return;
  }
  try {
    await service.clearPartnerPrice(productId, componentId, partnerCompanyId);
    response.status(204).end();
  } catch (error) {
    if (!sendError(error, response)) next(error);
  }
});

productPriceComponentRoutes.get("/products/:productId/price-components/:componentId/history", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const componentId = readId(request.params, "componentId");
  const partnerId = partnerIdFromQuery(request.query["partnerCompanyId"]);
  if (!productId || !componentId || partnerId === null) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The price history request is invalid." });
    return;
  }
  try {
    response.status(200).json({ data: await service.history(productId, componentId, partnerId) });
  } catch (error) {
    if (!sendError(error, response)) next(error);
  }
});
import { requestedBusinessLocale, withBusinessLabel } from "../localization/business-labels.js";
