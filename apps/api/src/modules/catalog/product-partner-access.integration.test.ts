import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
const url = process.env["TEST_DATABASE_URL"];
const isolated = url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "");
test("tour access enforces group membership, date boundaries and exclusions without affecting prices", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { partnerCanBookProduct, partnerProductAccessWhere } = await import("./product-partner-access.js");
  const { BookingQuoteService } = await import("../bookings/booking-quote.service.js");
  const { PrismaPartnerCatalogRepository } = await import("./prisma-partner-catalog.repository.js");
  const code = `ACCESS_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const group = await database.partnerGroup.create({ data: { name: "Polish partners" } });
  const partners = await Promise.all(["Member", "Outsider"].map((name) => database.partnerCompany.create({ data: { legalName: `${name} ${code}`, status: "ACTIVE" } })));
  const member = partners[0]!, outsider = partners[1]!;
  const category = await database.productCategory.create({ data: { code, name: "Access category" } });
  const product = await database.product.create({ data: { code, name: "Access tour", categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "PUBLISHED", partnerAccessMode: "RESTRICTED" } });
  const actor = await database.user.create({ data: { name: "Access admin", email: `${code}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const booking = await database.booking.create({ data: { partnerCompanyId: outsider.id, productId: product.id,
    serviceDate: new Date("2026-10-10"), adultCount: 1, createdByUserId: actor.id, updatedByUserId: actor.id, settlementCurrencyCode: "USD" } });
  try {
    await database.partnerGroupMembership.create({ data: { groupId: group.id, partnerCompanyId: member.id } });
    await database.productAccessRule.create({ data: { productId: product.id, effect: "ALLOW", target: "GROUP", groupId: group.id, startDate: new Date("2026-10-05"), endDate: new Date("2099-10-15") } });
    assert.equal(await partnerCanBookProduct(product.id, member.id, new Date("2026-10-04")), false);
    assert.equal(await partnerCanBookProduct(product.id, member.id, new Date("2026-10-05")), true);
    assert.equal(await partnerCanBookProduct(product.id, member.id, new Date("2099-10-15")), true);
    assert.equal(await partnerCanBookProduct(product.id, member.id, new Date("2099-10-16")), false);
    assert.equal(await partnerCanBookProduct(product.id, outsider.id, new Date("2026-10-10")), false);
    assert.equal(await database.product.count({ where: { id: product.id, ...partnerProductAccessWhere(outsider.id) } }), 0);
    assert.equal(await database.product.count({ where: { id: product.id, ...partnerProductAccessWhere(member.id) } }), 1);
    const catalog = new PrismaPartnerCatalogRepository();
    assert.equal((await catalog.listPublished("en", outsider.id)).some((row) => row.id === product.id), false);
    await assert.rejects(new BookingQuoteService().calculate(database, booking.id, outsider.id, new Date("2026-10-01")), /access/);
    await database.productAccessRule.create({ data: { productId: product.id, effect: "DENY", target: "PARTNER", partnerCompanyId: member.id,
      startDate: new Date("2026-10-10"), endDate: new Date("2026-10-10") } });
    assert.equal(await partnerCanBookProduct(product.id, member.id, new Date("2026-10-10")), false);
    assert.equal(await partnerCanBookProduct(product.id, member.id, new Date("2026-10-11")), true);
    await database.partnerGroup.update({ where: { id: group.id }, data: { isArchived: true } });
    assert.equal(await partnerCanBookProduct(product.id, member.id, new Date("2026-10-11")), false);
    assert.equal(await database.partnerProductPriceOverride.count({ where: { productId: product.id } }), 0);
    await database.product.update({ where: { id: product.id }, data: { partnerAccessMode: "PUBLIC" } });
    assert.equal(await partnerCanBookProduct(product.id, outsider.id, new Date("2026-10-11")), true);
    await database.productAccessRule.create({ data: { productId: product.id, effect: "DENY", target: "PUBLIC" } });
    assert.equal(await partnerCanBookProduct(product.id, outsider.id), false);
  } finally {
    await database.booking.delete({ where: { id: booking.id } });
    await database.productAccessRule.deleteMany({ where: { productId: product.id } });
    await database.product.delete({ where: { id: product.id } });
    await database.productCategory.delete({ where: { id: category.id } });
    await database.partnerGroupMembership.deleteMany({ where: { groupId: group.id } });
    await database.partnerGroup.delete({ where: { id: group.id } });
    await cleanupOwnedUsers(database, "delete", { where: { id: actor.id } });
    await database.partnerCompany.deleteMany({ where: { id: { in: partners.map((row) => row.id) } } });
    await database.$disconnect();
  }
});
