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

export type PartnerPricingProductRecord = Readonly<{
  id: string;
  code: string;
  name: string;
  bookingUnit: ProductBookingUnit;
  status: ProductStatus;
}>;

export type PartnerPricingCompanyRecord = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: PartnerCompanyStatus;
}>;

export type PartnerProductPriceOverrideRecord = Readonly<{
  id: string;
  partnerCompanyId: string;
  productId: string;
  chargeUnit: ProductPriceChargeUnit;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdByUserId: string;
  createdAt: Date;
  partnerCompany: PartnerPricingCompanyRecord;
}>;

export type SetPartnerProductPriceOverrideInput = Readonly<{
  partnerCompanyId: string;
  productId: string;
  chargeUnit: ProductPriceChargeUnit;
  amount: string;
  createdByUserId: string;
  effectiveAt: Date;
}>;

export interface ProductPartnerPricingRepository {
  findProduct(
    productId: string,
  ): Promise<PartnerPricingProductRecord | null>;

  findPartnerCompany(
    partnerCompanyId: string,
  ): Promise<PartnerPricingCompanyRecord | null>;

  hasCurrentBasePrice(
    productId: string,
    chargeUnit: ProductPriceChargeUnit,
  ): Promise<boolean>;

  listOverrideHistory(
    productId: string, options?: Readonly<{ currentOnly?: boolean; partnerCompanyId?: string }>,
  ): Promise<readonly PartnerProductPriceOverrideRecord[]>;

  setCurrentOverride(
    input: SetPartnerProductPriceOverrideInput,
  ): Promise<PartnerProductPriceOverrideRecord>;

  closeCurrentOverride(
    productId: string,
    partnerCompanyId: string,
    chargeUnit: ProductPriceChargeUnit,
    effectiveAt: Date,
  ): Promise<boolean>;
}
