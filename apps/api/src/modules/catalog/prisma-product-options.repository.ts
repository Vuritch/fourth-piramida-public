import { recordAudit, auditConfigWrite } from "../audit/audit-recording.js";
import { database, databaseSchemaSql } from "../../database.js";

import type { ProductStatus } from "./product-catalog.repository.js";
import {
  ProductOptionConflictError,
  type OptionChoiceView,
  type OptionGroupView,
  type OptionPriceUnit,
  type OptionPriceVersion,
  type OptionSelectionMode,
  type ProductOptionRepository,
} from "./product-options.service.js";

type DecimalLike = Readonly<{ toFixed: (digits: number) => string }>;
async function touchManagedPrice(transaction: Pick<typeof database, "productOptionChoice" | "product">, choiceId: string, unit: OptionPriceUnit, activeRequired = true) {
  const choice = await transaction.productOptionChoice.findUniqueOrThrow({ where: { id: choiceId }, include: { group: true } });
  if (!choice.extraPricingUnit) return;
  const product = await transaction.product.updateMany({ where: { id: choice.group.productId }, data: { updatedAt: new Date() } });
  if (!product.count) throw new ProductOptionConflictError("Tour not found.");
  const current = await transaction.productOptionChoice.findUniqueOrThrow({ where: { id: choiceId } });
  const expectedUnits = current.extraPricingUnit === "PER_BOOKING" ? ["BOOKING"] : current.extraPricingUnit === "PER_PASSENGER" ?
    (await transaction.productOptionChoice.findUniqueOrThrow({ where: { id: choiceId }, include: { basePrices: { where: { effectiveTo: null } } } })).basePrices.map(p => p.unit) : ["FLAT"];
  if (!expectedUnits.includes(unit) || (activeRequired && !current.isActive)) throw new ProductOptionConflictError("The extra-service configuration changed. Reload before changing its price.");
  await transaction.productOptionChoice.update({ where: { id: choiceId }, data: { extraConfigVersion: { increment: 1 } } });
}
type PriceRow = Readonly<{
  id: string;
  unit: OptionPriceUnit;
  amount: DecimalLike;
  currencyCode: string;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdByUserId: string;
}>;
type ChoiceRow = Readonly<{
  id: string;
  groupId: string;
  code: string;
  label: string;
  isIncluded: boolean;
  isActive: boolean;
  sortOrder: number;
  extraPricingUnit: string | null; description: string | null; partnerSelectable: boolean;
  eligibleAdults: boolean; eligibleChildren: boolean; eligibleInfants: boolean;
  minQuantity: number; maxQuantity: number; extraConfigVersion: number;
  basePrices: readonly PriceRow[];
  partnerOverrides: readonly PriceRow[];
}>;
type GroupRow = Readonly<{
  id: string;
  productId: string;
  code: string;
  label: string;
  isRequired: boolean;
  selectionMode: OptionSelectionMode;
  isActive: boolean;
  sortOrder: number;
  choices: readonly ChoiceRow[];
}>;

function mapChoice(row: ChoiceRow): OptionChoiceView {
  const partners = new Map(row.partnerOverrides.map((price) => [price.unit, price]));
  return {
    id: row.id,
    groupId: row.groupId,
    code: row.code,
    label: row.label,
    isIncluded: row.isIncluded,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    extraPricingUnit: row.extraPricingUnit, description: row.description, partnerSelectable: row.partnerSelectable,
    eligibleAdults: row.eligibleAdults, eligibleChildren: row.eligibleChildren, eligibleInfants: row.eligibleInfants,
    minQuantity: row.minQuantity, maxQuantity: row.maxQuantity, extraConfigVersion: row.extraConfigVersion,
    prices: row.basePrices.map((base) => {
      const partner = partners.get(base.unit);
      return {
        unit: base.unit,
        baseAmount: base.amount.toFixed(2),
        partnerAmount: partner?.amount.toFixed(2) ?? null,
        effectiveAmount: (partner ?? base).amount.toFixed(2),
        currencyCode: "USD" as const,
      };
    }).sort((a, b) => a.unit.localeCompare(b.unit)),
  };
}

