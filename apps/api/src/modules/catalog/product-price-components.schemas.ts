import * as z from "zod";

import { componentKinds } from "./product-price-components.service.js";

const code = z.string().trim().min(2).max(50).regex(/^[A-Za-z][A-Za-z0-9_-]*$/);
const guestCount = z.number().int().min(1).max(100000);

export const createPriceComponentSchema = z.object({
  code,
  label: z.string().trim().min(2).max(120),
  kind: z.enum(componentKinds),
  minGuests: guestCount.nullable().default(null),
  maxGuests: guestCount.nullable().default(null),
  sortOrder: z.number().int().min(0).max(100000).default(0),
}).strict().refine((value) => value.kind === "GUEST_RANGE"
  ? value.minGuests !== null && value.maxGuests !== null && value.maxGuests >= value.minGuests
  : value.minGuests === null && value.maxGuests === null, {
  message: "Guest ranges need a valid minimum and maximum; other components do not use a range.",
});

export const updatePriceComponentSchema = z.object({
  label: z.string().trim().min(2).max(120).optional(),
  minGuests: guestCount.nullable().optional(),
  maxGuests: guestCount.nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const setComponentPriceSchema = z.object({
  amount: z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/, "Use a nonnegative USD amount with at most two decimals."),
}).strict();
