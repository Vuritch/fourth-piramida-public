import { catalogValidation } from "./catalog-validation.js";
import { Router, type Response } from "express";
import { z } from "zod";
import { database } from "../../database.js";
import { mutationContext } from "../../mutation-context.js";
import { localeCandidates } from "@fourth-piramida/localization";
import { businessLabels, requestedBusinessLocale } from "../localization/business-labels.js";

import {
  requireRole,
  type RequestSession,
} from "../../authorization.js";

import { PrismaProductCatalogRepository } from "./prisma-product-catalog.repository.js";
import { productStatuses } from "./product-catalog.repository.js";
import { PrismaProductReadinessRepository } from "./prisma-product-readiness.repository.js";
import {
  ProductNotReadyError,
  ProductReadinessNotFoundError,
  ProductReadinessService,
} from "./product-readiness.service.js";
import {
  createProductCategorySchema,
  createProductSchema,
  duplicateProductSchema,
  productCategoryIdSchema,
  productIdSchema,
  productStatusTransitionSchema,
  updateProductCategorySchema,
  updateProductSchema,
} from "./product-catalog.schemas.js";
import {
  ProductCatalogService,
  ProductCategoryCodeConflictError,
  ProductCategoryInactiveError,
  ProductCategoryNotFoundError,
  ProductCodeConflictError,
  ProductNotDeletableError,
  ProductNotEditableError,
  ProductNotFoundError,
  ProductTransitionError,
} from "./product-catalog.service.js";

const repository = new PrismaProductCatalogRepository();
const readiness = new ProductReadinessService(new PrismaProductReadinessRepository());
const service = new ProductCatalogService(repository, readiness);

async function withCatalogNames<T extends { id: string; name: string; category: { id: string; name: string }; coverImage?: { altText: string } | null }>(rows: readonly T[], locale: string | undefined) {
  if (!locale || !rows.length) return rows;
  const locales = localeCandidates(locale);
  const [products, categories, label] = await Promise.all([
    database.productTranslation.findMany({ where: { productId: { in: rows.map(row => row.id) }, locale: { in: locales } },
      select: { productId: true, locale: true, name: true } }),
    database.productCategoryTranslation.findMany({ where: { categoryId: { in: [...new Set(rows.map(row => row.category.id))] }, locale: { in: locales } },
      select: { categoryId: true, locale: true, name: true } }),
    businessLabels(locale, { "image-alt": rows.map(row => row.coverImage?.altText) }),
  ]);
  const names = new Map(products.map(row => [`${row.productId}:${row.locale}`, row.name]));
  const categoryNames = new Map(categories.map(row => [`${row.categoryId}:${row.locale}`, row.name]));
  const name = (map: Map<string, string>, id: string, fallback: string) => locales.map(code => map.get(`${id}:${code}`)).find(Boolean) ?? fallback;
  return rows.map(row => ({ ...row, localizedName: name(names, row.id, row.name),
    category: { ...row.category, localizedName: name(categoryNames, row.category.id, row.category.name) },
    ...(row.coverImage ? { coverImage: { ...row.coverImage, altText: label("image-alt", row.coverImage.altText) } } : {}) }));
}

export const productCatalogRoutes = Router();

productCatalogRoutes.use(requireRole("PLATFORM_ADMIN"));

function readRouteParam(
  params: unknown,
  key: "categoryId" | "productId",
): string | undefined {
  if (!params || typeof params !== "object") {
    return undefined;
  }

  const value = (params as Record<string, unknown>)[key];

  return typeof value === "string" ? value : undefined;
}

