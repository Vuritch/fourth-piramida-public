import type {
  ProductBookingUnit,
  ProductStatus,
} from "./product-catalog.repository.js";
import type { ProductPriceChargeUnit } from "./product-pricing.repository.js";
import { allowedChargeUnits } from "./product-pricing.service.js";
import { database } from "../../database.js";
import { hasCompleteAgeBands, type AgeBandInput } from "./product-age-bands.service.js";
import { hasTranslatedAdditionalContent } from "../localization/business-content.js";

export type ProductReadinessFacts = Readonly<{
  id: string;
  status: ProductStatus;
  bookingUnit: ProductBookingUnit;
  durationMinutes: number | null;
  categoryActive: boolean;
  categoryTranslationLocales: readonly string[];
  requiredLocales?: readonly string[];
  sourceLocale?: string;
  hasCoverImage: boolean;
  translations: readonly Readonly<{
    locale: string;
    name: string;
    shortDescription: string | null;
    pickupInformation?: string | null;
    cancellationCopy?: string | null;
    highlights?: readonly string[];
    included?: readonly string[];
    notIncluded?: readonly string[];
  }>[];
  currentBasePriceUnits: readonly ProductPriceChargeUnit[];
  ageBands: readonly AgeBandInput[];
  availability: Readonly<{
    serviceMode: "DATE_ONLY" | "SCHEDULED";
    activeSeasonCount: number;
    activeDepartureRuleCount: number;
    openDepartureExceptionCount: number;
  }> | null;
  activeOptionGroups: readonly Readonly<{
    label: string;
    choices: readonly Readonly<{
      label: string;
      isIncluded: boolean;
      currentBasePriceUnits: readonly string[];
    }>[];
  }>[];
  activePriceComponents: readonly Readonly<{
    code: string;
    label: string;
    kind: "PERSON" | "VEHICLE" | "GUEST_RANGE" | "FLAT";
    hasCurrentBasePrice: boolean;
    minGuests?: number | null;
    maxGuests?: number | null;
  }>[];
  hasCancellationRules?: boolean;
  hasZeroHourCancellationRule?: boolean;
}>;

export interface ProductReadinessRepository {
  inspect(productId: string): Promise<ProductReadinessFacts | null>;
}

export type ProductReadinessBlocker = Readonly<{
  code: "DURATION_MISSING" | "CATEGORY_INACTIVE" | "CATEGORY_TRANSLATION_MISSING" | "TRANSLATION_MISSING" | "CONTENT_INCOMPLETE" | "GLOBAL_PRICE_MISSING" | "COMPONENT_PRICE_MISSING" | "COVER_IMAGE_MISSING" | "AGE_BANDS_MISSING" | "OPTION_GROUP_EMPTY" | "OPTION_PRICE_MISSING" | "AVAILABILITY_POLICY_MISSING" | "OPERATING_SEASON_MISSING" | "DEPARTURE_RULE_MISSING" | "CANCELLATION_RULE_ZERO_HOUR_MISSING" | "GUEST_RANGE_GAP";
  section: "basics" | "content" | "pricing" | "media" | "ageRules" | "options" | "availability";
  message: string;
  locale?: string;
  chargeUnit?: ProductPriceChargeUnit;
}>;

export type ProductReadiness = Readonly<{
  productId: string;
  readyToPublish: boolean;
  blockers: readonly ProductReadinessBlocker[];
  warnings?: readonly ProductReadinessBlocker[];
}>;

export class ProductReadinessNotFoundError extends Error {
  constructor() {
    super("The requested product was not found.");
    this.name = "ProductReadinessNotFoundError";
  }
}

export class ProductNotReadyError extends Error {
  constructor(readonly blockers: readonly ProductReadinessBlocker[]) {
    super("This product is not ready to publish. Resolve the listed blockers first.");
    this.name = "ProductNotReadyError";
  }
}

