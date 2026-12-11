import { recordAudit } from "../audit/audit-recording.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { database } from "../../database.js";
import { normalizeUsdAmount } from "../../money.js";
import { ProductOptionConflictError, ProductOptionNotFoundError } from "./product-options.service.js";

const money = z.string().trim().regex(/^\d{1,10}(?:\.\d{1,2})?$/);
const ages = ["ADULT", "CHILD", "INFANT"] as const;
const eligible = { ADULT: "eligibleAdults", CHILD: "eligibleChildren", INFANT: "eligibleInfants" } as const;
export const extraServiceInput = z.object({
  label: z.string().trim().min(1).max(120), description: z.string().trim().max(1000).nullable().default(null),
  amount: money.optional(), passengerPrices: z.object({ ADULT: money.optional(), CHILD: money.optional(), INFANT: money.optional() }).strict().optional(),
  pricingUnit: z.enum(["PER_BOOKING", "PER_PASSENGER", "PER_UNIT"]),
  isActive: z.boolean().default(true), partnerSelectable: z.boolean().default(true),
  eligibleAdults: z.boolean().default(true), eligibleChildren: z.boolean().default(true), eligibleInfants: z.boolean().default(false),
  minQuantity: z.number().int().min(1).max(10000).default(1), maxQuantity: z.number().int().min(1).max(10000).default(10000),
  sortOrder: z.number().int().min(0).max(100000).default(0),
}).strict().refine(v => v.maxQuantity >= v.minQuantity, "Maximum quantity must be at least the minimum quantity.")
  .refine(v => (v.pricingUnit !== "PER_PASSENGER" && (v.pricingUnit !== "PER_BOOKING" || !v.passengerPrices)) || ages.some(age => v[eligible[age]]), "Select at least one eligible traveler type.")
  .refine(v => (v.pricingUnit === "PER_PASSENGER" || (v.pricingUnit === "PER_BOOKING" && v.passengerPrices)) ? ages.every(age => !v[eligible[age]] || v.passengerPrices?.[age] !== undefined || v.amount !== undefined) : v.amount !== undefined,
    "Enter a USD price for every eligible age group.");
export type ExtraServiceInput = z.infer<typeof extraServiceInput>;
export const extraPriceUnit = (unit: string) => unit === "PER_BOOKING" ? "BOOKING" as const : unit === "PER_PASSENGER" ? "PERSON" as const : "FLAT" as const;
export const extraPartnerPricesInput = z.object({ version: z.number().int().min(0),
  prices: z.object({ ADULT: money.nullable().optional(), CHILD: money.nullable().optional(), INFANT: money.nullable().optional(),
    BOOKING: money.nullable().optional(), FLAT: money.nullable().optional() }).strict().refine(v => Object.keys(v).length > 0),
}).strict();
type Tx = Parameters<Parameters<typeof database.$transaction>[0]>[0];

/** Close uniform overrides by creating age versions; never change historical rows. */
async function expandPartnerPrices(tx: Tx, choiceId: string, at: Date) {
  const rows = await tx.partnerProductOptionPriceOverride.findMany({ where: { choiceId, unit: "PERSON", effectiveTo: null } });
  for (const row of rows) {
    for (const unit of ages) {
      if (!await tx.partnerProductOptionPriceOverride.findFirst({ where: { choiceId, partnerCompanyId: row.partnerCompanyId, unit, effectiveTo: null } }))
        await tx.partnerProductOptionPriceOverride.create({ data: { choiceId, partnerCompanyId: row.partnerCompanyId, unit, amount: row.amount,
          createdByUserId: row.createdByUserId, effectiveFrom: at } });
    }
    await tx.partnerProductOptionPriceOverride.update({ where: { id: row.id }, data: { effectiveTo: at } });
  }
}

