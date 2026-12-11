import { extraServiceQuantity } from "../bookings/booking-extra-services.js";
import { extraPriceUnit } from "./product-extra-services.service.js";

export function getPublicProductSelect(now: Date = new Date()) {
  return {
    id: true,
    code: true,
    name: true,
    bookingUnit: true,
    serviceLocation: true,
    durationMinutes: true,
    bookingCutoffMinutes: true,
    guestLanguageCodes: true,
    guideLanguageMode: true,
    hidePriceOnLanding: true,
    category: {
      select: {
        code: true,
        name: true,
        sortOrder: true,
        translations: { select: { locale: true, name: true } },
      },
    },
    translations: {
      select: {
        locale: true,
        name: true,
        shortDescription: true,
        highlights: true,
        included: true,
        notIncluded: true,
        pickupInformation: true,
        cancellationCopy: true,
      },
    },
    media: { where: { role: "COVER" as const }, take: 1, select: { sourceUrl: true, altText: true } },
    basePrices: {
      where: { effectiveTo: null, effectiveFrom: { lte: now } },
      select: { chargeUnit: true, amount: true, currencyCode: true },
    },
    priceComponents: {
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" as const }, { code: "asc" as const }],
      select: {
        code: true,
        label: true,
        kind: true,
        minGuests: true,
        maxGuests: true,
        basePrices: {
          where: { effectiveTo: null, effectiveFrom: { lte: now } },
          select: { amount: true, currencyCode: true },
        },
      },
    },
    ageBands: {
      select: { code: true, minAgeYears: true, maxAgeYears: true },
    },
    optionGroups: {
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" as const }, { code: "asc" as const }],
      select: {
        code: true,
        label: true,
        isRequired: true,
        selectionMode: true,
        choices: {
          where: { isActive: true, OR: [{ extraPricingUnit: null }, { partnerSelectable: true }] },
          orderBy: [{ sortOrder: "asc" as const }, { code: "asc" as const }],
          select: {
            id: true,
            code: true,
            label: true,
            isIncluded: true,
            extraPricingUnit: true,
            partnerSelectable: true,
            eligibleAdults: true,
            eligibleChildren: true,
            eligibleInfants: true,
            minQuantity: true,
            maxQuantity: true,
            basePrices: {
              where: { effectiveTo: null, effectiveFrom: { lte: now } },
              select: { unit: true, amount: true, currencyCode: true },
            },
          },
        },
      },
    },
  };
}

export const publicProductSelect = new Proxy({} as any, {
  get(_target, prop) {
    return (getPublicProductSelect() as any)[prop];
  },
});

// The headline uses one adult, no children/infants and one group/vehicle.
// Match the quote engine: multiple price rows on a choice are additive.
function priceCents(price: any, currency: string): number | null {
  if (!price || (price.currencyCode ?? "USD").trim() !== currency) return null;
  const amount = Number(price.amount);
  const cents = Math.round(amount * 100);
  return Number.isFinite(amount) && amount >= 0 && Number.isSafeInteger(cents) ? cents : null;
}

function getChoicePrice(choice: any, currency: string): number | null {
  if (choice.extraPricingUnit != null) {
    const unit = extraPriceUnit(choice.extraPricingUnit);
    const base = choice.extraPricingUnit === "PER_PASSENGER" ? choice.basePrices?.find((price: any) => price.unit === "ADULT") ?? choice.basePrices?.find((price: any) => price.unit === "PERSON") : choice.basePrices?.find((price: any) => price.unit === unit);
    if (!base) return null;
    const price = priceCents(base, currency);
    try {
      const quantity = extraServiceQuantity(choice, { adultCount: 1, childCount: 0, infantCount: 0 },
        choice.extraPricingUnit === "PER_UNIT" ? { [choice.id]: choice.minQuantity } : {});
      return price === null ? null : price * quantity;
    } catch { return null; }
  }
  if (choice.isIncluded) return 0;
  if (!choice.basePrices?.length) return null;
  let total = 0;
  for (const price of choice.basePrices) {
    if (price.unit === "CHILD" || price.unit === "INFANT") continue;
    const cents = priceCents(price, currency);
    if (cents === null) return null;
    total += cents;
  }
  return Number.isSafeInteger(total) ? total : null;
}

function computeMandatoryOptionsTotal(optionGroups: any[] | undefined, currency: string): number | null {
  let total = 0;
  for (const group of optionGroups ?? []) {
    if (!group.isRequired) continue;
    const prices = (group.choices ?? []).map((choice: any) => getChoicePrice(choice, currency))
      .filter((price: number | null): price is number => price !== null);
    if (!prices.length) return null;
    total += Math.min(...prices);
  }
  return Number.isSafeInteger(total) ? total : null;
}