function mapGroup(row: GroupRow): OptionGroupView {
  return {
    id: row.id,
    productId: row.productId,
    code: row.code,
    label: row.label,
    isRequired: row.isRequired,
    selectionMode: row.selectionMode,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    choices: row.choices.map(mapChoice),
  };
}

function mapVersion(row: PriceRow): OptionPriceVersion {
  if (row.currencyCode !== "USD") throw new Error("Unexpected option price currency.");
  return {
    id: row.id,
    unit: row.unit,
    amount: row.amount.toFixed(2),
    currencyCode: "USD",
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    createdByUserId: row.createdByUserId,
  };
}

function nextEffectiveAt(previous: Date | undefined): Date {
  const now = new Date();
  return previous && now <= previous ? new Date(previous.getTime() + 1) : now;
}

function translateCodeConflict(error: unknown): never {
  if (error instanceof Error && error.message.includes("P2002")) {
    throw new ProductOptionConflictError("This option code already exists in its group.");
  }
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
    throw new ProductOptionConflictError("This option code already exists in its group.");
  }
  throw error;
}

function currentChoices(partnerCompanyId?: string) {
  return {
    orderBy: [{ sortOrder: "asc" as const }, { code: "asc" as const }],
    include: {
      basePrices: { where: { effectiveTo: null } },
      partnerOverrides: {
        where: { effectiveTo: null, partnerCompanyId: partnerCompanyId ?? "00000000-0000-0000-0000-000000000000" },
      },
    },
  };
}

export class PrismaProductOptionRepository implements ProductOptionRepository {
  async productStatus(productId: string): Promise<ProductStatus | null> {
    const product = await database.product.findUnique({
      where: { id: productId }, select: { status: true },
    });
    return product?.status ?? null;
  }

  async partnerStatus(partnerCompanyId: string): Promise<string | null> {
    const partner = await database.partnerCompany.findUnique({
      where: { id: partnerCompanyId }, select: { status: true },
    });
    return partner?.status ?? null;
  }

