import { catalogValidation } from "./catalog-validation.js";
import { Router, type Response } from "express";
import * as z from "zod";

import { requireRole } from "../../authorization.js";

import { PrismaProductAgeBandRepository } from "./prisma-product-age-bands.repository.js";
import {
  ageBandCodes,
  ProductAgeBandConflictError,
  ProductAgeBandNotFoundError,
  ProductAgeBandService,
} from "./product-age-bands.service.js";

const service = new ProductAgeBandService(new PrismaProductAgeBandRepository());
export const productAgeBandRoutes = Router();
productAgeBandRoutes.use(requireRole("PLATFORM_ADMIN"));

const bodySchema = z.object({
  bands: z.array(z.object({
    code: z.enum(ageBandCodes),
    minAgeYears: z.number().int().min(0).max(130),
    maxAgeYears: z.number().int().min(0).max(130).nullable(),
  }).strict()).length(3),
}).strict();

function readProductId(value: unknown): string | null {
  const parsed = z.uuid().safeParse(value);
  return parsed.success ? parsed.data : null;
}

function sendError(error: unknown, response: Response): boolean {
  if (error instanceof ProductAgeBandNotFoundError) {
    response.status(404).json({ error: "CATALOG_NOT_FOUND", message: error.message });
    return true;
  }
  if (error instanceof ProductAgeBandConflictError) {
    response.status(409).json({ error: "CATALOG_CONFLICT", message: error.message });
    return true;
  }
  return false;
}

productAgeBandRoutes.get("/products/:productId/age-bands", async (request, response, next) => {
  const productId = readProductId(request.params["productId"]);
  if (!productId) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The product id is invalid." });
    return;
  }
  try {
    response.status(200).json({ data: await service.list(productId) });
  } catch (error) {
    if (!sendError(error, response)) next(error);
  }
});

productAgeBandRoutes.put("/products/:productId/age-bands", async (request, response, next) => {
  const productId = readProductId(request.params["productId"]);
  const body = bodySchema.safeParse(request.body);
  if (!productId || !body.success) {
    response.status(400).json(catalogValidation(body.success ? undefined : body.error, "Define contiguous Infant, Child and Adult age ranges starting at 0, with Adult open-ended."));
    return;
  }
  try {
    response.status(200).json({ data: await service.replace(productId, body.data.bands) });
  } catch (error) {
    if (!sendError(error, response)) next(error);
  }
});
