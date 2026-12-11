import { Router, type Response } from "express";
import { catalogValidation } from "./catalog-validation.js";

import {
  requireRole,
  type RequestSession,
} from "../../authorization.js";

import { PrismaProductPartnerPricingRepository } from "./prisma-product-partner-pricing.repository.js";
import {
  partnerOverrideChargeUnitSchema,
  partnerOverridePartnerIdSchema,
  partnerOverrideProductIdSchema,
  setPartnerProductPriceOverrideSchema,
} from "./product-partner-pricing.schemas.js";
import {
  PartnerPricingBasePriceMissingError,
  PartnerPricingChargeUnitError,
  PartnerPricingOverrideNotFoundError,
  PartnerPricingPartnerBlockedError,
  PartnerPricingPartnerNotFoundError,
  PartnerPricingProductArchivedError,
  PartnerPricingProductNotFoundError,
  ProductPartnerPricingService,
} from "./product-partner-pricing.service.js";

const repository =
  new PrismaProductPartnerPricingRepository();

const service =
  new ProductPartnerPricingService(repository);

export const productPartnerPricingRoutes = Router({
  mergeParams: true,
});

productPartnerPricingRoutes.use(
  requireRole("PLATFORM_ADMIN"),
);

function readRouteParam(
  params: unknown,
  key: "productId" | "partnerCompanyId" | "chargeUnit",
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
    error instanceof PartnerPricingProductNotFoundError ||
    error instanceof PartnerPricingPartnerNotFoundError ||
    error instanceof PartnerPricingOverrideNotFoundError
  ) {
    response.status(404).json({
      error: "PARTNER_PRICING_NOT_FOUND",
      message: error.message,
    });
    return true;
  }

  if (
    error instanceof PartnerPricingBasePriceMissingError ||
    error instanceof PartnerPricingChargeUnitError ||
    error instanceof PartnerPricingPartnerBlockedError ||
    error instanceof PartnerPricingProductArchivedError
  ) {
    response.status(409).json({
      error: "PARTNER_PRICING_CONFLICT",
      message: error.message,
    });
    return true;
  }

  return false;
}

productPartnerPricingRoutes.get(
  "/",
  async (request, response, next) => {
    const productId = partnerOverrideProductIdSchema.safeParse(
      readRouteParam(request.params, "productId"),
    );

    if (!productId.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The product id is invalid.",
      });
      return;
    }

    const partnerId = request.query["partnerCompanyId"] === undefined ? null : partnerOverridePartnerIdSchema.safeParse(request.query["partnerCompanyId"]);
    if (partnerId && !partnerId.success) { response.status(400).json({ error: "VALIDATION_ERROR", message: "The partner company id is invalid." }); return; }
    try {
      const result =
        await service.listOverrides(productId.data, { currentOnly: request.query["currentOnly"] === "1", ...(partnerId?.success ? { partnerCompanyId: partnerId.data } : {}) });

      response.status(200).json({
        data: result,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

productPartnerPricingRoutes.post(
  "/",
  async (request, response, next) => {
    const productId = partnerOverrideProductIdSchema.safeParse(
      readRouteParam(request.params, "productId"),
    );

    const parsed =
      setPartnerProductPriceOverrideSchema.safeParse(
        request.body,
      );

    if (!productId.success || !parsed.success) {
      response.status(400).json({
        ...catalogValidation(parsed.success ? undefined : parsed.error, "Select a valid tour and partner company before saving a partner price."),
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
      const override = await service.setOverride(
        productId.data,
        {
          partnerCompanyId: parsed.data.partnerCompanyId,
          chargeUnit: parsed.data.chargeUnit,
          amount: parsed.data.amount,
          createdByUserId: authSession.user.id,
        },
      );

      response.status(201).json({
        data: override,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

productPartnerPricingRoutes.delete(
  "/:partnerCompanyId/:chargeUnit",
  async (request, response, next) => {
    const productId = partnerOverrideProductIdSchema.safeParse(
      readRouteParam(request.params, "productId"),
    );

    const partnerCompanyId =
      partnerOverridePartnerIdSchema.safeParse(
        readRouteParam(
          request.params,
          "partnerCompanyId",
        ),
      );

    const chargeUnit =
      partnerOverrideChargeUnitSchema.safeParse(
        readRouteParam(request.params, "chargeUnit"),
      );

    if (
      !productId.success ||
      !partnerCompanyId.success ||
      !chargeUnit.success
    ) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The partner price override target is invalid.",
      });
      return;
    }

    try {
      await service.clearOverride(
        productId.data,
        partnerCompanyId.data,
        chargeUnit.data,
      );

      response.status(204).send();
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);
