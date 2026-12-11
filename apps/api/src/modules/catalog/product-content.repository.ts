import type { ProductStatus } from "./product-catalog.repository.js";

export type ProductTranslationRecord = Readonly<{
  locale: string;
  name: string;
  shortDescription: string | null;
  highlights: readonly string[];
  included: readonly string[];
  notIncluded: readonly string[];
  pickupInformation: string | null;
  cancellationCopy: string | null;
  updatedAt: Date;
}>;

export type ProductTranslationInput = Omit<ProductTranslationRecord, "locale" | "updatedAt"> & Readonly<{
  expectedUpdatedAt?: string | undefined;
  expectedProductUpdatedAt?: string | undefined;
  expectedContent?: Omit<ProductTranslationRecord, "locale" | "updatedAt" | "name"> | undefined;
}>;

export type CategoryTranslationRecord = Readonly<{
  locale: string;
  name: string;
  updatedAt: Date;
}>;

export interface ProductContentRepository {
  findProductStatus(productId: string): Promise<ProductStatus | null>;
  findCategory(categoryId: string): Promise<boolean>;
  listProductTranslations(productId: string): Promise<readonly ProductTranslationRecord[]>;
  listCategoryTranslations(categoryId: string): Promise<readonly CategoryTranslationRecord[]>;
  upsertProductTranslation(
    productId: string,
    locale: string,
    input: ProductTranslationInput,
  ): Promise<ProductTranslationRecord>;
  upsertCategoryTranslation(
    categoryId: string,
    locale: string,
    name: string,
  ): Promise<CategoryTranslationRecord>;
}
