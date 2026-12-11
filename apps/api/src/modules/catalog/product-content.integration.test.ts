import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl
  ? new URL(testDatabaseUrl).searchParams.get("schema")?.startsWith("fp_test_")
  : false;

test("product and category translations persist and keep English names in sync", {
  skip: !isolatedSchema,
}, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;

  const { database } = await import("../../database.js");
  const { PrismaProductCatalogRepository } = await import("./prisma-product-catalog.repository.js");
  const { PrismaProductContentRepository } = await import("./prisma-product-content.repository.js");
  const { PrismaProductReadinessRepository } = await import("./prisma-product-readiness.repository.js");
  const { PrismaProductMediaRepository } = await import("./prisma-product-media.repository.js");
  const { PrismaProductAgeBandRepository } = await import("./prisma-product-age-bands.repository.js");
  const { ProductAgeBandService, ProductAgeBandConflictError } = await import("./product-age-bands.service.js");
  const { PrismaProductAvailabilityRepository } = await import("./prisma-product-availability.repository.js");
  const { ProductAvailabilityService, AvailabilityConflictError } = await import("./product-availability.service.js");
  const { ProductMediaService, ProductMediaNotEditableError } = await import("./product-media.service.js");
  const { ProductReadinessService, ProductNotReadyError } = await import("./product-readiness.service.js");
  const { ProductCatalogService } = await import("./product-catalog.service.js");
  const catalog = new PrismaProductCatalogRepository();
  const content = new PrismaProductContentRepository();
  const media = new PrismaProductMediaRepository();
  const mediaService = new ProductMediaService(media);
  const ageBands = new ProductAgeBandService(new PrismaProductAgeBandRepository());
  const availability = new ProductAvailabilityService(new PrismaProductAvailabilityRepository());
  const catalogService = new ProductCatalogService(
    catalog,
    new ProductReadinessService(new PrismaProductReadinessRepository()),
  );
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
  let categoryId: string | undefined;
  let productId: string | undefined;
  let duplicateId: string | undefined;
  let actorId: string | undefined;

  try {
    const category = await catalog.createCategory({
      code: `TEST_${suffix}`,
      name: "Test category",
      sortOrder: 0,
    });
    categoryId = category.id;

    const product = await catalog.createProduct({
      code: `TEST_${suffix}`,
      name: "Test product",
      categoryId,
      serviceLocation: "Test location",
      bookingUnit: "PER_PERSON",
      bookingCutoffMinutes: null,
      durationMinutes: 90,
    });
    productId = product.id;

    assert.equal(product.durationMinutes, 90);
    assert.equal((await content.listProductTranslations(productId))[0]?.name, "Test product");
    assert.equal((await content.listCategoryTranslations(categoryId))[0]?.name, "Test category");

    await content.upsertProductTranslation(productId, "pl", {
      name: "Produkt testowy",
      shortDescription: "Krótki opis",
      highlights: ["Pierwsza atrakcja"],
      included: [],
      notIncluded: [],
      pickupInformation: null,
      cancellationCopy: null,
    });
    assert.equal((await content.listProductTranslations(productId)).length, 2);
    await content.upsertProductTranslation(productId, "zh-Hant", {
      name: "測試產品", shortDescription: null, highlights: [], included: [],
      notIncluded: [], pickupInformation: null, cancellationCopy: null,
    });
    await content.upsertCategoryTranslation(categoryId, "zh-Hant", "測試分類");
    await content.upsertCategoryTranslation(categoryId, "fil", "Kategorya");
    assert.equal((await content.listProductTranslations(productId)).find((row) => row.locale === "zh-Hant")?.name, "測試產品");
    assert.equal((await catalog.findProductById(productId))?.name, "Test product");

    await catalog.updateProduct(productId, { name: "Renamed product" });
    assert.equal(
      (await content.listProductTranslations(productId)).find((row) => row.locale === "en")?.name,
      "Renamed product",
    );

    await content.upsertCategoryTranslation(categoryId, "ar", "فئة تجريبية");
    assert.equal((await catalog.findCategoryById(categoryId))?.name, "Test category");
    await content.upsertCategoryTranslation(categoryId, "pl", "Kategoria testowa");
    await content.upsertCategoryTranslation(categoryId, "de", "Testkategorie");

    const actor = await database.user.create({
      data: {
        name: "Test admin",
        email: `test-${suffix.toLowerCase()}@example.invalid`,
        role: "PLATFORM_ADMIN",
      },
    });
    actorId = actor.id;
    await database.productBasePrice.create({
      data: {
        productId,
        chargeUnit: "ADULT",
        amount: "100.00",
        createdByUserId: actorId,
      },
    });
    await assert.rejects(
      catalogService.transitionProduct(productId, "PUBLISHED"),
      ProductNotReadyError,
    );

    for (const locale of ["en", "ar", "pl", "de"] as const) {
      await content.upsertProductTranslation(productId, locale, {
        name: locale === "en" ? "Renamed product" : `Name ${locale}`,
        shortDescription: `Short ${locale}`,
        highlights: [],
        included: [],
        notIncluded: [],
        pickupInformation: null,
        cancellationCopy: null,
      });
    }
    for (const chargeUnit of ["CHILD", "INFANT"] as const) {
      await database.productBasePrice.create({
        data: {
          productId,
          chargeUnit,
          amount: chargeUnit === "INFANT" ? "0.00" : "50.00",
          createdByUserId: actorId,
        },
      });
    }
    const cover = await media.setCover(productId, {
      sourceUrl: "https://example.invalid/cover.webp",
      mimeType: "image/webp",
      altText: "Test product cover",
      width: 1200,
      height: 800,
      sortOrder: 0,
    });
    const replacedCover = await media.setCover(productId, {
      sourceUrl: "https://example.invalid/cover-updated.webp",
      mimeType: "image/webp",
      altText: "Updated test product cover",
      width: 1200,
      height: 800,
      sortOrder: 0,
    });
    assert.equal(replacedCover.id, cover.id);
    await media.addGallery(productId, {
      sourceUrl: "https://example.invalid/gallery.webp",
      mimeType: "image/webp",
      altText: "Test product gallery image",
      width: 1200,
      height: 800,
      sortOrder: 1,
    });
    assert.equal(await media.delete(categoryId, cover.id), false);
    await assert.rejects(
      ageBands.replace(productId, [
        { code: "INFANT", minAgeYears: 0, maxAgeYears: 2 },
        { code: "CHILD", minAgeYears: 4, maxAgeYears: 11 },
        { code: "ADULT", minAgeYears: 12, maxAgeYears: null },
      ]),
      ProductAgeBandConflictError,
    );
    await ageBands.replace(productId, [
      { code: "INFANT", minAgeYears: 0, maxAgeYears: 2 },
      { code: "CHILD", minAgeYears: 3, maxAgeYears: 11 },
      { code: "ADULT", minAgeYears: 12, maxAgeYears: null },
    ]);
    await availability.replace(productId, {
      policy: {
        serviceMode: "DATE_ONLY",
        timeZone: "Africa/Cairo",
        localStartTime: "09:00",
        minLeadMinutes: 60,
        maxAdvanceDays: 365,
        onRequestDefault: false,
        isSuspended: false,
        capacityMode: "UNLIMITED",
        defaultCapacity: null,
        fewLeftThreshold: 3,
      },
      seasons: [{
        startDate: "2026-01-01", endDate: "2030-12-31",
        weekdays: [0, 1, 2, 3, 4, 5, 6], isActive: true,
      }],
      dateOverrides: [{
        serviceDate: "2026-12-25", state: "BLOCKED", capacityLimit: null,
        reason: "Holiday",
      }],
      departureRules: [],
      departureExceptions: [],
    });
    assert.equal((await catalogService.transitionProduct(productId, "PUBLISHED")).status, "PUBLISHED");
    await assert.rejects(availability.replace(productId, {
      policy: {
        serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00",
        minLeadMinutes: 60, maxAdvanceDays: 365, onRequestDefault: false,
        isSuspended: false, capacityMode: "GUESTS", defaultCapacity: 20,
        fewLeftThreshold: 3,
      },
      seasons: [], dateOverrides: [], departureRules: [], departureExceptions: [],
    }), AvailabilityConflictError);
    await availability.setSuspended(productId, true, "Weather closure", actorId);
    assert.equal((await availability.preview(productId, "2026-10-09", new Date("2026-09-28T00:00:00Z"))).state, "CLOSED");
    await availability.setSuspended(productId, false, "Weather cleared", actorId);
    assert.equal((await availability.suspensionHistory(productId)).length, 2);
    await assert.rejects(ageBands.replace(productId, []), ProductAgeBandConflictError);
    const lateMedia = await mediaService.addGallery(productId, {
      sourceUrl: "https://example.invalid/late.webp",
      mimeType: "image/webp",
      altText: "Late image",
      width: null,
      height: null,
      sortOrder: 2,
    });
    assert.equal(lateMedia.altText, "Late image");

    const duplicate = await catalog.duplicateProduct(productId, {
      code: `COPY_${suffix}`,
      name: "Copied product",
      createdByUserId: actorId,
    });
    duplicateId = duplicate.id;
    assert.notEqual(duplicate.id, productId);
    assert.equal(duplicate.status, "DRAFT");
    assert.equal(duplicate.publishedAt, null);
    assert.equal(duplicate.durationMinutes, 90);
    assert.equal(
      (await content.listProductTranslations(duplicateId)).find((row) => row.locale === "en")?.name,
      "Copied product",
    );
    assert.equal((await content.listProductTranslations(duplicateId)).length, 5);
    assert.equal(await database.productBasePrice.count({ where: { productId: duplicateId } }), 3);
    assert.equal((await media.list(duplicateId)).length, 3);
    assert.equal((await availability.get(duplicateId))?.policy.defaultCapacity, null);
    assert.equal((await availability.get(duplicateId))?.policy.capacityMode, "UNLIMITED");
    assert.equal((await availability.get(duplicateId))?.dateOverrides[0]?.state, "BLOCKED");
    await availability.replace(duplicateId, {
      policy: {
        serviceMode: "SCHEDULED",
        timeZone: "Africa/Cairo",
        localStartTime: "09:00",
        minLeadMinutes: 60,
        maxAdvanceDays: 365,
        onRequestDefault: false,
        isSuspended: false,
        capacityMode: "UNLIMITED",
        defaultCapacity: null,
        fewLeftThreshold: 3,
      },
      seasons: [{
        startDate: "2026-01-01", endDate: "2030-12-31",
        weekdays: [0, 1, 2, 3, 4, 5, 6], isActive: true,
      }],
      dateOverrides: [],
      departureRules: [{
        startDate: "2026-01-01", endDate: "2030-12-31",
        weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "09:00",
        capacityLimit: 12, onRequest: false, isActive: true,
      }],
      departureExceptions: [{ serviceDate: "2026-10-09", localTime: "09:00", state: "OPEN", capacityLimit: 7, reason: "Test capacity" },
        { serviceDate: "2026-10-09", localTime: "12:00", state: "ON_REQUEST", capacityLimit: 5, reason: "Extra tour time slot" }],
    });
    const schedulePreview = await availability.preview(duplicateId, "2026-10-09", new Date("2026-09-28T00:00:00Z"));
    assert.equal(schedulePreview.state, "OPEN");
    assert.equal(schedulePreview.departures[0]?.capacityLimit, 7);
    assert.equal(schedulePreview.departures[1]?.localTime, "12:00");
    assert.equal((await availability.get(duplicateId))?.departureExceptions.length, 2);
    assert.deepEqual(
      (await ageBands.list(duplicateId)).map((band) => [band.code, band.minAgeYears, band.maxAgeYears]).sort(),
      [["ADULT", 12, null], ["CHILD", 3, 11], ["INFANT", 0, 2]],
    );
    assert.equal(await database.partnerProductPriceOverride.count({ where: { productId: duplicateId } }), 0);

    // Invariant: PostgreSQL CHECK constraint rejects finite normal product availability policies
    await assert.rejects(
      database.productAvailabilityPolicy.update({
        where: { productId },
        data: { capacityMode: "GUESTS", defaultCapacity: 20 },
      }),
      (err: unknown) => /check|constraint/i.test(String(err)),
    );
  } finally {
    if (duplicateId) {
      await database.productBasePrice.deleteMany({ where: { productId: duplicateId } });
      await database.product.delete({ where: { id: duplicateId } });
    }
    if (productId) {
      await database.productAvailabilitySuspensionEvent.deleteMany({ where: { productId } });
      await database.productBasePrice.deleteMany({ where: { productId } });
      await database.product.delete({ where: { id: productId } });
    }
    if (actorId) await cleanupOwnedUsers(database, "delete", { where: { id: actorId } });
    if (categoryId) await database.productCategory.delete({ where: { id: categoryId } });
    await database.$disconnect();
  }
});
