import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
test("stale tour and story saves are rejected, and an own rename can safely save its story", {
  skip: !url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""),
}, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { PrismaProductCatalogRepository } = await import("./prisma-product-catalog.repository.js");
  const { PrismaProductContentRepository } = await import("./prisma-product-content.repository.js");
  const catalog = new PrismaProductCatalogRepository(), content = new PrismaProductContentRepository();
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  const category = await catalog.createCategory({ code: "CAS_" + randomUUID().slice(0, 8).toUpperCase(), name: "Concurrency regression", sortOrder: 0 });
  let id: string | undefined;
  try {
    const initial = await catalog.createProduct({ code: "CAS_" + randomUUID().slice(0, 8).toUpperCase(), name: "Initial title", categoryId: category.id,
      serviceLocation: "Cairo", bookingUnit: "PER_PERSON", bookingCutoffMinutes: null, durationMinutes: 180 });
    id = initial.id;
    const originalText = { shortDescription: null, highlights: [], included: [], notIncluded: [], pickupInformation: null, cancellationCopy: null };
    const renamed = await catalog.updateProduct(id, { name: "Renamed title", expectedUpdatedAt: initial.updatedAt });
    await assert.rejects(catalog.updateProduct(id, { name: "Stale title", expectedUpdatedAt: initial.updatedAt }), /record changed/);
    assert.equal((await catalog.findProductById(id))?.name, "Renamed title");
    const saved = await content.upsertProductTranslation(id, source.code, { ...originalText, name: "Renamed title", shortDescription: "First editor's new story",
      expectedProductUpdatedAt: renamed.updatedAt.toISOString(), expectedContent: originalText });
    assert.equal(saved.shortDescription, "First editor's new story");
    const current = await catalog.findProductById(id);
    await assert.rejects(content.upsertProductTranslation(id, source.code, { ...originalText, name: "Renamed title", shortDescription: "Stale story",
      expectedProductUpdatedAt: current!.updatedAt.toISOString(), expectedContent: originalText }), /record changed/);
    await assert.rejects(content.upsertProductTranslation(id, source.code, { ...originalText, name: "Old title", expectedProductUpdatedAt: renamed.updatedAt.toISOString() }), /record changed/);
    assert.equal((await content.listProductTranslations(id)).find(row => row.locale === source.code)?.shortDescription, "First editor's new story");
  } finally {
    if (id) await database.product.delete({ where: { id } });
    await database.productCategory.delete({ where: { id: category.id } });
    await database.$disconnect();
  }
});
