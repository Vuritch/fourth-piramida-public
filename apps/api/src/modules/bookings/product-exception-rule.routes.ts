import { Router, type NextFunction, type Response } from "express";
import * as z from "zod";
import { exceptionRuleInputProblem, productExceptionRulesInput } from "./product-exception-rule-input.js";

import { requireRole, type RequestSession } from "../../authorization.js";
import { ProductExceptionRuleConflictError, ProductExceptionRuleNotFoundError,
  ProductExceptionRuleService } from "./product-exception-rule.service.js";

export const productExceptionRuleRoutes = Router();
productExceptionRuleRoutes.use(requireRole("PLATFORM_ADMIN"));
const service = new ProductExceptionRuleService();

async function send(operation: Promise<unknown>, response: Response, next: NextFunction) {
  try { response.json({ data: await operation }); }
  catch (error) {
    if (error instanceof ProductExceptionRuleNotFoundError) response.status(404).json({ error: "PRODUCT_NOT_FOUND", message: error.message });
    else if (error instanceof ProductExceptionRuleConflictError) response.status(409).json({ error: "EXCEPTION_RULE_CONFLICT", message: error.message });
    else next(error);
  }
}

productExceptionRuleRoutes.get("/products/:productId/exception-rules", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]);
  if (!id.success) return response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid product ID." });
  return send(service.list(id.data), response, next);
});

productExceptionRuleRoutes.get("/products/:productId/exception-rules/history", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]);
  const query = z.object({ paged: z.literal("1").optional(), cursor: z.uuid().optional() }).strict().safeParse(request.query);
  if (!id.success || !query.success) return response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid product history request." });
  return send(query.data.paged ? service.historyPage(id.data, query.data.cursor ?? null) : service.history(id.data), response, next);
});

productExceptionRuleRoutes.put("/products/:productId/exception-rules", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]);
  const body = productExceptionRulesInput.safeParse(request.body);
  const session = response.locals["authSession"] as RequestSession;
  if (!id.success) return response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid product ID." });
  if (!session?.user.id) return response.status(401).json({ error: "SESSION_EXPIRED", message: "Your session has expired. Sign in again to continue." });
  if (!body.success) return response.status(400).json({ error: "VALIDATION_ERROR", ...exceptionRuleInputProblem(body.error) });
  return send(service.replace(id.data, body.data.rules, session.user.id), response, next);
});