function sendDomainError(
  error: unknown,
  response: Response,
): boolean {
  if (error instanceof ProductReadinessNotFoundError) {
    response.status(404).json({ error: "CATALOG_NOT_FOUND", message: error.message });
    return true;
  }

  if (error instanceof ProductNotReadyError) {
    response.status(409).json({
      error: "PRODUCT_NOT_READY",
      message: error.message,
      blockers: error.blockers,
    });
    return true;
  }
  if (
    error instanceof ProductCategoryNotFoundError ||
    error instanceof ProductNotFoundError
  ) {
    response.status(404).json({
      error: "CATALOG_NOT_FOUND",
      message: error.message,
    });
    return true;
  }

  if (
    error instanceof ProductCategoryCodeConflictError ||
    error instanceof ProductCodeConflictError ||
    error instanceof ProductCategoryInactiveError ||
    error instanceof ProductNotEditableError ||
    error instanceof ProductNotDeletableError ||
    error instanceof ProductTransitionError
  ) {
    response.status(409).json({
      error: "CATALOG_CONFLICT",
      message: error.message,
    });
    return true;
  }

  return false;
}

productCatalogRoutes.get("/products/lookup", async (request, response, next) => {
  try {
    const parsed = z.object({ search: z.string().trim().max(100).optional(), cursor: z.uuid().optional(),
      selectedId: z.uuid().optional(), productId: z.uuid().optional(), status: z.enum(productStatuses).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50) }).safeParse(request.query);
    if (!parsed.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
    const { search, status, selectedId, cursor, limit } = parsed.data;
    const where = { ...(parsed.data.productId ? { id: parsed.data.productId } : {}), ...(status ? { status } : {}), ...(search ? { OR: [
      { name: { contains: search, mode: "insensitive" as const } },
      { code: { contains: search, mode: "insensitive" as const } },
    ] } : {}) };
    const select = { id: true, name: true, code: true, status: true, bookingUnit: true } as const;
    const products = await database.product.findMany({
      where, select, orderBy: [{ name: "asc" }, { id: "asc" }],
      ...(request.query["paged"] === "1" ? { take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) } : {}) });
    if (request.query["paged"] !== "1") { response.status(200).json({ data: products }); return; }
    const [total, selected] = await Promise.all([database.product.count({ where }),
      selectedId ? database.product.findUnique({ where: { id: selectedId }, select }) : null]);
    const items = products.slice(0, limit);
    response.json({ data: { items, total, selected,
      nextCursor: products.length > limit ? items.at(-1)?.id ?? null : null } });
  } catch (error) { next(error); }
});

productCatalogRoutes.get(
  "/categories",
  async (request, response, next) => {
    try {
      if (request.query["paged"] === "1") {
        const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: z.uuid().optional(), search: z.string().trim().max(100).default(""), status: z.enum(["ALL", "ACTIVE", "INACTIVE"]).default("ALL") }).safeParse(request.query);
        if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
        const where = { ...(query.data.status !== "ALL" ? { isActive: query.data.status === "ACTIVE" } : {}), ...(query.data.search ? { OR: [{ name: { contains: query.data.search, mode: "insensitive" as const } }, { code: { contains: query.data.search, mode: "insensitive" as const } }] } : {}) };
        const [rows, total, all, active] = await Promise.all([
          database.productCategory.findMany({ where, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: query.data.limit + 1, ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}) }),
          database.productCategory.count({ where }), database.productCategory.count(), database.productCategory.count({ where: { isActive: true } }),
        ]);
        const items = rows.slice(0, query.data.limit);
        response.json({ data: { items, total, nextCursor: rows.length > query.data.limit ? items.at(-1)?.id ?? null : null, stats: { total: all, active, inactive: all - active } } }); return;
      }
      const categories = await service.listCategories();

      response.status(200).json({
        data: categories,
      });
    } catch (error) {
      next(error);
    }
  },
);

