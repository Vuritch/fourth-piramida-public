import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
const schema = url ? new URL(url).searchParams.get("schema") : null;
test("statement and dispute pages include old rows with exact scoped counts and search visibility",
  { skip: !schema || !/^fp_test_[a-z0-9_]+$/.test(schema) }, async () => {
    if (!url) throw new Error("Use an isolated TEST_DATABASE_URL.");
    process.env["DATABASE_URL"] = url;
    const { database } = await import("../../database.js");
    const { PartnerStatementService } = await import("./partner-statement.service.js");
    const { DisputeService } = await import("./dispute.service.js");
    const { createDisputeAttachmentStorage } = await import("../bookings/booking-document-storage.js");
    const { SearchService } = await import("../search/search.service.js");
    const suffix = randomUUID();
    const partner = await database.partnerCompany.create({ data: { legalName: `History ${suffix}` } });
    const actor = await database.user.create({ data: { name: "History actor", email: `${suffix}@example.invalid`, role: "PLATFORM_ADMIN" } });
    try {
      const statementIds = Array.from({ length: 105 }, () => randomUUID());
      await database.partnerStatement.createMany({ data: statementIds.map((id, index) => ({ id, partnerCompanyId: partner.id,
        currencyCode: "USD", openingBalance: "0.00", closingBalance: "0.00", preparedByUserId: actor.id,
        periodStart: new Date(Date.UTC(2025, 0, 1 + index)), periodEnd: new Date(Date.UTC(2025, 0, 2 + index)),
        preparedAt: new Date(Date.UTC(2025, 0, 1, 0, 0, index)),
        issuedAt: index > 1 ? new Date(Date.UTC(2025, 0, 2 + index)) : null,
        status: index === 0 ? "PREPARED" as const : index === 1 ? "VOIDED" as const : "AWAITING_PARTNER_REVIEW" as const })) });
      const service = new PartnerStatementService();
      const ids = new Set<string>();
      let cursor: string | null = null;
      do { const page = await service.page(partner.id, false, cursor, 50); assert.equal(page.total, 105);
        page.items.forEach((row) => ids.add(row.id)); cursor = page.nextCursor;
      } while (cursor);
      assert.equal(ids.size, 105);
      const visible = await service.page(partner.id, true, null, 50);
      assert.equal(visible.total, 103);
      assert.equal(visible.byStatus["AWAITING_PARTNER_REVIEW"], 103);
      const search = new SearchService();
      assert.equal((await search.search(statementIds[0]!, partner.id)).length, 0);
      assert.equal((await search.search(statementIds[2]!, partner.id))[0]?.id, statementIds[2]);
      await database.dispute.createMany({ data: Array.from({ length: 205 }, (_, index) => ({ partnerCompanyId: partner.id,
        targetType: "STATEMENT" as const, targetId: statementIds[index % statementIds.length]!,
        subject: index === 0 ? `Oldest ${suffix}` : `History ${index}`, reason: "Synthetic resolved history",
        status: "RESOLVED" as const, openedByUserId: actor.id, updatedAt: new Date(Date.UTC(2025, 0, 1, 0, 0, index)) })) });
      const disputes = new DisputeService(createDisputeAttachmentStorage());
      ids.clear(); cursor = null;
      do { const page = await disputes.page(partner.id, null, cursor, 50); assert.equal(page.total, 205);
        assert.equal(page.byStatus["RESOLVED"], 205); page.items.forEach((row) => ids.add(row.id)); cursor = page.nextCursor;
      } while (cursor);
      assert.equal(ids.size, 205);
      assert.equal((await disputes.page(partner.id, null, null, 50, { search: `Oldest ${suffix}` })).total, 1);
      assert.equal((await disputes.page(randomUUID(), null, null, 50)).total, 0);
    } finally {
      await database.dispute.deleteMany({ where: { partnerCompanyId: partner.id } });
      await database.partnerStatement.deleteMany({ where: { partnerCompanyId: partner.id } });
      await cleanupOwnedUsers(database, "delete", { where: { id: actor.id } });
      await database.partnerCompany.delete({ where: { id: partner.id } });
      await database.$disconnect();
    }
  });