  async list(productId: string, partnerCompanyId?: string): Promise<readonly OptionGroupView[]> {
    const rows = await database.productOptionGroup.findMany({
      where: { productId },
      include: { choices: currentChoices(partnerCompanyId) },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
    return rows.map(mapGroup);
  }

  async findGroup(groupId: string): Promise<OptionGroupView | null> {
    const row = await database.productOptionGroup.findUnique({
      where: { id: groupId }, include: { choices: currentChoices() },
    });
    return row ? mapGroup(row) : null;
  }

  async findChoice(choiceId: string): Promise<OptionChoiceView & Readonly<{ productId: string }> | null> {
    const row = await database.productOptionChoice.findUnique({
      where: { id: choiceId },
      include: { group: { select: { productId: true } }, ...currentChoices().include },
    });
    return row ? { ...mapChoice(row), productId: row.group.productId } : null;
  }

  async createGroup(productId: string, input: Readonly<{
    code: string; label: string; isRequired: boolean;
    selectionMode: OptionSelectionMode; sortOrder: number;
  }>): Promise<OptionGroupView> {
    try {
      const row = await auditConfigWrite({category:"CATALOG",entityType:"OPTION_GROUP",table:"product_option_groups",action:"OPTION_GROUP_CREATED"},async tx=>{const args={
        data: { productId, ...input }, include: { choices: currentChoices() },
      };const before=null;const after=await tx.productOptionGroup.create(args);const keys=Object.keys(args.data);const pick=(row:unknown)=>row?Object.fromEntries(Object.entries(row).filter(([key])=>keys.includes(key))):null;return {before:pick(before),after:pick(after),result:after,entityId:after.id};});
      return mapGroup(row);
    } catch (error) {
      translateCodeConflict(error);
    }
  }

  async updateGroup(groupId: string, input: Readonly<{
    label?: string; isRequired?: boolean; selectionMode?: OptionSelectionMode;
    isActive?: boolean; sortOrder?: number;
  }>): Promise<OptionGroupView> {
    const row = await auditConfigWrite({category:"CATALOG",entityType:"OPTION_GROUP",table:"product_option_groups",action:"OPTION_GROUP_UPDATED"},async tx=>{const args={
      where: { id: groupId }, data: input, include: { choices: currentChoices() },
    };const first=await tx.productOptionGroup.findUnique({where:args.where});if(first)await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_option_groups WHERE id=$1::uuid FOR UPDATE`,first.id);const before=await tx.productOptionGroup.findUnique({where:args.where});const after=await tx.productOptionGroup.update(args);const keys=Object.keys(args.data);const pick=(row:unknown)=>row?Object.fromEntries(Object.entries(row).filter(([key])=>keys.includes(key))):null;return {before:pick(before),after:pick(after),result:after,entityId:after.id};});
    return mapGroup(row);
  }

  async deleteGroup(groupId: string): Promise<boolean> {
    const row = await auditConfigWrite({ category: "CATALOG", entityType: "OPTION_GROUP", table: "product_option_groups", action: "OPTION_GROUP_DELETED" }, async (tx) => {
      const existing = await tx.productOptionGroup.findUnique({
        where: { id: groupId },
        include: { choices: { select: { id: true } } },
      });
      if (!existing) return { before: null, after: null, result: false, entityId: groupId };
      const choiceIds = existing.choices.map((c) => c.id);
      if (choiceIds.length > 0) {
        await tx.partnerProductOptionPriceOverride.deleteMany({
          where: { choiceId: { in: choiceIds } },
        });
        await tx.productOptionBasePrice.deleteMany({
          where: { choiceId: { in: choiceIds } },
        });
        await tx.productOptionChoice.deleteMany({
          where: { id: { in: choiceIds } },
        });
      }
      await tx.productOptionGroup.delete({ where: { id: groupId } });
      return { before: { id: groupId, code: existing.code, label: existing.label }, after: null, result: true, entityId: groupId };
    });
    return row;
  }

  async createChoice(groupId: string, input: Readonly<{
    code: string; label: string; isIncluded: boolean; sortOrder: number;
  }>): Promise<OptionChoiceView> {
    try {
      const row = await auditConfigWrite({category:"CATALOG",entityType:"OPTION_CHOICE",table:"product_option_choices",action:"OPTION_CHOICE_CREATED"},async tx=>{const args={
        data: { groupId, ...input }, include: currentChoices().include,
      };const before=null;const after=await tx.productOptionChoice.create(args);const keys=Object.keys(args.data);const pick=(row:unknown)=>row?Object.fromEntries(Object.entries(row).filter(([key])=>keys.includes(key))):null;return {before:pick(before),after:pick(after),result:after,entityId:after.id};});
      return mapChoice(row);
    } catch (error) {
      translateCodeConflict(error);
    }
  }

  async updateChoice(choiceId: string, input: Readonly<{
    label?: string; isActive?: boolean; sortOrder?: number;
  }>): Promise<OptionChoiceView> {
    const row = await auditConfigWrite({category:"CATALOG",entityType:"OPTION_CHOICE",table:"product_option_choices",action:"OPTION_CHOICE_UPDATED"},async tx=>{const args={
      where: { id: choiceId }, data: input, include: currentChoices().include,
    };const first=await tx.productOptionChoice.findUnique({where:args.where});if(first)await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_option_choices WHERE id=$1::uuid FOR UPDATE`,first.id);const before=await tx.productOptionChoice.findUnique({where:args.where});const after=await tx.productOptionChoice.update(args);const keys=Object.keys(args.data);const pick=(row:unknown)=>row?Object.fromEntries(Object.entries(row).filter(([key])=>keys.includes(key))):null;return {before:pick(before),after:pick(after),result:after,entityId:after.id};});
    return mapChoice(row);
  }

  async deleteChoice(choiceId: string): Promise<boolean> {
    const row = await auditConfigWrite({ category: "CATALOG", entityType: "OPTION_CHOICE", table: "product_option_choices", action: "OPTION_CHOICE_DELETED" }, async (tx) => {
      const existing = await tx.productOptionChoice.findUnique({ where: { id: choiceId } });
      if (!existing) return { before: null, after: null, result: false, entityId: choiceId };
      await tx.partnerProductOptionPriceOverride.deleteMany({ where: { choiceId } });
      await tx.productOptionBasePrice.deleteMany({ where: { choiceId } });
      await tx.productOptionChoice.delete({ where: { id: choiceId } });
      return { before: { id: choiceId, code: existing.code, label: existing.label }, after: null, result: true, entityId: choiceId };
    });
    return row;
  }

  async setBasePrice(choiceId: string, unit: OptionPriceUnit, amount: string, actorId: string): Promise<OptionPriceVersion> {
    const row = await database.$transaction(async (transaction) => {
      await touchManagedPrice(transaction, choiceId, unit);
      const current = await transaction.productOptionBasePrice.findFirst({
        where: { choiceId, unit, effectiveTo: null }, select: { effectiveFrom: true },
      });
      const effectiveAt = nextEffectiveAt(current?.effectiveFrom);
      if (current) {
        await transaction.productOptionBasePrice.updateMany({
          where: { choiceId, unit, effectiveTo: null }, data: { effectiveTo: effectiveAt },
        });
      }
      return transaction.productOptionBasePrice.create({
        data: { choiceId, unit, amount, currencyCode: "USD", effectiveFrom: effectiveAt, createdByUserId: actorId },
      });
    }, { isolationLevel: "Serializable" });
    return mapVersion(row);
  }

  async setPartnerPrice(choiceId: string, partnerCompanyId: string, unit: OptionPriceUnit, amount: string, actorId: string): Promise<OptionPriceVersion> {
    const row = await database.$transaction(async (transaction) => {
      await touchManagedPrice(transaction, choiceId, unit);
      const current = await transaction.partnerProductOptionPriceOverride.findFirst({
        where: { choiceId, partnerCompanyId, unit, effectiveTo: null }, select: { effectiveFrom: true },
      });
      const effectiveAt = nextEffectiveAt(current?.effectiveFrom);
      if (current) {
        await transaction.partnerProductOptionPriceOverride.updateMany({
          where: { choiceId, partnerCompanyId, unit, effectiveTo: null }, data: { effectiveTo: effectiveAt },
        });
      }
      return transaction.partnerProductOptionPriceOverride.create({
        data: { choiceId, partnerCompanyId, unit, amount, currencyCode: "USD", effectiveFrom: effectiveAt, createdByUserId: actorId },
      });
    }, { isolationLevel: "Serializable" });
    return mapVersion(row);
  }

  async clearPartnerPrice(choiceId: string, partnerCompanyId: string, unit: OptionPriceUnit): Promise<boolean> {
    return database.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_option_choices WHERE id=$1::uuid FOR UPDATE`, choiceId);
      await touchManagedPrice(transaction, choiceId, unit, false);
      const current = await transaction.partnerProductOptionPriceOverride.findFirst({
        where: { choiceId, partnerCompanyId, unit, effectiveTo: null },
      });
      if (!current) return false;
      const result = await transaction.partnerProductOptionPriceOverride.updateMany({
        where: { choiceId, partnerCompanyId, unit, effectiveTo: null },
        data: { effectiveTo: nextEffectiveAt(current.effectiveFrom) },
      });
      if(result.count === 1) await recordAudit(transaction,{category:"PRICING",entityType:"OPTION_CHOICE",entityId:choiceId,partnerCompanyId,action:"PARTNER_OPTION_PRICE_CLEARED",before:{amount:current.amount.toFixed(2),currencyCode:current.currencyCode},after:{partnerOverride:false},context:{partnerCompanyId,unit}});
      return result.count === 1;
    }, { isolationLevel: "Serializable" });
  }

  async history(choiceId: string, partnerCompanyId?: string) {
    const [basePrices, partnerPrices] = await Promise.all([
      database.productOptionBasePrice.findMany({ where: { choiceId }, orderBy: { effectiveFrom: "desc" } }),
      partnerCompanyId ? database.partnerProductOptionPriceOverride.findMany({
        where: { choiceId, partnerCompanyId }, orderBy: { effectiveFrom: "desc" },
      }) : Promise.resolve([]),
    ]);
    return {
      basePrices: basePrices.map(mapVersion),
      partnerPrices: partnerPrices.map(mapVersion),
    };
  }
}
