import { recordAudit } from "../audit/audit-recording.js";
import * as z from "zod";
import { database, databaseSchemaSql } from "../../database.js";
import { buildRuntimeCatalog, invalidateLocalization, LocalizationError, LocalizationService, lockLanguage, writeUiTranslations } from "./localization.service.js";

const contentSchema = z.object({ name: z.string().max(200), shortDescription: z.string().max(500).nullable(),
  pickupInformation: z.string().max(10000).nullable(), cancellationCopy: z.string().max(10000).nullable(),
  highlights: z.array(z.string().max(10000)).max(200), included: z.array(z.string().max(10000)).max(200), notIncluded: z.array(z.string().max(10000)).max(200) }).strict();
const expectedDate = z.string().datetime().nullable();
export const translationPackageSchema = z.object({ format: z.literal("fourth-piramida-localization-v2"), locale: z.string(),
  messages: z.record(z.string().max(80), z.object({ source: z.string().max(10000), translation: z.string().max(10000), expectedValue: z.string().nullable().optional(), reviewedSource: z.boolean().optional() }).strict()),
  products: z.record(z.uuid(), z.object({ source: contentSchema, translation: contentSchema, expectedUpdatedAt: expectedDate }).strict()),
  categories: z.record(z.uuid(), z.object({ source: z.object({ name: z.string().max(120) }).strict(), translation: z.object({ name: z.string().max(120) }).strict(), expectedUpdatedAt: expectedDate }).strict()),
}).strict();
type Content = z.infer<typeof contentSchema>;
export type TranslationPackage = z.infer<typeof translationPackageSchema>;
function content(row: Partial<Content> | undefined, fallback = ""): Content {
  return { name: row?.name ?? fallback, shortDescription: row?.shortDescription ?? null, pickupInformation: row?.pickupInformation ?? null, cancellationCopy: row?.cancellationCopy ?? null,
    highlights: row?.highlights ?? [], included: row?.included ?? [], notIncluded: row?.notIncluded ?? [] };
}
function matchingPlaceholders(source: string, translation: string) {
  const placeholders = (value: string) => [...value.matchAll(/\{([A-Za-z][\w]*)\}/g)].map(match => match[1]).sort().join("|");
  if (placeholders(source) !== placeholders(translation)) throw new LocalizationError("Keep all source placeholders unchanged in tour content translations.");
}
const sourceConflict = () => new LocalizationError("Tour content changed since this file was downloaded. Download a current package and review your changes.", 409);
const editConflict = () => new LocalizationError("A content translation changed since this file was downloaded. Download a current package and review your changes.", 409);

export async function exportTranslationPackage(locale: string): Promise<TranslationPackage> {
  const service = new LocalizationService(), catalog = await service.catalogFor(locale);
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  const [products, categories] = await Promise.all([
    database.product.findMany({ where: { status: { not: "ARCHIVED" } },
      select: { id: true, name: true, translations: { where: { locale: { in: [source.code, locale] } } } } }),
    database.productCategory.findMany({ select: { id: true, name: true, translations: { where: { locale: { in: [source.code, locale] } } } } }),
  ]);
  return { format: "fourth-piramida-localization-v2", locale,
    messages: Object.fromEntries(catalog.entries.map(entry => [entry.id, { source: entry.source, translation: entry.translation ?? "", expectedValue: entry.expectedValue,
      ...(entry.reviewedSource ? { reviewedSource: true } : {}) }])),
    products: Object.fromEntries(products.map(row => { const target = row.translations.find(item => item.locale === locale); return [row.id, { source: content(row.translations.find(item => item.locale === source.code), row.name), translation: content(target), expectedUpdatedAt: target?.updatedAt.toISOString() ?? null }]; })),
    categories: Object.fromEntries(categories.map(row => { const target = row.translations.find(item => item.locale === locale); return [row.id, { source: { name: row.translations.find(item => item.locale === source.code)?.name ?? row.name }, translation: { name: target?.name ?? "" }, expectedUpdatedAt: target?.updatedAt.toISOString() ?? null }]; })),
  };
}

