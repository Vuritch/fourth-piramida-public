import type { ProductBookingUnit } from "./product-catalog.repository.js";
import type { PartnerGuideLanguageSchedule } from "./partner-guide-schedule.js";
export type PartnerCatalogFilters = Readonly<{ city?: string | undefined; duration?: "UP_TO_2H" | "2_TO_4H" | "4H_PLUS" | undefined }>;

export type PartnerCatalogProductRecord = Readonly<{
  id: string;
  code: string;
  bookingUnit: ProductBookingUnit;
  serviceLocation: string;
  durationMinutes: number | null;
  bookingCutoffMinutes: number | null;
  guideLanguages: readonly string[];
  guideSchedules: readonly PartnerGuideLanguageSchedule[];
  category: Readonly<{ code: string; name: string }>;
  content: Readonly<{
    name: string;
    shortDescription: string | null;
    highlights: readonly string[];
    included: readonly string[];
    notIncluded: readonly string[];
    pickupInformation: string | null;
    cancellationCopy: string | null;
  }>;
  coverImage: Readonly<{ sourceUrl: string; altText: string }> | null;
  ageBands: readonly Readonly<{
    code: "INFANT" | "CHILD" | "ADULT";
    minAgeYears: number;
    maxAgeYears: number | null;
  }>[];
}>;

export interface PartnerCatalogRepository {
  listPublished(locale: string, partnerCompanyId: string, options?: PartnerCatalogFilters & {
    cursor?: string; pageSize?: number; search?: string; category?: string;
  }): Promise<readonly PartnerCatalogProductRecord[]>;
}

export class PartnerCatalogService {
  constructor(private readonly repository: PartnerCatalogRepository) {}

  async list(partnerCompanyId: string, locale: string, options?: PartnerCatalogFilters & {
    cursor?: string; pageSize?: number; search?: string; category?: string;
  }) {
    return this.repository.listPublished(locale, partnerCompanyId, options);
  }
}
