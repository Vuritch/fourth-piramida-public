import { recordAudit } from "../audit/audit-recording.js";
import { database, databaseSchemaSql } from "../../database.js";
import { ConcurrentMutationError } from "../../mutation-context.js";
import { defaultLanguageCode } from "../localization/default-language.js";
import { ProductContentNotFoundError } from "./product-content.service.js";

import type { ProductStatus } from "./product-catalog.repository.js";
import type {
  CategoryTranslationRecord,
  ProductContentRepository,
  ProductTranslationInput,
  ProductTranslationRecord,
} from "./product-content.repository.js";

type ProductTranslationShape = Readonly<{
  locale: string;
  name: string;
  shortDescription: string | null;
  highlights: string[];
  included: string[];
  notIncluded: string[];
  pickupInformation: string | null;
  cancellationCopy: string | null;
  updatedAt: Date;
}>;

function mapProductTranslation(row: ProductTranslationShape): ProductTranslationRecord {
  return {
    locale: row.locale,
    name: row.name,
    shortDescription: row.shortDescription,
    highlights: row.highlights,
    included: row.included,
    notIncluded: row.notIncluded,
    pickupInformation: row.pickupInformation,
    cancellationCopy: row.cancellationCopy,
    updatedAt: row.updatedAt,
  };
}

export class PrismaProductContentRepository implements ProductContentRepository {
  async findProductStatus(productId: string): Promise<ProductStatus | null> {
    const product = await database.product.findUnique({
      where: { id: productId },
      select: { status: true },
    });
    return product?.status ?? null;
  }

  async findCategory(categoryId: string): Promise<boolean> {
    const category = await database.productCategory.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    return category !== null;
  }

  async listProductTranslations(productId: string): Promise<readonly ProductTranslationRecord[]> {
    const rows = await database.productTranslation.findMany({
      where: { productId },
      orderBy: { locale: "asc" },
    });
    return rows.map(mapProductTranslation);
  }

  async listCategoryTranslations(categoryId: string): Promise<readonly CategoryTranslationRecord[]> {
    return database.productCategoryTranslation.findMany({
      where: { categoryId },
      orderBy: { locale: "asc" },
      select: { locale: true, name: true, updatedAt: true },
    });
  }

  async upsertProductTranslation(
    productId: string,
    locale: string,
    input: ProductTranslationInput,
  ): Promise<ProductTranslationRecord> {
    const defaultLocale = await defaultLanguageCode();
    const { expectedUpdatedAt, expectedProductUpdatedAt, expectedContent, ...values } = input;
    const content = {
      ...values,
      highlights: [...input.highlights],
      included: [...input.included],
      notIncluded: [...input.notIncluded],
    };
    const row = await database.$transaction(async (transaction) => {
      const rows = await transaction.$queryRawUnsafe<{ status: ProductStatus; updated_at: Date }[]>(`SELECT status, updated_at FROM ${databaseSchemaSql}.products WHERE id = $1::uuid FOR UPDATE`, productId);
      if (!rows[0]) throw new ProductContentNotFoundError();
      // Archived products can be edited
      const before = await transaction.productTranslation.findUnique({where:{productId_locale:{productId,locale}}});
      if (expectedProductUpdatedAt && rows[0].updated_at.toISOString() !== expectedProductUpdatedAt ||
          expectedUpdatedAt && before?.updatedAt.toISOString() !== expectedUpdatedAt) throw new ConcurrentMutationError();
      // A basics rename also updates the source translation's timestamp. Compare its text
      // independently so a rename and story save can succeed without accepting stale story text.
      if (expectedContent && Object.entries(expectedContent).some(([key, value]) =>
        JSON.stringify(before?.[key as keyof typeof expectedContent] ?? (Array.isArray(value) ? [] : null)) !== JSON.stringify(value))) throw new ConcurrentMutationError();
      const translation = await transaction.productTranslation.upsert({
        where: { productId_locale: { productId, locale } },
        create: { productId, locale, ...content },
        update: content,
      });

      if (locale === defaultLocale) {
        await transaction.product.update({
          where: { id: productId },
          data: { name: input.name },
        });
      }

      await recordAudit(transaction,{category:"LOCALIZATION",entityType:"PRODUCT",entityId:productId,action:"PRODUCT_TRANSLATION_CHANGED",before,after:translation,context:{languageCode:locale}});
      return translation;
    });
    return mapProductTranslation(row);
  }

  async upsertCategoryTranslation(
    categoryId: string,
    locale: string,
    name: string,
  ): Promise<CategoryTranslationRecord> {
    const defaultLocale = await defaultLanguageCode();
    return database.$transaction(async (transaction) => {
      await transaction.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_categories WHERE id = $1::uuid FOR UPDATE`, categoryId);
      const before = await transaction.productCategoryTranslation.findUnique({where:{categoryId_locale:{categoryId,locale}}});
      const translation = await transaction.productCategoryTranslation.upsert({
        where: { categoryId_locale: { categoryId, locale } },
        create: { categoryId, locale, name },
        update: { name },
        select: { locale: true, name: true, updatedAt: true },
      });

      if (locale === defaultLocale) {
        await transaction.productCategory.update({
          where: { id: categoryId },
          data: { name },
        });
      }
      await recordAudit(transaction,{category:"LOCALIZATION",entityType:"CATEGORY",entityId:categoryId,action:"CATEGORY_TRANSLATION_CHANGED",before:before?{locale:before.locale,name:before.name}:null,after:{locale:translation.locale,name:translation.name}});

      return translation;
    });
  }
}