export class ProductExtraServiceService {
  async list(productId: string) {
    if (!await database.product.findUnique({ where: { id: productId }, select: { id: true } })) throw new ProductOptionNotFoundError();
    const rows = await database.productOptionChoice.findMany({ where: { group: { productId }, extraPricingUnit: { not: null } },
      include: { basePrices: { where: { effectiveTo: null } } }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
    return rows.map(({ basePrices, ...choice }) => ({ ...choice, pricingUnit: choice.extraPricingUnit, version: choice.extraConfigVersion,
      amount: basePrices.find(p => p.unit === extraPriceUnit(choice.extraPricingUnit!))?.amount.toFixed(2) ?? null,
      passengerPrices: Object.fromEntries(ages.map(age => [age, (basePrices.find(p => p.unit === age) ?? basePrices.find(p => p.unit === "PERSON"))?.amount.toFixed(2) ?? null])) }));
  }

  async save(productId: string, choiceId: string | null, input: ExtraServiceInput, actorId: string, version?: number) {
    const value = extraServiceInput.parse(input);
    return database.$transaction(async tx => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) throw new ProductOptionNotFoundError();
      await tx.product.update({ where: { id: productId }, data: { updatedAt: new Date() } });
      const old = choiceId ? await tx.productOptionChoice.findFirst({ where: { id: choiceId, group: { productId }, extraPricingUnit: { not: null } } }) : null;
      if (choiceId && !old) throw new ProductOptionNotFoundError();
      if (old && version !== old.extraConfigVersion) throw new ProductOptionConflictError("This extra service changed. Reload before saving.");
      let group = await tx.productOptionGroup.findUnique({ where: { productId_code: { productId, code: "PAID_EXTRA_SERVICES" } } });
      if (!group) group = await tx.productOptionGroup.create({ data: { productId, code: "PAID_EXTRA_SERVICES", label: "Extra Services (Add-ons)", selectionMode: "MULTI" } });
      if (group.isRequired || group.selectionMode !== "MULTI" || !group.isActive) throw new ProductOptionConflictError("The extra services group must be active, optional and allow multiple selections.");
      const config = { label: value.label, description: value.description || null, extraPricingUnit: value.pricingUnit,
        isActive: value.isActive, partnerSelectable: value.partnerSelectable, eligibleAdults: value.eligibleAdults,
        eligibleChildren: value.eligibleChildren, eligibleInfants: value.eligibleInfants, minQuantity: value.minQuantity, maxQuantity: value.maxQuantity, sortOrder: value.sortOrder };
      const choice = old ? await tx.productOptionChoice.update({ where: { id: old.id }, data: { ...config, extraConfigVersion: { increment: 1 } } }) :
        await tx.productOptionChoice.create({ data: { ...config, groupId: group.id, code: `EXTRA_${randomUUID().replaceAll("-", "").toUpperCase()}` } });
      const prices = await tx.productOptionBasePrice.findMany({ where: { choiceId: choice.id, effectiveTo: null } });
      const overrides = await tx.partnerProductOptionPriceOverride.findMany({ where: { choiceId: choice.id, effectiveTo: null }, select: { effectiveFrom: true } });
      const at = new Date(Math.max(Date.now(), ...[...prices, ...overrides].map(p => p.effectiveFrom.getTime() + 1)));
      const isAgePriced = value.pricingUnit === "PER_PASSENGER" || (value.pricingUnit === "PER_BOOKING" && Boolean(value.passengerPrices));
      const desired = isAgePriced && !value.passengerPrices ? [{ unit: "PERSON" as const, amount: normalizeUsdAmount(value.amount!) }] : isAgePriced ? ages.filter(age => value.passengerPrices?.[age] !== undefined || value[eligible[age]])
        .map(unit => ({ unit, amount: normalizeUsdAmount(value.passengerPrices?.[unit] ?? value.amount!) })) :
        [{ unit: extraPriceUnit(value.pricingUnit), amount: normalizeUsdAmount(value.amount!) }];
      for (const row of prices) if (!desired.some(p => p.unit === row.unit && p.amount === row.amount.toFixed(2)))
        await tx.productOptionBasePrice.update({ where: { id: row.id }, data: { effectiveTo: at } });
      for (const row of desired) if (!prices.some(p => p.unit === row.unit && p.amount.toFixed(2) === row.amount))
        await tx.productOptionBasePrice.create({ data: { choiceId: choice.id, ...row, createdByUserId: actorId, effectiveFrom: at } });
      if (old && old.extraPricingUnit !== value.pricingUnit)
        await tx.partnerProductOptionPriceOverride.updateMany({ where: { choiceId: choice.id, effectiveTo: null }, data: { effectiveTo: at } });
      else if (isAgePriced) await expandPartnerPrices(tx, choice.id, at);
      await recordAudit(tx, { category: "CATALOG", entityType: "EXTRA_SERVICE", entityId: choice.id,
        action: old && !old.isActive && value.isActive ? "EXTRA_SERVICE_RESTORED" : old?.isActive && !value.isActive ? "EXTRA_SERVICE_ARCHIVED" : old ? "EXTRA_SERVICE_UPDATED" : "EXTRA_SERVICE_CREATED", actorId,
        before: old ? { ...Object.fromEntries(Object.keys(config).map(key => [key, old[key as keyof typeof old]])), prices: prices.map(p => ({ unit: p.unit, amount: p.amount.toFixed(2) })) } : null,
        after: { ...config, prices: desired }, context: { productId } });
      return { id: choice.id, version: choice.extraConfigVersion };
    }, { isolationLevel: "Serializable" });
  }