export async function importTranslationPackage(input: TranslationPackage, actorId: string) {
  if (Object.keys(input.products).length + Object.keys(input.categories).length > 10000) throw new LocalizationError("The translation file contains too many content records.");
  let result;
  try { result = await database.$transaction(async tx => {
    await lockLanguage(tx, input.locale);
    const language = await tx.platformLanguage.findUnique({ where: { code: input.locale } });
    if (!language) throw new LocalizationError("Language not found.", 404);
    if (language.isSource) throw new LocalizationError("Translate content into a target language rather than replacing the source language.");
    const source = await tx.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
    // Use the content editor's parent-first lock order for coherent source,
    // target and publication checks, including updates from another language.
    const productIds = Object.keys(input.products), categoryIds = Object.keys(input.categories);
    if (categoryIds.length) {
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_categories WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, categoryIds);
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_category_translations WHERE category_id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, categoryIds);
    }
    if (productIds.length) {
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.products WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, productIds);
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_translations WHERE product_id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, productIds);
    }
    const [products, categories] = await Promise.all([
      tx.product.findMany({ where: { id: { in: Object.keys(input.products) } }, include: { translations: { where: { locale: { in: [source.code, input.locale] } } } } }),
      tx.productCategory.findMany({ where: { id: { in: Object.keys(input.categories) } }, include: { translations: { where: { locale: { in: [source.code, input.locale] } } } } }),
    ]);
    if (products.length !== Object.keys(input.products).length || categories.length !== Object.keys(input.categories).length) throw sourceConflict();
    let importedContent = 0;
    for (const row of products) {
      const proposed = input.products[row.id]!;
      const original = content(row.translations.find(item => item.locale === source.code), row.name);
      if (JSON.stringify(original) !== JSON.stringify(proposed.source)) throw sourceConflict();
      const target = row.translations.find(item => item.locale === input.locale), current = content(target);
      const value = proposed.translation;
      // Empty sections can be translated in a later batch; never invent a translated name.
      if (!value.name.trim() || JSON.stringify(current) === JSON.stringify(value)) continue;
      if (row.status === "ARCHIVED") throw new LocalizationError("Restore the archived tour before updating its translations.", 409);
      if ((target?.updatedAt.toISOString() ?? null) !== proposed.expectedUpdatedAt) throw editConflict();
      for (const key of ["name", "shortDescription", "pickupInformation", "cancellationCopy"] as const) if (value[key]?.trim()) matchingPlaceholders(original[key] ?? "", value[key]!);
      for (const key of ["highlights", "included", "notIncluded"] as const) {
        if (value[key].length && value[key].length !== original[key].length) throw new LocalizationError("Keep the same number of tour content list items as the source.");
        value[key].forEach((item, index) => matchingPlaceholders(original[key][index] ?? "", item));
      }
      if (target) await tx.productTranslation.update({ where: { id: target.id, updatedAt: target.updatedAt }, data: value });
      else await tx.productTranslation.create({ data: { ...value, productId: row.id, locale: input.locale } });
      await recordAudit(tx,{category:"LOCALIZATION",entityType:"PRODUCT",entityId:row.id,actorId,action:"PRODUCT_TRANSLATION_CHANGED",before:target?content(target):null,after:value,context:{languageCode:input.locale}});
      importedContent++;
    }
    for (const row of categories) {
      const proposed = input.categories[row.id]!, target = row.translations.find(item => item.locale === input.locale);
      const sourceName = row.translations.find(item => item.locale === source.code)?.name ?? row.name;
      if (sourceName !== proposed.source.name) throw sourceConflict();
      if (!proposed.translation.name.trim() || proposed.translation.name === target?.name) continue;
      if ((target?.updatedAt.toISOString() ?? null) !== proposed.expectedUpdatedAt) throw editConflict();
      matchingPlaceholders(sourceName, proposed.translation.name);
      if (target) await tx.productCategoryTranslation.update({ where: { id: target.id, updatedAt: target.updatedAt }, data: { name: proposed.translation.name } });
      else await tx.productCategoryTranslation.create({ data: { name: proposed.translation.name, categoryId: row.id, locale: input.locale } });
      await recordAudit(tx,{category:"LOCALIZATION",entityType:"CATEGORY",entityId:row.id,actorId,action:"CATEGORY_TRANSLATION_CHANGED",before:target?{name:target.name}:null,after:{name:proposed.translation.name},context:{languageCode:input.locale}});
      importedContent++;
    }
    const saved = await writeUiTranslations(tx, { format: "fourth-piramida-ui-v1", locale: input.locale, messages: input.messages }, actorId, await buildRuntimeCatalog(tx));
    return { ...saved, importedContent };
  }, { timeout: 120000 }); } catch (error) {
    if (error && typeof error === "object" && "code" in error && ["P2002", "P2025"].includes(String(error.code))) throw editConflict();
    throw error;
  }
  invalidateLocalization();
  const catalog = await new LocalizationService().catalogFor(input.locale);
  return { ...result, missing: catalog.total - catalog.ready, total: catalog.total, businessCoverage: catalog.businessCoverage };
}
