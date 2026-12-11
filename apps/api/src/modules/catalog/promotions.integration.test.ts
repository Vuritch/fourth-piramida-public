import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl
  ? new URL(testDatabaseUrl).searchParams.get("schema")?.startsWith("fp_test_")
  : false;

test("promotions persist applicability and evaluate B2B discounts without changing prices", {
  skip: !isolatedSchema,
}, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;

  const { database } = await import("../../database.js");
  const { PrismaProductCatalogRepository } = await import("./prisma-product-catalog.repository.js");
  const { PrismaPromotionRepository } = await import("./prisma-promotions.repository.js");
  const { PromotionService, PromotionConflictError } = await import("./promotions.service.js");
  const { evaluatePromotion } = await import("./promotion-rule.js");
  const catalog = new PrismaProductCatalogRepository();
  const promotions = new PromotionService(new PrismaPromotionRepository());
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
  let categoryId: string | undefined;
  let productId: string | undefined;
  let actorId: string | undefined;
  let promotionId: string | undefined;

  try {
    const category = await catalog.createCategory({
      code: `PROMO_${suffix}`, name: "Promotion test", sortOrder: 0,
    });
    categoryId = category.id;
    const product = await catalog.createProduct({
      code: `PROMO_${suffix}`, name: "Promotion test product", categoryId,
      serviceLocation: "Test", bookingUnit: "PER_GROUP",
      bookingCutoffMinutes: null, durationMinutes: null,
    });
    productId = product.id;
    const actor = await database.user.create({
      data: { name: "Promotion test admin", email: `promo-${suffix.toLowerCase()}@example.invalid`, role: "PLATFORM_ADMIN" },
    });
    actorId = actor.id;

    const input = {
      code: `early_${suffix}`,
      name: "Early booking",
      discountKind: "PERCENTAGE" as const,
      discountValue: "10.00",
      validFrom: new Date("2026-01-01T00:00:00Z"),
      validTo: new Date("2027-01-01T00:00:00Z"),
      serviceFrom: "2026-10-01",
      serviceTo: "2026-12-31",
      minB2BAmount: "100.00",
      minPassengerCount: 2,
      earlyBookingMinDays: 7,
      usageLimit: 100,
      partnerUsageLimit: 10,
      allowStacking: false,
      appliesToAddons: false,
      isEnabled: true,
      productIds: [productId],
      categoryIds: [] as string[],
    };
    const created = await promotions.create(input, actorId);
    promotionId = created.id;
    assert.equal(created.code, `EARLY_${suffix}`);
    assert.deepEqual(created.productIds, [productId]);
    assert.equal((await promotions.list()).some((item) => item.id === created.id), true);
    await assert.rejects(promotions.create(input, actorId), PromotionConflictError);
    await assert.rejects(promotions.update(created.id, {
      ...input, serviceFrom: "2026-12-31", serviceTo: "2026-10-01",
    }), PromotionConflictError);

    const quote = {
      bookingAt: new Date("2026-09-28T10:00:00Z"),
      bookingLocalDate: "2026-09-28",
      serviceDate: "2026-10-10",
      productId,
      categoryId,
      baseB2BCents: 10000,
      addonB2BCents: 5000,
      passengerCount: 2,
      globalUses: 0,
      partnerUses: 0,
      existingPromotionCount: 0,
      existingPromotionsAllowStacking: true,
      currencyCode: "USD" as const,
    };
    assert.equal(evaluatePromotion(created, quote).discountCents, 1000);
    assert.equal(evaluatePromotion(created, { ...quote, productId: categoryId }).eligible, false);

    const updated = await promotions.update(created.id, {
      ...input,
      discountKind: "FIXED",
      discountValue: "25.00",
      productIds: [],
      categoryIds: [categoryId],
      appliesToAddons: true,
    });
    assert.deepEqual(updated.productIds, []);
    assert.deepEqual(updated.categoryIds, [categoryId]);
    assert.equal(updated.discountKind, "FIXED");
    assert.equal(evaluatePromotion(updated, quote).discountCents, 2500);
    assert.equal((await database.product.findUnique({ where: { id: productId } }))?.status, "DRAFT");
  } finally {
    if (promotionId) await database.promotion.delete({ where: { id: promotionId } });
    if (productId) await database.product.delete({ where: { id: productId } });
    if (categoryId) await database.productCategory.delete({ where: { id: categoryId } });
    if (actorId) await cleanupOwnedUsers(database, "delete", { where: { id: actorId } });
    await database.$disconnect();
  }
});
