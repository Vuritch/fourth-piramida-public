import { Router, type Response, type NextFunction } from "express";
import { z } from "zod";
import { requireRole, type RequestSession } from "../../authorization.js";
import { ProductExtraServiceService, extraServiceInput, extraPartnerPricesInput } from "./product-extra-services.service.js";
import { ProductOptionConflictError, ProductOptionNotFoundError } from "./product-options.service.js";
import { isBookingSerializationConflict } from "../bookings/booking-amendment-state.js";
import { businessLabels, requestedBusinessLocale } from "../localization/business-labels.js";

const service = new ProductExtraServiceService();
export const productExtraServiceRoutes = Router();
productExtraServiceRoutes.use(requireRole("PLATFORM_ADMIN"));
async function send(operation: Promise<unknown>, response: Response, next: NextFunction, status = 200) {
  try { response.status(status).json({ data: await operation }); }
  catch (error) {
    if (error instanceof ProductOptionNotFoundError) response.status(404).json({ error: "CATALOG_NOT_FOUND", message: error.message });
    else if (error instanceof ProductOptionConflictError || isBookingSerializationConflict(error)) response.status(409).json({ error: "CATALOG_CONFLICT", message: error instanceof Error ? error.message : "Extra service changed. Reload and retry." });
    else next(error);
  }
}
const invalid = (response: Response, message = "Enter a service name, nonnegative USD price, valid pricing unit and whole-number quantity limits.") => response.status(400).json({ error: "VALIDATION_ERROR", message });
productExtraServiceRoutes.get("/products/:productId/extra-services", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]);
  if (!id.success) return invalid(response);
  response.setHeader("cache-control", "no-store");
  const locale = requestedBusinessLocale(request.query["locale"], request.headers.cookie);
  return send(service.list(id.data).then(async rows => {
    if (!locale) return rows;
    const t = await businessLabels(locale, { "option-choice": rows.map(row => row.label),
      "extra-service-description": rows.map(row => row.description) });
    return rows.map(row => ({ ...row, localizedLabel: t("option-choice", row.label),
      localizedDescription: row.description ? t("extra-service-description", row.description) : null }));
  }), response, next);
});
productExtraServiceRoutes.post("/products/:productId/extra-services", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]), body = extraServiceInput.safeParse(request.body);
  if (!id.success || !body.success) return invalid(response, !body.success ? body.error.issues[0]?.message : undefined);
  return send(service.save(id.data, null, body.data, (response.locals["authSession"] as NonNullable<RequestSession>).user.id), response, next, 201);
});
productExtraServiceRoutes.put("/products/:productId/extra-services/:choiceId", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]), choice = z.uuid().safeParse(request.params["choiceId"]);
  const wrapper = z.object({ version: z.number().int().min(0), service: extraServiceInput }).strict().safeParse(request.body);
  if (!id.success || !choice.success || !wrapper.success) return invalid(response, !wrapper.success ? wrapper.error.issues[0]?.message : undefined);
  return send(service.save(id.data, choice.data, wrapper.data.service, (response.locals["authSession"] as NonNullable<RequestSession>).user.id, wrapper.data.version), response, next);
});
productExtraServiceRoutes.delete("/products/:productId/extra-services/:choiceId", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]), choice = z.uuid().safeParse(request.params["choiceId"]);
  const body = z.object({ version: z.number().int().min(0) }).strict().safeParse(request.body);
  if (!id.success || !choice.success || !body.success) return invalid(response);
  return send(service.deactivate(id.data, choice.data, body.data.version, (response.locals["authSession"] as NonNullable<RequestSession>).user.id), response, next);
});
productExtraServiceRoutes.put("/products/:productId/extra-services/:choiceId/partner-prices/:partnerCompanyId", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]), choice = z.uuid().safeParse(request.params["choiceId"]),
    partner = z.uuid().safeParse(request.params["partnerCompanyId"]), body = extraPartnerPricesInput.safeParse(request.body);
  if (!id.success || !choice.success || !partner.success || !body.success) return invalid(response);
  return send(service.setPartnerPrices(id.data, choice.data, partner.data, body.data,
    (response.locals["authSession"] as NonNullable<RequestSession>).user.id), response, next);
});
