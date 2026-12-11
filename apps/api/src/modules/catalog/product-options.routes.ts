import { catalogValidation } from "./catalog-validation.js";
import { Router, type Response, type NextFunction } from "express";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";
import { PrismaProductOptionRepository } from "./prisma-product-options.repository.js";
import {
  createOptionChoiceSchema,
  createOptionGroupSchema,
  setOptionPriceSchema,
  updateOptionChoiceSchema,
  updateOptionGroupSchema,
} from "./product-options.schemas.js";
import {
  optionPriceUnits,
  ProductOptionConflictError,
  ProductOptionNotFoundError,
  ProductOptionService,
} from "./product-options.service.js";

const service = new ProductOptionService(new PrismaProductOptionRepository());
export const productOptionRoutes = Router();
productOptionRoutes.use(requireRole("PLATFORM_ADMIN"));

function id(params: Record<string, unknown>, key: string): string | null {
  const result = z.uuid().safeParse(params[key]);
  return result.success ? result.data : null;
}

function partnerId(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  const result = z.uuid().safeParse(value);
  return result.success ? result.data : null;
}

function actorId(response: Response): string | null {
  const session = response.locals["authSession"] as RequestSession;
  return session?.user.id ?? null;
}

async function send(
  operation: Promise<unknown>,
  response: Response,
  next: NextFunction,
  status = 200,
) {
  try {
    const result = await operation;
    if (status === 204) response.status(204).end();
    else response.status(status).json({ data: result });
  } catch (error) {
    if (error instanceof ProductOptionNotFoundError) {
      response.status(404).json({ error: "CATALOG_NOT_FOUND", message: error.message });
    } else if (error instanceof ProductOptionConflictError) {
      response.status(409).json({ error: "CATALOG_CONFLICT", message: error.message });
    } else {
      next(error);
    }
  }
}

function invalid(response: Response, error?: z.ZodError) {
  response.status(400).json(catalogValidation(error, "Select a valid tour, option and Partner before saving."));
}

productOptionRoutes.get("/products/:productId/options", (request, response, next) => {
  const productId = id(request.params, "productId");
  const partnerCompanyId = partnerId(request.query["partnerCompanyId"]);
  if (!productId || partnerCompanyId === null) return invalid(response);
  const locale = requestedBusinessLocale(request.query["locale"], request.headers.cookie);
  return send(service.list(productId, partnerCompanyId).then(async rows => {
    if (!locale) return rows;
    const t = await businessLabels(locale, { "option-group": rows.map(row => row.label),
      "option-choice": rows.flatMap(row => row.choices.map(choice => choice.label)) });
    return rows.map(row => ({ ...row, localizedLabel: t("option-group", row.label),
      choices: row.choices.map(choice => ({ ...choice, localizedLabel: t("option-choice", choice.label) })) }));
  }), response, next);
});

productOptionRoutes.post("/products/:productId/options", (request, response, next) => {
  const productId = id(request.params, "productId");
  const body = createOptionGroupSchema.safeParse(request.body);
  if (!productId || !body.success) return invalid(response, body.success ? undefined : body.error);
  return send(service.createGroup(productId, body.data), response, next, 201);
});

productOptionRoutes.patch("/products/:productId/options/:groupId", (request, response, next) => {
  const productId = id(request.params, "productId");
  const groupId = id(request.params, "groupId");
  const body = updateOptionGroupSchema.safeParse(request.body);
  if (!productId || !groupId || !body.success) return invalid(response, body.success ? undefined : body.error);
  return send(service.updateGroup(productId, groupId, {
    ...(body.data.label !== undefined ? { label: body.data.label } : {}),
    ...(body.data.isRequired !== undefined ? { isRequired: body.data.isRequired } : {}),
    ...(body.data.selectionMode !== undefined ? { selectionMode: body.data.selectionMode } : {}),
    ...(body.data.isActive !== undefined ? { isActive: body.data.isActive } : {}),
    ...(body.data.sortOrder !== undefined ? { sortOrder: body.data.sortOrder } : {}),
  }), response, next);
});

