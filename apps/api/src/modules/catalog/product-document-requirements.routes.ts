import { catalogValidation } from "./catalog-validation.js";
import { Router, type NextFunction, type Response } from "express";
import * as z from "zod";

import { requireRole } from "../../authorization.js";
import { DocumentRequirementConflictError, DocumentRequirementNotFoundError,
  ProductDocumentRequirementService, documentMimeTypes } from "./product-document-requirements.service.js";

const service = new ProductDocumentRequirementService();
export const productDocumentRequirementRoutes = Router();
productDocumentRequirementRoutes.use(requireRole("PLATFORM_ADMIN"));
const uuid = z.uuid();
const level = z.enum(["REQUIRED", "OPTIONAL", "NOT_REQUIRED"]);
const input = z.array(z.object({
  code: z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/),
  title: z.string().trim().min(2).max(160),
  scope: z.enum(["BOOKING", "PASSENGER"]),
  isRequired: z.boolean(),
  adultRequirement: level.optional(),
  childRequirement: level.optional(),
  infantRequirement: level.optional(),
  allowMultiple: z.boolean(),
  allowedMimeTypes: z.array(z.enum(documentMimeTypes)).min(1).max(4),
  maxSizeBytes: z.number().int().min(1).max(20 * 1024 * 1024),
  visibility: z.enum(["PARTNER_AND_PLATFORM", "PLATFORM_ONLY"]),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(1000),
}).strict()).max(30);

async function send(operation: Promise<unknown>, response: Response, next: NextFunction): Promise<void> {
  try { response.status(200).json({ data: await operation }); }
  catch (error) {
    if (error instanceof DocumentRequirementNotFoundError) response.status(404).json({ error: "PRODUCT_NOT_FOUND", message: error.message });
    else if (error instanceof DocumentRequirementConflictError) response.status(409).json({ error: "DOCUMENT_REQUIREMENT_CONFLICT", message: error.message });
    else next(error);
  }
}

productDocumentRequirementRoutes.get("/products/:productId/document-requirements", (request, response, next) => {
  const id = uuid.safeParse(request.params["productId"]);
  if (!id.success) { response.status(400).json(catalogValidation(undefined, "Select a valid tour before editing document requirements.")); return; }
  const locale = requestedBusinessLocale(request.query["locale"], request.headers.cookie);
  return send(service.list(id.data).then(rows => withBusinessLabel(rows, locale, "document-title", "title", "localizedTitle")), response, next);
});
productDocumentRequirementRoutes.put("/products/:productId/document-requirements", (request, response, next) => {
  const id = uuid.safeParse(request.params["productId"]);
  const parsed = input.safeParse(request.body);
  if (!id.success || !parsed.success) { response.status(400).json(catalogValidation(parsed.success ? undefined : parsed.error, "Select a valid tour before editing document requirements.")); return; }
  return send(service.replace(id.data, parsed.data), response, next);
});
import { requestedBusinessLocale, withBusinessLabel } from "../localization/business-labels.js";
