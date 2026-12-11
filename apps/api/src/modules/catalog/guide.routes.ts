import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { requireRole, type RequestSession } from "../../authorization.js";
import { database } from "../../database.js";
import { cursorQuerySchema, cursorResult } from "../../cursor-pagination.js";
import { GuideService, GuideConflictError } from "./guide.service.js";

export const guideRoutes = Router();
guideRoutes.use(requireRole("PLATFORM_ADMIN"));
const service = new GuideService();
const language = z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/);
const languages = z.array(language).min(1).max(50).transform((values) => [...new Set(values)]);
const reason = z.string().trim().max(1000).optional();
const fields = z.object({ name: z.string().trim().min(2).max(200), contact: z.string().trim().max(200).nullable(),
  languageCodes: languages, isActive: z.boolean(),
  notes: z.string().trim().max(10000).nullable(), reason }).strict();
const actor = (response: Response) => (response.locals["authSession"] as NonNullable<RequestSession>).user.id;
async function send(operation: Promise<unknown>, response: Response, next: NextFunction) {
  try { response.json({ data: await operation }); }
  catch (error) { if (error instanceof GuideConflictError) response.status(409).json({ error: "GUIDE_CONFLICT", message: error.message });
    else if((error as {code?:string}).code === "P2025")response.status(404).json({message:"The guide, tour or assignment was not found."});
    else if(["P2002","P2034"].includes((error as {code?:string}).code ?? ""))response.status(409).json({message:"The assignment changed. Reload and review the guide schedule."});else next(error); }
}
guideRoutes.get("/guides", async (request, response, next) => {
  const query = cursorQuerySchema.extend({ status: z.enum(["active", "inactive", "all"]).default("all"), selectedId: z.uuid().optional(), languageCode: language.optional() }).safeParse(request.query);
  if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  const { cursor, limit, search, status, paged } = query.data;
  const where = { ...(status !== "all" ? { isActive: status === "active" } : {}), ...(query.data.languageCode ? { languageCodes: { has: query.data.languageCode } } : {}), ...(search ? { OR: [
    { name: { contains: search, mode: "insensitive" as const } }, { contact: { contains: search, mode: "insensitive" as const } },
    { languageCodes: { has: search.toLowerCase() } },
  ] } : {}) };
  try {
    const [rows, total] = await Promise.all([
      database.guide.findMany({ where, orderBy: [{ name: "asc" }, { id: "asc" }], include: { absences: { orderBy: { startsAt: "asc" } } },
        ...(paged ? { take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) } : {}) }),
      paged ? database.guide.count({ where }) : Promise.resolve(0),
    ]);
    const selected = query.data.selectedId ? await database.guide.findUnique({ where: { id: query.data.selectedId }, include: { absences: { orderBy: { startsAt: "asc" } } } }) : null;
    response.json({ data: paged ? { ...cursorResult(rows, limit, total), selected } : rows });
  }
  catch (error) { next(error); }
});
guideRoutes.post("/guides", async (request, response, next) => {
  const input = fields.safeParse(request.body);
  if (!input.success) { response.status(400).json({ error: "VALIDATION_ERROR", message: "Check the guide details." }); return; }
  await send(service.saveGuide(null, input.data, actor(response)), response, next);
});
guideRoutes.patch("/guides/:id", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]), input = fields.safeParse(request.body);
  if (!id.success || !input.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  if (!await database.guide.findUnique({ where: { id: id.data }, select: { id: true } })) { response.sendStatus(404); return; }
  await send(service.saveGuide(id.data, input.data, actor(response)), response, next);
});
guideRoutes.post("/guides/:id/unavailability", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]), input = z.object({ startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }), reason }).strict().safeParse(request.body);
  if (!id.success || !input.success || new Date(input.data.startsAt) >= new Date(input.data.endsAt)) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  await send(service.absence(id.data, new Date(input.data.startsAt), new Date(input.data.endsAt), input.data.reason, actor(response)), response, next);
});
guideRoutes.post("/guides/:id/unavailability/:absenceId/remove", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]), absenceId = z.uuid().safeParse(request.params["absenceId"]), input = z.object({ reason }).strict().safeParse(request.body);
  if (!id.success || !absenceId.success || !input.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  await send(database.$transaction(async (tx) => {
    await tx.guide.update({ where: { id: id.data }, data: { updatedAt: new Date() } });
    const before = await tx.guideAbsence.findFirst({ where: { id: absenceId.data, guideId: id.data } });
    if (!before) throw new GuideConflictError("The unavailable period was not found.");
    await tx.guideAbsence.delete({ where: { id: before.id } });
    await tx.administrativeAuditEvent.create({ data: { actorId: actor(response), category: "CATALOG", entityType: "GUIDE", entityId: id.data,
      action: "GUIDE_UNAVAILABILITY_REMOVED", detail: JSON.stringify({ reason: input.data.reason || "Unavailable period removed", before }) } });
    return { removed: true };
  }), response, next);
});
guideRoutes.get("/guide-assignments", async (request, response, next) => {
  const filter = cursorQuerySchema.extend({ from: z.iso.date().optional(), to: z.iso.date().optional(), productId: z.uuid().optional(), guideId: z.uuid().optional(), languageCode: language.optional() })
    .refine((value) => !value.from || !value.to || value.from <= value.to).safeParse(request.query);
  if (!filter.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const where = {
    ...(filter.data.productId ? { productId: filter.data.productId } : {}), serviceDate: {
      gte: new Date(`${filter.data.from ?? new Date().toISOString().slice(0, 10)}T00:00:00Z`),
      ...(filter.data.to ? { lte: new Date(`${filter.data.to}T00:00:00Z`) } : {}),
    }, ...(filter.data.guideId ? { guideId: filter.data.guideId } : {}), ...(filter.data.languageCode ? { languageCode: filter.data.languageCode } : {}) };
    const [rows, total] = await Promise.all([
      database.guideAssignment.findMany({ where, include: { product: { select: { name: true } }, guide: { select: { name: true } } },
        orderBy: [{ serviceDate: "asc" }, { departureLocalTime: "asc" }, { id: "asc" }],
        take: filter.data.paged ? filter.data.limit + 1 : 1000, ...(filter.data.cursor ? { cursor: { id: filter.data.cursor }, skip: 1 } : {}) }),
      filter.data.paged ? database.guideAssignment.count({ where }) : Promise.resolve(0),
    ]);
    response.json({ data: filter.data.paged ? cursorResult(rows, filter.data.limit, total) : rows });
  }
  catch (error) { next(error); }
});
guideRoutes.post("/guide-assignments", async (request, response, next) => {
  const input = z.object({ productId: z.uuid(), serviceDate: z.iso.date(), departureLocalTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    languageCode: language, guideId: z.uuid(), reason }).strict().safeParse(request.body);
  if (!input.success) { response.status(400).json({ error: "VALIDATION_ERROR", message: "Check the tour, tour time slot, language and guide." }); return; }
  await send(service.assign(input.data, actor(response)), response, next);
});
guideRoutes.get("/guide-assignments/conflicts", async (request, response, next) => {
  const query = z.object({
    guideId: z.uuid(),
    productId: z.uuid(),
    serviceDate: z.iso.date(),
    departureLocalTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    excludeAssignmentId: z.uuid().optional(),
  }).safeParse(request.query);
  if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const result = await service.checkConflict(query.data);
    response.json({ data: result });
  } catch (error) { next(error); }
});
guideRoutes.post("/guide-assignments/copy-day", async (request, response, next) => {
  const input = z.object({
    fromServiceDate: z.iso.date(),
    toServiceDate: z.iso.date(),
    productId: z.uuid().optional(),
    reason,
  }).strict().safeParse(request.body);
  if (!input.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  await send(service.copyDay(input.data, actor(response)), response, next);
});
guideRoutes.post("/guide-assignments/repeat-weekly", async (request, response, next) => {
  const input = z.object({
    productId: z.uuid(),
    departureLocalTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    languageCode: language,
    guideId: z.uuid(),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    weekdays: z.array(z.number().int().min(0).max(6)),
    reason,
  }).strict()
    .refine((data) => data.endDate >= data.startDate, {
      message: "End date must be on or after start date.",
    })
    .refine((data) => {
      const startMs = new Date(`${data.startDate}T00:00:00Z`).getTime();
      const endMs = new Date(`${data.endDate}T00:00:00Z`).getTime();
      return (endMs - startMs) <= 366 * 86400000;
    }, {
      message: "Weekly schedule repeat range cannot exceed 366 days.",
    })
    .safeParse(request.body);
  if (!input.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  await send(service.repeatWeekly(input.data, actor(response)), response, next);
});
guideRoutes.get("/guide-assignments/overview", async (request, response, next) => {
  const query = z.object({ productId: z.uuid() }).safeParse(request.query);
  if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const result = await service.getScheduleOverview(query.data.productId);
    response.json({ data: result });
  } catch (error) { next(error); }
});
guideRoutes.post("/guide-assignments/schedule-rule", async (request, response, next) => {
  const input = z.object({
    productId: z.uuid(),
    languageCode: language,
    weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    specificDates: z.array(z.iso.date()).optional(),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
    unlimited: z.boolean().optional(),
    departureLocalTimes: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).optional(),
    reason,
  }).strict().refine((value) => !value.unlimited || (!value.endDate && !value.specificDates?.length && Boolean(value.weekdays?.length)), {
    message: "Choose weekdays without an end date for an unlimited schedule.",
  }).safeParse(request.body);
  if (!input.success) { response.status(400).json({ error: "VALIDATION_ERROR", message: "Check schedule rule details." }); return; }
  await send(service.applyScheduleRule(input.data, actor(response)), response, next);
});
guideRoutes.post("/guide-assignments/delete-schedule", async (request, response, next) => {
  const input = z.object({
    productId: z.uuid(),
    languageCode: language.optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    departureLocalTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    fromDate: z.iso.date().optional(),
    toDate: z.iso.date().optional(),
    specificDate: z.iso.date().optional(),
    reason,
  }).strict().safeParse(request.body);
  if (!input.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  await send(service.deleteSchedule(input.data, actor(response)), response, next);
});
guideRoutes.delete("/guide-assignments/:id", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]);
  if (!id.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  await send(service.deleteAssignment(id.data, actor(response)), response, next);
});
guideRoutes.get("/guide-assignments/coverage", async (request, response, next) => {
  const query = z.object({ productId: z.uuid(), serviceDate: z.iso.date() }).safeParse(request.query);
  if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const result = await service.getCoverage(query.data.productId, query.data.serviceDate);
    response.json({ data: result });
  } catch (error) { next(error); }
});
guideRoutes.get("/products/:id/guest-languages", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]);
  if (!id.success) { response.sendStatus(400); return; }
  try { const row = await database.product.findUnique({ where: { id: id.data }, select: { guestLanguageCodes: true, guideLanguageMode: true } });
    if (!row) { response.sendStatus(404); return; } response.json({ data: { languageCodes: row.guestLanguageCodes, guideLanguageMode: "NONE" } }); }
  catch (error) { next(error); }
});
guideRoutes.put("/products/:id/guest-languages", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]), input = z.object({
    languageCodes: languages,
    guideLanguageMode: z.literal("NONE").optional(),
    reason,
  }).strict().safeParse(request.body);
  if (!id.success || !input.success) { response.sendStatus(400); return; }
  await send(database.$transaction(async (tx) => {
    const before = await tx.product.update({ where: { id: id.data }, data: { updatedAt: new Date() } });
    if (await tx.booking.count({ where: { productId: id.data, guestLanguageCode: { notIn: input.data.languageCodes },
      capacityReservation: { status: { in: ["HELD", "CONFIRMED"] } }, OR: [{ serviceStartsAt: null }, { serviceStartsAt: { gt: new Date() } }] } })) {
      throw new GuideConflictError("A removed language still has upcoming bookings.");
    }
    const updateData: { guestLanguageCodes: string[]; guideLanguageMode?: string } = { guestLanguageCodes: input.data.languageCodes };
    if (input.data.guideLanguageMode) {
      updateData.guideLanguageMode = input.data.guideLanguageMode;
    }
    const after = await tx.product.update({ where: { id: id.data }, data: updateData });
    await tx.administrativeAuditEvent.create({ data: { actorId: actor(response), category: "CATALOG", entityType: "PRODUCT", entityId: id.data,
      action: "GUEST_LANGUAGES_UPDATED", detail: JSON.stringify({ reason: input.data.reason || "Guest languages updated", before: { languages: before.guestLanguageCodes, mode: before.guideLanguageMode }, after: { languages: after.guestLanguageCodes, mode: after.guideLanguageMode } }) } });
    return { languageCodes: after.guestLanguageCodes, guideLanguageMode: after.guideLanguageMode };
  }), response, next);
});