productOptionRoutes.delete("/products/:productId/options/:groupId", (request, response, next) => {
  const productId = id(request.params, "productId");
  const groupId = id(request.params, "groupId");
  if (!productId || !groupId) return invalid(response);
  return send(service.deleteGroup(productId, groupId), response, next, 204);
});

productOptionRoutes.post("/products/:productId/options/:groupId/choices", (request, response, next) => {
  const productId = id(request.params, "productId");
  const groupId = id(request.params, "groupId");
  const body = createOptionChoiceSchema.safeParse(request.body);
  if (!productId || !groupId || !body.success) return invalid(response, body.success ? undefined : body.error);
  return send(service.createChoice(productId, groupId, body.data), response, next, 201);
});

productOptionRoutes.patch("/products/:productId/options/choices/:choiceId", (request, response, next) => {
  const productId = id(request.params, "productId");
  const choiceId = id(request.params, "choiceId");
  const body = updateOptionChoiceSchema.safeParse(request.body);
  if (!productId || !choiceId || !body.success) return invalid(response, body.success ? undefined : body.error);
  return send(service.updateChoice(productId, choiceId, {
    ...(body.data.label !== undefined ? { label: body.data.label } : {}),
    ...(body.data.isActive !== undefined ? { isActive: body.data.isActive } : {}),
    ...(body.data.sortOrder !== undefined ? { sortOrder: body.data.sortOrder } : {}),
  }), response, next);
});

productOptionRoutes.delete("/products/:productId/options/choices/:choiceId", (request, response, next) => {
  const productId = id(request.params, "productId");
  const choiceId = id(request.params, "choiceId");
  if (!productId || !choiceId) return invalid(response);
  return send(service.deleteChoice(productId, choiceId), response, next, 204);
});

productOptionRoutes.post("/products/:productId/options/choices/:choiceId/base-prices", (request, response, next) => {
  const productId = id(request.params, "productId");
  const choiceId = id(request.params, "choiceId");
  const userId = actorId(response);
  const body = setOptionPriceSchema.safeParse(request.body);
  if (!productId || !choiceId || !userId || !body.success) return invalid(response, body.success ? undefined : body.error);
  return send(service.setBasePrice(productId, choiceId, body.data.unit, body.data.amount, userId), response, next, 201);
});

productOptionRoutes.post("/products/:productId/options/choices/:choiceId/partner-prices/:partnerCompanyId", (request, response, next) => {
  const productId = id(request.params, "productId");
  const choiceId = id(request.params, "choiceId");
  const partnerCompanyId = id(request.params, "partnerCompanyId");
  const userId = actorId(response);
  const body = setOptionPriceSchema.safeParse(request.body);
  if (!productId || !choiceId || !partnerCompanyId || !userId || !body.success) return invalid(response, body.success ? undefined : body.error);
  return send(service.setPartnerPrice(productId, choiceId, partnerCompanyId, body.data.unit, body.data.amount, userId), response, next, 201);
});

productOptionRoutes.delete("/products/:productId/options/choices/:choiceId/partner-prices/:partnerCompanyId/:unit", (request, response, next) => {
  const productId = id(request.params, "productId");
  const choiceId = id(request.params, "choiceId");
  const partnerCompanyId = id(request.params, "partnerCompanyId");
  const unit = z.enum(optionPriceUnits).safeParse(request.params["unit"]);
  if (!productId || !choiceId || !partnerCompanyId || !unit.success) return invalid(response);
  return send(service.clearPartnerPrice(productId, choiceId, partnerCompanyId, unit.data), response, next, 204);
});

productOptionRoutes.get("/products/:productId/options/choices/:choiceId/history", (request, response, next) => {
  const productId = id(request.params, "productId");
  const choiceId = id(request.params, "choiceId");
  const partnerCompanyId = partnerId(request.query["partnerCompanyId"]);
  if (!productId || !choiceId || partnerCompanyId === null) return invalid(response);
  return send(service.history(productId, choiceId, partnerCompanyId), response, next);
});
import { businessLabels, requestedBusinessLocale } from "../localization/business-labels.js";
