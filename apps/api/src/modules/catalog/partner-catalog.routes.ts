import { catalogTourGallery } from "./tour-gallery.js";
import { Router } from "express";
import * as z from "zod";

import { requireRole } from "../../authorization.js";
import { database } from "../../database.js";
import { defaultLanguageCode } from "../localization/default-language.js";
import {
  requirePartnerOperationalAccess,
} from "../partner-workspace/partner-company-access.middleware.js";
import { PartnerCompanyAccessService, type PartnerCompanyAccessView } from "../partner-workspace/partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "../partner-workspace/prisma-partner-company-context.repository.js";

import { PrismaPartnerCatalogRepository, partnerCatalogFilterWhere } from "./prisma-partner-catalog.repository.js";
import { PartnerCatalogService } from "./partner-catalog.service.js";
import { productContentLocaleSchema } from "./product-content.schemas.js";
import { partnerProductAccessWhere } from "./product-partner-access.js";
import { LocalizationService } from "../localization/localization.service.js";
import { localeCandidates } from "@fourth-piramida/localization";

const access = new PartnerCompanyAccessService(new PrismaPartnerCompanyContextRepository());
const catalog = new PartnerCatalogService(new PrismaPartnerCatalogRepository());
const localization = new LocalizationService();

export const partnerCatalogRoutes = Router();
partnerCatalogRoutes.use(requireRole("PARTNER_ADMIN"));
partnerCatalogRoutes.use(requirePartnerOperationalAccess(access));

