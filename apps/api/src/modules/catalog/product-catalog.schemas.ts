import * as z from "zod";

import {
  productBookingUnits,
  productStatuses,
} from "./product-catalog.repository.js";

const catalogCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(
    /^[A-Za-z][A-Za-z0-9_-]*$/,
    "Code must start with a letter and use only letters, numbers, underscore, or hyphen.",
  );

function requireAtLeastOneField<T extends Record<string, unknown>>(
  value: T,
): boolean {
  return Object.entries(value).some(
    ([key, field]) => key !== "expectedUpdatedAt" && field !== undefined,
  );
}

export const productCategoryIdSchema = z.uuid();
export const productIdSchema = z.uuid();

export const createProductCategorySchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(50)
      .regex(
        /^[A-Za-z][A-Za-z0-9_]*$/,
        "Category code must start with a letter and use only letters, numbers, or underscore.",
      ),
    name: z.string().trim().min(2).max(120),
    sortOrder: z.number().int().min(0).max(100000).default(0),
  })
  .strict();

export const updateProductCategorySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(requireAtLeastOneField, {
    message: "At least one category field must be provided.",
  });

export const createProductSchema = z
  .object({
    code: catalogCodeSchema,
    name: z.string().trim().min(2).max(200),
    categoryId: z.uuid(),
    serviceLocation: z.string().trim().min(2).max(160),
    bookingUnit: z.enum(productBookingUnits),
    bookingCutoffMinutes: z
      .number()
      .int()
      .min(0)
      .max(10080)
      .nullable()
      .optional(),
    durationMinutes: z.number().int().min(1).max(10080).nullable().optional(),
    guideLanguageMode: z.literal("NONE").optional(),
    guestLanguageCodes: z.array(z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/)).min(1).max(50).optional(),
    partnerAccessMode: z.enum(["PUBLIC", "RESTRICTED", "PRIVATE"]).optional(),
    hidePriceOnLanding: z.boolean().optional(),
  })
  .strict();

export const updateProductSchema = z
  .object({
    expectedUpdatedAt: z.iso.datetime().optional(),
    name: z.string().trim().min(2).max(200).optional(),
    categoryId: z.uuid().optional(),
    serviceLocation: z
      .string()
      .trim()
      .min(2)
      .max(160)
      .optional(),
    bookingUnit: z.enum(productBookingUnits).optional(),
    bookingCutoffMinutes: z
      .number()
      .int()
      .min(0)
      .max(10080)
      .nullable()
      .optional(),
    durationMinutes: z.number().int().min(1).max(10080).nullable().optional(),
    guideLanguageMode: z.literal("NONE").optional(),
    guestLanguageCodes: z.array(z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/)).min(1).max(50).optional(),
    partnerAccessMode: z.enum(["PUBLIC", "RESTRICTED", "PRIVATE"]).optional(),
    hidePriceOnLanding: z.boolean().optional(),
  })
  .strict()
  .refine(requireAtLeastOneField, {
    message: "At least one product field must be provided.",
  });

export const productStatusTransitionSchema = z
  .object({
    status: z.enum(productStatuses),
    reason: z.string().trim().min(10).max(500).optional(),
  })
  .strict();

export const duplicateProductSchema = z.object({
  code: catalogCodeSchema,
  name: z.string().trim().min(2).max(200),
}).strict();
