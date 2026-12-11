import { catalogValidation } from "./catalog-validation.js";
import { Router, type Response } from "express";
import * as z from "zod";

import { requireRole } from "../../authorization.js";
import { database } from "../../database.js";

import { PrismaProductContentRepository } from "./prisma-product-content.repository.js";
import {
  productContentLocaleSchema,
  putCategoryTranslationSchema,
  putProductTranslationSchema,
} from "./product-content.schemas.js";
import {
  ProductContentNotEditableError,
  ProductContentNotFoundError,
  ProductContentService,
} from "./product-content.service.js";

const service = new ProductContentService(new PrismaProductContentRepository());

export const productContentRoutes = Router();
productContentRoutes.use(requireRole("PLATFORM_ADMIN"));

function sendDomainError(error: unknown, response: Response): boolean {
  if (error instanceof ProductContentNotFoundError) {
    response.status(404).json({ error: "CATALOG_NOT_FOUND", message: error.message });
    return true;
  }
  if (error instanceof ProductContentNotEditableError) {
    response.status(409).json({ error: "CATALOG_CONFLICT", message: error.message });
    return true;
  }
  return false;
}

function parseParams(params: Record<string, unknown>, key: string) {
  return z.object({
    id: z.uuid(),
    locale: productContentLocaleSchema.optional(),
  }).safeParse({
    id: params[key],
    locale: params["locale"],
  });
}

productContentRoutes.get("/products/:productId/translations", async (request, response, next) => {
  const parsed = parseParams(request.params, "productId");
  if (!parsed.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The product id is invalid." });
    return;
  }
  try {
    response.status(200).json({ data: await service.listProductTranslations(parsed.data.id) });
  } catch (error) {
    if (!sendDomainError(error, response)) next(error);
  }
});

productContentRoutes.put("/products/:productId/translations/:locale", async (request, response, next) => {
  const parsed = parseParams(request.params, "productId");
  const body = putProductTranslationSchema.safeParse(request.body);
  if (!parsed.success || !parsed.data.locale || !body.success) {
    response.status(400).json(catalogValidation(body.success ? undefined : body.error));
    return;
  }
  try {
    if (!await database.platformLanguage.findUnique({ where: { code: parsed.data.locale } })) {
      response.status(400).json({ error: "UNKNOWN_LANGUAGE", message: "Add the language before translating content." });
      return;
    }
    response.status(200).json({
      data: await service.putProductTranslation(parsed.data.id, parsed.data.locale, body.data),
    });
  } catch (error) {
    if (!sendDomainError(error, response)) next(error);
  }
});

productContentRoutes.get("/categories/:categoryId/translations", async (request, response, next) => {
  const parsed = parseParams(request.params, "categoryId");
  if (!parsed.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The category id is invalid." });
    return;
  }
  try {
    response.status(200).json({ data: await service.listCategoryTranslations(parsed.data.id) });
  } catch (error) {
    if (!sendDomainError(error, response)) next(error);
  }
});

productContentRoutes.put("/categories/:categoryId/translations/:locale", async (request, response, next) => {
  const parsed = parseParams(request.params, "categoryId");
  const body = putCategoryTranslationSchema.safeParse(request.body);
  if (!parsed.success || !parsed.data.locale || !body.success) {
    response.status(400).json(catalogValidation(body.success ? undefined : body.error));
    return;
  }
  try {
    if (!await database.platformLanguage.findUnique({ where: { code: parsed.data.locale } })) {
      response.status(400).json({ error: "UNKNOWN_LANGUAGE", message: "Add the language before translating content." });
      return;
    }
    response.status(200).json({
      data: await service.putCategoryTranslation(parsed.data.id, parsed.data.locale, body.data.name),
    });
  } catch (error) {
    if (!sendDomainError(error, response)) next(error);
  }
});