export function evaluateProductReadiness(
  facts: ProductReadinessFacts,
  requiredLocales: readonly string[] = facts.requiredLocales ?? [],
  allLocales?: readonly string[],
): ProductReadiness {
  const blockers: ProductReadinessBlocker[] = [];
  const warnings: ProductReadinessBlocker[] = [];
  const sourceLocale = facts.sourceLocale ?? "en";
  const requiredSet = new Set(requiredLocales);
  const localesToCheck = Array.from(new Set([sourceLocale, ...requiredSet, ...(allLocales ?? [])]));
  const sourceTranslation = facts.translations.find((item) => item.locale === sourceLocale);

  if (!facts.durationMinutes || facts.durationMinutes <= 0) {
    blockers.push({ code: "DURATION_MISSING", section: "basics",
      message: "Set the tour duration so confirmed bookings can finish automatically." });
  }

  if (!facts.categoryActive) {
    blockers.push({
      code: "CATEGORY_INACTIVE",
      section: "basics",
      message: "Activate the product category before publishing.",
    });
  }

  for (const locale of localesToCheck) {
    const isSource = locale === sourceLocale;
    const isRequired = isSource || requiredSet.has(locale);
    const targetList = isRequired ? blockers : warnings;

    if (!facts.categoryTranslationLocales.includes(locale)) {
      targetList.push({
        code: "CATEGORY_TRANSLATION_MISSING",
        section: "content",
        locale,
        message: `Add the ${locale.toUpperCase()} category name.`,
      });
    }

    const translation = facts.translations.find((item) => item.locale === locale);
    if (!translation) {
      targetList.push({
        code: "TRANSLATION_MISSING",
        section: "content",
        locale,
        message: `Add ${locale.toUpperCase()} product content.`,
      });
    } else if (
      !translation.name.trim() ||
      !translation.shortDescription?.trim()
    ) {
      targetList.push({
        code: "CONTENT_INCOMPLETE",
        section: "content",
        locale,
        message: `Complete the ${locale.toUpperCase()} name and short description.`,
      });
    } else if (
      !isSource &&
      sourceTranslation &&
      !hasTranslatedAdditionalContent(sourceTranslation, translation)
    ) {
      targetList.push({
        code: "CONTENT_INCOMPLETE",
        section: "content",
        locale,
        message: `Translate all ${locale.toUpperCase()} highlights, inclusions, pickup information, and policy details.`,
      });
    }
  }

  if (facts.activePriceComponents.length > 0) {
    for (const component of facts.activePriceComponents) {
      if (!component.hasCurrentBasePrice) {
        blockers.push({
          code: "COMPONENT_PRICE_MISSING",
          section: "pricing",
          message: `Set a current global price for ${component.label} (${component.code}).`,
        });
      }
    }
    const guestRanges = facts.activePriceComponents
      .filter((c) => c.kind === "GUEST_RANGE" && c.minGuests !== null && c.maxGuests !== null)
      .sort((a, b) => (a.minGuests ?? 0) - (b.minGuests ?? 0));
    for (let i = 0; i < guestRanges.length - 1; i++) {
      const current = guestRanges[i]!;
      const next = guestRanges[i + 1]!;
      if (next.minGuests! > current.maxGuests! + 1) {
        blockers.push({
          code: "GUEST_RANGE_GAP",
          section: "pricing",
          message: `Guest range pricing has an uncovered gap between ${current.maxGuests} and ${next.minGuests} guests. Add pricing coverage before publishing.`,
        });
      }
    }
  } else {
    for (const chargeUnit of allowedChargeUnits(facts.bookingUnit)) {
      if (!facts.currentBasePriceUnits.includes(chargeUnit)) {
        blockers.push({
          code: "GLOBAL_PRICE_MISSING",
          section: "pricing",
          chargeUnit,
          message: `Set a current global ${chargeUnit.toLowerCase()} price.`,
        });
      }
    }
  }

  if (
    (facts.bookingUnit === "PER_PERSON" || facts.bookingUnit === "MIXED" ||
      facts.activePriceComponents.some((component) => component.kind === "PERSON") ||
      facts.activeOptionGroups.some((group) => group.choices.some((choice) =>
        choice.currentBasePriceUnits.some((unit) => unit === "ADULT" || unit === "CHILD" || unit === "INFANT")))) &&
    !hasCompleteAgeBands(facts.ageBands)
  ) {
    blockers.push({
      code: "AGE_BANDS_MISSING",
      section: "ageRules",
      message: "Define contiguous Infant, Child, and Adult age ranges before publishing.",
    });
  }

  if (facts.hasCancellationRules && !facts.hasZeroHourCancellationRule) {
    blockers.push({
      code: "CANCELLATION_RULE_ZERO_HOUR_MISSING",
      section: "ageRules",
      message: "Cancellation policy requires an explicit 0-hour rule before publishing.",
    });
  }

  for (const group of facts.activeOptionGroups) {
    if (group.choices.length === 0) {
      blockers.push({
        code: "OPTION_GROUP_EMPTY",
        section: "options",
        message: `Add an active choice to the ${group.label} option group.`,
      });
    }
    for (const choice of group.choices) {
      if (!choice.isIncluded && choice.currentBasePriceUnits.length === 0) {
        blockers.push({
          code: "OPTION_PRICE_MISSING",
          section: "options",
          message: `Set a global price for ${choice.label} in ${group.label}.`,
        });
      }
    }
  }

  if (!facts.availability) {
    blockers.push({
      code: "AVAILABILITY_POLICY_MISSING",
      section: "availability",
      message: "Configure the service mode and availability policy before publishing.",
    });
  } else {
    if (facts.availability.activeSeasonCount === 0) {
      blockers.push({
        code: "OPERATING_SEASON_MISSING",
        section: "availability",
        message: "Add an active operating season before publishing.",
      });
    }
    if (facts.availability.serviceMode === "SCHEDULED" && facts.availability.activeDepartureRuleCount === 0 && facts.availability.openDepartureExceptionCount === 0) {
      blockers.push({
        code: "DEPARTURE_RULE_MISSING",
        section: "availability",
        message: "Add an active tour time slot rule or an open date-specific tour time slot before publishing a scheduled product.",
      });
    }
  }

  if (!facts.hasCoverImage) {
    blockers.push({
      code: "COVER_IMAGE_MISSING",
      section: "media",
      message: "Add a cover image before publishing.",
    });
  }

  return {
    productId: facts.id,
    readyToPublish: blockers.length === 0,
    blockers,
    warnings,
  };
}

export class ProductReadinessService {
  constructor(
    private readonly repository: ProductReadinessRepository,
    private readonly client: {
      platformLanguage: {
        findMany(args: {
          where?: { isEnabled?: boolean; requireBusinessContent?: boolean };
          select: { code: true };
        }): Promise<readonly { code: string }[]>;
      };
    } = database,
  ) {}

  async get(productId: string): Promise<ProductReadiness> {
    const [facts, requiredLanguages, allLanguages] = await Promise.all([
      this.repository.inspect(productId),
      this.client.platformLanguage.findMany({
        where: { isEnabled: true, requireBusinessContent: true },
        select: { code: true },
      }),
      this.client.platformLanguage.findMany({
        where: { isEnabled: true },
        select: { code: true },
      }),
    ]);
    if (!facts) throw new ProductReadinessNotFoundError();
    return evaluateProductReadiness(
      facts,
      requiredLanguages.map((language) => language.code),
      allLanguages.map((language) => language.code),
    );
  }

  async assertReadyToPublish(productId: string): Promise<void> {
    const readiness = await this.get(productId);
    if (!readiness.readyToPublish) {
      throw new ProductNotReadyError(readiness.blockers);
    }
  }
}
