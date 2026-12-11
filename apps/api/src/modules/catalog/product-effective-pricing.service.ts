import type {
  ProductBookingUnit,
} from "./product-catalog.repository.js";
import type {
  CurrentBasePriceRecord,
  CurrentPartnerOverrideRecord,
  ProductEffectivePricingRepository,
} from "./product-effective-pricing.repository.js";
import type {
  ProductPriceChargeUnit,
} from "./product-pricing.repository.js";
import { allowedChargeUnits } from "./product-pricing.service.js";

export type EffectivePriceSource =
  | "PARTNER_OVERRIDE"
  | "GLOBAL_BASE"
  | "UNCONFIGURED";

export type EffectivePriceLineView = Readonly<{
  chargeUnit: ProductPriceChargeUnit;
  configured: boolean;
  source: EffectivePriceSource;
  effectivePrice: Readonly<{
    amount: string;
    currencyCode: "USD";
  }> | null;
  basePrice: Readonly<{
    id: string;
    amount: string;
    currencyCode: "USD";
    effectiveFrom: string;
  }> | null;
  partnerOverride: Readonly<{
    id: string;
    amount: string;
    currencyCode: "USD";
    effectiveFrom: string;
  }> | null;
}>;

export type EffectivePricingView = Readonly<{
  product: Readonly<{
    id: string;
    code: string;
    name: string;
    bookingUnit: ProductBookingUnit;
    status: string;
  }>;
  partnerCompany: Readonly<{
    id: string;
    legalName: string;
    displayName: string | null;
    status: string;
  }>;
  currencyCode: "USD";
  prices: readonly EffectivePriceLineView[];
  componentPrices: readonly Readonly<{
    id: string;
    code: string;
    label: string;
    kind: "PERSON" | "VEHICLE" | "GUEST_RANGE" | "FLAT";
    minGuests: number | null;
    maxGuests: number | null;
    configured: boolean;
    source: EffectivePriceSource;
    effectivePrice: Readonly<{ amount: string; currencyCode: "USD" }> | null;
  }>[];
  fullyConfigured: boolean;
}>;

export class EffectivePricingProductNotFoundError extends Error {
  constructor() {
    super("The requested product was not found.");
    this.name = "EffectivePricingProductNotFoundError";
  }
}

export class EffectivePricingPartnerNotFoundError extends Error {
  constructor() {
    super("The requested partner company was not found.");
    this.name = "EffectivePricingPartnerNotFoundError";
  }
}

function mapBasePrice(
  price: CurrentBasePriceRecord | undefined,
) {
  if (!price) {
    return null;
  }

  return {
    id: price.id,
    amount: price.amount,
    currencyCode: price.currencyCode,
    effectiveFrom: price.effectiveFrom.toISOString(),
  } as const;
}

function mapOverride(
  override: CurrentPartnerOverrideRecord | undefined,
) {
  if (!override) {
    return null;
  }

  return {
    id: override.id,
    amount: override.amount,
    currencyCode: override.currencyCode,
    effectiveFrom: override.effectiveFrom.toISOString(),
  } as const;
}

export class ProductEffectivePricingService {
  constructor(
    private readonly repository: ProductEffectivePricingRepository,
  ) {}

  async resolve(
    productId: string,
    partnerCompanyId: string,
  ): Promise<EffectivePricingView> {
    const [product, partner] = await Promise.all([
      this.repository.findProduct(productId),
      this.repository.findPartnerCompany(partnerCompanyId),
    ]);

    if (!product) {
      throw new EffectivePricingProductNotFoundError();
    }

    if (!partner) {
      throw new EffectivePricingPartnerNotFoundError();
    }

    const chargeUnits = allowedChargeUnits(
      product.bookingUnit,
    );

    const [basePrices, overrides, components] = await Promise.all([
      this.repository.listCurrentBasePrices(
        product.id,
        chargeUnits,
      ),
      this.repository.listCurrentPartnerOverrides(
        product.id,
        partner.id,
        chargeUnits,
      ),
      this.repository.listCurrentComponents(product.id, partner.id),
    ]);

    const baseByChargeUnit = new Map<
      ProductPriceChargeUnit,
      CurrentBasePriceRecord
    >(
      basePrices.map((price) => [
        price.chargeUnit,
        price,
      ]),
    );

    const overrideByChargeUnit = new Map<
      ProductPriceChargeUnit,
      CurrentPartnerOverrideRecord
    >(
      overrides.map((override) => [
        override.chargeUnit,
        override,
      ]),
    );

    const prices: EffectivePriceLineView[] =
      chargeUnits.map((chargeUnit) => {
        const base = baseByChargeUnit.get(chargeUnit);
        const override =
          overrideByChargeUnit.get(chargeUnit);

        if (override && base) {
          return {
            chargeUnit,
            configured: true,
            source: "PARTNER_OVERRIDE",
            effectivePrice: {
              amount: override.amount,
              currencyCode: override.currencyCode,
            },
            basePrice: mapBasePrice(base),
            partnerOverride: mapOverride(override),
          };
        }

        if (base) {
          return {
            chargeUnit,
            configured: true,
            source: "GLOBAL_BASE",
            effectivePrice: {
              amount: base.amount,
              currencyCode: base.currencyCode,
            },
            basePrice: mapBasePrice(base),
            partnerOverride: null,
          };
        }

        return {
          chargeUnit,
          configured: false,
          source: "UNCONFIGURED",
          effectivePrice: null,
          basePrice: null,
          partnerOverride: null,
        };
      });

    const componentPrices = components.map((component) => {
      const amount = component.baseAmount === null
        ? null
        : component.partnerAmount ?? component.baseAmount;
      return {
        id: component.id,
        code: component.code,
        label: component.label,
        kind: component.kind,
        minGuests: component.minGuests,
        maxGuests: component.maxGuests,
        configured: amount !== null,
        source: component.baseAmount === null
          ? "UNCONFIGURED" as const
          : component.partnerAmount !== null
          ? "PARTNER_OVERRIDE" as const
          : component.baseAmount !== null
            ? "GLOBAL_BASE" as const
            : "UNCONFIGURED" as const,
        effectivePrice: amount === null
          ? null
          : { amount, currencyCode: "USD" as const },
      };
    });

    return {
      product: {
        id: product.id,
        code: product.code,
        name: product.name,
        bookingUnit: product.bookingUnit,
        status: product.status,
      },
      partnerCompany: {
        id: partner.id,
        legalName: partner.legalName,
        displayName: partner.displayName,
        status: partner.status,
      },
      currencyCode: "USD",
      prices,
      componentPrices,
      fullyConfigured: componentPrices.length > 0
        ? componentPrices.every((component) => component.configured)
        : prices.every((price) => price.configured),
    };
  }
}
