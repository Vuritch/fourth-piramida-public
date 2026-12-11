import * as z from "zod";

import { partnerCompanyStatuses } from "./partner.repository.js";
import { websiteSchema } from "./partner-profile.validation.js";

export const partnerIdSchema = z.uuid();

const profileFields = {
  negativeWalletWarningEnabled: z.boolean().optional(),
  country: z.string().trim().max(100).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  businessType: z.string().trim().max(100).nullable().optional(),
  website: websiteSchema.nullable().optional(),
  contactName: z.string().trim().max(200).nullable().optional(),
  contactEmail: z.email().max(320).nullable().optional(),
  contactPhone: z.string().trim().max(50).nullable().optional(),
  preferredSettlementCurrency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(),
  estimatedMonthlyVolume: z.string().trim().max(100).nullable().optional(),
  applicationNotes: z.string().trim().max(1000).nullable().optional(),
};

export const createPartnerCompanySchema = z
  .object({
    legalName: z.string().trim().min(2).max(200),
    displayName: z.string().trim().min(2).max(200).nullable().optional(),
    ...profileFields,
  })
  .strict();

export const updatePartnerCompanyProfileSchema = z
  .object({
    legalName: z.string().trim().min(2).max(200),
    displayName: z.string().trim().min(2).max(200).nullable(),
    ...profileFields,
  })
  .strict();

export const updatePartnerCompanyStatusSchema = z
  .object({
    status: z.enum(partnerCompanyStatuses),
    reason: z.string().trim().min(10).max(500).optional(),

  })
  .strict();

export type CreatePartnerCompanyRequest = z.infer<
  typeof createPartnerCompanySchema
>;

export type UpdatePartnerCompanyProfileRequest = z.infer<
  typeof updatePartnerCompanyProfileSchema
>;

export type UpdatePartnerCompanyStatusRequest = z.infer<
  typeof updatePartnerCompanyStatusSchema
>;
