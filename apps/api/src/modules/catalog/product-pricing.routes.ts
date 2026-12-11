import { catalogValidation } from "./catalog-validation.js";
import { Router, type Response } from "express";

import {
  requireRole,
  type RequestSession,
} from "../../authorization.js";

import { PrismaProductPricingRepository } from "./prisma-product-pricing.repository.js";
import {
  productPricingProductIdSchema,
  setProductBasePriceSchema,
} from "./product-pricing.schemas.js";
import {
  ProductPricingArchivedProductError,
  ProductPricingChargeUnitError,
  ProductPricingProductNotFoundError,
  ProductPricingService,
} from "./product-pricing.service.js";

const repository = new PrismaProductPricingRepository();
const service = new ProductPricingService(repository);

export const productPricingRoutes = Router({
  mergeParams: true,
});

productPricingRoutes.use(requireRole("PLATFORM_ADMIN"));

function readRouteParam(
  params: unknown,
  key: "productId",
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
  if (error instanceof ProductPricingProductNotFoundError) {
    response.status(404).json({
      error: "PRODUCT_NOT_FOUND",
      message: error.message,
    });
    return true;
  }

  if (
    error instanceof ProductPricingArchivedProductError ||
    error instanceof ProductPricingChargeUnitError
  ) {
    response.status(409).json({
      error: "PRODUCT_PRICING_CONFLICT",
      message: error.message,
    });
    return true;
  }

  return false;
}

productPricingRoutes.get(
  "/",
  async (request, response, next) => {
    const productId = productPricingProductIdSchema.safeParse(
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
      const pricing =
        await service.listBasePrices(productId.data, request.query["currentOnly"] === "1");

      response.status(200).json({
        data: pricing,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

productPricingRoutes.post(
  "/",
  async (request, response, next) => {
    const productId = productPricingProductIdSchema.safeParse(
      readRouteParam(request.params, "productId"),
    );
    const parsed = setProductBasePriceSchema.safeParse(
      request.body,
    );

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

    const authSession = response.locals["authSession"] as
      | RequestSession
      | undefined;

    if (!authSession) {
      response.status(401).json({
        error: "UNAUTHENTICATED",
        message: "Authentication is required.",
      });
      return;
    }

    try {
      const price = await service.setBasePrice(
        productId.data,
        {
          chargeUnit: parsed.data.chargeUnit,
          amount: parsed.data.amount,
          createdByUserId: authSession.user.id,
        },
      );

      response.status(201).json({
        data: price,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);
