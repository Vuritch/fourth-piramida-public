import { database } from "../../database.js";
import { recordAudit } from "../audit/audit-recording.js";

import type {
  ProductBookingUnit,
  ProductStatus,
} from "./product-catalog.repository.js";
import type {
  ProductBasePriceRecord,
  ProductPriceChargeUnit,
  ProductPricingProductRecord,
  ProductPricingRepository,
  SetProductBasePriceInput,
} from "./product-pricing.repository.js";

function mapPrice(
  price: Readonly<{
    id: string;
    productId: string;
    chargeUnit: string;
    amount: Readonly<{
      toFixed: (fractionDigits?: number) => string;
    }>;
    currencyCode: string;
    effectiveFrom: Date;
    effectiveTo: Date | null;
    createdByUserId: string;
    createdAt: Date;
  }>,
): ProductBasePriceRecord {
  if (price.currencyCode !== "USD") {
    throw new Error(
      `Unexpected base-price currency: ${price.currencyCode}.`,
    );
  }

  return {
    id: price.id,
    productId: price.productId,
    chargeUnit: price.chargeUnit as ProductPriceChargeUnit,
    amount: price.amount.toFixed(2),
    currencyCode: "USD",
    effectiveFrom: price.effectiveFrom,
    effectiveTo: price.effectiveTo,
    createdByUserId: price.createdByUserId,
    createdAt: price.createdAt,
  };
}

export class PrismaProductPricingRepository
  implements ProductPricingRepository
{
  async findProduct(
    productId: string,
  ): Promise<ProductPricingProductRecord | null> {
    const product = await database.product.findUnique({
      where: {
        id: productId,
      },
      select: {
        id: true,
        code: true,
        name: true,
        bookingUnit: true,
        status: true,
      },
    });

    if (!product) {
      return null;
    }

    return {
      id: product.id,
      code: product.code,
      name: product.name,
      bookingUnit: product.bookingUnit as ProductBookingUnit,
      status: product.status as ProductStatus,
    };
  }

  async listPriceHistory(
    productId: string, currentOnly?: boolean,
  ): Promise<readonly ProductBasePriceRecord[]> {
    const prices = await database.productBasePrice.findMany({
      where: {
        productId, ...(currentOnly ? { effectiveTo: null } : {}),
      },
      orderBy: [
        {
          chargeUnit: "asc",
        },
        {
          effectiveFrom: "desc",
        },
      ],
    });

    return prices.map(mapPrice);
  }

  async setCurrentBasePrice(
    input: SetProductBasePriceInput,
  ): Promise<ProductBasePriceRecord> {
    return database.$transaction(async (transaction) => {
      const before = await transaction.productBasePrice.findFirst({
        where: {
          productId: input.productId,
          chargeUnit: input.chargeUnit,
          effectiveTo: null,
        },
      });

      await transaction.productBasePrice.updateMany({
        where: {
          productId: input.productId,
          chargeUnit: input.chargeUnit,
          effectiveTo: null,
        },
        data: {
          effectiveTo: input.effectiveAt,
        },
      });

      const price = await transaction.productBasePrice.create({
        data: {
          productId: input.productId,
          chargeUnit: input.chargeUnit,
          amount: input.amount,
          currencyCode: "USD",
          effectiveFrom: input.effectiveAt,
          createdByUserId: input.createdByUserId,
        },
      });

      await recordAudit(transaction, {
        category: "CATALOG",
        entityType: "PRODUCT",
        entityId: input.productId,
        action: "PRODUCT_BASE_PRICE_CHANGED",
        actorId: input.createdByUserId,
        before: before ? { amount: before.amount.toFixed(2), unit: before.chargeUnit } : null,
        after: { amount: price.amount.toFixed(2), unit: price.chargeUnit, priceVersionId: price.id },
      });

      return mapPrice(price);
    });
  }
}
