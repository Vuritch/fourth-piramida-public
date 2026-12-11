import { normalizeUsdAmount } from "../../money.js";
import type {
  ProductBookingUnit,
} from "./product-catalog.repository.js";
import type {
  ProductBasePriceRecord,
  ProductPriceChargeUnit,
  ProductPricingRepository,
} from "./product-pricing.repository.js";

export type ProductBasePriceView = Readonly<{
  id: string;
  productId: string;
  chargeUnit: ProductPriceChargeUnit;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: string;
  effectiveTo: string | null;
  isCurrent: boolean;
  createdByUserId: string;
  createdAt: string;
}>;

export class ProductPricingProductNotFoundError extends Error {
  constructor() {
    super("The requested product was not found.");
    this.name = "ProductPricingProductNotFoundError";
  }
}

export class ProductPricingArchivedProductError extends Error {
  constructor() {
    super("Base pricing cannot be changed for an archived product.");
    this.name = "ProductPricingArchivedProductError";
  }
}

export class ProductPricingChargeUnitError extends Error {
  constructor(
    bookingUnit: ProductBookingUnit,
    chargeUnit: ProductPriceChargeUnit,
  ) {
    super(
      `${chargeUnit} pricing is not valid for booking unit ${bookingUnit}.`,
    );
    this.name = "ProductPricingChargeUnitError";
  }
}

function toView(
  price: ProductBasePriceRecord,
): ProductBasePriceView {
  return {
    id: price.id,
    productId: price.productId,
    chargeUnit: price.chargeUnit,
    amount: price.amount,
    currencyCode: price.currencyCode,
    effectiveFrom: price.effectiveFrom.toISOString(),
    effectiveTo: price.effectiveTo?.toISOString() ?? null,
    isCurrent: price.effectiveTo === null,
    createdByUserId: price.createdByUserId,
    createdAt: price.createdAt.toISOString(),
  };
}

export function allowedChargeUnits(
  bookingUnit: ProductBookingUnit = "PER_PERSON",
): readonly ProductPriceChargeUnit[] {
  switch (bookingUnit) {
    case "PER_PERSON":
      return ["ADULT", "CHILD", "INFANT"];
    case "PER_VEHICLE":
    case "PER_GROUP":
      return ["UNIT"];
    case "MIXED":
      return ["ADULT", "CHILD", "INFANT", "UNIT"];
  }
}

export class ProductPricingService {
  constructor(
    private readonly repository: ProductPricingRepository,
  ) {}

  async listBasePrices(
    productId: string, currentOnly = false,
  ): Promise<Readonly<{
    product: Readonly<{
      id: string;
      code: string;
      name: string;
      bookingUnit: ProductBookingUnit;
      status: string;
      allowedChargeUnits: readonly ProductPriceChargeUnit[];
    }>;
    prices: readonly ProductBasePriceView[];
  }>> {
    const product = await this.repository.findProduct(productId);

    if (!product) {
      throw new ProductPricingProductNotFoundError();
    }

    const prices =
      await this.repository.listPriceHistory(productId, currentOnly);

    return {
      product: {
        id: product.id,
        code: product.code,
        name: product.name,
        bookingUnit: product.bookingUnit,
        status: product.status,
        allowedChargeUnits: allowedChargeUnits(
          product.bookingUnit,
        ),
      },
      prices: prices.map(toView),
    };
  }

  async setBasePrice(
    productId: string,
    input: Readonly<{
      chargeUnit: ProductPriceChargeUnit;
      amount: string;
      createdByUserId: string;
    }>,
  ): Promise<ProductBasePriceView> {
    const product = await this.repository.findProduct(productId);

    if (!product) {
      throw new ProductPricingProductNotFoundError();
    }

    // Archived products can set pricing

    const allowed = allowedChargeUnits(product.bookingUnit);

    if (!allowed.includes(input.chargeUnit)) {
      throw new ProductPricingChargeUnitError(
        product.bookingUnit,
        input.chargeUnit,
      );
    }

    const normalizedAmount = normalizeUsdAmount(input.amount);

    const price = await this.repository.setCurrentBasePrice({
      productId: product.id,
      chargeUnit: input.chargeUnit,
      amount: normalizedAmount,
      createdByUserId: input.createdByUserId,
      effectiveAt: new Date(),
    });

    return toView(price);
  }
}
