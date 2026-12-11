import { Router, type NextFunction, type Response } from "express";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";
import { database } from "../../database.js";

const mode = z.enum(["DISABLED", "OPTIONAL", "REQUIRED"]);
const fields = z.object({
  passengerNameMode: mode,
  nationalityMode: mode,
  birthDateMode: mode,
  identityNumberMode: mode,
  identityExpiryMode: mode,
}).strict();
const update = fields.extend({ reason: z.string().trim().max(500).optional() });
const select = { passengerNameMode: true, nationalityMode: true, birthDateMode: true,
  identityNumberMode: true, identityExpiryMode: true } as const;
class PolicyError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export const productPassengerFieldRoutes = Router();
productPassengerFieldRoutes.use(requireRole("PLATFORM_ADMIN"));

function invalid(response: Response) {
  response.status(400).json({ error: "VALIDATION_ERROR", message: "Passenger field policy is invalid." });
}

async function send(operation: Promise<unknown>, response: Response, next: NextFunction) {
  try { response.status(200).json({ data: await operation }); }
  catch (error) {
    if (error instanceof PolicyError) response.status(error.status).json({ error: "PASSENGER_POLICY_CONFLICT", message: error.message });
    else next(error);
  }
}

productPassengerFieldRoutes.get("/products/:productId/passenger-fields", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]);
  if (!id.success) return invalid(response);
  return send((async () => {
    const product = await database.product.findUnique({ where: { id: id.data }, select });
    if (!product) throw new PolicyError("The product was not found.", 404);
    return { policy: product, history: await database.productPassengerPolicyEvent.findMany({
      where: { productId: id.data }, orderBy: { createdAt: "desc" }, take: 20 }) };
  })(), response, next);
});

productPassengerFieldRoutes.put("/products/:productId/passenger-fields", (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]);
  const parsed = update.safeParse(request.body);
  const actor = (response.locals["authSession"] as RequestSession | undefined)?.user.id;
  if (!id.success || !parsed.success || !actor) return invalid(response);
  const { reason, ...policy } = parsed.data;
  return send(database.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: id.data }, select: { ...select, status: true } });
    if (!product) throw new PolicyError("The product was not found.", 404);
    const { status: _status, ...before } = product;
    if (JSON.stringify(before) === JSON.stringify(policy)) return { policy: before, unchanged: true };
    const detailedDraft = await tx.booking.findFirst({ where: {
      productId: id.data, businessRulesVersion: { lt: 2 }, approvalStatus: { in: ["DRAFT", "CHANGES_REQUESTED"] },
      passengers: { not: [] } }, select: { id: true } });
    if (detailedDraft) throw new PolicyError("Clear individual details from active drafts before changing this policy.", 409);
    await tx.product.update({ where: { id: id.data }, data: policy });
    await tx.productPassengerPolicyEvent.create({ data: {
      productId: id.data, actorId: actor, before, after: policy, reason: reason || "Passenger policy updated" } });
    return { policy, unchanged: false };
  }), response, next);
});
