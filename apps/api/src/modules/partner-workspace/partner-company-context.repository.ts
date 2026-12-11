import type {
  PartnerCompanyStatus,
} from "../partners/partner.repository.js";

export type PartnerCompanyContextRecord = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  country?: string | null | undefined;
  city?: string | null | undefined;
  businessType?: string | null | undefined;
  website?: string | null | undefined;
  contactName?: string | null | undefined;
  contactEmail?: string | null | undefined;
  contactPhone?: string | null | undefined;
  preferredSettlementCurrency?: string | null | undefined;
  scheduledSettlementCurrency?: string | null | undefined;
  scheduledSettlementCurrencyEffectiveAt?: Date | null | undefined;
  estimatedMonthlyVolume?: string | null | undefined;
  applicationNotes?: string | null | undefined;
  status: PartnerCompanyStatus;
  createdAt: Date;
  updatedAt: Date;
}>;

export type UpdatePartnerCompanyProfileInput = Readonly<{
  expectedUpdatedAt?: string | undefined;
  displayName?: string | null | undefined;
  country?: string | null | undefined;
  city?: string | null | undefined;
  businessType?: string | null | undefined;
  website?: string | null | undefined;
  contactName?: string | null | undefined;
  contactPhone?: string | null | undefined;
  preferredSettlementCurrency?: string | null | undefined;
}>;

export interface PartnerCompanyContextRepository {
  findById(
    partnerCompanyId: string,
  ): Promise<PartnerCompanyContextRecord | null>;
  updateProfile?(
    partnerCompanyId: string,
    input: UpdatePartnerCompanyProfileInput,
  ): Promise<PartnerCompanyContextRecord>;
}
