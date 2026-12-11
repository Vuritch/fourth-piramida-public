import * as z from "zod";
import { websiteSchema } from "./partner-profile.validation.js";

export const registerPartnerSchema = z
  .object({
    legalName: z.string().trim().min(2).max(200),
    displayName: z.string().trim().min(2).max(200).nullable().optional(),
    country: z.string().trim().max(100).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    businessType: z.string().trim().max(100).nullable().optional(),
    website: websiteSchema.nullable().optional(),
    contactName: z.string().trim().min(2).max(200),
    contactEmail: z.string().trim().email().max(320),
    contactPhone: z.string().trim().max(50).nullable().optional(),
    password: z.string().min(12).max(128),
    settlementCurrency: z.string().trim().length(3).toUpperCase().nullable().optional(),
    estimatedMonthlyVolume: z.string().trim().max(100).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export type RegisterPartnerInput = z.infer<typeof registerPartnerSchema>;

export const completePartnerProfileSchema = z
  .object({
    legalName: z.string().trim().min(2).max(200),
    displayName: z.string().trim().min(2).max(200).nullable().optional(),
    country: z.string().trim().max(100).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    businessType: z.string().trim().max(100).nullable().optional(),
    website: websiteSchema.nullable().optional(),
    contactName: z.string().trim().min(2).max(200).optional(),
    contactPhone: z.string().trim().max(50).nullable().optional(),
    settlementCurrency: z.string().trim().length(3).toUpperCase().nullable().optional(),
    estimatedMonthlyVolume: z.string().trim().max(100).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export type CompletePartnerProfileInput = z.infer<typeof completePartnerProfileSchema>;
