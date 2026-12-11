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

export type EffectivePricingProductRecord = Readonly<{
  id: string;
  code: string;
  name: string;
  bookingUnit: ProductBookingUnit;
  status: ProductStatus;
}>;

export type EffectivePricingPartnerRecord = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: PartnerCompanyStatus;
}>;

export type CurrentBasePriceRecord = Readonly<{
  id: string;
  productId: string;
  chargeUnit: ProductPriceChargeUnit;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: Date;
}>;

export type CurrentPartnerOverrideRecord = Readonly<{
  id: string;
  partnerCompanyId: string;
  productId: string;
  chargeUnit: ProductPriceChargeUnit;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: Date;
}>;

export interface ProductEffectivePricingRepository {
  listCurrentComponents(
    productId: string,
    partnerCompanyId: string,
  ): Promise<readonly Readonly<{
    id: string;
    code: string;
    label: string;
    kind: "PERSON" | "VEHICLE" | "GUEST_RANGE" | "FLAT";
    minGuests: number | null;
    maxGuests: number | null;
    baseAmount: string | null;
    partnerAmount: string | null;
  }>[]>;
  findProduct(
    productId: string,
  ): Promise<EffectivePricingProductRecord | null>;

  findPartnerCompany(
    partnerCompanyId: string,
  ): Promise<EffectivePricingPartnerRecord | null>;

  listCurrentBasePrices(
    productId: string,
    chargeUnits: readonly ProductPriceChargeUnit[],
  ): Promise<readonly CurrentBasePriceRecord[]>;

  listCurrentPartnerOverrides(
    productId: string,
    partnerCompanyId: string,
    chargeUnits: readonly ProductPriceChargeUnit[],
  ): Promise<readonly CurrentPartnerOverrideRecord[]>;
}
