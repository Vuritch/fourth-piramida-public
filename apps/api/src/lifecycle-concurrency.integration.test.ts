import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("competing lifecycle transitions commit one state and one immutable audit event", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("./database.js");
  const { PrismaPartnerCompanyRepository } = await import("./modules/partners/prisma-partner.repository.js");
  const { PrismaProductCatalogRepository } = await import("./modules/catalog/prisma-product-catalog.repository.js");
  const { ConcurrentMutationError } = await import("./mutation-context.js");
  const company = await database.partnerCompany.create({ data: { legalName: `Concurrent ${randomUUID()}`, status: "ACTIVE" } });
  const category = await database.productCategory.create({ data: { code: `RACE_${randomUUID().replaceAll("-", "").toUpperCase()}`, name: "Lifecycle race" } });
  const product = await database.product.create({ data: { code: `RACE_${randomUUID().replaceAll("-", "").toUpperCase()}`, name: "Lifecycle race", categoryId: category.id,
    serviceLocation: "Hurghada", bookingUnit: "PER_GROUP", status: "PUBLISHED" } });
  const context = { actorId: randomUUID(), requestId: randomUUID(), reason: "Verify transition concurrency" };
  try {
    const partnerRepo = new PrismaPartnerCompanyRepository();
    const partnerResults = await Promise.allSettled([
      partnerRepo.updateStatus(company.id, "ARCHIVED", new Date(), company, context),
      partnerRepo.updateStatus(company.id, "SUSPENDED", null, company, context),
    ]);
    assert.equal(partnerResults.filter((result) => result.status === "fulfilled").length, 1);
    assert.ok(partnerResults.some((result) => result.status === "rejected" && result.reason instanceof ConcurrentMutationError));
    assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: company.id } }), 1);
    const productRepo = new PrismaProductCatalogRepository();
    const productResults = await Promise.allSettled([
      productRepo.updateProductStatus(product.id, { status: "ARCHIVED", archivedAt: new Date() }, product, context),
      productRepo.updateProductStatus(product.id, { status: "UNPUBLISHED" }, product, context),
    ]);
    assert.equal(productResults.filter((result) => result.status === "fulfilled").length, 1);
    assert.ok(productResults.some((result) => result.status === "rejected" && result.reason instanceof ConcurrentMutationError));
    assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: product.id } }), 1);
    const stale = await database.product.create({ data: { code: `STALE_${randomUUID().replaceAll("-", "").toUpperCase()}`, name: "Missing publication requirements",
      categoryId: category.id, serviceLocation: "Hurghada", bookingUnit: "PER_GROUP", status: "DRAFT" } });
    try {
      await assert.rejects(productRepo.updateProductStatus(stale.id, { status: "PUBLISHED" }, stale, context));
      assert.equal((await database.product.findUniqueOrThrow({ where: { id: stale.id } })).status, "DRAFT");
      assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: stale.id } }), 0);
    } finally { await database.product.delete({ where: { id: stale.id } }); }
  } finally {
    await database.product.delete({ where: { id: product.id } });
    await database.productCategory.delete({ where: { id: category.id } });
    await database.partnerCompany.delete({ where: { id: company.id } }); await database.$disconnect();
  }
});
