import { cleanupOwnedUsers } from "./test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("product exception policy history reaches old revisions with timestamp ties and scoped cursors", async () => {
  const schema = new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema");
  assert.match(schema ?? "", /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("./database.js");
  const { ProductExceptionRuleService } = await import("./modules/bookings/product-exception-rule.service.js");
  const suffix = randomUUID().replaceAll("-", "").toUpperCase();
  const category = await database.productCategory.create({ data: { code: `PH${suffix}`, name: "Policy history fixture" } });
  const actor = await database.user.create({ data: { email: `${suffix}@example.invalid`, name: "Policy history fixture", role: "PLATFORM_ADMIN" } });
  const product = await database.product.create({ data: { code: `PH${suffix}`, name: "Policy history fixture", categoryId: category.id,
    serviceLocation: "Hurghada", bookingUnit: "PER_GROUP" } });
  try {
    await database.productExceptionRuleRevision.createMany({ data: Array.from({ length: 61 }, () => ({ productId: product.id,
      actorId: actor.id, rules: [], createdAt: new Date("2026-09-01T00:00:00Z") })) });
    const service = new ProductExceptionRuleService(); const ids = new Set<string>(); let cursor: string | null = null;
    do {
      const page = await service.historyPage(product.id, cursor); assert.ok(page.items.length <= 20);
      page.items.forEach((row) => { assert.equal(ids.has(row.id), false); ids.add(row.id); }); cursor = page.nextCursor;
    } while (cursor);
    assert.equal(ids.size, 61);
    await assert.rejects(service.historyPage(product.id, randomUUID()));
    await assert.rejects(service.historyPage(randomUUID(), null));
  } finally {
    await database.$executeRawUnsafe(`ALTER TABLE "${schema}".product_exception_rule_revisions DISABLE TRIGGER product_exception_rule_revisions_immutable_guard`);
    try { await database.productExceptionRuleRevision.deleteMany({ where: { productId: product.id } }); }
    finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}".product_exception_rule_revisions ENABLE TRIGGER product_exception_rule_revisions_immutable_guard`); }
    await database.product.delete({ where: { id: product.id } }); await cleanupOwnedUsers(database, "delete", { where: { id: actor.id } });
    await database.productCategory.delete({ where: { id: category.id } }); await database.$disconnect();
  }
});
