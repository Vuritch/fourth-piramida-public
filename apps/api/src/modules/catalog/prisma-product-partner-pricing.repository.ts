import { recordAudit } from "../audit/audit-recording.js";
import { database, databaseSchemaSql } from "../../database.js";

import type {
  PartnerCompanyStatus,
} from "../partners/partner.repository.js";
import type {
  ProductBookingUnit,
  ProductStatus,
} from "./product-catalog.repository.js";
import type {
  ProductPriceChargeUnit,
} from "./product-pricing.repository.js";
import type {
  PartnerPricingCompanyRecord,
  PartnerPricingProductRecord,
  PartnerProductPriceOverrideRecord,
  ProductPartnerPricingRepository,
  SetPartnerProductPriceOverrideInput,
} from "./product-partner-pricing.repository.js";

type DecimalLike = Readonly<{
  toFixed: (fractionDigits?: number) => string;
}>;

type PartnerCompanyShape = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
}>;

function mapPartnerCompany(
  partner: PartnerCompanyShape,
): PartnerPricingCompanyRecord {
  return {
    id: partner.id,
    legalName: partner.legalName,
    displayName: partner.displayName,
    status: partner.status as PartnerCompanyStatus,
  };
}

function mapOverride(
  override: Readonly<{
    id: string;
    partnerCompanyId: string;
    productId: string;
    chargeUnit: string;
    amount: DecimalLike;
    currencyCode: string;
    effectiveFrom: Date;
    effectiveTo: Date | null;
    createdByUserId: string;
    createdAt: Date;
    partnerCompany: PartnerCompanyShape;
  }>,
): PartnerProductPriceOverrideRecord {
  if (override.currencyCode !== "USD") {
    throw new Error(
      `Unexpected partner override currency: ${override.currencyCode}.`,
    );
  }

  return {
    id: override.id,
    partnerCompanyId: override.partnerCompanyId,
    productId: override.productId,
    chargeUnit:
      override.chargeUnit as ProductPriceChargeUnit,
    amount: override.amount.toFixed(2),
    currencyCode: "USD",
    effectiveFrom: override.effectiveFrom,
    effectiveTo: override.effectiveTo,
    createdByUserId: override.createdByUserId,
    createdAt: override.createdAt,
    partnerCompany: mapPartnerCompany(
      override.partnerCompany,
    ),
  };
}

export class PrismaProductPartnerPricingRepository
  implements ProductPartnerPricingRepository
{
  async findProduct(
    productId: string,
  ): Promise<PartnerPricingProductRecord | null> {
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
  ): Promise<PartnerPricingCompanyRecord | null> {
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

    return partner ? mapPartnerCompany(partner) : null;
  }

  async hasCurrentBasePrice(
    productId: string,
    chargeUnit: ProductPriceChargeUnit,
  ): Promise<boolean> {
    const count = await database.productBasePrice.count({
      where: {
        productId,
        chargeUnit,
        effectiveTo: null,
      },
    });

    return count > 0;
  }

  async listOverrideHistory(
    productId: string, options?: Readonly<{ currentOnly?: boolean; partnerCompanyId?: string }>,
  ): Promise<readonly PartnerProductPriceOverrideRecord[]> {
    const overrides =
      await database.partnerProductPriceOverride.findMany({
        where: {
          productId, ...(options?.currentOnly ? { effectiveTo: null } : {}),
          ...(options?.partnerCompanyId ? { partnerCompanyId: options.partnerCompanyId } : {}),
        },
        include: {
          partnerCompany: {
            select: {
              id: true,
              legalName: true,
              displayName: true,
              status: true,
            },
          },
        },
        orderBy: [
          {
            partnerCompanyId: "asc",
          },
          {
            chargeUnit: "asc",
          },
          {
            effectiveFrom: "desc",
          },
        ],
      });

    return overrides.map(mapOverride);
  }

  async setCurrentOverride(
    input: SetPartnerProductPriceOverrideInput,
  ): Promise<PartnerProductPriceOverrideRecord> {
    return database.$transaction(async (transaction) => {
      await transaction.partnerProductPriceOverride.updateMany({
        where: {
          partnerCompanyId: input.partnerCompanyId,
          productId: input.productId,
          chargeUnit: input.chargeUnit,
          effectiveTo: null,
        },
        data: {
          effectiveTo: input.effectiveAt,
        },
      });

      const override =
        await transaction.partnerProductPriceOverride.create({
          data: {
            partnerCompanyId: input.partnerCompanyId,
            productId: input.productId,
            chargeUnit: input.chargeUnit,
            amount: input.amount,
            currencyCode: "USD",
            effectiveFrom: input.effectiveAt,
            createdByUserId: input.createdByUserId,
          },
          include: {
            partnerCompany: {
              select: {
                id: true,
                legalName: true,
                displayName: true,
                status: true,
              },
            },
          },
        });

      return mapOverride(override);
    });
  }

  async closeCurrentOverride(
    productId: string,
    partnerCompanyId: string,
    chargeUnit: ProductPriceChargeUnit,
    effectiveAt: Date,
  ): Promise<boolean> {
    return database.$transaction(async transaction=>{
      await transaction.$executeRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.products WHERE id=$1::uuid FOR UPDATE`,productId);
      const current=await transaction.partnerProductPriceOverride.findFirst({where:{productId,partnerCompanyId,chargeUnit,effectiveTo:null}});
      if(!current)return false;
      const result=await transaction.partnerProductPriceOverride.updateMany({where:{productId,partnerCompanyId,chargeUnit,effectiveTo:null},data:{effectiveTo:effectiveAt}});
      if(result.count>0)await recordAudit(transaction,{category:"PRICING",entityType:"PRODUCT",entityId:productId,partnerCompanyId,action:"PARTNER_PRICE_CLEARED",before:{amount:current.amount.toFixed(2),currencyCode:current.currencyCode},after:{partnerOverride:false},context:{partnerCompanyId,chargeUnit}});
      return result.count>0;
    },{isolationLevel:"Serializable"});
  }
}
