import type { MutationContext } from "../../mutation-context.js";

export const productBookingUnits = [
  "PER_PERSON",
  "PER_VEHICLE",
  "PER_GROUP",
  "MIXED",
] as const;

export type ProductBookingUnit =
  (typeof productBookingUnits)[number];

export const productStatuses = [
  "DRAFT",
  "PUBLISHED",
  "UNPUBLISHED",
  "ARCHIVED",
] as const;

export type ProductStatus =
  (typeof productStatuses)[number];

export type ProductCategoryRecord = Readonly<{
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

export type ProductRecord = Readonly<{
  id: string;
  code: string;
  name: string;
  categoryId: string;
  serviceLocation: string;
  bookingUnit: ProductBookingUnit;
  status: ProductStatus;
  bookingCutoffMinutes: number | null;
  durationMinutes: number | null;
  guideLanguageMode?: string;
  guestLanguageCodes?: readonly string[];
  partnerAccessMode?: string;
  hidePriceOnLanding?: boolean;
  coverImage?: Readonly<{ sourceUrl: string; altText: string }> | null;
  publishedAt: Date | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  category: ProductCategoryRecord;
}>;

export type CreateProductCategoryRecord = Readonly<{
  code: string;
  name: string;
  sortOrder: number;
}>;

export type UpdateProductCategoryRecord = Readonly<{
  name?: string;
  sortOrder?: number;
  isActive?: boolean;
}>;

export type CreateProductRecord = Readonly<{
  code: string;
  name: string;
  categoryId: string;
  serviceLocation: string;
  bookingUnit: ProductBookingUnit;
  bookingCutoffMinutes: number | null;
  durationMinutes: number | null;
  guideLanguageMode?: string;
  guestLanguageCodes?: readonly string[];
  partnerAccessMode?: string;
  hidePriceOnLanding?: boolean;
}>;

export type UpdateProductRecord = Readonly<{
  expectedUpdatedAt?: Date;
  name?: string;
  categoryId?: string;
  serviceLocation?: string;
  bookingUnit?: ProductBookingUnit;
  bookingCutoffMinutes?: number | null;
  durationMinutes?: number | null;
  guideLanguageMode?: string;
  guestLanguageCodes?: readonly string[];
  partnerAccessMode?: string;
  hidePriceOnLanding?: boolean;
}>;

export interface ProductCatalogRepository {
  listCategories(): Promise<readonly ProductCategoryRecord[]>;

  findCategoryById(
    categoryId: string,
  ): Promise<ProductCategoryRecord | null>;

  findCategoryByCode(
    code: string,
  ): Promise<ProductCategoryRecord | null>;

  createCategory(
    input: CreateProductCategoryRecord,
  ): Promise<ProductCategoryRecord>;

  updateCategory(
    categoryId: string,
    input: UpdateProductCategoryRecord,
  ): Promise<ProductCategoryRecord>;

  listProducts(): Promise<readonly ProductRecord[]>;
  pageProducts(cursor: string | null, limit: number, filter: Readonly<{
    search?: string | undefined; status?: ProductStatus | undefined;
    categoryId?: string | undefined;
  }>): Promise<Readonly<{ items: readonly ProductRecord[]; total: number;
    nextCursor: string | null; stats: Readonly<{ total: number; published: number;
      unpublished?: number; draft: number; archived?: number }> }>>;

  findProductById(
    productId: string,
  ): Promise<ProductRecord | null>;

  findProductByCode(
    code: string,
  ): Promise<ProductRecord | null>;

  createProduct(
    input: CreateProductRecord,
  ): Promise<ProductRecord>;

  duplicateProduct(
    sourceProductId: string,
    input: Readonly<{
      code: string;
      name: string;
      createdByUserId: string;
    }>,
  ): Promise<ProductRecord>;

  updateProduct(
    productId: string,
    input: UpdateProductRecord,
    context?: MutationContext,
  ): Promise<ProductRecord>;

  updateProductStatus(
    productId: string,
    input: Readonly<{
      status: ProductStatus;
      publishedAt?: Date | null;
      archivedAt?: Date | null;
    }>,
    expected: Readonly<{ status: ProductStatus; updatedAt: Date }>,
    context?: MutationContext,
  ): Promise<ProductRecord>;

  /** Permanently removes a never-published draft and its own setup data. Returns false when it is no longer deletable. */
  deleteDraftProduct(
    productId: string,
    expected: Readonly<{ updatedAt: Date }>,
    context?: MutationContext,
  ): Promise<boolean>;

  bulkUpdateLandingPrice(
    hidePriceOnLanding: boolean,
  ): Promise<number>;
}
