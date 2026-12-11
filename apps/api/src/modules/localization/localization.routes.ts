import { Router, type Response } from "express";
import * as z from "zod";
import { database } from "../../database.js";
import { isLanguageCode, canonicalLanguageCode } from "@fourth-piramida/localization";

import { requireRole, resolveRequestSession, type RequestSession } from "../../authorization.js";
import { LocalizationError, LocalizationService } from "./localization.service.js";
import { exportTranslationPackage, importTranslationPackage, translationPackageSchema } from "./translation-package.service.js";

const service = new LocalizationService();
const codeSchema = z.string().refine(isLanguageCode).transform(canonicalLanguageCode);
const languageSchema = z.object({ code: codeSchema, name: z.string().trim().min(2).max(80),
  nativeName: z.string().trim().min(1).max(80), direction: z.enum(["LTR", "RTL"]) }).strict();
const updateSchema = languageSchema.omit({ code: true }).partial().extend({
  isEnabled: z.boolean().optional(), isDefault: z.boolean().optional(),
  requireBusinessContent: z.boolean().optional(),
}).strict();
const importSchema = z.object({ format: z.literal("fourth-piramida-ui-v1"), locale: codeSchema,
  messages: z.record(z.string().min(1).max(80), z.object({ source: z.string(),
    translation: z.string(), expectedValue: z.string().nullable().optional(), reviewedSource: z.boolean().optional() }).strict()) }).strict();

function invalid(response: Response): void {
  response.status(400).json({ error: "VALIDATION_ERROR", message: "The language request is invalid." });
}
function actor(response: Response): string {
  return (response.locals["authSession"] as NonNullable<RequestSession>).user.id;
}
async function send(operation: Promise<unknown>, response: Response, next: (error: unknown) => void, status = 200) {
  try { response.setHeader("cache-control", "private, no-store"); response.status(status).json({ data: await operation }); }
  catch (error) {
    if (error instanceof LocalizationError) response.status(error.status).json({ error: "LOCALIZATION_ERROR", message: error.message });
    else next(error);
  }
}

export const publicLocalizationRoutes = Router();
publicLocalizationRoutes.get(["/bootstrap", "/metadata"], async (request, response, next) => {
  const locale = request.query["locale"];
  const parsedLocale = locale === undefined ? null : codeSchema.safeParse(locale);
  if (parsedLocale && !parsedLocale.success) return invalid(response);
  try {
    const session = await resolveRequestSession(request);
    const rawCookie = request.headers.cookie?.split(";").map((part) => part.trim())
      .find((part) => part.startsWith("fp_locale="))?.slice("fp_locale=".length);
    let cookieLocale: string | null = null;
    try {
      const decoded = rawCookie ? decodeURIComponent(rawCookie) : null;
      const parsedCookie = decoded ? codeSchema.safeParse(decoded) : null;
      cookieLocale = parsedCookie?.success ? parsedCookie.data : null;
    } catch { /* Ignore a malformed preference cookie. */ }
    const selected = parsedLocale?.success ? parsedLocale.data : cookieLocale;
    return send(request.path === "/metadata" ? service.metadata(selected, session?.user.id ?? null) :
      service.bootstrap(selected, session?.user.id ?? null), response, next);
  } catch (error) { return next(error); }
});
publicLocalizationRoutes.get("/catalog", async (request, response, next) => {
  const parsed = z.object({ locale: codeSchema, version: z.string().regex(/^\d+-[a-f0-9]{16}$/).max(50) })
    .safeParse(request.query);
  if (!parsed.success) return invalid(response);
  try {
    const catalog = await service.messageCatalog(parsed.data.locale, parsed.data.version);
    response.setHeader("cache-control", "public, max-age=300, must-revalidate");
    response.json({ data: catalog });
  } catch (error) {
    response.setHeader("cache-control", "no-store");
    if (error instanceof LocalizationError) response.status(error.status).json({ error: "LOCALIZATION_ERROR", message: error.message });
    else next(error);
  }
});

export const preferenceLocalizationRoutes = Router();
preferenceLocalizationRoutes.use(requireRole("PLATFORM_ADMIN", "PARTNER_ADMIN"));
preferenceLocalizationRoutes.put("/", (request, response, next) => {
  const parsed = z.object({ locale: codeSchema }).strict().safeParse(request.body);
  if (!parsed.success) return invalid(response);
  return send(service.setPreference(actor(response), parsed.data.locale), response, next);
});

