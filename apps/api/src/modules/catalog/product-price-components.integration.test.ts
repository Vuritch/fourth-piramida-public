import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl
  ? new URL(testDatabaseUrl).searchParams.get("schema")?.startsWith("fp_test_")
  : false;

test("flexible prices resolve Partner overrides and preserve version history", {
  skip: !isolatedSchema,
}, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;

  const { database } = await import("../../database.js");
  const { PrismaProductPriceComponentRepository } = await import("./prisma-product-price-components.repository.js");
  const { ProductPriceComponentService } = await import("./product-price-components.service.js");
  const { PriceComponentConflictError } = await import("./product-price-components.service.js");
  const { PrismaProductEffectivePricingRepository } = await import("./prisma-product-effective-pricing.repository.js");
  const { ProductEffectivePricingService } = await import("./product-effective-pricing.service.js");
  const { PrismaProductCatalogRepository } = await import("./prisma-product-catalog.repository.js");
  const componentRepository = new PrismaProductPriceComponentRepository();
  const components = new ProductPriceComponentService(componentRepository);
  const effective = new ProductEffectivePricingService(new PrismaProductEffectivePricingRepository());
  const catalog = new PrismaProductCatalogRepository();
  const suffix = randomUUID().replaceAll("-", "").toUpperCase();
  let actorId: string | undefined;
  let partnerId: string | undefined;
  let categoryId: string | undefined;
  let productId: string | undefined;
  let duplicateId: string | undefined;

  try {
    const actor = await database.user.create({
      data: {
        name: "Test admin",
        email: `component-${suffix.toLowerCase()}@example.invalid`,
        role: "PLATFORM_ADMIN",
      },
    });
    actorId = actor.id;
    const partner = await database.partnerCompany.create({
      data: { legalName: `Partner ${suffix}`, status: "ACTIVE" },
    });
    partnerId = partner.id;
    const category = await database.productCategory.create({
      data: { code: `CAT_${suffix}`, name: "Test category" },
    });
    categoryId = category.id;
    const product = await database.product.create({
      data: {
        code: `PRODUCT_${suffix}`,
        name: "Airport transfer",
        categoryId,
        serviceLocation: "Hurghada",
        bookingUnit: "PER_VEHICLE",
      },
    });
    productId = product.id;

    const sedan = await components.create(productId, {
      code: "SEDAN",
      label: "Sedan",
      kind: "VEHICLE",
      minGuests: null,
      maxGuests: null,
      sortOrder: 0,
    });
    const minivan = await components.create(productId, {
      code: "MINIVAN",
      label: "Minivan",
      kind: "VEHICLE",
      minGuests: null,
      maxGuests: null,
      sortOrder: 1,
    });
    const guestRange = await components.create(productId, {
      code: "GROUP_1_4",
      label: "1–4 guests",
      kind: "GUEST_RANGE",
      minGuests: 1,
      maxGuests: 4,
      sortOrder: 2,
    });
    await assert.rejects(
      components.create(productId, {
        code: "GROUP_3_8",
        label: "3–8 guests",
        kind: "GUEST_RANGE",
        minGuests: 3,
        maxGuests: 8,
        sortOrder: 3,
      }),
      PriceComponentConflictError,
    );
    const concurrentRanges = await Promise.allSettled([
      componentRepository.create(productId, {
        code: "GROUP_5_8", label: "5–8 guests", kind: "GUEST_RANGE",
        minGuests: 5, maxGuests: 8, sortOrder: 4,
      }),
      componentRepository.create(productId, {
        code: "GROUP_7_10", label: "7–10 guests", kind: "GUEST_RANGE",
        minGuests: 7, maxGuests: 10, sortOrder: 5,
      }),
    ]);
    assert.equal(concurrentRanges.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(concurrentRanges.filter((result) => result.status === "rejected").length, 1);
    const rejectedRange = concurrentRanges.find((result) => result.status === "rejected");
    if (!rejectedRange || rejectedRange.status !== "rejected") {
      throw new Error("Expected one overlapping range to be rejected.");
    }
    assert.match(String(rejectedRange.reason), /Guest range components cannot overlap/);
    const additionalRange = concurrentRanges.find((result) => result.status === "fulfilled");
    if (!additionalRange || additionalRange.status !== "fulfilled") {
      throw new Error("Expected one valid guest range.");
    }
    await components.setBasePrice(productId, sedan.id, "100.00", actorId);
    await components.setBasePrice(productId, minivan.id, "150.00", actorId);
    await components.setPartnerPrice(productId, sedan.id, partnerId, "90.00", actorId);

    const first = await effective.resolve(productId, partnerId);
    assert.equal(first.fullyConfigured, false);
    assert.equal(first.componentPrices.length, 4);
    assert.equal(first.componentPrices[0]?.source, "PARTNER_OVERRIDE");
    assert.equal(first.componentPrices[0]?.effectivePrice?.amount, "90.00");
    assert.equal(first.componentPrices[1]?.effectivePrice?.amount, "150.00");

    await components.setBasePrice(productId, guestRange.id, "180.00", actorId);
    await components.setBasePrice(productId, additionalRange.value.id, "220.00", actorId);
    assert.equal((await effective.resolve(productId, partnerId)).fullyConfigured, true);

    await components.setBasePrice(productId, sedan.id, "110.00", actorId);
    const history = await components.history(productId, sedan.id, partnerId);
    assert.equal(history.basePrices.length, 2);
    assert.equal(history.basePrices.filter((price) => price.effectiveTo === null).length, 1);
    assert.equal(history.basePrices[0]?.amount, "110.00");
    assert.equal(history.basePrices[1]?.amount, "100.00");

    await components.clearPartnerPrice(productId, sedan.id, partnerId);
    const inherited = await effective.resolve(productId, partnerId);
    assert.equal(inherited.componentPrices[0]?.source, "GLOBAL_BASE");
    assert.equal(inherited.componentPrices[0]?.effectivePrice?.amount, "110.00");

    const duplicate = await catalog.duplicateProduct(productId, {
      code: `COPY_${suffix}`,
      name: "Airport transfer copy",
      createdByUserId: actorId,
    });
    duplicateId = duplicate.id;
    const copiedComponents = await components.list(duplicateId, partnerId);
    assert.equal(copiedComponents.length, 4);
    assert.equal(copiedComponents[0]?.currentBasePrice, "110.00");
    assert.equal(copiedComponents[0]?.currentPartnerPrice, null);
    assert.equal(duplicate.status, "DRAFT");
  } finally {
    for (const id of [duplicateId, productId]) {
      if (!id) continue;
      const related = await database.productPriceComponent.findMany({
        where: { productId: id }, select: { id: true },
      });
      const componentIds = related.map((item) => item.id);
      await database.partnerProductComponentPriceOverride.deleteMany({
        where: { componentId: { in: componentIds } },
      });
      await database.productComponentBasePrice.deleteMany({
        where: { componentId: { in: componentIds } },
      });
      await database.productPriceComponent.deleteMany({ where: { productId: id } });
      await database.product.delete({ where: { id } });
    }
    if (categoryId) await database.productCategory.delete({ where: { id: categoryId } });
    if (partnerId) await database.partnerCompany.delete({ where: { id: partnerId } });
    if (actorId) await cleanupOwnedUsers(database, "delete", { where: { id: actorId } });
    await database.$disconnect();
  }
});
