import type { MutationContext } from "../../mutation-context.js";

export const partnerCompanyStatuses = [
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
  "ACTIVE",
  "SUSPENDED",
  "REJECTED",
  "ARCHIVED",
] as const;

export type PartnerCompanyStatus =
  (typeof partnerCompanyStatuses)[number];

export type PartnerCompanyRecord = Readonly<{
  id: string;
  negativeWalletWarningEnabled?: boolean;
  legalName: string;
  displayName: string | null;
  country: string | null;
  city: string | null;
  businessType: string | null;
  website: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  preferredSettlementCurrency: string | null;
  scheduledSettlementCurrency: string | null;
  scheduledSettlementCurrencyEffectiveAt: Date | null;
  estimatedMonthlyVolume: string | null;
  applicationNotes: string | null;
  status: PartnerCompanyStatus;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
}>;

export type CreatePartnerCompanyInput = Readonly<{
  negativeWalletWarningEnabled?: boolean | undefined;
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
}>;

export type UpdatePartnerCompanyProfileInput = CreatePartnerCompanyInput;

export interface PartnerCompanyRepository {
  listRecords(): Promise<readonly PartnerCompanyRecord[]>;
  listFiltered(filter: Readonly<{
    search?: string | undefined;
    status?: PartnerCompanyStatus | undefined;
    ids?: readonly string[] | undefined;
  }>, limit: number): Promise<readonly PartnerCompanyRecord[]>;
  pageRecords(cursor: string | null, limit: number, filter: Readonly<{
    search?: string | undefined; status?: PartnerCompanyStatus | undefined;
  }>): Promise<Readonly<{ items: readonly PartnerCompanyRecord[]; total: number;
    nextCursor: string | null; stats: Readonly<{ total: number; active: number;
      pending: number; changesRequested: number; drafts: number; inactive: number; archived: number }> }>>;
  findById(id: string): Promise<PartnerCompanyRecord | null>;
  createDraft(
    input: CreatePartnerCompanyInput,
  ): Promise<PartnerCompanyRecord>;
  updateProfile(
    id: string,
    input: UpdatePartnerCompanyProfileInput,
    context?: MutationContext,
  ): Promise<PartnerCompanyRecord>;
  updateStatus(
    id: string,
    status: PartnerCompanyStatus,
    archivedAt: Date | null,
    expected: Readonly<{ status: PartnerCompanyStatus; updatedAt: Date }>,
    context?: MutationContext,
    billingType?: "WALLET" | "MONTHLY",
  ): Promise<PartnerCompanyRecord>;
}