partnerCatalogRoutes.get("/lookup", async (request, response, next) => {
  try {
    const parsed = productContentLocaleSchema.safeParse(request.query["locale"] ?? await defaultLanguageCode());
    if (!parsed.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
    const { locale, defaultLocale } = await localization.metadata(parsed.data, null);
    const locales = [...new Set([...localeCandidates(locale), defaultLocale, "en"])];
    const page = z.object({ search: z.string().trim().max(100).optional(), cursor: z.uuid().optional(),
      selectedId: z.uuid().optional(), selectedOnly: z.literal("1").optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50) })
      .refine((value) => !value.selectedOnly || Boolean(value.selectedId)).safeParse(request.query);
    if (!page.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
    const partner = response.locals["partnerAccess"] as PartnerCompanyAccessView;
    const serviceDate = z.iso.date().optional().safeParse(request.query["serviceDate"]);
    if (!serviceDate.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
    const accessWhere = partnerProductAccessWhere(partner.partnerCompanyId,
      serviceDate.data ? new Date(`${serviceDate.data}T00:00:00Z`) : undefined);
    const where = { ...accessWhere, status: "PUBLISHED" as const, category: { isActive: true },
      ...(page.data.search ? { OR: [
        { name: { contains: page.data.search, mode: "insensitive" as const } },
        { code: { contains: page.data.search, mode: "insensitive" as const } },
        { translations: { some: { locale: { in: locales }, name: { contains: page.data.search, mode: "insensitive" as const } } } },
      ] } : {}) };
    const select = { id: true, name: true, translations: { where: { locale: { in: locales } },
      select: { name: true, locale: true } } } as const;
    const view = (row: { id: string; name: string; translations: readonly { name: string; locale: string }[] }) =>
      ({ id: row.id, name: locales.map(code => row.translations.find(item => item.locale === code)?.name).find(Boolean) ?? row.name });
    // Booking editors need only their fixed tour, without fetching or counting a catalog page.
    if (page.data.selectedOnly && page.data.selectedId) {
      const selected = await database.product.findFirst({ where: { id: page.data.selectedId,
        ...accessWhere, status: "PUBLISHED", category: { isActive: true } }, select });
      const item = selected ? view(selected) : null;
      response.json({ data: { items: item ? [item] : [], selected: item,
        total: item ? 1 : 0, nextCursor: null } });
      return;
    }
    const rows = await database.product.findMany({
      where, select,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      ...(request.query["paged"] === "1" ? { take: page.data.limit + 1,
        ...(page.data.cursor ? { cursor: { id: page.data.cursor }, skip: 1 } : {}) } : { take: 100 }),
    });
    if (request.query["paged"] !== "1") { response.json({ data: rows.map(view) }); return; }
    const [total, selected] = await Promise.all([database.product.count({ where }),
      page.data.selectedId ? database.product.findFirst({ where: { id: page.data.selectedId,
        ...accessWhere, status: "PUBLISHED", category: { isActive: true } }, select }) : null]);
    const items = rows.slice(0, page.data.limit).map(view);
    response.json({ data: { items, total, selected: selected ? view(selected) : null,
      nextCursor: rows.length > page.data.limit ? items.at(-1)?.id ?? null : null } });
  } catch (error) { next(error); }
});

partnerCatalogRoutes.get("/:productId/gallery", async (request, response, next) => {
  try {
    const productId = z.uuid().safeParse(request.params["productId"]);
    const preferredLocale = productContentLocaleSchema.safeParse(request.query["locale"] ?? await defaultLanguageCode());
    if (!productId.success || !preferredLocale.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
    const partner = response.locals["partnerAccess"] as PartnerCompanyAccessView;
    const where = { id: productId.data, status: "PUBLISHED" as const, category: { isActive: true },
      ...partnerProductAccessWhere(partner.partnerCompanyId) };
    if (!await database.product.findFirst({ where, select: { id: true } })) {
      response.status(404).json({ message: "Tour not found." }); return;
    }
    const { locale } = await localization.metadata(preferredLocale.data, null);
    response.setHeader("cache-control", "private, no-store").json({ data: await catalogTourGallery(where, locale) });
  } catch (error) { next(error); }
});

partnerCatalogRoutes.get("/categories", async (request, response, next) => {
  try {
    const parsed = productContentLocaleSchema.safeParse(request.query["locale"] ?? await defaultLanguageCode());
    if (!parsed.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
    const { locale, defaultLocale } = await localization.metadata(parsed.data, null);
    const locales = [...new Set([...localeCandidates(locale), defaultLocale, "en"])];
    const partner = response.locals["partnerAccess"] as PartnerCompanyAccessView;
    const rows = await database.productCategory.findMany({ where: { isActive: true,
      products: { some: { status: "PUBLISHED", ...partnerProductAccessWhere(partner.partnerCompanyId) } } },
      select: { code: true, name: true, translations: { where: { locale: { in: locales } },
        select: { name: true, locale: true } } }, orderBy: { name: "asc" } });
    response.json({ data: rows.map((row) => ({ code: row.code,
      name: locales.map(code => row.translations.find(item => item.locale === code)?.name).find(Boolean) ?? row.name })) });
  } catch (error) { next(error); }
});

partnerCatalogRoutes.get("/", async (request, response, next) => {
  const partner = response.locals["partnerAccess"] as PartnerCompanyAccessView | undefined;
  if (!partner) {
    response.status(401).json({ error: "UNAUTHENTICATED", message: "Authentication is required." });
    return;
  }

  try {
    const parsed = productContentLocaleSchema.safeParse(request.query["locale"] ?? await defaultLanguageCode());
    if (!parsed.success) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "The requested language is invalid." });
      return;
    }
    const { languages, defaultLocale } = await localization.metadata(null, null);
    const language = localeCandidates(parsed.data).map(code => languages.find(item => item.code === code)).find(item => item !== undefined);
    if (!language?.isEnabled) {
      response.status(400).json({ error: "UNKNOWN_LANGUAGE", message: "The requested language is unavailable." });
      return;
    }
    if (request.query["paged"] === "1") {
      const size = Number(request.query["pageSize"] ?? 24);
      const cursor = typeof request.query["cursor"] === "string" ? request.query["cursor"] : undefined;
      const search = typeof request.query["search"] === "string" ? request.query["search"].trim() : "";
      const category = typeof request.query["category"] === "string" ? request.query["category"].trim() : "";
      const filters = z.object({ city: z.string().trim().max(100).optional(), duration: z.enum(["UP_TO_2H", "2_TO_4H", "4H_PLUS"]).optional() })
        .safeParse({ city: request.query["city"], duration: request.query["duration"] });
      if (!Number.isInteger(size) || size < 1 || size > 50 || !filters.success ||
        cursor && !z.uuid().safeParse(cursor).success || search.length > 100 || category.length > 50) {
        response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid catalog page." }); return;
      }
      const where = { ...partnerProductAccessWhere(partner.partnerCompanyId), status: "PUBLISHED" as const, category: { isActive: true,
        ...(category ? { code: category } : {}) },
        ...(search ? { OR: [
          { code: { contains: search, mode: "insensitive" as const } },
          { name: { contains: search, mode: "insensitive" as const } },
          { serviceLocation: { contains: search, mode: "insensitive" as const } },
          { translations: { some: { locale: { in: [...localeCandidates(language.code), defaultLocale, "en"] }, name: { contains: search, mode: "insensitive" as const } } } },
        ] } : {}), ...partnerCatalogFilterWhere(filters.data) };
      const [items, total] = await Promise.all([
        catalog.list(partner.partnerCompanyId, language.code,
          { ...(cursor ? { cursor } : {}), pageSize: size + 1, search, category, ...filters.data }),
        database.product.count({ where }),
      ]);
      const hasMore = items.length > size;
      response.json({ data: { items: items.slice(0, size), total,
        nextCursor: hasMore ? items[size - 1]?.id ?? null : null } });
      return;
    }
    response.status(200).json({ data: await catalog.list(partner.partnerCompanyId, language.code, { pageSize: 100 }) });
  } catch (error) {
    next(error);
  }
});