export const platformLocalizationRoutes = Router();
platformLocalizationRoutes.use(requireRole("PLATFORM_ADMIN"));
platformLocalizationRoutes.get("/", (_request, response, next) => send(service.languages(), response, next));
platformLocalizationRoutes.post("/", (request, response, next) => {
  const parsed = languageSchema.safeParse(request.body);
  if (!parsed.success) return invalid(response);
  return send(service.createLanguage(parsed.data, actor(response)), response, next, 201);
});
platformLocalizationRoutes.patch("/:code", (request, response, next) => {
  const code = codeSchema.safeParse(request.params["code"]);
  const parsed = updateSchema.safeParse(request.body);
  if (!code.success || !parsed.success || Object.keys(parsed.data).length === 0) return invalid(response);
  return send(service.updateLanguage(code.data, {
    ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
    ...(parsed.data.nativeName !== undefined ? { nativeName: parsed.data.nativeName } : {}),
    ...(parsed.data.direction !== undefined ? { direction: parsed.data.direction } : {}),
    ...(parsed.data.isEnabled !== undefined ? { isEnabled: parsed.data.isEnabled } : {}),
    ...(parsed.data.isDefault !== undefined ? { isDefault: parsed.data.isDefault } : {}),
    ...(parsed.data.requireBusinessContent !== undefined ? { requireBusinessContent: parsed.data.requireBusinessContent } : {}),
  }), response, next);
});
platformLocalizationRoutes.get("/:code/catalog", (request, response, next) => {
  const code = codeSchema.safeParse(request.params["code"]);
  const query = z.object({ search: z.string().max(200).default(""),
    missing: z.enum(["0", "1"]).default("0"), review: z.enum(["0", "1"]).default("0"),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(40) }).safeParse(request.query);
  if (!code.success || !query.success) return invalid(response);
  return send(service.catalogPageFor(code.data, { search: query.data.search,
    missingOnly: query.data.missing === "1", reviewOnly: query.data.review === "1", page: query.data.page,
    pageSize: query.data.pageSize }), response, next);
});
platformLocalizationRoutes.get("/:code/package", async (request, response, next) => {
  const code = codeSchema.safeParse(request.params["code"]);
  if (!code.success) return invalid(response);
  try {
    const value = await exportTranslationPackage(code.data);
    response.setHeader("cache-control", "private, no-store");
    response.setHeader("content-disposition", `attachment; filename="fourth-piramida-${code.data}-complete-translation.json"`);
    response.json(value);
  } catch (error) { if (error instanceof LocalizationError) response.status(error.status).json({ error: "LOCALIZATION_ERROR", message: error.message }); else next(error); }
});
platformLocalizationRoutes.post("/:code/package", (request, response, next) => {
  const code = codeSchema.safeParse(request.params["code"]), value = translationPackageSchema.safeParse(request.body);
  if (!code.success || !value.success || value.data.locale !== code.data) return invalid(response);
  return send(importTranslationPackage(value.data, actor(response)), response, next);
});
platformLocalizationRoutes.get("/:code/history", (request, response, next) => {
  const code = codeSchema.safeParse(request.params["code"]), key = z.string().min(1).max(80).safeParse(request.query["key"]);
  if (!code.success || !key.success) return invalid(response);
  return send(database.uiTranslationRevision.findMany({ where: { languageCode: code.data, key: key.data }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20, select: { id: true, previousValue: true, newValue: true, createdAt: true } }), response, next);
});
platformLocalizationRoutes.get("/:code/template", async (request, response, next) => {
  const code = codeSchema.safeParse(request.params["code"]);
  const query = z.object({ missing: z.enum(["0", "1"]).default("1"),
    limit: z.coerce.number().int().min(1).max(10000).default(200),
    all: z.enum(["0", "1"]).optional() }).safeParse(request.query);
  if (!code.success || !query.success) return invalid(response);
  try {
    const missingOnly = query.data.missing === "1";
    const all = query.data.all === "1" || (query.data.all === undefined && query.data.limit === 10000);
    const template = await service.template(code.data, {
      missingOnly, ...(all ? {} : { limit: query.data.limit }) });
    response.setHeader("cache-control", "private, no-store");
    const scope = all ? (missingOnly ? "all-missing" : "full-catalog") :
      (missingOnly ? `next-${query.data.limit}-missing` : `first-${query.data.limit}-catalog`);
    response.setHeader("content-disposition", `attachment; filename="fourth-piramida-${code.data}-${scope}.json"`);
    response.json(template);
  } catch (error) {
    if (error instanceof LocalizationError) response.status(error.status).json({ error: "LOCALIZATION_ERROR", message: error.message });
    else next(error);
  }
});
platformLocalizationRoutes.put("/:code/translations/:key", (request, response, next) => {
  const code = codeSchema.safeParse(request.params["code"]);
  const key = z.string().min(1).max(80).safeParse(request.params["key"]);
  const parsed = z.object({ value: z.string().trim().min(1).max(10000), expectedValue: z.string().nullable().optional(), reviewedSource: z.boolean().optional() }).strict().safeParse(request.body);
  if (!code.success || !key.success || !parsed.success) return invalid(response);
  return send(service.saveTranslation(code.data, key.data, parsed.data.value, actor(response), parsed.data.expectedValue, parsed.data.reviewedSource), response, next);
});
platformLocalizationRoutes.post("/:code/import", (request, response, next) => {
  const code = codeSchema.safeParse(request.params["code"]);
  const parsed = importSchema.safeParse(request.body);
  if (!code.success || !parsed.success || code.data !== parsed.data.locale) return invalid(response);
  return send(service.importJson(parsed.data, actor(response)), response, next);
});
