import type {
  CreateProductRecord,
  ProductBookingUnit,
  ProductCatalogRepository,
  ProductCategoryRecord,
  ProductRecord,
  ProductStatus,
  UpdateProductCategoryRecord,
  UpdateProductRecord,
} from "./product-catalog.repository.js";
import type { ProductReadinessService } from "./product-readiness.service.js";
import type { MutationContext } from "../../mutation-context.js";

export type ProductCategoryView = Readonly<{
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}>;

export type ProductView = Readonly<{
  coverImage: Readonly<{ sourceUrl: string; altText: string }> | null;
  id: string;
  code: string;
  name: string;
  categoryId: string;
  category: ProductCategoryView;
  serviceLocation: string;
  bookingUnit: ProductBookingUnit;
  status: ProductStatus;
  hidePriceOnLanding?: boolean;
  bookingCutoffMinutes: number | null;
  durationMinutes: number | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

const editableProductStatuses: readonly ProductStatus[] = [
  "DRAFT",
  "PUBLISHED",
  "UNPUBLISHED",
  "ARCHIVED",
];

const allowedTransitions: Record<
  ProductStatus,
  readonly ProductStatus[]
> = {
  DRAFT: ["PUBLISHED", "ARCHIVED"],
  PUBLISHED: ["UNPUBLISHED", "ARCHIVED"],
  UNPUBLISHED: ["PUBLISHED", "ARCHIVED"],
  ARCHIVED: ["DRAFT", "UNPUBLISHED"],
};

export class ProductCategoryCodeConflictError extends Error {
  constructor() {
    super("A product category with this code already exists.");
    this.name = "ProductCategoryCodeConflictError";
  }
}

export class ProductCodeConflictError extends Error {
  constructor() {
    super("A product with this code already exists.");
    this.name = "ProductCodeConflictError";
  }
}

export class ProductCategoryNotFoundError extends Error {
  constructor() {
    super("The selected product category was not found.");
    this.name = "ProductCategoryNotFoundError";
  }
}

export class ProductCategoryInactiveError extends Error {
  constructor() {
    super("New or edited products cannot use an inactive product category.");
    this.name = "ProductCategoryInactiveError";
  }
}

export class ProductNotDeletableError extends Error {
  constructor(message = "Only unused, never-published drafts without policy or operational history can be deleted. Archive this tour instead.") {
    super(message);
    this.name = "ProductNotDeletableError";
  }
}

export class ProductNotFoundError extends Error {
  constructor() {
    super("The requested product was not found.");
    this.name = "ProductNotFoundError";
  }
}

export class ProductNotEditableError extends Error {
  constructor(status: ProductStatus) {
    super(
      `Product core fields cannot be edited while status is ${status}.`,
    );
    this.name = "ProductNotEditableError";
  }
}

export class ProductTransitionError extends Error {
  constructor(
    from: ProductStatus,
    to: ProductStatus,
  ) {
    super(`Product status cannot transition from ${from} to ${to}.`);
    this.name = "ProductTransitionError";
  }
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

function toCategoryView(
  category: ProductCategoryRecord,
): ProductCategoryView {
  return {
    id: category.id,
    code: category.code,
    name: category.name,
    sortOrder: category.sortOrder,
    isActive: category.isActive,
    createdAt: category.createdAt.toISOString(),
    updatedAt: category.updatedAt.toISOString(),
  };
}

function toProductView(
  product: ProductRecord,
): ProductView {
  return {
    coverImage: product.coverImage ?? null,
    id: product.id,
    code: product.code,
    name: product.name,
    categoryId: product.categoryId,
    category: toCategoryView(product.category),
    serviceLocation: product.serviceLocation,
    bookingUnit: product.bookingUnit,
    status: product.status,
    hidePriceOnLanding: product.hidePriceOnLanding ?? false,
    bookingCutoffMinutes: product.bookingCutoffMinutes,
    durationMinutes: product.durationMinutes,
    publishedAt: product.publishedAt?.toISOString() ?? null,
    archivedAt: product.archivedAt?.toISOString() ?? null,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

export class ProductCatalogService {
  constructor(
    private readonly repository: ProductCatalogRepository,
    private readonly readiness: ProductReadinessService,
  ) {}

  async listCategories():
    Promise<readonly ProductCategoryView[]> {
    const categories = await this.repository.listCategories();

    return categories.map(toCategoryView);
  }

  async createCategory(
    input: Readonly<{
      code: string;
      name: string;
      sortOrder: number;
    }>,
  ): Promise<ProductCategoryView> {
    const code = normalizeCode(input.code);

    const existing =
      await this.repository.findCategoryByCode(code);

    if (existing) {
      throw new ProductCategoryCodeConflictError();
    }

    const category = await this.repository.createCategory({
      code,
      name: input.name.trim(),
      sortOrder: input.sortOrder,
    });

    return toCategoryView(category);
  }

  async updateCategory(
    categoryId: string,
    input: UpdateProductCategoryRecord,
  ): Promise<ProductCategoryView> {
    const existing =
      await this.repository.findCategoryById(categoryId);

    if (!existing) {
      throw new ProductCategoryNotFoundError();
    }

    const updated = await this.repository.updateCategory(
      categoryId,
      {
        ...(input.name !== undefined
          ? { name: input.name.trim() }
          : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
        ...(input.isActive !== undefined
          ? { isActive: input.isActive }
          : {}),
      },
    );

    return toCategoryView(updated);
  }

  async listProducts():
    Promise<readonly ProductView[]> {
    const products = await this.repository.listProducts();

    return products.map(toProductView);
  }

  async pageProducts(cursor: string | null, limit: number, filter: Readonly<{
    search?: string | undefined; status?: ProductStatus | undefined;
    categoryId?: string | undefined;
  }>) {
    const page = await this.repository.pageProducts(cursor, limit, filter);
    return { ...page, items: page.items.map(toProductView) };
  }

  async getProduct(
    productId: string,
  ): Promise<ProductView> {
    const product =
      await this.repository.findProductById(productId);

    if (!product) {
      throw new ProductNotFoundError();
    }

    return toProductView(product);
  }

  async createProduct(
    input: Readonly<{
      code: string;
      name: string;
      categoryId: string;
      serviceLocation: string;
      bookingUnit: ProductBookingUnit;
      bookingCutoffMinutes: number | null;
      durationMinutes: number | null;
      hidePriceOnLanding?: boolean;
    }>,
  ): Promise<ProductView> {
    const code = normalizeCode(input.code);

    const existing =
      await this.repository.findProductByCode(code);

    if (existing) {
      throw new ProductCodeConflictError();
    }

    const category =
      await this.repository.findCategoryById(input.categoryId);

    if (!category) {
      throw new ProductCategoryNotFoundError();
    }

    if (!category.isActive) {
      throw new ProductCategoryInactiveError();
    }

    const createInput: CreateProductRecord = {
      code,
      name: input.name.trim(),
      categoryId: category.id,
      serviceLocation: input.serviceLocation.trim(),
      bookingUnit: input.bookingUnit,
      bookingCutoffMinutes: input.bookingCutoffMinutes,
      durationMinutes: input.durationMinutes,
      ...(input.hidePriceOnLanding !== undefined ? { hidePriceOnLanding: input.hidePriceOnLanding } : {}),
    };

    const product =
      await this.repository.createProduct(createInput);

    return toProductView(product);
  }

  async updateProduct(
    productId: string,
    input: UpdateProductRecord,
    context?: MutationContext,
  ): Promise<ProductView> {
    const existing =
      await this.repository.findProductById(productId);

    if (!existing) {
      throw new ProductNotFoundError();
    }

    if (!editableProductStatuses.includes(existing.status)) {
      throw new ProductNotEditableError(existing.status);
    }

    if (input.categoryId !== undefined) {
      const category =
        await this.repository.findCategoryById(input.categoryId);

      if (!category) {
        throw new ProductCategoryNotFoundError();
      }

      if (!category.isActive) {
        throw new ProductCategoryInactiveError();
      }
    }

    const updated = await this.repository.updateProduct(
      productId,
      {
        expectedUpdatedAt: input.expectedUpdatedAt ?? existing.updatedAt,
        ...(input.name !== undefined
          ? { name: input.name.trim() }
          : {}),
        ...(input.categoryId !== undefined
          ? { categoryId: input.categoryId }
          : {}),
        ...(input.serviceLocation !== undefined
          ? {
              serviceLocation:
                input.serviceLocation.trim(),
            }
          : {}),
        ...(input.bookingUnit !== undefined
          ? { bookingUnit: input.bookingUnit }
          : {}),
        ...(input.bookingCutoffMinutes !== undefined
          ? {
              bookingCutoffMinutes:
                input.bookingCutoffMinutes,
            }
          : {}),
        ...(input.durationMinutes !== undefined
          ? { durationMinutes: input.durationMinutes }
          : {}),
        ...(input.hidePriceOnLanding !== undefined
          ? { hidePriceOnLanding: input.hidePriceOnLanding }
          : {}),
      },
      context,
    );

    return toProductView(updated);
  }

  async duplicateProduct(
    sourceProductId: string,
    input: Readonly<{ code: string; name: string; createdByUserId: string }>,
  ): Promise<ProductView> {
    const source = await this.repository.findProductById(sourceProductId);
    if (!source) throw new ProductNotFoundError();
    if (!source.category.isActive) throw new ProductCategoryInactiveError();

    const code = normalizeCode(input.code);
    if (await this.repository.findProductByCode(code)) {
      throw new ProductCodeConflictError();
    }

    const copy = await this.repository.duplicateProduct(sourceProductId, {
      code,
      name: input.name.trim(),
      createdByUserId: input.createdByUserId,
    });
    return toProductView(copy);
  }

  async deleteDraftProduct(productId: string, context?: MutationContext): Promise<void> {
    const existing = await this.repository.findProductById(productId);
    if (!existing) throw new ProductNotFoundError();
    if (existing.status !== "DRAFT" || existing.publishedAt) throw new ProductNotDeletableError();
    let deleted: boolean;
    try {
      deleted = await this.repository.deleteDraftProduct(productId, { updatedAt: existing.updatedAt }, context);
    } catch (error) {
      // Anything else still linked to this tour (e.g. used in a booking option) keeps it: nothing is removed.
      if (["P2034", "P2025"].includes((error as { code?: string }).code ?? "")) {
        throw new ProductNotDeletableError("This tour changed while it was being deleted. Refresh the list and try again.");
      }
      if (["P2003", "P2014"].includes((error as { code?: string }).code ?? "")) {
        throw new ProductNotDeletableError("This draft is linked to other records and can't be deleted. Archive it instead.");
      }
      throw error;
    }
    if (!deleted) throw new ProductNotDeletableError();
  }

  async transitionProduct(
    productId: string,
    targetStatus: ProductStatus,
    context?: MutationContext,
  ): Promise<ProductView> {
    const existing =
      await this.repository.findProductById(productId);

    if (!existing) {
      throw new ProductNotFoundError();
    }

    const allowed =
      allowedTransitions[existing.status];

    if (!allowed.includes(targetStatus)) {
      throw new ProductTransitionError(
        existing.status,
        targetStatus,
      );
    }

    if (targetStatus === "PUBLISHED") {
      if (!existing.category.isActive) {
        throw new ProductCategoryInactiveError();
      }

      await this.readiness.assertReadyToPublish(productId);

      const updated =
        await this.repository.updateProductStatus(
          productId,
          {
            status: targetStatus,
            publishedAt: new Date(),
            archivedAt: null,
          },
          { status: existing.status, updatedAt: existing.updatedAt }, context,
        );

      return toProductView(updated);
    }

    if (targetStatus === "ARCHIVED") {
      const updated =
        await this.repository.updateProductStatus(
          productId,
          {
            status: targetStatus,
            archivedAt: new Date(),
          },
          { status: existing.status, updatedAt: existing.updatedAt }, context,
        );

      return toProductView(updated);
    }

    const updated =
      await this.repository.updateProductStatus(
        productId,
        {
          status: targetStatus,
          archivedAt: null,
        },
        { status: existing.status, updatedAt: existing.updatedAt }, context,
      );

    return toProductView(updated);
  }

  async bulkUpdateLandingPrice(
    hidePriceOnLanding: boolean,
  ): Promise<{ count: number }> {
    const count = await this.repository.bulkUpdateLandingPrice(hidePriceOnLanding);
    return { count };
  }
}
