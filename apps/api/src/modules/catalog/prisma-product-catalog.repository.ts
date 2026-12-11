import { recordAudit, auditConfigWrite } from "../audit/audit-recording.js";
import { database, databaseSchemaSql } from "../../database.js";
import { ConcurrentMutationError, type MutationContext } from "../../mutation-context.js";
import { PrismaProductReadinessRepository } from "./prisma-product-readiness.repository.js";
import { ProductReadinessService } from "./product-readiness.service.js";
import { defaultLanguageCode } from "../localization/default-language.js";

import type {
  CreateProductCategoryRecord,
  CreateProductRecord,
  ProductBookingUnit,
  ProductCatalogRepository,
  ProductCategoryRecord,
  ProductRecord,
  ProductStatus,
  UpdateProductCategoryRecord,
  UpdateProductRecord,
} from "./product-catalog.repository.js";

type PrismaCategoryShape = Readonly<{
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

function mapCategory(
  category: PrismaCategoryShape,
): ProductCategoryRecord {
  return {
    id: category.id,
    code: category.code,
    name: category.name,
    sortOrder: category.sortOrder,
    isActive: category.isActive,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}

function mapProduct(
  product: Readonly<{
    id: string;
    code: string;
    name: string;
    categoryId: string;
    serviceLocation: string;
    bookingUnit: string;
    status: string;
    bookingCutoffMinutes: number | null;
    durationMinutes: number | null;
    publishedAt: Date | null;
    archivedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    category: PrismaCategoryShape;
    media?: readonly { sourceUrl: string; altText: string }[];
  }>,
): ProductRecord {
  return {
    id: product.id,
    code: product.code,
    name: product.name,
    categoryId: product.categoryId,
    serviceLocation: product.serviceLocation,
    bookingUnit: product.bookingUnit as ProductBookingUnit,
    status: product.status as ProductStatus,
    bookingCutoffMinutes: product.bookingCutoffMinutes,
    durationMinutes: product.durationMinutes,
    guideLanguageMode: (product as { guideLanguageMode?: string }).guideLanguageMode ?? "NONE",
    guestLanguageCodes: (product as { guestLanguageCodes?: string[] }).guestLanguageCodes ?? ["en"],
    partnerAccessMode: (product as { partnerAccessMode?: string }).partnerAccessMode ?? "PUBLIC",
    hidePriceOnLanding: (product as { hidePriceOnLanding?: boolean }).hidePriceOnLanding ?? false,
    publishedAt: product.publishedAt,
    archivedAt: product.archivedAt,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    category: mapCategory(product.category),
    coverImage: product.media?.[0] ?? null,
  };
}

export class PrismaProductCatalogRepository
  implements ProductCatalogRepository
{
  async listCategories():
    Promise<readonly ProductCategoryRecord[]> {
    const categories = await database.productCategory.findMany({
      orderBy: [
        {
          sortOrder: "asc",
        },
        {
          name: "asc",
        },
      ],
    });

    return categories.map(mapCategory);
  }

  async findCategoryById(
    categoryId: string,
  ): Promise<ProductCategoryRecord | null> {
    const category = await database.productCategory.findUnique({
      where: {
        id: categoryId,
      },
    });

    return category ? mapCategory(category) : null;
  }

  async findCategoryByCode(
    code: string,
  ): Promise<ProductCategoryRecord | null> {
    const category = await database.productCategory.findUnique({
      where: {
        code,
      },
    });

    return category ? mapCategory(category) : null;
  }

  async createCategory(
    input: CreateProductCategoryRecord,
  ): Promise<ProductCategoryRecord> {
    const defaultLocale = await defaultLanguageCode();
    const category = await auditConfigWrite({category:"CATALOG",entityType:"CATEGORY",table:"product_categories",action:"CATEGORY_CREATED"},async tx=>{const args={
      data: {
        code: input.code,
        name: input.name,
        sortOrder: input.sortOrder,
        translations: {
          create: { locale: defaultLocale, name: input.name },
        },
      },
    };const before=null;const after=await tx.productCategory.create(args);const keys=Object.keys(args.data);const pick=(row:unknown)=>row?Object.fromEntries(Object.entries(row).filter(([key])=>keys.includes(key))):null;return {before:pick(before),after:pick(after),result:after,entityId:after.id};});

    return mapCategory(category);
  }

  async updateCategory(
    categoryId: string,
    input: UpdateProductCategoryRecord,
  ): Promise<ProductCategoryRecord> {
    const defaultLocale = await defaultLanguageCode();
    const category = await database.$transaction(async (transaction) => {
      await transaction.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_categories WHERE id=$1::uuid FOR UPDATE`,categoryId);
      const before=await transaction.productCategory.findUnique({where:{id:categoryId}});
      const updated = await transaction.productCategory.update({
        where: { id: categoryId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });

      if (input.name !== undefined) {
        await transaction.productCategoryTranslation.upsert({
          where: { categoryId_locale: { categoryId, locale: defaultLocale } },
          create: { categoryId, locale: defaultLocale, name: input.name },
          update: { name: input.name },
        });
      }

      await recordAudit(transaction,{category:"CATALOG",entityType:"CATEGORY",entityId:categoryId,action:"CATEGORY_UPDATED",before,after:updated});return updated;
    });

    return mapCategory(category);
  }

  async listProducts(): Promise<readonly ProductRecord[]> {
    const products = await database.product.findMany({
      include: {
        category: true,
        media: { where: { role: "COVER" as const }, take: 1, select: { sourceUrl: true, altText: true } },
      },
      orderBy: [
        {
          createdAt: "desc",
        },
        {
          name: "asc",
        },
      ],
    });

    return products.map(mapProduct);
  }

  async pageProducts(cursor: string | null, limit: number, filter: Readonly<{
    search?: string | undefined; status?: ProductStatus | undefined;
    categoryId?: string | undefined;
  }>) {
    const search = filter.search?.trim();
    const where = { ...(filter.status ? { status: filter.status } : {}),
      ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
      ...(search ? { OR: [
        { name: { contains: search, mode: "insensitive" as const } },
        { code: { contains: search, mode: "insensitive" as const } },
        { serviceLocation: { contains: search, mode: "insensitive" as const } },
      ] } : {}) };
    const [found, total, all, published, unpublished, draft, archived] = await Promise.all([
      database.product.findMany({ where, include: { category: true, media: { where: { role: "COVER" as const }, take: 1, select: { sourceUrl: true, altText: true } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
      database.product.count({ where }),
      database.product.count(),
      database.product.count({ where: { status: "PUBLISHED" } }),
      database.product.count({ where: { status: "UNPUBLISHED" } }),
      database.product.count({ where: { status: "DRAFT" } }),
      database.product.count({ where: { status: "ARCHIVED" } }),
    ]);
    const items = found.slice(0, limit);
    return { items: items.map(mapProduct), total,
      nextCursor: found.length > limit ? items[items.length - 1]?.id ?? null : null,
      stats: { total: all, published, unpublished, draft, archived } };
  }

  async findProductById(
    productId: string,
  ): Promise<ProductRecord | null> {
    const product = await database.product.findUnique({
      where: {
        id: productId,
      },
      include: {
        category: true,
        media: { where: { role: "COVER" as const }, take: 1, select: { sourceUrl: true, altText: true } },
      },
    });

    return product ? mapProduct(product) : null;
  }

  async findProductByCode(
    code: string,
  ): Promise<ProductRecord | null> {
    const product = await database.product.findUnique({
      where: {
        code,
      },
      include: {
        category: true,
        media: { where: { role: "COVER" as const }, take: 1, select: { sourceUrl: true, altText: true } },
      },
    });

    return product ? mapProduct(product) : null;
  }

  async createProduct(
    input: CreateProductRecord,
  ): Promise<ProductRecord> {
    const defaultLocale = await defaultLanguageCode();
    const product = await auditConfigWrite({category:"CATALOG",entityType:"PRODUCT",table:"products",action:"PRODUCT_CREATED"},async tx=>{const args={
      data: {
        code: input.code,
        name: input.name,
        categoryId: input.categoryId,
        serviceLocation: input.serviceLocation,
        bookingUnit: input.bookingUnit,
        bookingCutoffMinutes: input.bookingCutoffMinutes,
        durationMinutes: input.durationMinutes,
        guideLanguageMode: "NONE",
        guestLanguageCodes: input.guestLanguageCodes ? [...input.guestLanguageCodes] : ["en"],
        partnerAccessMode: input.partnerAccessMode ?? "PUBLIC",
        hidePriceOnLanding: input.hidePriceOnLanding ?? false,
        translations: {
          create: { locale: defaultLocale, name: input.name },
        },
      },
      include: {
        category: true,
        media: { where: { role: "COVER" as const }, take: 1, select: { sourceUrl: true, altText: true } },
      },
    };const before=null;const after=await tx.product.create(args);const keys=Object.keys(args.data);const pick=(row:unknown)=>row?Object.fromEntries(Object.entries(row).filter(([key])=>keys.includes(key))):null;return {before:pick(before),after:pick(after),result:after,entityId:after.id};});

    return mapProduct(product);
  }

  async duplicateProduct(
    sourceProductId: string,
    input: Readonly<{ code: string; name: string; createdByUserId: string }>,
  ): Promise<ProductRecord> {
    const defaultLocale = await defaultLanguageCode();
    const product = await database.$transaction(async (transaction) => {
      const source = await transaction.product.findUniqueOrThrow({
        where: { id: sourceProductId },
        include: {
          translations: true,
          basePrices: { where: { effectiveTo: null } },
          media: true,
          ageBands: true,
          optionGroups: {
            include: {
              choices: { include: { basePrices: { where: { effectiveTo: null } } } },
            },
          },
          availabilityPolicy: true,
          operatingSeasons: true,
          dateOverrides: true,
          departureRules: true,
          departureExceptions: true,
          documentRequirements: true,
          exceptionRules: true,
          priceComponents: {
            include: { basePrices: { where: { effectiveTo: null } } },
          },
        },
      });

      const translations = source.translations.map((item) => ({
        locale: item.locale,
        name: item.locale === defaultLocale ? input.name : item.name,
        shortDescription: item.shortDescription,
        highlights: item.highlights,
        included: item.included,
        notIncluded: item.notIncluded,
        pickupInformation: item.pickupInformation,
        cancellationCopy: item.cancellationCopy,
      }));

      if (!translations.some((item) => item.locale === defaultLocale)) {
        translations.push({
          locale: defaultLocale,
          name: input.name,
          shortDescription: null,
          highlights: [],
          included: [],
          notIncluded: [],
          pickupInformation: null,
          cancellationCopy: null,
        });
      }

      return transaction.product.create({
        data: {
          code: input.code,
          name: input.name,
          categoryId: source.categoryId,
          serviceLocation: source.serviceLocation,
          bookingUnit: source.bookingUnit,
          bookingCutoffMinutes: source.bookingCutoffMinutes,
          durationMinutes: source.durationMinutes,
          passengerNameMode: source.passengerNameMode,
          nationalityMode: source.nationalityMode,
          birthDateMode: source.birthDateMode,
          identityNumberMode: source.identityNumberMode,
          identityExpiryMode: source.identityExpiryMode,
          guideLanguageMode: "NONE",
          guestLanguageCodes: source.guestLanguageCodes,
          partnerAccessMode: source.partnerAccessMode,
          hidePriceOnLanding: source.hidePriceOnLanding,
          status: "DRAFT",
          exceptionRules: { create: source.exceptionRules.map((rule) => ({
            kind: rule.kind,
            minimumHoursBeforeService: rule.minimumHoursBeforeService,
            chargeKind: rule.chargeKind,
            chargeValue: rule.chargeValue,
            adultFeeUsd: rule.adultFeeUsd,
            childFeeUsd: rule.childFeeUsd,
            infantFeeUsd: rule.infantFeeUsd,
          })) },
          ...(source.exceptionRules.length ? { exceptionRuleRevisions: { create: {
            actorId: input.createdByUserId,
            rules: source.exceptionRules.map((rule) => ({
              kind: rule.kind, minimumHoursBeforeService: rule.minimumHoursBeforeService,
              chargeKind: rule.chargeKind, chargeValue: rule.chargeValue.toFixed(2),
              adultFeeUsd: rule.adultFeeUsd != null ? rule.adultFeeUsd.toFixed(2) : null,
              childFeeUsd: rule.childFeeUsd != null ? rule.childFeeUsd.toFixed(2) : null,
              infantFeeUsd: rule.infantFeeUsd != null ? rule.infantFeeUsd.toFixed(2) : null,
            })),
          } } } : {}),
          translations: { create: translations },
          ageBands: {
            create: source.ageBands.map((band) => ({
              code: band.code,
              minAgeYears: band.minAgeYears,
              maxAgeYears: band.maxAgeYears,
            })),
          },
          optionGroups: {
            create: source.optionGroups.map((group) => ({
              code: group.code,
              label: group.label,
              isRequired: group.isRequired,
              selectionMode: group.selectionMode,
              isActive: group.isActive,
              sortOrder: group.sortOrder,
              choices: {
                create: group.choices.map((choice) => ({
                  code: choice.code,
                  label: choice.label,
                  description: choice.description,
                  extraPricingUnit: choice.extraPricingUnit,
                  partnerSelectable: choice.partnerSelectable,
                  eligibleAdults: choice.eligibleAdults,
                  eligibleChildren: choice.eligibleChildren,
                  eligibleInfants: choice.eligibleInfants,
                  minQuantity: choice.minQuantity,
                  maxQuantity: choice.maxQuantity,
                  extraConfigVersion: choice.extraConfigVersion,
                  isIncluded: choice.isIncluded,
                  isActive: choice.isActive,
                  sortOrder: choice.sortOrder,
                  basePrices: {
                    create: choice.basePrices.map((price) => ({
                      unit: price.unit,
                      amount: price.amount,
                      currencyCode: price.currencyCode,
                      createdByUserId: input.createdByUserId,
                    })),
                  },
                })),
              },
            })),
          },
          ...(source.availabilityPolicy ? {
            availabilityPolicy: {
              create: {
                serviceMode: source.availabilityPolicy.serviceMode,
                timeZone: source.availabilityPolicy.timeZone,
                localStartTime: source.availabilityPolicy.localStartTime,
                minLeadMinutes: source.availabilityPolicy.minLeadMinutes,
                maxAdvanceDays: source.availabilityPolicy.maxAdvanceDays,
                onRequestDefault: source.availabilityPolicy.onRequestDefault,
                isSuspended: source.availabilityPolicy.isSuspended,
                capacityMode: source.availabilityPolicy.capacityMode,
                defaultCapacity: source.availabilityPolicy.defaultCapacity,
                fewLeftThreshold: source.availabilityPolicy.fewLeftThreshold,
              },
            },
          } : {}),
          operatingSeasons: {
            create: source.operatingSeasons.map((season) => ({
              startDate: season.startDate,
              endDate: season.endDate,
              weekdays: season.weekdays,
              isActive: season.isActive,
            })),
          },
          dateOverrides: {
            create: source.dateOverrides.map((override) => ({
              serviceDate: override.serviceDate,
              state: override.state,
              capacityLimit: override.capacityLimit,
              reason: override.reason,
            })),
          },
          departureRules: {
            create: source.departureRules.map((rule) => ({
              startDate: rule.startDate,
              endDate: rule.endDate,
              weekdays: rule.weekdays,
              localTime: rule.localTime,
              capacityLimit: rule.capacityLimit,
              onRequest: rule.onRequest,
              isActive: rule.isActive,
            })),
          },
          departureExceptions: {
            create: source.departureExceptions.map((exception) => ({
              serviceDate: exception.serviceDate,
              localTime: exception.localTime,
              state: exception.state,
              capacityLimit: exception.capacityLimit,
              reason: exception.reason,
            })),
          },
          documentRequirements: {
            create: source.documentRequirements.map((item) => ({
              code: item.code,
              title: item.title,
              scope: item.scope,
              isRequired: item.isRequired,
              adultRequirement: item.adultRequirement,
              childRequirement: item.childRequirement,
              infantRequirement: item.infantRequirement,
              allowMultiple: item.allowMultiple,
              allowedMimeTypes: item.allowedMimeTypes,
              maxSizeBytes: item.maxSizeBytes,
              visibility: item.visibility,
              isActive: item.isActive,
              sortOrder: item.sortOrder,
            })),
          },
          media: {
            create: source.media.map((item) => ({
              role: item.role,
              sourceUrl: item.sourceUrl,
              mimeType: item.mimeType,
              altText: item.altText,
              width: item.width,
              height: item.height,
              sortOrder: item.sortOrder,
            })),
          },
          priceComponents: {
            create: source.priceComponents.map((component) => ({
              code: component.code,
              label: component.label,
              kind: component.kind,
              minGuests: component.minGuests,
              maxGuests: component.maxGuests,
              isActive: component.isActive,
              sortOrder: component.sortOrder,
              basePrices: {
                create: component.basePrices.map((price) => ({
                  amount: price.amount,
                  currencyCode: price.currencyCode,
                  createdByUserId: input.createdByUserId,
                })),
              },
            })),
          },
          basePrices: {
            create: source.basePrices.map((price) => ({
              chargeUnit: price.chargeUnit,
              amount: price.amount,
              currencyCode: price.currencyCode,
              createdByUserId: input.createdByUserId,
            })),
          },
        },
        include: { category: true },
      }).then(async row=>{await recordAudit(transaction,{category:"CATALOG",entityType:"PRODUCT",entityId:row.id,actorId:input.createdByUserId,action:"PRODUCT_COPIED",after:{name:row.name,code:row.code,categoryId:row.categoryId},context:{sourceProductId}});return row;});
    });

    return mapProduct(product);
  }

  async updateProduct(
    productId: string,
    input: UpdateProductRecord,
    context?: MutationContext,
  ): Promise<ProductRecord> {
    const defaultLocale = await defaultLanguageCode();
    const product = await database.$transaction(async (transaction) => {
      await transaction.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.products WHERE id=$1::uuid FOR UPDATE`,productId);
      const before=await transaction.product.findUnique({where:{id:productId}});
      const keys=Object.keys(input).filter((key) => key !== "expectedUpdatedAt");
      const pick=(row:unknown)=>Object.fromEntries(Object.entries(row??{}).filter(([key])=>keys.includes(key)));
      const updated = await transaction.product.updateMany({
        where: { id: productId, status: { in: ["DRAFT", "PUBLISHED", "UNPUBLISHED"] },
          ...(input.expectedUpdatedAt ? { updatedAt: input.expectedUpdatedAt } : {}) },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.serviceLocation !== undefined ? { serviceLocation: input.serviceLocation } : {}),
          ...(input.bookingUnit !== undefined ? { bookingUnit: input.bookingUnit } : {}),
          ...(input.bookingCutoffMinutes !== undefined
            ? { bookingCutoffMinutes: input.bookingCutoffMinutes }
            : {}),
          ...(input.durationMinutes !== undefined
            ? { durationMinutes: input.durationMinutes }
            : {}),
          ...(input.guideLanguageMode !== undefined ? { guideLanguageMode: input.guideLanguageMode } : {}),
          ...(input.guestLanguageCodes !== undefined ? { guestLanguageCodes: [...input.guestLanguageCodes] } : {}),
          ...(input.partnerAccessMode !== undefined ? { partnerAccessMode: input.partnerAccessMode } : {}),
          ...(input.hidePriceOnLanding !== undefined ? { hidePriceOnLanding: input.hidePriceOnLanding } : {}),
        },
      });

      if (updated.count !== 1) throw new ConcurrentMutationError();

      if (input.name !== undefined) {
        await transaction.productTranslation.upsert({
          where: { productId_locale: { productId, locale: defaultLocale } },
          create: { productId, locale: defaultLocale, name: input.name },
          update: { name: input.name },
        });
      }

      await transaction.administrativeAuditEvent.create({ data: { actorId: context?.actorId ?? null, requestId: context?.requestId ?? null,
        category: "CATALOG", entityType: "PRODUCT", entityId: productId, action: "PRODUCT_PROFILE_CHANGED",
        detail: JSON.stringify({before:pick(before),after:pick(await transaction.product.findUniqueOrThrow({where:{id:productId}})),reason:context?.reason??null}) } });
      return transaction.product.findUniqueOrThrow({ where: { id: productId }, include: { category: true } });
    });

    return mapProduct(product);
  }

  async updateProductStatus(
    productId: string,
    input: Readonly<{
      status: ProductStatus;
      publishedAt?: Date | null;
      archivedAt?: Date | null;
    }>,
    expected: Readonly<{ status: ProductStatus; updatedAt: Date }>,
    context?: MutationContext,
  ): Promise<ProductRecord> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await database.$transaction(async (tx) => {
          const changed = await tx.product.updateMany({
            where: { id: productId, status: expected.status, updatedAt: expected.updatedAt }, data: input,
          });
          if (changed.count !== 1) throw new ConcurrentMutationError();
          if (input.status === "PUBLISHED") {
            await new ProductReadinessService(new PrismaProductReadinessRepository(tx), tx).assertReadyToPublish(productId);
          }
          await tx.administrativeAuditEvent.create({ data: {
            actorId: context?.actorId ?? null, requestId: context?.requestId ?? null,
            category: "CATALOG", entityType: "PRODUCT", entityId: productId,
            action: `PRODUCT_${input.status}`, detail: JSON.stringify({before:{status:expected.status},after:{status:input.status},reason:context?.reason??null}),
          } });
          return mapProduct(await tx.product.findUniqueOrThrow({ where: { id: productId }, include: { category: true } }));
        }, { isolationLevel: "Serializable" });
      } catch (error) {
        if ((error as { code?: string }).code === "P2034" && attempt < 2) continue;
        throw error;
      }
    }
    throw new ConcurrentMutationError();
  }

  async deleteDraftProduct(
    productId: string,
    expected: Readonly<{ updatedAt: Date }>,
    context?: MutationContext,
  ): Promise<boolean> {
    return database.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      // Only an unchanged, never-published draft that nothing operational points at can go.
      if (!product || product.status !== "DRAFT" || product.publishedAt || product.updatedAt.getTime() !== expected.updatedAt.getTime()) return false;
      const [bookings, holds, guides, exceptions, passengerPolicies, stopSells, suspensions] = await Promise.all([
        tx.booking.count({ where: { productId } }),
        tx.capacityReservation.count({ where: { productId } }),
        tx.guideAssignment.count({ where: { productId } }),
        tx.productExceptionRuleRevision.count({ where: { productId } }),
        tx.productPassengerPolicyEvent.count({ where: { productId } }),
        tx.productStopSellEvent.count({ where: { productId } }),
        tx.productAvailabilitySuspensionEvent.count({ where: { productId } }),
      ]);
      // History is retained even for drafts. Archive these tours instead of deleting audited events.
      if (bookings || holds || guides || exceptions || passengerPolicies || stopSells || suspensions) return false;

      // The tour's own setup records that do not cascade on their own.
      const components = { component: { productId } };
      await tx.partnerProductComponentPriceOverride.deleteMany({ where: components });
      await tx.productComponentBasePrice.deleteMany({ where: components });
      await tx.productPriceComponent.deleteMany({ where: { productId } });
      await tx.productBasePrice.deleteMany({ where: { productId } });
      await tx.partnerProductPriceOverride.deleteMany({ where: { productId } });
      await tx.productAccessRule.deleteMany({ where: { productId } });
      await tx.productAccessSchedule.deleteMany({ where: { productId } });
      const options = { choice: { group: { productId } } };
      await tx.partnerProductOptionPriceOverride.deleteMany({ where: options });
      await tx.productOptionBasePrice.deleteMany({ where: options });
      await tx.productExceptionRule.deleteMany({ where: { productId } });
      await tx.promotionProduct.deleteMany({ where: { productId } });
      // Photos, translations, schedules, options, age bands and document rules cascade with the tour.
      await tx.product.delete({ where: { id: productId } });

      await tx.administrativeAuditEvent.create({ data: {
        actorId: context?.actorId ?? null, requestId: context?.requestId ?? null,
        category: "CATALOG", entityType: "PRODUCT", entityId: productId, action: "PRODUCT_DELETED",
        detail: JSON.stringify({ before: { code: product.code, name: product.name, status: product.status }, after: null, reason: context?.reason ?? null }),
      } });
      return true;
    }, { isolationLevel: "Serializable" });
  }

  async bulkUpdateLandingPrice(hidePriceOnLanding: boolean): Promise<number> {
    const updated = await database.product.updateMany({
      where: {
        status: { in: ["DRAFT", "PUBLISHED", "UNPUBLISHED"] },
      },
      data: {
        hidePriceOnLanding,
      },
    });
    return updated.count;
  }
}
