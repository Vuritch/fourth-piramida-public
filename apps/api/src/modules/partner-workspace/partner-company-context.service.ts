import type {
  PartnerCompanyContextRepository,
  PartnerCompanyContextRecord,
  UpdatePartnerCompanyProfileInput,
} from "./partner-company-context.repository.js";
import { assertPreferredCurrency } from "../partners/partner-profile.validation.js";
import { isPartnerWorkspaceAllowed, PartnerCompanyWorkspaceBlockedError } from "./partner-company-access.service.js";

export class PartnerCompanyContextNotLinkedError extends Error {
  constructor() {
    super("This Partner Admin account is not linked to a partner company.");
    this.name = "PartnerCompanyContextNotLinkedError";
  }
}

export class PartnerCompanyContextNotFoundError extends Error {
  constructor() {
    super("The partner company linked to this account was not found.");
    this.name = "PartnerCompanyContextNotFoundError";
  }
}

export class PartnerCompanyProfileConflictError extends Error {
  constructor() {
    super("The company profile changed while you were editing. Reload the current profile and review your changes.");
    this.name = "PartnerCompanyProfileConflictError";
  }
}

export class PartnerCurrencyDirectChangeRestrictedError extends Error {
  constructor() {
    super("Settlement currency cannot be updated directly. Please submit a currency change request for platform administration approval.");
    this.name = "PartnerCurrencyDirectChangeRestrictedError";
  }
}

export type PartnerCompanyContextView = Readonly<{
  id: string;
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
  scheduledSettlementCurrencyEffectiveAt: string | null;
  estimatedMonthlyVolume: string | null;
  applicationNotes: string | null;
  status: PartnerCompanyContextRecord["status"];
  createdAt: string;
  updatedAt: string;
}>;

function toView(
  partner: PartnerCompanyContextRecord,
): PartnerCompanyContextView {
  return {
    id: partner.id,
    legalName: partner.legalName,
    displayName: partner.displayName,
    country: partner.country ?? null,
    city: partner.city ?? null,
    businessType: partner.businessType ?? null,
    website: partner.website ?? null,
    contactName: partner.contactName ?? null,
    contactEmail: partner.contactEmail ?? null,
    contactPhone: partner.contactPhone ?? null,
    preferredSettlementCurrency: partner.preferredSettlementCurrency ?? null,
    scheduledSettlementCurrency: partner.scheduledSettlementCurrency ?? null,
    scheduledSettlementCurrencyEffectiveAt: partner.scheduledSettlementCurrencyEffectiveAt ? partner.scheduledSettlementCurrencyEffectiveAt.toISOString() : null,
    estimatedMonthlyVolume: partner.estimatedMonthlyVolume ?? null,
    applicationNotes: partner.applicationNotes ?? null,
    status: partner.status,
    createdAt: partner.createdAt.toISOString(),
    updatedAt: partner.updatedAt.toISOString(),
  };
}

export class PartnerCompanyContextService {
  constructor(
    private readonly repository: PartnerCompanyContextRepository,
  ) {}

  async getOwnCompany(
    partnerCompanyId: string | null | undefined,
  ): Promise<PartnerCompanyContextView> {
    if (!partnerCompanyId) {
      throw new PartnerCompanyContextNotLinkedError();
    }

    const partner = await this.repository.findById(partnerCompanyId);

    if (!partner) {
      throw new PartnerCompanyContextNotFoundError();
    }

    return toView(partner);
  }

  async updateOwnProfile(
    partnerCompanyId: string | null | undefined,
    input: UpdatePartnerCompanyProfileInput,
  ): Promise<PartnerCompanyContextView> {
    if (!partnerCompanyId) {
      throw new PartnerCompanyContextNotLinkedError();
    }

    const existing = await this.repository.findById(partnerCompanyId);
    if (!existing) {
      throw new PartnerCompanyContextNotFoundError();
    }

    if (!isPartnerWorkspaceAllowed(existing.status)) {
      throw new PartnerCompanyWorkspaceBlockedError(existing.status);
    }
    if (input.expectedUpdatedAt && input.expectedUpdatedAt !== existing.updatedAt.toISOString()) {
      throw new PartnerCompanyProfileConflictError();
    }

    if (
      input.preferredSettlementCurrency !== undefined &&
      existing.preferredSettlementCurrency &&
      input.preferredSettlementCurrency !== existing.preferredSettlementCurrency
    ) {
      throw new PartnerCurrencyDirectChangeRestrictedError();
    }

    if (!this.repository.updateProfile) {
      throw new Error("Repository does not support updateProfile.");
    }

    await assertPreferredCurrency(input.preferredSettlementCurrency, existing.preferredSettlementCurrency);
    try {
      const updated = await this.repository.updateProfile(partnerCompanyId, {
        ...input,
        expectedUpdatedAt: input.expectedUpdatedAt ?? existing.updatedAt.toISOString(),
      });
      return toView(updated);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
        const current = await this.repository.findById(partnerCompanyId);
        if (!current) throw new PartnerCompanyContextNotFoundError();
        if (!isPartnerWorkspaceAllowed(current.status)) throw new PartnerCompanyWorkspaceBlockedError(current.status);
        throw new PartnerCompanyProfileConflictError();
      }
      throw error;
    }
  }
}
