import { database, databaseSchemaSql } from "../../database.js";
import { recordAudit } from "../audit/audit-recording.js";
import { workspaceBlockedStatuses } from "./partner-company-access.service.js";
import { checkAndApplyScheduledCurrency } from "../partners/partner-currency-request.service.js";

import type {
  PartnerCompanyStatus,
} from "../partners/partner.repository.js";
import type {
  PartnerCompanyContextRecord,
  PartnerCompanyContextRepository,
  UpdatePartnerCompanyProfileInput,
} from "./partner-company-context.repository.js";

const selectFields = {
  id: true,
  legalName: true,
  displayName: true,
  country: true,
  city: true,
  businessType: true,
  website: true,
  contactName: true,
  contactEmail: true,
  contactPhone: true,
  preferredSettlementCurrency: true,
  scheduledSettlementCurrency: true,
  scheduledSettlementCurrencyEffectiveAt: true,
  estimatedMonthlyVolume: true,
  applicationNotes: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class PrismaPartnerCompanyContextRepository
  implements PartnerCompanyContextRepository
{
  async findById(
    partnerCompanyId: string,
  ): Promise<PartnerCompanyContextRecord | null> {
    await checkAndApplyScheduledCurrency(partnerCompanyId);

    const partner = await database.partnerCompany.findUnique({
      where: {
        id: partnerCompanyId,
      },
      select: selectFields,
    });

    if (!partner) {
      return null;
    }

    return {
      id: partner.id,
      legalName: partner.legalName,
      displayName: partner.displayName,
      country: partner.country,
      city: partner.city,
      businessType: partner.businessType,
      website: partner.website,
      contactName: partner.contactName,
      contactEmail: partner.contactEmail,
      contactPhone: partner.contactPhone,
      preferredSettlementCurrency: partner.preferredSettlementCurrency,
      scheduledSettlementCurrency: partner.scheduledSettlementCurrency,
      scheduledSettlementCurrencyEffectiveAt: partner.scheduledSettlementCurrencyEffectiveAt,
      estimatedMonthlyVolume: partner.estimatedMonthlyVolume,
      applicationNotes: partner.applicationNotes,
      status: partner.status as PartnerCompanyStatus,
      createdAt: partner.createdAt,
      updatedAt: partner.updatedAt,
    };
  }

  async updateProfile(
    partnerCompanyId: string,
    input: UpdatePartnerCompanyProfileInput,
  ): Promise<PartnerCompanyContextRecord> {
    const partner = await database.$transaction(async tx => {
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.partner_companies WHERE id=$1::uuid FOR UPDATE`, partnerCompanyId);
      const before = await tx.partnerCompany.findUnique({where:{id:partnerCompanyId},select:selectFields});
      const after = await tx.partnerCompany.update({
      where: {
        id: partnerCompanyId,
        status: { notIn: [...workspaceBlockedStatuses] },
        ...(input.expectedUpdatedAt ? { updatedAt: new Date(input.expectedUpdatedAt) } : {}),
      },
      data: {
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.country !== undefined ? { country: input.country } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.businessType !== undefined ? { businessType: input.businessType } : {}),
        ...(input.website !== undefined ? { website: input.website } : {}),
        ...(input.contactName !== undefined ? { contactName: input.contactName } : {}),
        ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
        ...(input.preferredSettlementCurrency !== undefined
          ? { preferredSettlementCurrency: input.preferredSettlementCurrency }
          : {}),
      },
      select: selectFields,
    });
      const keys=Object.keys(input).filter(key=>key!=="expectedUpdatedAt");
      const pick=(row:unknown)=>Object.fromEntries(Object.entries(row??{}).filter(([key])=>keys.includes(key)));
      await recordAudit(tx,{category:"PARTNER",entityType:"PARTNER_COMPANY",entityId:partnerCompanyId,partnerCompanyId,action:"PARTNER_PROFILE_CHANGED",before:pick(before),after:pick(after)});
      return after;
    });

    return {
      id: partner.id,
      legalName: partner.legalName,
      displayName: partner.displayName,
      country: partner.country,
      city: partner.city,
      businessType: partner.businessType,
      website: partner.website,
      contactName: partner.contactName,
      contactEmail: partner.contactEmail,
      contactPhone: partner.contactPhone,
      preferredSettlementCurrency: partner.preferredSettlementCurrency,
      scheduledSettlementCurrency: partner.scheduledSettlementCurrency,
      scheduledSettlementCurrencyEffectiveAt: partner.scheduledSettlementCurrencyEffectiveAt,
      estimatedMonthlyVolume: partner.estimatedMonthlyVolume,
      applicationNotes: partner.applicationNotes,
      status: partner.status as PartnerCompanyStatus,
      createdAt: partner.createdAt,
      updatedAt: partner.updatedAt,
    };
  }
}
