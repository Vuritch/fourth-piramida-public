import type {
  ProductBookingUnit,
  ProductStatus,
} from "./product-catalog.repository.js";

export const productPriceChargeUnits = [
  "ADULT",
  "CHILD",
  "INFANT",
  "UNIT",
] as const;

export type ProductPriceChargeUnit =
  (typeof productPriceChargeUnits)[number];

export type ProductPricingProductRecord = Readonly<{
  id: string;
  code: string;
  name: string;
  bookingUnit: ProductBookingUnit;
  status: ProductStatus;
}>;

export type ProductBasePriceRecord = Readonly<{
  id: string;
  productId: string;
  chargeUnit: ProductPriceChargeUnit;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdByUserId: string;
  createdAt: Date;
}>;

export type SetProductBasePriceInput = Readonly<{
  productId: string;
  chargeUnit: ProductPriceChargeUnit;
  amount: string;
  createdByUserId: string;
  effectiveAt: Date;
}>;

export interface ProductPricingRepository {
  findProduct(
    productId: string,
  ): Promise<ProductPricingProductRecord | null>;

  listPriceHistory(
    productId: string, currentOnly?: boolean,
  ): Promise<readonly ProductBasePriceRecord[]>;

  setCurrentBasePrice(
    input: SetProductBasePriceInput,
  ): Promise<ProductBasePriceRecord>;
}
