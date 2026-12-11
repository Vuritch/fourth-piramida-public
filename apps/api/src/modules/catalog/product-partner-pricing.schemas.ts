import * as z from "zod";

import {
  productPriceChargeUnits,
} from "./product-pricing.repository.js";

export const partnerOverrideProductIdSchema = z.uuid();
export const partnerOverridePartnerIdSchema = z.uuid();
export const partnerOverrideChargeUnitSchema = z.enum(
  productPriceChargeUnits,
);

export const setPartnerProductPriceOverrideSchema = z
  .object({
    partnerCompanyId: z.uuid(),
    chargeUnit: z.enum(productPriceChargeUnits),
    amount: z
      .string()
      .trim()
      .regex(
        /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/,
        "Amount must be a non-negative USD value with up to two decimal places.",
      ),
  })
  .strict();
