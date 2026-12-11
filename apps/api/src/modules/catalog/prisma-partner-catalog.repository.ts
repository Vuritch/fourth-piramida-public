import { database } from "../../database.js";
import { defaultLanguageCode } from "../localization/default-language.js";
import { businessLabels } from "../localization/business-labels.js";
import { localeCandidates } from "@fourth-piramida/localization";
import { allowedChargeUnits } from "./product-pricing.service.js";
import { partnerProductAccessWhere } from "./product-partner-access.js";
import { summarizePartnerGuideSchedules } from "./partner-guide-schedule.js";
import { readUnlimitedGuideRules } from "./unlimited-guide-schedule.js";

import type { PartnerCatalogRepository, PartnerCatalogFilters } from "./partner-catalog.service.js";

export function partnerCatalogFilterWhere(filters: PartnerCatalogFilters = {}) {
  const durations = { UP_TO_2H: { lte: 120 }, "2_TO_4H": { gt: 120, lt: 240 }, "4H_PLUS": { gte: 240 } };
  return { ...(filters.city ? { serviceLocation: { contains: filters.city, mode: "insensitive" as const } } : {}),
    ...(filters.duration ? { durationMinutes: durations[filters.duration] } : {}) };
}

export class PrismaPartnerCatalogRepository implements PartnerCatalogRepository {
  async listPublished(locale: string, partnerCompanyId: string, options?: PartnerCatalogFilters & {
    cursor?: string; pageSize?: number; search?: string; category?: string;
  }) {
    const defaultLocale = await defaultLanguageCode();
    const locales = [...new Set([...localeCandidates(locale), defaultLocale, "en"])];
    const products = await database.product.findMany({
      where: { ...partnerProductAccessWhere(partnerCompanyId), status: "PUBLISHED", category: { isActive: true,
        ...(options?.category ? { code: options.category } : {}) },
        ...(options?.search ? { OR: [
          { code: { contains: options.search, mode: "insensitive" } },
          { name: { contains: options.search, mode: "insensitive" } },
          { serviceLocation: { contains: options.search, mode: "insensitive" } },
          { translations: { some: { locale: { in: locales }, name: { contains: options.search, mode: "insensitive" } } } },
        ] } : {}), ...partnerCatalogFilterWhere(options) },
      select: {
        id: true,
        code: true,
        name: true,
        bookingUnit: true,
        serviceLocation: true,
        durationMinutes: true,
        bookingCutoffMinutes: true,
        guestLanguageCodes: true,
        category: {
          select: {
            code: true,
            name: true,
            translations: {
              select: { locale: true, name: true },
            },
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
        media: {
          where: { role: "COVER" },
          take: 1,
          select: { sourceUrl: true, altText: true },
        },
        ageBands: {
          select: { code: true, minAgeYears: true, maxAgeYears: true },
        },
        basePrices: { where: { effectiveTo: null },
          select: { chargeUnit: true, amount: true } },
        partnerPriceOverrides: { where: { partnerCompanyId, effectiveTo: null },
          select: { chargeUnit: true, amount: true } },
        priceComponents: { where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
          select: { id: true, code: true, label: true, kind: true,
            minGuests: true, maxGuests: true,
            basePrices: { where: { effectiveTo: null }, take: 1, select: { amount: true } },
            partnerOverrides: { where: { partnerCompanyId, effectiveTo: null },
              take: 1, select: { amount: true } } } },
        optionGroups: {
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
          select: {
            code: true, label: true, isRequired: true, selectionMode: true,
            choices: {
              where: { isActive: true, OR: [{ extraPricingUnit: null }, { partnerSelectable: true }] },
              orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
              select: {
                code: true, label: true, isIncluded: true, extraPricingUnit: true, eligibleAdults: true, eligibleChildren: true, eligibleInfants: true,
                basePrices: { where: { effectiveTo: null }, select: { unit: true, amount: true } },
                partnerOverrides: { where: { partnerCompanyId, effectiveTo: null },
                  select: { unit: true, amount: true } },
              },
            },
          },
        },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      ...(options?.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
      ...(options?.pageSize ? { take: options.pageSize } : {}),
    });

    // Summarize actual future language assignments without exposing internal guide identities.
    // Booking validation remains authoritative for each selected departure.
    const productIds = products.map((product) => product.id);
    const schedules = productIds.length ? await database.guideAssignment.findMany({
      where: { productId: { in: productIds }, startsAt: { gt: new Date() }, guide: { isActive: true } },
      select: { productId: true, languageCode: true, serviceDate: true, departureLocalTime: true },
    }) : [];
    const rules = await readUnlimitedGuideRules(database, productIds);
    const schedulesByProduct = summarizePartnerGuideSchedules(schedules, rules);
    const optionGroups = products.flatMap(product => product.optionGroups);
    const label = await businessLabels(locale, {
      "image-alt": products.map(product => product.media[0]?.altText),
      "price-component": products.flatMap(product => product.priceComponents.map(component => component.label)),
      "option-group": optionGroups.map(group => group.label),
      "option-choice": optionGroups.flatMap(group => group.choices.map(choice => choice.label)),
    });

    return products.map((product) => {
      const guideSchedules = (schedulesByProduct.get(product.id) ?? []).filter((schedule) => product.guestLanguageCodes.includes(schedule.languageCode));
      const candidates = locales.map(code => product.translations.find(item => item.locale === code)).filter(item => item !== undefined);
      const text = (field: "name" | "shortDescription" | "pickupInformation" | "cancellationCopy") =>
        candidates.map((item) => item[field]).find((value) => value?.trim()) ?? null;
      const list = (field: "highlights" | "included" | "notIncluded") =>
        candidates.map((item) => item[field]).find((value) => value.length > 0) ?? [];
      const categoryTranslations = product.category.translations;
      const categoryName = locales.map(code => categoryTranslations.find(item => item.locale === code)?.name).find(Boolean)
        ?? product.category.name;

      return {
        id: product.id,
        code: product.code,
        bookingUnit: "PER_PERSON" as const,
        serviceLocation: product.serviceLocation,
        durationMinutes: product.durationMinutes,
        bookingCutoffMinutes: product.bookingCutoffMinutes,
        guideLanguages: guideSchedules.map((schedule) => schedule.languageCode),
        guideSchedules,
        category: {
          code: product.category.code,
          name: categoryName,
        },
        content: {
          name: text("name") ?? product.name,
          shortDescription: text("shortDescription"),
          highlights: list("highlights"),
          included: list("included"),
          notIncluded: list("notIncluded"),
          pickupInformation: text("pickupInformation"),
          cancellationCopy: text("cancellationCopy"),
        },
        coverImage: product.media[0] ? { ...product.media[0], altText: label("image-alt", product.media[0].altText) } : null,
        ageBands: product.ageBands,
        prices: allowedChargeUnits("PER_PERSON").map((chargeUnit) => {
          const base = product.basePrices.find((row) => row.chargeUnit === chargeUnit);
          const override = product.partnerPriceOverrides.find((row) => row.chargeUnit === chargeUnit);
          return { chargeUnit, amount: base ? (override ?? base).amount.toFixed(2) : null,
            currencyCode: "USD" as const };
        }),
        componentPrices: product.priceComponents.map((component) => {
          const base = component.basePrices[0];
          return { id: component.id, code: component.code, label: label("price-component", component.label),
            kind: component.kind, minGuests: component.minGuests, maxGuests: component.maxGuests,
            amount: base ? (component.partnerOverrides[0] ?? base).amount.toFixed(2) : null,
            currencyCode: "USD" as const };
        }),
        options: product.optionGroups.filter(group => group.choices.length > 0).map((group) => ({
          code: group.code, label: label("option-group", group.label), isRequired: group.isRequired,
          selectionMode: group.selectionMode,
          choices: group.choices.map((choice) => ({
            code: choice.code, label: label("option-choice", choice.label), isIncluded: choice.isIncluded,
            prices: choice.basePrices.filter(base => choice.extraPricingUnit !== "PER_PASSENGER" || (base.unit !== "ADULT" || choice.eligibleAdults) && (base.unit !== "CHILD" || choice.eligibleChildren) && (base.unit !== "INFANT" || choice.eligibleInfants)).map((base) => ({ unit: base.unit,
              amount: (choice.partnerOverrides.find((row) => row.unit === base.unit) ?? base)
                .amount.toFixed(2), currencyCode: "USD" as const }))
              .sort((a, b) => a.unit.localeCompare(b.unit)),
          })),
        })),
      };
    });
  }
}