type PublicPriceBasis = "PERSON" | "VEHICLE" | "GROUP" | "BOOKING" | "SAMPLE_PARTY";
function headlineBasis(product: any, currency: string): PublicPriceBasis {
  if (product.bookingUnit === "MIXED") return "SAMPLE_PARTY";
  const bases = new Set<PublicPriceBasis>();
  const components = product.priceComponents ?? [];
  if (components.length) {
    for (const component of components) {
      if (component.kind === "GUEST_RANGE" && ((component.minGuests ?? 0) > 1 || (component.maxGuests ?? Infinity) < 1)) continue;
      bases.add(component.kind === "PERSON" ? "PERSON" : component.kind === "VEHICLE" ? "VEHICLE" : component.kind === "GUEST_RANGE" ? "GROUP" : "BOOKING");
    }
  } else bases.add(product.bookingUnit === "PER_VEHICLE" ? "VEHICLE" : product.bookingUnit === "PER_GROUP" ? "GROUP" : "PERSON");
  for (const group of product.optionGroups ?? []) {
    if (!group.isRequired) continue;
    const priced = (group.choices ?? []).map((choice: any) => ({ choice, cents: getChoicePrice(choice, currency) }))
      .filter((item: { cents: number | null }) => item.cents !== null)
      .sort((a: { cents: number }, b: { cents: number }) => a.cents - b.cents);
    const selected = priced[0];
    if (!selected || selected.cents === 0) continue;
    const choice = selected.choice;
    if (choice.extraPricingUnit != null) {
      bases.add(choice.extraPricingUnit === "PER_PASSENGER" ? "PERSON" : choice.extraPricingUnit === "PER_BOOKING" ? "BOOKING" : "SAMPLE_PARTY");
    } else for (const price of choice.basePrices) {
      if (price.unit === "CHILD" || price.unit === "INFANT" || Number(price.amount) === 0) continue;
      bases.add(price.unit === "ADULT" || price.unit === "PERSON" ? "PERSON" : price.unit === "VEHICLE" ? "VEHICLE" : "BOOKING");
    }
  }
  return "PERSON";
}

