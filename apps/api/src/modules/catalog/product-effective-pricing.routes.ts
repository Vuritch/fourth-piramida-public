import { Router, type Response } from "express";

import {
  requireRole,
} from "../../authorization.js";

import { PrismaProductEffectivePricingRepository } from "./prisma-product-effective-pricing.repository.js";
import {
  effectivePricingPartnerIdSchema,
  effectivePricingProductIdSchema,
} from "./product-effective-pricing.schemas.js";
import {
  EffectivePricingPartnerNotFoundError,
  EffectivePricingProductNotFoundError,
  ProductEffectivePricingService,
} from "./product-effective-pricing.service.js";

const repository =
  new PrismaProductEffectivePricingRepository();

const service =
  new ProductEffectivePricingService(repository);

export const productEffectivePricingRoutes = Router({
  mergeParams: true,
});

productEffectivePricingRoutes.use(
  requireRole("PLATFORM_ADMIN"),
);

function readRouteParam(
  params: unknown,
  key: "productId" | "partnerCompanyId",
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
  if (
    error instanceof EffectivePricingProductNotFoundError ||
    error instanceof EffectivePricingPartnerNotFoundError
  ) {
    response.status(404).json({
      error: "EFFECTIVE_PRICING_NOT_FOUND",
      message: error.message,
    });
    return true;
  }

  return false;
}

productEffectivePricingRoutes.get(
  "/:partnerCompanyId",
  async (request, response, next) => {
    const productId =
      effectivePricingProductIdSchema.safeParse(
        readRouteParam(request.params, "productId"),
      );

    const partnerCompanyId =
      effectivePricingPartnerIdSchema.safeParse(
        readRouteParam(
          request.params,
          "partnerCompanyId",
        ),
      );

    if (!productId.success || !partnerCompanyId.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The product or partner company id is invalid.",
      });
      return;
    }

    try {
      const pricing = await service.resolve(
        productId.data,
        partnerCompanyId.data,
      );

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
