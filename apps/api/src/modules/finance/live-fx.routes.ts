import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { requireRole, type RequestSession } from "../../authorization.js";
import { database } from "../../database.js";
import { cursorQuerySchema, cursorResult } from "../../cursor-pagination.js";
import { env } from "../../env.js";
import { LiveFxService } from "./live-fx.service.js";
import { LiveFxUnavailableError } from "./live-fx.provider.js";

export const liveFxRoutes = Router(); liveFxRoutes.use(requireRole("PLATFORM_ADMIN"));
const service = new LiveFxService();
async function send(operation: Promise<unknown>, response: Response, next: NextFunction) {
  try { response.json({ data: await operation }); }
  catch (error) { if (error instanceof LiveFxUnavailableError) response.status(503).json({ error: "LIVE_FX_UNAVAILABLE", message: error.message }); else next(error); }
}
liveFxRoutes.get("/live-fx", (_request, response, next) => send((async () => ({ provider: env.FX_PROVIDER,
  maxAgeHours: env.FX_MAX_AGE_HOURS, overrideHours: 24, currencies: await service.current() }))(), response, next));
liveFxRoutes.get("/live-fx/:code/history", (request, response, next) => {
  const code = z.enum(["EUR", "GBP", "EGP"]).safeParse(request.params["code"]);
  const query = cursorQuerySchema.safeParse(request.query);
  if (!code.success || !query.success) { response.sendStatus(400); return; }
  return send((async () => {
    const rows = await database.liveFxObservation.findMany({ where: { quoteCurrencyCode: code.data }, orderBy: [{ rateTimestamp: "desc" }, { id: "desc" }], take: query.data.paged ? query.data.limit + 1 : 100, ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}) });
    return query.data.paged ? cursorResult(rows, query.data.limit) : rows;
  })(), response, next);
});
liveFxRoutes.post("/live-fx/refresh", (_request, response, next) => send(service.refresh(new Date(), true), response, next));
liveFxRoutes.post("/live-fx/:code/override", (request, response, next) => {
  const code = z.enum(["EUR", "GBP", "EGP"]).safeParse(request.params["code"]);
  const input = z.object({ unitsPerUsd: z.string().regex(/^\d{1,10}(?:\.\d{1,8})?$/), reason: z.string().trim().min(10).max(1000) }).strict().safeParse(request.body);
  if (!code.success || !input.success) { response.status(400).json({ error: "VALIDATION_ERROR", message: "Enter a positive FX rate and an override reason." }); return; }
  return send(service.override(code.data, input.data.unitsPerUsd, input.data.reason, (response.locals["authSession"] as NonNullable<RequestSession>).user.id), response, next);
});
