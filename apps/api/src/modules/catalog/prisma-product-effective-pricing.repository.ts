import { database } from "../../database.js";

import type {
  PartnerCompanyStatus,
} from "../partners/partner.repository.js";
import type {
  ProductBookingUnit,
  ProductStatus,
} from "./product-catalog.repository.js";
import type {
  CurrentBasePriceRecord,
  CurrentPartnerOverrideRecord,
  EffectivePricingPartnerRecord,
  EffectivePricingProductRecord,
  ProductEffectivePricingRepository,
} from "./product-effective-pricing.repository.js";
import type {
  ProductPriceChargeUnit,
} from "./product-pricing.repository.js";

type DecimalLike = Readonly<{
  toFixed: (fractionDigits?: number) => string;
}>;

function assertUsd(currencyCode: string): "USD" {
  if (currencyCode !== "USD") {
    throw new Error(
      `Unexpected effective-pricing currency: ${currencyCode}.`,
    );
  }

  return "USD";
}

export class PrismaProductEffectivePricingRepository
  implements ProductEffectivePricingRepository
{
  async listCurrentComponents(productId: string, partnerCompanyId: string) {
    const rows = await database.productPriceComponent.findMany({
      where: { productId, isActive: true },
      select: {
        id: true,
        code: true,
        label: true,
        kind: true,
        minGuests: true,
        maxGuests: true,
        basePrices: {
          where: { effectiveTo: null },
          take: 1,
          select: { amount: true },
        },
        partnerOverrides: {
          where: { partnerCompanyId, effectiveTo: null },
          take: 1,
          select: { amount: true },
        },
      },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });

    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      label: row.label,
      kind: row.kind,
      minGuests: row.minGuests,
      maxGuests: row.maxGuests,
      baseAmount: row.basePrices[0]?.amount.toFixed(2) ?? null,
      partnerAmount: row.partnerOverrides[0]?.amount.toFixed(2) ?? null,
    }));
  }
  async findProduct(
    productId: string,
  ): Promise<EffectivePricingProductRecord | null> {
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

  async findPartnerCompany(
    partnerCompanyId: string,
  ): Promise<EffectivePricingPartnerRecord | null> {
    const partner = await database.partnerCompany.findUnique({
      where: {
        id: partnerCompanyId,
      },
      select: {
        id: true,
        legalName: true,
        displayName: true,
        status: true,
      },
    });

    if (!partner) {
      return null;
    }

    return {
      id: partner.id,
      legalName: partner.legalName,
      displayName: partner.displayName,
      status: partner.status as PartnerCompanyStatus,
    };
  }

  async listCurrentBasePrices(
    productId: string,
    chargeUnits: readonly ProductPriceChargeUnit[],
  ): Promise<readonly CurrentBasePriceRecord[]> {
    const prices = await database.productBasePrice.findMany({
      where: {
        productId,
        chargeUnit: {
          in: [...chargeUnits],
        },
        effectiveTo: null,
      },
    });

    return prices.map((price) => {
      const amount = price.amount as DecimalLike;

      return {
        id: price.id,
        productId: price.productId,
        chargeUnit:
          price.chargeUnit as ProductPriceChargeUnit,
        amount: amount.toFixed(2),
        currencyCode: assertUsd(price.currencyCode),
        effectiveFrom: price.effectiveFrom,
      };
    });
  }

  async listCurrentPartnerOverrides(
    productId: string,
    partnerCompanyId: string,
    chargeUnits: readonly ProductPriceChargeUnit[],
  ): Promise<readonly CurrentPartnerOverrideRecord[]> {
    const overrides =
      await database.partnerProductPriceOverride.findMany({
        where: {
          productId,
          partnerCompanyId,
          chargeUnit: {
            in: [...chargeUnits],
          },
          effectiveTo: null,
        },
      });

    return overrides.map((override) => {
      const amount = override.amount as DecimalLike;

      return {
        id: override.id,
        partnerCompanyId: override.partnerCompanyId,
        productId: override.productId,
        chargeUnit:
          override.chargeUnit as ProductPriceChargeUnit,
        amount: amount.toFixed(2),
        currencyCode: assertUsd(override.currencyCode),
        effectiveFrom: override.effectiveFrom,
      };
    });
  }
}