  async setPartnerPrices(productId: string, choiceId: string, partnerCompanyId: string, input: z.infer<typeof extraPartnerPricesInput>, actorId: string) {
    return database.$transaction(async tx => {
      if (!await tx.product.findUnique({ where: { id: productId }, select: { id: true } })) throw new ProductOptionNotFoundError();
      await tx.product.update({ where: { id: productId }, data: { updatedAt: new Date() } });
      const choice = await tx.productOptionChoice.findFirst({
        where: { id: choiceId, group: { productId }, extraPricingUnit: { not: null } },
        include: { basePrices: { where: { effectiveTo: null } } },
      });
      if (!choice) throw new ProductOptionNotFoundError();
      if (choice.extraConfigVersion !== input.version) throw new ProductOptionConflictError("This extra service changed. Reload before saving.");
      const partner = await tx.partnerCompany.findUnique({ where: { id: partnerCompanyId } });
      if (!partner || ["REJECTED", "ARCHIVED"].includes(partner.status)) throw new ProductOptionNotFoundError();
      const isAgePriced = choice.extraPricingUnit === "PER_PASSENGER" || (choice.extraPricingUnit === "PER_BOOKING" && choice.basePrices.some((p: { unit: string }) => (ages as readonly string[]).includes(p.unit)));
      const allowed: readonly string[] = isAgePriced ? ages : [extraPriceUnit(choice.extraPricingUnit!)];
      if (Object.keys(input.prices).some(unit => !allowed.includes(unit)) || !choice.isActive && Object.values(input.prices).some(v => v !== null))
        throw new ProductOptionConflictError("The extra-service configuration changed. Reload before changing its price.");
      const rows = await tx.partnerProductOptionPriceOverride.findMany({ where: { choiceId, effectiveTo: null } });
      const at = new Date(Math.max(Date.now(), ...rows.map(p => p.effectiveFrom.getTime() + 1)));
      if (isAgePriced) await expandPartnerPrices(tx, choiceId, at);
      const writeAt = new Date(at.getTime() + 1);
      const before = await tx.partnerProductOptionPriceOverride.findMany({ where: { choiceId, partnerCompanyId, effectiveTo: null } });
      for (const [unit, value] of Object.entries(input.prices)) {
        const priceUnit = unit as "ADULT" | "CHILD" | "INFANT" | "BOOKING" | "FLAT";
        await tx.partnerProductOptionPriceOverride.updateMany({ where: { choiceId, partnerCompanyId, unit: priceUnit, effectiveTo: null }, data: { effectiveTo: writeAt } });
        if (value !== null) await tx.partnerProductOptionPriceOverride.create({ data: { choiceId, partnerCompanyId, unit: priceUnit,
          amount: normalizeUsdAmount(value!), effectiveFrom: writeAt, createdByUserId: actorId } });
      }
      const updated = await tx.productOptionChoice.update({ where: { id: choiceId }, data: { extraConfigVersion: { increment: 1 } } });
      await recordAudit(tx, { category: "CATALOG", entityType: "EXTRA_SERVICE", entityId: choiceId, action: "EXTRA_SERVICE_PARTNER_PRICES_UPDATED", actorId,
        before: before.map(p => ({ unit: p.unit, amount: p.amount.toFixed(2) })), after: input.prices, context: { productId, partnerCompanyId } });
      return { id: choiceId, version: updated.extraConfigVersion };
    }, { isolationLevel: "Serializable" });
  }

  async deactivate(productId: string, choiceId: string, version: number, actorId?: string) {
    return database.$transaction(async tx => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) throw new ProductOptionNotFoundError();
      await tx.product.update({ where: { id: productId }, data: { updatedAt: new Date() } });
      const before = await tx.productOptionChoice.findFirst({ where: { id: choiceId, extraConfigVersion: version, group: { productId }, extraPricingUnit: { not: null } } });
      if (!before) throw new ProductOptionConflictError("This extra service changed or was not found. Reload before saving.");
      const after = await tx.productOptionChoice.update({ where: { id: choiceId }, data: { isActive: false, extraConfigVersion: { increment: 1 } } });
      if (actorId) await recordAudit(tx, { category: "CATALOG", entityType: "EXTRA_SERVICE", entityId: choiceId, action: "EXTRA_SERVICE_ARCHIVED", actorId,
        before: { isActive: before.isActive }, after: { isActive: false }, context: { productId } });
      return { id: choiceId, version: after.extraConfigVersion, isActive: false, retainedForHistory: true };
    }, { isolationLevel: "Serializable" });
  }
}
