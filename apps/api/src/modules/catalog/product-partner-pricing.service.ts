import { normalizeUsdAmount } from "../../money.js";
import type {
  ProductBookingUnit,
} from "./product-catalog.repository.js";
import type {
  ProductPriceChargeUnit,
} from "./product-pricing.repository.js";
import type {
  PartnerProductPriceOverrideRecord,
  ProductPartnerPricingRepository,
} from "./product-partner-pricing.repository.js";

const blockedPartnerStatuses = [
  "REJECTED",
  "ARCHIVED",
] as const;

export type PartnerProductPriceOverrideView = Readonly<{
  id: string;
  partnerCompanyId: string;
  productId: string;
  chargeUnit: ProductPriceChargeUnit;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: string;
  effectiveTo: string | null;
  isCurrent: boolean;
  createdByUserId: string;
  createdAt: string;
  partnerCompany: Readonly<{
    id: string;
    legalName: string;
    displayName: string | null;
    status: string;
  }>;
}>;

export class PartnerPricingProductNotFoundError extends Error {
  constructor() {
    super("The requested product was not found.");
    this.name = "PartnerPricingProductNotFoundError";
  }
}

export class PartnerPricingPartnerNotFoundError extends Error {
  constructor() {
    super("The requested partner company was not found.");
    this.name = "PartnerPricingPartnerNotFoundError";
  }
}

export class PartnerPricingProductArchivedError extends Error {
  constructor() {
    super("Partner price overrides cannot be changed for an archived product.");
    this.name = "PartnerPricingProductArchivedError";
  }
}

export class PartnerPricingPartnerBlockedError extends Error {
  constructor(status: string) {
    super(
      `Partner price overrides cannot be changed while the partner status is ${status}.`,
    );
    this.name = "PartnerPricingPartnerBlockedError";
  }
}

export class PartnerPricingChargeUnitError extends Error {
  constructor(
    bookingUnit: ProductBookingUnit,
    chargeUnit: ProductPriceChargeUnit,
  ) {
    super(
      `${chargeUnit} pricing is not valid for booking unit ${bookingUnit}.`,
    );
    this.name = "PartnerPricingChargeUnitError";
  }
}

export class PartnerPricingBasePriceMissingError extends Error {
  constructor(chargeUnit: ProductPriceChargeUnit) {
    super(
      `A current global base price for ${chargeUnit} must exist before creating a partner override.`,
    );
    this.name = "PartnerPricingBasePriceMissingError";
  }
}

export class PartnerPricingOverrideNotFoundError extends Error {
  constructor() {
    super("No current partner override exists for this price.");
    this.name = "PartnerPricingOverrideNotFoundError";
  }
}

function allowedChargeUnits(
  bookingUnit: ProductBookingUnit,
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

function toView(
  override: PartnerProductPriceOverrideRecord,
): PartnerProductPriceOverrideView {
  return {
    id: override.id,
    partnerCompanyId: override.partnerCompanyId,
    productId: override.productId,
    chargeUnit: override.chargeUnit,
    amount: override.amount,
    currencyCode: override.currencyCode,
    effectiveFrom: override.effectiveFrom.toISOString(),
    effectiveTo: override.effectiveTo?.toISOString() ?? null,
    isCurrent: override.effectiveTo === null,
    createdByUserId: override.createdByUserId,
    createdAt: override.createdAt.toISOString(),
    partnerCompany: {
      id: override.partnerCompany.id,
      legalName: override.partnerCompany.legalName,
      displayName: override.partnerCompany.displayName,
      status: override.partnerCompany.status,
    },
  };
}

export class ProductPartnerPricingService {
  constructor(
    private readonly repository: ProductPartnerPricingRepository,
  ) {}

  async listOverrides(
    productId: string, options?: Readonly<{ currentOnly?: boolean; partnerCompanyId?: string }>,
  ): Promise<Readonly<{
    product: Readonly<{
      id: string;
      code: string;
      name: string;
      bookingUnit: ProductBookingUnit;
      status: string;
      allowedChargeUnits: readonly ProductPriceChargeUnit[];
    }>;
    overrides: readonly PartnerProductPriceOverrideView[];
  }>> {
    const product = await this.repository.findProduct(productId);

    if (!product) {
      throw new PartnerPricingProductNotFoundError();
    }

    const overrides =
      await this.repository.listOverrideHistory(productId, options);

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
      overrides: overrides.map(toView),
    };
  }

  async setOverride(
    productId: string,
    input: Readonly<{
      partnerCompanyId: string;
      chargeUnit: ProductPriceChargeUnit;
      amount: string;
      createdByUserId: string;
    }>,
  ): Promise<PartnerProductPriceOverrideView> {
    const product = await this.repository.findProduct(productId);

    if (!product) {
      throw new PartnerPricingProductNotFoundError();
    }

    // Archived products can set partner overrides

    const partner =
      await this.repository.findPartnerCompany(
        input.partnerCompanyId,
      );

    if (!partner) {
      throw new PartnerPricingPartnerNotFoundError();
    }

    if (
      blockedPartnerStatuses.includes(
        partner.status as (typeof blockedPartnerStatuses)[number],
      )
    ) {
      throw new PartnerPricingPartnerBlockedError(
        partner.status,
      );
    }

    const allowed = allowedChargeUnits(product.bookingUnit);

    if (!allowed.includes(input.chargeUnit)) {
      throw new PartnerPricingChargeUnitError(
        product.bookingUnit,
        input.chargeUnit,
      );
    }

    const hasBasePrice =
      await this.repository.hasCurrentBasePrice(
        product.id,
        input.chargeUnit,
      );

    if (!hasBasePrice) {
      throw new PartnerPricingBasePriceMissingError(
        input.chargeUnit,
      );
    }

    const override =
      await this.repository.setCurrentOverride({
        partnerCompanyId: partner.id,
        productId: product.id,
        chargeUnit: input.chargeUnit,
        amount: normalizeUsdAmount(input.amount),
        createdByUserId: input.createdByUserId,
        effectiveAt: new Date(),
      });

    return toView(override);
  }

  async clearOverride(
    productId: string,
    partnerCompanyId: string,
    chargeUnit: ProductPriceChargeUnit,
  ): Promise<void> {
    const product = await this.repository.findProduct(productId);

    if (!product) {
      throw new PartnerPricingProductNotFoundError();
    }

    const partner =
      await this.repository.findPartnerCompany(
        partnerCompanyId,
      );

    if (!partner) {
      throw new PartnerPricingPartnerNotFoundError();
    }

    const closed =
      await this.repository.closeCurrentOverride(
        product.id,
        partner.id,
        chargeUnit,
        new Date(),
      );

    if (!closed) {
      throw new PartnerPricingOverrideNotFoundError();
    }
  }
}