export function formatPublicTrip(
  product: any,
  locale: string,
  defaultLocale: string,
) {
  const codes = [...new Set([...localeCandidates(locale), defaultLocale, "en"])];
  const candidates = codes.map(code => product.translations.find((item: any) => item.locale === code)).filter(Boolean);
  const categoryName =
    codes.map(code => product.category.translations.find((item: any) => item.locale === code)?.name).find(Boolean) ??
    product.category.name;

  let fromPrice: { amount: string; currencyCode: string; chargeUnit: string; basis?: PublicPriceBasis } | null = null;
  if (product.priceComponents && product.priceComponents.length > 0) {
    const applicableComponents = product.priceComponents.filter((comp: any) => {
      if (comp.kind === "PERSON" || comp.kind === "FLAT") return true;
      if (comp.kind === "VEHICLE") return true;
      if (comp.kind === "GUEST_RANGE") {
        return (comp.minGuests ?? 0) <= 1 && (comp.maxGuests === null || comp.maxGuests >= 1);
      }
      return true;
    });

    const hasMissingPrice = applicableComponents.some((comp: any) => !comp.basePrices || comp.basePrices.length === 0);
    if (!hasMissingPrice && applicableComponents.length > 0) {
      let totalCents = 0;
      const currencyCode = (applicableComponents[0].basePrices[0].currencyCode ?? "USD").trim();
      let chargeUnit = "ADULT";
      for (const comp of applicableComponents) {
        const bp = comp.basePrices[0];
        if (bp) {
          const compAmount = priceCents(bp, currencyCode);
          if (compAmount === null) { totalCents = NaN; break; }
          totalCents += compAmount;
          if (comp.kind === "PERSON") chargeUnit = "ADULT";
        }
      }
      const mandatory = computeMandatoryOptionsTotal(product.optionGroups, currencyCode);
      if (mandatory !== null && Number.isSafeInteger(totalCents + mandatory)) fromPrice = {
        amount: ((totalCents + mandatory) / 100).toFixed(2),
        currencyCode,
        chargeUnit,
      };
    }
  } else {
    const price = product.basePrices?.find((item: any) => item.chargeUnit === "ADULT") ?? product.basePrices?.find((item: any) => item.chargeUnit === "UNIT") ?? product.basePrices?.find((item: any) => item.chargeUnit === "PERSON");
    if (price) {
      const chargeUnit = "ADULT";
      const currency = (price.currencyCode ?? "USD").trim();
      const baseAmount = priceCents(price, currency);
      const mandatoryOptions = computeMandatoryOptionsTotal(product.optionGroups, currency);
      if (baseAmount !== null && mandatoryOptions !== null && Number.isSafeInteger(baseAmount + mandatoryOptions)) fromPrice = {
        amount: ((baseAmount + mandatoryOptions) / 100).toFixed(2),
        currencyCode: price.currencyCode ?? "USD",
        chargeUnit,
      };
    } else {
      fromPrice = null;
    }
  }

  const isPriceHidden = Boolean(product.hidePriceOnLanding);
  if (isPriceHidden) {
    fromPrice = null;
  } else if (fromPrice) {
    fromPrice.basis = headlineBasis(product, fromPrice.currencyCode);
  }
  return {
    id: product.id,
    code: product.code,
    name: candidates.map((item: any) => item.name).find((value: any) => value.trim()) ?? product.name,
    shortDescription: candidates.map((item: any) => item.shortDescription).find((value: any) => value?.trim()) ?? null,
    highlights: candidates.map((item: any) => item.highlights).find((value: any) => value && value.length > 0) ?? [],
    included: candidates.map((item: any) => item.included).find((value: any) => value && value.length > 0) ?? [],
    notIncluded: candidates.map((item: any) => item.notIncluded).find((value: any) => value && value.length > 0) ?? [],
    pickupInformation: candidates.map((item: any) => item.pickupInformation).find((value: any) => value?.trim()) ?? null,
    cancellationCopy: candidates.map((item: any) => item.cancellationCopy).find((value: any) => value?.trim()) ?? null,
    serviceLocation: product.serviceLocation,
    durationMinutes: product.durationMinutes,
    bookingCutoffMinutes: product.bookingCutoffMinutes,
    bookingUnit: "PER_PERSON",
    guestLanguageCodes: product.guestLanguageCodes,
    guideLanguageMode: product.guideLanguageMode,
    category: { code: product.category.code, name: categoryName, sortOrder: product.category.sortOrder },
    coverImage: product.media?.[0] ? { url: product.media[0].sourceUrl, altText: product.media[0].altText } : null,
    hidePriceOnLanding: isPriceHidden,
    fromPrice,
    prices: isPriceHidden
      ? []
      : product.priceComponents && product.priceComponents.length > 0
      ? product.priceComponents.flatMap((c: any) => (c.basePrices ?? []).map((p: any) => ({
          chargeUnit: c.kind === "PERSON" ? "ADULT" : c.kind,
          amount: Number(p.amount).toFixed(2),
          currencyCode: p.currencyCode,
        })))
      : (product.basePrices ?? []).map((p: any) => ({
          chargeUnit: p.chargeUnit,
          amount: Number(p.amount).toFixed(2),
          currencyCode: p.currencyCode,
        })),
    ageBands: (product.ageBands ?? []).map((band: any) => ({
      code: band.code,
      minAgeYears: band.minAgeYears,
      maxAgeYears: band.maxAgeYears,
    })),
    options: (product.optionGroups ?? []).filter((group: any) => group.choices.length > 0).map((group: any) => ({
      code: group.code,
      label: group.label,
      isRequired: group.isRequired,
      selectionMode: group.selectionMode,
      choices: group.choices.map((choice: any) => ({
        code: choice.code,
        label: choice.label,
        isIncluded: choice.isIncluded,
        prices: isPriceHidden
          ? []
          : choice.basePrices.filter((bp: any) => choice.extraPricingUnit !== "PER_PASSENGER" || (bp.unit !== "ADULT" || choice.eligibleAdults) && (bp.unit !== "CHILD" || choice.eligibleChildren) && (bp.unit !== "INFANT" || choice.eligibleInfants)).map((bp: any) => ({
              unit: bp.unit,
              amount: bp.amount.toFixed(2),
              currencyCode: bp.currencyCode,
            })),
      })),
    })),
  };
}

export async function localizePublicTripLabels(trips: ReturnType<typeof formatPublicTrip>[], locale: string) {
  const options = trips.flatMap(trip => trip.options);
  const t = await businessLabels(locale, {
    "image-alt": trips.map(trip => trip.coverImage?.altText),
    "option-group": options.map(option => option.label),
    "option-choice": options.flatMap(option => option.choices.map((choice: { label: string }) => choice.label)),
  }, undefined, false);
  return trips.map(trip => ({ ...trip,
    coverImage: trip.coverImage && { ...trip.coverImage, altText: t("image-alt", trip.coverImage.altText) },
    options: trip.options.map((group: { label: string; choices: { label: string }[] }) => ({ ...group,
      label: t("option-group", group.label), choices: group.choices.map(choice => ({ ...choice, label: t("option-choice", choice.label) })),
    })),
  }));
}

import { localeCandidates } from "@fourth-piramida/localization";
import { businessLabels } from "../localization/business-labels.js";
