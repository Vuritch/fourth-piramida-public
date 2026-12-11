import { database } from "../../database.js";

import type { ProductReadinessFacts, ProductReadinessRepository } from "./product-readiness.service.js";

export class PrismaProductReadinessRepository implements ProductReadinessRepository {
  constructor(private readonly client: Pick<typeof database, "product" | "platformLanguage"> = database) {}
  async inspect(productId: string): Promise<ProductReadinessFacts | null> {
    const product = await this.client.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        status: true,
        bookingUnit: true,
        durationMinutes: true,
        category: {
          select: {
            isActive: true,
            translations: { select: { locale: true } },
          },
        },
        translations: {
          select: {
            locale: true,
            name: true,
            shortDescription: true,
            pickupInformation: true, cancellationCopy: true,
            highlights: true, included: true, notIncluded: true,
          },
        },
        basePrices: {
          where: { effectiveTo: null },
          select: { chargeUnit: true },
        },
        ageBands: {
          select: { code: true, minAgeYears: true, maxAgeYears: true },
        },
        availabilityPolicy: { select: { serviceMode: true } },
        operatingSeasons: {
          where: { isActive: true }, select: { id: true },
        },
        departureRules: {
          where: { isActive: true }, select: { id: true },
        },
        departureExceptions: {
          where: { state: { in: ["OPEN", "ON_REQUEST"] } }, select: { id: true },
        },
        optionGroups: {
          where: { isActive: true },
          select: {
            label: true,
            choices: {
              where: { isActive: true },
              select: {
                label: true,
                isIncluded: true,
                basePrices: {
                  where: { effectiveTo: null },
                  select: { unit: true },
                },
              },
            },
          },
        },
        priceComponents: {
          where: { isActive: true },
          select: {
            code: true,
            label: true,
            kind: true,
            minGuests: true,
            maxGuests: true,
            basePrices: {
              where: { effectiveTo: null },
              take: 1,
              select: { id: true },
            },
          },
        },
        media: {
          where: { role: "COVER" },
          select: { id: true },
          take: 1,
        },
        exceptionRules: {
          where: { kind: "CANCELLATION" },
          select: { minimumHoursBeforeService: true },
        },
      },
    });

    if (!product) return null;
    const source = await this.client.platformLanguage.findFirst({ where: { isSource: true }, select: { code: true } });

    return {
      id: product.id,
      status: product.status,
      bookingUnit: product.bookingUnit,
      durationMinutes: product.durationMinutes,
      categoryActive: product.category.isActive,
      categoryTranslationLocales: product.category.translations.map((item) => item.locale),
      hasCoverImage: product.media.length > 0,
      translations: product.translations,
      ...(source ? { sourceLocale: source.code } : {}),
      currentBasePriceUnits: product.basePrices.map((price) => price.chargeUnit),
      ageBands: product.ageBands,
      availability: product.availabilityPolicy ? {
        serviceMode: product.availabilityPolicy.serviceMode,
        activeSeasonCount: product.operatingSeasons.length,
        activeDepartureRuleCount: product.departureRules.length,
        openDepartureExceptionCount: product.departureExceptions.length,
      } : null,
      activeOptionGroups: product.optionGroups.map((group) => ({
        label: group.label,
        choices: group.choices.map((choice) => ({
          label: choice.label,
          isIncluded: choice.isIncluded,
          currentBasePriceUnits: choice.basePrices.map((price) => price.unit),
        })),
      })),
      activePriceComponents: product.priceComponents.map((component) => ({
        code: component.code,
        label: component.label,
        kind: component.kind,
        minGuests: component.minGuests,
        maxGuests: component.maxGuests,
        hasCurrentBasePrice: component.basePrices.length > 0,
      })),
      hasCancellationRules: product.exceptionRules.length > 0,
      hasZeroHourCancellationRule: product.exceptionRules.some((r) => r.minimumHoursBeforeService === 0),
    };
  }
}
