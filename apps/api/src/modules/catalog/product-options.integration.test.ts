import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl
  ? new URL(testDatabaseUrl).searchParams.get("schema")?.startsWith("fp_test_")
  : false;

test("option groups, included choices, and versioned Partner add-on prices stay distinct", {
  skip: !isolatedSchema,
}, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;

  const { database } = await import("../../database.js");
  const { PrismaProductCatalogRepository } = await import("./prisma-product-catalog.repository.js");
  const { PrismaProductOptionRepository } = await import("./prisma-product-options.repository.js");
  const { ProductOptionService, ProductOptionConflictError } = await import("./product-options.service.js");
  const { PrismaProductReadinessRepository } = await import("./prisma-product-readiness.repository.js");
  const { ProductReadinessService } = await import("./product-readiness.service.js");
  const catalog = new PrismaProductCatalogRepository();
  const options = new ProductOptionService(new PrismaProductOptionRepository());
  const readiness = new ProductReadinessService(new PrismaProductReadinessRepository());
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
  let categoryId: string | undefined;
  let productId: string | undefined;
  let duplicateId: string | undefined;
  let partnerId: string | undefined;
  let actorId: string | undefined;

  try {
    const category = await catalog.createCategory({
      code: `OPT_${suffix}`, name: "Options test category", sortOrder: 0,
    });
    categoryId = category.id;
    const product = await catalog.createProduct({
      code: `OPT_${suffix}`, name: "Options test product", categoryId,
      serviceLocation: "Test", bookingUnit: "PER_VEHICLE",
      bookingCutoffMinutes: null, durationMinutes: null,
    });
    productId = product.id;
    const actor = await database.user.create({
      data: { name: "Options test admin", email: `opt-${suffix.toLowerCase()}@example.invalid`, role: "PLATFORM_ADMIN" },
    });
    actorId = actor.id;
    const partner = await database.partnerCompany.create({
      data: { legalName: `Options test ${suffix}`, status: "ACTIVE" },
    });
    partnerId = partner.id;

    const group = await options.createGroup(productId, {
      code: "meal", label: "Choose a meal", isRequired: true,
      selectionMode: "SINGLE", sortOrder: 0,
    });
    assert.equal(group.code, "MEAL");
    assert.equal(group.isRequired, true);
    await assert.rejects(
      options.createGroup(productId, {
        code: "meal", label: "Duplicate meal", isRequired: false,
        selectionMode: "MULTI", sortOrder: 1,
      }),
      ProductOptionConflictError,
    );
    assert.ok((await readiness.get(productId)).blockers.some((item) => item.code === "OPTION_GROUP_EMPTY"));

    const included = await options.createChoice(productId, group.id, {
      code: "water", label: "Water", isIncluded: true, sortOrder: 0,
    });
    await assert.rejects(
      options.setBasePrice(productId, included.id, "BOOKING", "0.00", actorId),
      ProductOptionConflictError,
    );
    const paid = await options.createChoice(productId, group.id, {
      code: "lunch", label: "Lunch", isIncluded: false, sortOrder: 1,
    });
    assert.ok((await readiness.get(productId)).blockers.some((item) => item.code === "OPTION_PRICE_MISSING"));
    await assert.rejects(
      options.setPartnerPrice(productId, paid.id, partnerId, "ADULT", "9.00", actorId),
      ProductOptionConflictError,
    );

    await options.setBasePrice(productId, paid.id, "ADULT", "12.00", actorId);
    await options.setBasePrice(productId, paid.id, "ADULT", "15.00", actorId);
    const current = await options.list(productId, partnerId);
    assert.equal(current[0]?.choices.find((choice) => choice.id === paid.id)?.prices[0]?.effectiveAmount, "15.00");
    assert.equal((await options.history(productId, paid.id)).basePrices.length, 2);
    assert.equal((await readiness.get(productId)).blockers.some((item) => item.code === "OPTION_PRICE_MISSING"), false);

    await options.setPartnerPrice(productId, paid.id, partnerId, "ADULT", "11.00", actorId);
    await options.setPartnerPrice(productId, paid.id, partnerId, "ADULT", "10.00", actorId);
    const partnerChoice = (await options.list(productId, partnerId))[0]?.choices.find((choice) => choice.id === paid.id);
    assert.equal(partnerChoice?.prices[0]?.baseAmount, "15.00");
    assert.equal(partnerChoice?.prices[0]?.partnerAmount, "10.00");
    assert.equal(partnerChoice?.prices[0]?.effectiveAmount, "10.00");
    assert.equal((await options.history(productId, paid.id, partnerId)).partnerPrices.length, 2);

    const duplicate = await catalog.duplicateProduct(productId, {
      code: `OPT_COPY_${suffix}`, name: "Copied options product", createdByUserId: actorId,
    });
    duplicateId = duplicate.id;
    const copiedGroup = (await options.list(duplicateId))[0];
    assert.equal(copiedGroup?.isRequired, true);
    assert.equal(copiedGroup?.choices.length, 2);
    assert.equal(copiedGroup?.choices.find((choice) => choice.code === "LUNCH")?.prices[0]?.effectiveAmount, "15.00");
    assert.equal(await database.partnerProductOptionPriceOverride.count({
      where: { choice: { group: { productId: duplicateId } } },
    }), 0);

    await options.clearPartnerPrice(productId, paid.id, partnerId, "ADULT");
    assert.equal((await options.list(productId, partnerId))[0]?.choices.find((choice) => choice.id === paid.id)?.prices[0]?.effectiveAmount, "15.00");
  } finally {
    for (const id of [duplicateId, productId]) {
      if (!id) continue;
      await database.partnerProductOptionPriceOverride.deleteMany({
        where: { choice: { group: { productId: id } } },
      });
      await database.productOptionBasePrice.deleteMany({
        where: { choice: { group: { productId: id } } },
      });
      await database.product.delete({ where: { id } });
    }
    if (partnerId) await database.partnerCompany.delete({ where: { id: partnerId } });
    if (actorId) await cleanupOwnedUsers(database, "delete", { where: { id: actorId } });
    if (categoryId) await database.productCategory.delete({ where: { id: categoryId } });
    await database.$disconnect();
  }
});
