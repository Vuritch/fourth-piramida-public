import { recordAudit, auditConfigWrite } from "../audit/audit-recording.js";
import { database, databaseSchemaSql } from "../../database.js";

import {
  PromotionConflictError,
  type PromotionInput,
  type PromotionRecord,
  type PromotionRepository,
} from "./promotions.service.js";

type DecimalLike = Readonly<{ toFixed: (digits: number) => string }>;
type PromotionRow = Readonly<{
  id: string;
  code: string;
  name: string;
  discountKind: "PERCENTAGE" | "FIXED";
  discountValue: DecimalLike;
  currencyCode: string;
  validFrom: Date;
  validTo: Date;
  serviceFrom: Date | null;
  serviceTo: Date | null;
  minB2BAmount: DecimalLike | null;
  minPassengerCount: number | null;
  earlyBookingMinDays: number | null;
  usageLimit: number | null;
  partnerUsageLimit: number | null;
  allowStacking: boolean;
  appliesToAddons: boolean;
  isEnabled: boolean;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
  products: readonly Readonly<{ productId: string }>[];
  categories: readonly Readonly<{ categoryId: string }>[];
}>;

export function mapPromotion(row: PromotionRow): PromotionRecord {
  if (row.currencyCode !== "USD") throw new Error("Unexpected promotion currency.");
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    discountKind: row.discountKind,
    discountValue: row.discountValue.toFixed(2),
    currencyCode: "USD",
    validFrom: row.validFrom,
    validTo: row.validTo,
    serviceFrom: row.serviceFrom?.toISOString().slice(0, 10) ?? null,
    serviceTo: row.serviceTo?.toISOString().slice(0, 10) ?? null,
    minB2BAmount: row.minB2BAmount?.toFixed(2) ?? null,
    minPassengerCount: row.minPassengerCount,
    earlyBookingMinDays: row.earlyBookingMinDays,
    usageLimit: row.usageLimit,
    partnerUsageLimit: row.partnerUsageLimit,
    allowStacking: row.allowStacking,
    appliesToAddons: row.appliesToAddons,
    isEnabled: row.isEnabled,
    productIds: row.products.map((item) => item.productId),
    categoryIds: row.categories.map((item) => item.categoryId),
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function dataFields(input: PromotionInput) {
  return {
    code: input.code,
    name: input.name,
    discountKind: input.discountKind,
    discountValue: input.discountValue,
    currencyCode: "USD",
    validFrom: input.validFrom,
    validTo: input.validTo,
    serviceFrom: input.serviceFrom ? new Date(`${input.serviceFrom}T00:00:00.000Z`) : null,
    serviceTo: input.serviceTo ? new Date(`${input.serviceTo}T00:00:00.000Z`) : null,
    minB2BAmount: input.minB2BAmount,
    minPassengerCount: input.minPassengerCount,
    earlyBookingMinDays: input.earlyBookingMinDays,
    usageLimit: input.usageLimit,
    partnerUsageLimit: input.partnerUsageLimit,
    allowStacking: input.allowStacking,
    appliesToAddons: input.appliesToAddons,
    isEnabled: input.isEnabled,
  } as const;
}

function translateCodeConflict(error: unknown): never {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
    throw new PromotionConflictError("A promotion with this code already exists.");
  }
  throw error;
}

export class PrismaPromotionRepository implements PromotionRepository {
  async list(): Promise<readonly PromotionRecord[]> {
    const rows = await database.promotion.findMany({
      include: { products: true, categories: true },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(mapPromotion);
  }

  async findById(id: string): Promise<PromotionRecord | null> {
    const row = await database.promotion.findUnique({
      where: { id }, include: { products: true, categories: true },
    });
    return row ? mapPromotion(row) : null;
  }

  async findByCode(code: string): Promise<PromotionRecord | null> {
    const row = await database.promotion.findUnique({
      where: { code }, include: { products: true, categories: true },
    });
    return row ? mapPromotion(row) : null;
  }

  async targetsExist(productIds: readonly string[], categoryIds: readonly string[]): Promise<boolean> {
    const [products, categories] = await Promise.all([
      database.product.count({ where: { id: { in: [...new Set(productIds)] } } }),
      database.productCategory.count({ where: { id: { in: [...new Set(categoryIds)] } } }),
    ]);
    return products === new Set(productIds).size && categories === new Set(categoryIds).size;
  }

  async create(input: PromotionInput, actorId: string): Promise<PromotionRecord> {
    try {
      const row = await auditConfigWrite({category:"CATALOG",entityType:"PROMOTION",table:"promotions",action:"PROMOTION_CREATED"},async tx=>{const args={
        data: {
          ...dataFields(input),
          createdByUserId: actorId,
          products: { create: [...new Set(input.productIds)].map((productId) => ({ productId })) },
          categories: { create: [...new Set(input.categoryIds)].map((categoryId) => ({ categoryId })) },
        },
        include: { products: true, categories: true },
      };const before=null;const after=await tx.promotion.create(args);const keys=Object.keys(args.data);const pick=(row:unknown)=>row?Object.fromEntries(Object.entries(row).filter(([key])=>keys.includes(key))):null;return {before:pick(before),after:pick(after),result:after,entityId:after.id};});
      return mapPromotion(row);
    } catch (error) {
      translateCodeConflict(error);
    }
  }

  async update(id: string, input: PromotionInput): Promise<PromotionRecord> {
    try {
      const row = await database.$transaction(async (transaction) => {
        await transaction.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.promotions WHERE id=$1::uuid FOR UPDATE`,id);
        const before=await transaction.promotion.findUniqueOrThrow({where:{id},include:{products:true,categories:true}});
        await transaction.promotionProduct.deleteMany({ where: { promotionId: id } });
        await transaction.promotionCategory.deleteMany({ where: { promotionId: id } });
        await transaction.promotion.update({ where: { id }, data: dataFields(input) });
        if (input.productIds.length) {
          await transaction.promotionProduct.createMany({
            data: [...new Set(input.productIds)].map((productId) => ({ promotionId: id, productId })),
          });
        }
        if (input.categoryIds.length) {
          await transaction.promotionCategory.createMany({
            data: [...new Set(input.categoryIds)].map((categoryId) => ({ promotionId: id, categoryId })),
          });
        }
        const after=await transaction.promotion.findUniqueOrThrow({
          where: { id }, include: { products: true, categories: true },
        });
        await recordAudit(transaction,{category:"CATALOG",entityType:"PROMOTION",entityId:id,action:"PROMOTION_UPDATED",before:mapPromotion(before),after:mapPromotion(after)});return after;
      }, { isolationLevel: "Serializable" });
      return mapPromotion(row);
    } catch (error) {
      translateCodeConflict(error);
    }
  }
}