productCatalogRoutes.post(
  "/categories",
  async (request, response, next) => {
    const parsed =
      createProductCategorySchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({
                ...catalogValidation(parsed.success ? undefined : parsed.error),
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    try {
      const category = await service.createCategory({
        code: parsed.data.code,
        name: parsed.data.name,
        sortOrder: parsed.data.sortOrder,
      });

      response.status(201).json({
        data: category,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

productCatalogRoutes.patch(
  "/categories/:categoryId",
  async (request, response, next) => {
    const categoryId = productCategoryIdSchema.safeParse(
      readRouteParam(request.params, "categoryId"),
    );
    const parsed =
      updateProductCategorySchema.safeParse(request.body);

    if (!categoryId.success || !parsed.success) {
      response.status(400).json({
                ...catalogValidation(parsed.success ? undefined : parsed.error),
        issues: parsed.success
          ? []
          : parsed.error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
      });
      return;
    }

    try {
      const category = await service.updateCategory(
        categoryId.data,
        {
          ...(parsed.data.name !== undefined
            ? { name: parsed.data.name }
            : {}),
          ...(parsed.data.sortOrder !== undefined
            ? { sortOrder: parsed.data.sortOrder }
            : {}),
          ...(parsed.data.isActive !== undefined
            ? { isActive: parsed.data.isActive }
            : {}),
        },
      );

      response.status(200).json({
        data: category,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

productCatalogRoutes.get(
  "/products",
  async (request, response, next) => {
    try {
      const locale = requestedBusinessLocale(request.query["locale"], request.headers.cookie);
      if (request.query["paged"] === "1") {
        const parsed = z.object({ cursor: z.uuid().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
          search: z.string().trim().max(100).optional(),
          status: z.enum(productStatuses).optional(), categoryId: z.uuid().optional() })
          .safeParse(request.query);
        if (!parsed.success) {
          response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid product page filters." });
          return;
        }
        const page = await service.pageProducts(parsed.data.cursor ?? null, parsed.data.limit, parsed.data);
        response.status(200).json({ data: { ...page, items: await withCatalogNames(page.items, locale) } });
        return;
      }
      const products = await service.listProducts();

      response.status(200).json({
        data: await withCatalogNames(products, locale),
      });
    } catch (error) {
      next(error);
    }
  },
);

productCatalogRoutes.post(
  "/products",
  async (request, response, next) => {
    const parsed = createProductSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({
                ...catalogValidation(parsed.success ? undefined : parsed.error),
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    try {
      const product = await service.createProduct({
        code: parsed.data.code,
        name: parsed.data.name,
        categoryId: parsed.data.categoryId,
        serviceLocation: parsed.data.serviceLocation,
        bookingUnit: "PER_PERSON",
        bookingCutoffMinutes:
          parsed.data.bookingCutoffMinutes ?? null,
        durationMinutes: parsed.data.durationMinutes ?? null,
        ...(parsed.data.hidePriceOnLanding !== undefined ? { hidePriceOnLanding: parsed.data.hidePriceOnLanding } : {}),
      });

      response.status(201).json({
        data: product,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

productCatalogRoutes.post(
  "/products/:productId/duplicate",
  async (request, response, next) => {
    const productId = productIdSchema.safeParse(
      readRouteParam(request.params, "productId"),
    );
    const body = duplicateProductSchema.safeParse(request.body);

    if (!productId.success || !body.success) {
      response.status(400).json({
                ...catalogValidation(body.success ? undefined : body.error),
      });
      return;
    }

    const session = response.locals["authSession"] as RequestSession;
    if (!session) {
      response.status(401).json({ error: "UNAUTHENTICATED", message: "Authentication is required." });
      return;
    }

    try {
      const product = await service.duplicateProduct(productId.data, {
        code: body.data.code,
        name: body.data.name,
        createdByUserId: session.user.id,
      });
      response.status(201).json({ data: product });
    } catch (error) {
      if (!sendDomainError(error, response)) next(error);
    }
  },
);

productCatalogRoutes.get(
  "/products/:productId",
  async (request, response, next) => {
    const productId = productIdSchema.safeParse(
      readRouteParam(request.params, "productId"),
    );

    if (!productId.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The product id is invalid.",
      });
      return;
    }

    try {
      const product =
        await service.getProduct(productId.data);

      response.status(200).json({
        data: (await withCatalogNames([product], requestedBusinessLocale(request.query["locale"], request.headers.cookie)))[0],
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

productCatalogRoutes.get(
  "/products/:productId/readiness",
  async (request, response, next) => {
    const productId = productIdSchema.safeParse(
      readRouteParam(request.params, "productId"),
    );

    if (!productId.success) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "The product id is invalid." });
      return;
    }

    try {
      response.status(200).json({ data: await readiness.get(productId.data) });
    } catch (error) {
      if (!sendDomainError(error, response)) next(error);
    }
  },
);

productCatalogRoutes.post(
  "/products/bulk-landing-price",
  async (request, response, next) => {
    const parsed = z.object({
      hidePriceOnLanding: z.boolean(),
    }).safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "hidePriceOnLanding boolean is required.",
      });
      return;
    }

    try {
      const result = await service.bulkUpdateLandingPrice(parsed.data.hidePriceOnLanding);
      response.status(200).json({ data: result });
    } catch (error) {
      if (!sendDomainError(error, response)) next(error);
    }
  },
);

productCatalogRoutes.patch(
  "/products/:productId",
  async (request, response, next) => {
    const productId = productIdSchema.safeParse(
      readRouteParam(request.params, "productId"),
    );
    const parsed =
      updateProductSchema.safeParse(request.body);

    if (!productId.success || !parsed.success) {
      response.status(400).json({
                ...catalogValidation(parsed.success ? undefined : parsed.error),
        issues: parsed.success
          ? []
          : parsed.error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
      });
      return;
    }

    try {
      const product = await service.updateProduct(
        productId.data,
        {
          ...(parsed.data.expectedUpdatedAt ? { expectedUpdatedAt: new Date(parsed.data.expectedUpdatedAt) } : {}),
          ...(parsed.data.name !== undefined
            ? { name: parsed.data.name }
            : {}),
          ...(parsed.data.categoryId !== undefined
            ? { categoryId: parsed.data.categoryId }
            : {}),
          ...(parsed.data.serviceLocation !== undefined
            ? {
                serviceLocation:
                  parsed.data.serviceLocation,
              }
            : {}),
          ...(parsed.data.bookingUnit !== undefined
            ? { bookingUnit: "PER_PERSON" as const }
            : {}),
          ...(parsed.data.bookingCutoffMinutes !== undefined
            ? {
                bookingCutoffMinutes:
                  parsed.data.bookingCutoffMinutes,
              }
            : {}),
          ...(parsed.data.durationMinutes !== undefined
            ? { durationMinutes: parsed.data.durationMinutes }
            : {}),
          ...(parsed.data.hidePriceOnLanding !== undefined
            ? { hidePriceOnLanding: parsed.data.hidePriceOnLanding }
            : {}),
        },
        mutationContext(response),
      );

      response.status(200).json({
        data: product,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

productCatalogRoutes.delete(
  "/products/:productId",
  async (request, response, next) => {
    const productId = productIdSchema.safeParse(readRouteParam(request.params, "productId"));
    if (!productId.success) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "The product id is invalid." });
      return;
    }
    try {
      await service.deleteDraftProduct(productId.data, mutationContext(response));
      response.status(204).end();
    } catch (error) {
      if (!sendDomainError(error, response)) next(error);
    }
  },
);

productCatalogRoutes.post(
  "/products/:productId/status",
  async (request, response, next) => {
    const productId = productIdSchema.safeParse(
      readRouteParam(request.params, "productId"),
    );
    const parsed =
      productStatusTransitionSchema.safeParse(request.body);

    if (!productId.success || !parsed.success) {
      response.status(400).json({
                ...catalogValidation(parsed.success ? undefined : parsed.error),
        issues: parsed.success
          ? []
          : parsed.error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
      });
      return;
    }

    try {
      const product = await service.transitionProduct(
        productId.data,
        parsed.data.status,
        mutationContext(response, parsed.data.reason),
      );

      response.status(200).json({
        data: product,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);
