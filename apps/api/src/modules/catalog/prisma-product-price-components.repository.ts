import { recordAudit, auditConfigWrite } from "../audit/audit-recording.js";
import { retryDatabaseTransaction } from "../../operational-error.js";
import { database, databaseSchemaSql } from "../../database.js";

import type { ProductStatus } from "./product-catalog.repository.js";
import { PriceComponentConflictError, type ComponentKind, type PriceComponent,
  type PriceVersion, type ProductPriceComponentRepository } from "./product-price-components.service.js";

type DecimalLike = Readonly<{ toFixed: (digits: number) => string }>;

type ComponentRow = Readonly<{
  id: string;
  productId: string;
  code: string;
  label: string;
  kind: string;
  minGuests: number | null;
  maxGuests: number | null;
  isActive: boolean;
  sortOrder: number;
  basePrices: readonly Readonly<{ amount: DecimalLike }>[];
  partnerOverrides?: readonly Readonly<{ amount: DecimalLike }>[];
}>;

function mapComponent(row: ComponentRow): PriceComponent {
  return {
    id: row.id,
    productId: row.productId,
    code: row.code,
    label: row.label,
    kind: row.kind as ComponentKind,
    minGuests: row.minGuests,
    maxGuests: row.maxGuests,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    currentBasePrice: row.basePrices[0]?.amount.toFixed(2) ?? null,
    currentPartnerPrice: row.partnerOverrides?.[0]?.amount.toFixed(2) ?? null,
  };
}

function mapVersion(row: Readonly<{
  id: string;
  amount: DecimalLike;
  currencyCode: string;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdByUserId: string;
}>): PriceVersion {
  if (row.currencyCode !== "USD") throw new Error("Unexpected component price currency.");
  return {
    id: row.id,
    amount: row.amount.toFixed(2),
    currencyCode: "USD",
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    createdByUserId: row.createdByUserId,
  };
}

function nextEffectiveAt(previous: Date | undefined): Date {
  const now = new Date();
  return previous && now <= previous
    ? new Date(previous.getTime() + 1)
    : now;
}

function translateStructureError(error: unknown): never {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("product_price_components_nonoverlap") ||
    message.includes("Guest range components cannot overlap")) {
    throw new PriceComponentConflictError("Guest range components cannot overlap.");
  }
  if (message.includes("product_price_components_product_id_code_key")) {
    throw new PriceComponentConflictError("A price component with this code already exists for the product.");
  }
  throw error;
}

const currentBasePrices = { where: { effectiveTo: null }, take: 1 } as const;

export class PrismaProductPriceComponentRepository implements ProductPriceComponentRepository {
  async findProductStatus(productId: string): Promise<ProductStatus | null> {
    const product = await database.product.findUnique({
      where: { id: productId }, select: { status: true },
    });
    return product?.status ?? null;
  }

  async findPartnerStatus(partnerCompanyId: string): Promise<string | null> {
    const partner = await database.partnerCompany.findUnique({
      where: { id: partnerCompanyId }, select: { status: true },
    });
    return partner?.status ?? null;
  }

  async findComponent(componentId: string): Promise<PriceComponent | null> {
    const row = await database.productPriceComponent.findUnique({
      where: { id: componentId },
      include: {
        basePrices: currentBasePrices,
      },
    });
    return row ? mapComponent(row) : null;
  }

  async findComponentByCode(productId: string, code: string): Promise<PriceComponent | null> {
    const row = await database.productPriceComponent.findUnique({
      where: { productId_code: { productId, code } },
      include: {
        basePrices: currentBasePrices,
      },
    });
    return row ? mapComponent(row) : null;
  }

