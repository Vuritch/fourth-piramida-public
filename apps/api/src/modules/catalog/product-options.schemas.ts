import * as z from "zod";

import { optionPriceUnits } from "./product-options.service.js";

const code = z.string().trim().min(2).max(50).regex(/^[A-Za-z][A-Za-z0-9_-]*$/);
const label = z.string().trim().min(2).max(120);
const sortOrder = z.number().int().min(0).max(100000);

export const createOptionGroupSchema = z.object({
  code,
  label,
  isRequired: z.boolean().default(false),
  selectionMode: z.enum(["SINGLE", "MULTI"]),
  sortOrder: sortOrder.default(0),
}).strict();

export const updateOptionGroupSchema = z.object({
  label: label.optional(),
  isRequired: z.boolean().optional(),
  selectionMode: z.enum(["SINGLE", "MULTI"]).optional(),
  isActive: z.boolean().optional(),
  sortOrder: sortOrder.optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const createOptionChoiceSchema = z.object({
  code,
  label,
  isIncluded: z.boolean().default(false),
  sortOrder: sortOrder.default(0),
}).strict();

export const updateOptionChoiceSchema = z.object({
  label: label.optional(),
  isActive: z.boolean().optional(),
  sortOrder: sortOrder.optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const setOptionPriceSchema = z.object({
  unit: z.enum(optionPriceUnits),
  amount: z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/),
}).strict();