  async list(productId: string, partnerCompanyId?: string): Promise<readonly PriceComponent[]> {
    if (!partnerCompanyId) {
      const rows = await database.productPriceComponent.findMany({
        where: { productId },
        include: { basePrices: currentBasePrices },
        orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
      });
      return rows.map(mapComponent);
    }

    const rows = await database.productPriceComponent.findMany({
      where: { productId },
      include: {
        basePrices: currentBasePrices,
        partnerOverrides: {
          where: { partnerCompanyId, effectiveTo: null },
          take: 1,
        },
      },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
    return rows.map(mapComponent);
  }

  async create(productId: string, input: Readonly<{
    code: string;
    label: string;
    kind: ComponentKind;
    minGuests: number | null;
    maxGuests: number | null;
    sortOrder: number;
  }>): Promise<PriceComponent> {
    try {
      const data = { productId, ...input };
      const row = await retryDatabaseTransaction(() => auditConfigWrite({
        category: "CATALOG", entityType: "PRICE_COMPONENT", table: "product_price_components", action: "PRICE_COMPONENT_CREATED",
      }, async tx => {
        const after = await tx.productPriceComponent.create({ data, include: { basePrices: currentBasePrices } });
        return { before: null, after: Object.fromEntries(Object.keys(data).map(key => [key, after[key as keyof typeof data]])), result: after, entityId: after.id };
      }));
      return mapComponent(row);
    } catch (error) {
      translateStructureError(error);
    }
  }

  async update(componentId: string, input: Readonly<{
    label?: string;
    minGuests?: number | null;
    maxGuests?: number | null;
    isActive?: boolean;
    sortOrder?: number;
  }>): Promise<PriceComponent> {
    try {
      const row = await retryDatabaseTransaction(() => auditConfigWrite({
        category: "CATALOG", entityType: "PRICE_COMPONENT", table: "product_price_components", action: "PRICE_COMPONENT_UPDATED",
      }, async tx => {
        const where = { id: componentId };
        await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_price_components WHERE id=$1::uuid FOR UPDATE`, componentId);
        const before = await tx.productPriceComponent.findUnique({ where });
        const after = await tx.productPriceComponent.update({ where, data: input, include: { basePrices: currentBasePrices } });
        const keys = Object.keys(input) as (keyof typeof input)[];
        const pick = (row: Pick<typeof after, keyof typeof input> | null) => row && Object.fromEntries(keys.map(key => [key, row[key]]));
        return { before: pick(before), after: pick(after), result: after, entityId: after.id };
      }));
      return mapComponent(row);
    } catch (error) {
      translateStructureError(error);
    }
  }

  async setBasePrice(componentId: string, amount: string, actorId: string): Promise<PriceVersion> {
    const row = await database.$transaction(async (transaction) => {
      const current = await transaction.productComponentBasePrice.findFirst({
        where: { componentId, effectiveTo: null },
        select: { effectiveFrom: true },
      });
      const effectiveAt = nextEffectiveAt(current?.effectiveFrom);
      if (current) {
        await transaction.productComponentBasePrice.updateMany({
          where: { componentId, effectiveTo: null },
          data: { effectiveTo: effectiveAt },
        });
      }
      return transaction.productComponentBasePrice.create({
        data: {
          componentId, amount, currencyCode: "USD",
          effectiveFrom: effectiveAt, createdByUserId: actorId,
        },
      });
    });
    return mapVersion(row);
  }

  async setPartnerPrice(
    componentId: string,
    partnerCompanyId: string,
    amount: string,
    actorId: string,
  ): Promise<PriceVersion> {
    const row = await database.$transaction(async (transaction) => {
      const current = await transaction.partnerProductComponentPriceOverride.findFirst({
        where: { componentId, partnerCompanyId, effectiveTo: null },
        select: { effectiveFrom: true },
      });
      const effectiveAt = nextEffectiveAt(current?.effectiveFrom);
      if (current) {
        await transaction.partnerProductComponentPriceOverride.updateMany({
          where: { componentId, partnerCompanyId, effectiveTo: null },
          data: { effectiveTo: effectiveAt },
        });
      }
      return transaction.partnerProductComponentPriceOverride.create({
        data: {
          componentId, partnerCompanyId, amount, currencyCode: "USD",
          effectiveFrom: effectiveAt, createdByUserId: actorId,
        },
      });
    });
    return mapVersion(row);
  }

  async clearPartnerPrice(componentId: string, partnerCompanyId: string): Promise<boolean> {
    return database.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_price_components WHERE id=$1::uuid FOR UPDATE`, componentId);
      const current = await transaction.partnerProductComponentPriceOverride.findFirst({
        where: { componentId, partnerCompanyId, effectiveTo: null },

      });
      if (!current) return false;
      const result = await transaction.partnerProductComponentPriceOverride.updateMany({
        where: { componentId, partnerCompanyId, effectiveTo: null },
        data: { effectiveTo: nextEffectiveAt(current.effectiveFrom) },
      });
      if(result.count === 1) await recordAudit(transaction,{category:"PRICING",entityType:"PRICE_COMPONENT",entityId:componentId,partnerCompanyId,action:"PARTNER_COMPONENT_PRICE_CLEARED",before:{amount:current.amount.toFixed(2),currencyCode:current.currencyCode},after:{partnerOverride:false},context:{partnerCompanyId}});
      return result.count === 1;
    });
  }

  async history(componentId: string, partnerCompanyId?: string) {
    const [basePrices, partnerPrices] = await Promise.all([
      database.productComponentBasePrice.findMany({
        where: { componentId }, orderBy: { effectiveFrom: "desc" },
      }),
      partnerCompanyId
        ? database.partnerProductComponentPriceOverride.findMany({
          where: { componentId, partnerCompanyId }, orderBy: { effectiveFrom: "desc" },
        })
        : Promise.resolve([]),
    ]);
    return {
      basePrices: basePrices.map(mapVersion),
      partnerPrices: partnerPrices.map(mapVersion),
    };
  }
}
