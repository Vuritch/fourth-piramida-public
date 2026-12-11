import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
const schema = url ? new URL(url).searchParams.get("schema") : null;
test("daily report totals preserve UTC periods, backdated postings, reversals, rollback and currency separation",
  { skip: !schema || !/^fp_test_[a-z0-9_]+$/.test(schema) }, async () => {
    if (!url || !schema) throw new Error("Use an isolated TEST_DATABASE_URL.");
    process.env["DATABASE_URL"] = url;
    const { database } = await import("../../database.js");
    const { ReportService } = await import("./report.service.js");
    const partner = await database.partnerCompany.create({ data: { legalName: `Report ${randomUUID()}` } });
    const base = { partnerCompanyId: partner.id, type: "MANUAL_ADJUSTMENT" as const, origin: "PLATFORM_ADMIN" as const,
      sourceEntityType: "REPORT_TEST", sourceEntityId: partner.id };
    try {
      const charge = await database.ledgerEntry.create({ data: { ...base, currencyCode: "USD", signedAmount: "100.00",
        postedAt: new Date("2026-01-01T23:59:59.999Z"), idempotencyKey: randomUUID() } });
      await database.ledgerEntry.createMany({ data: [
        { ...base, currencyCode: "USD", signedAmount: "-60.00", type: "PARTNER_PAYMENT",
          postedAt: new Date("2026-01-02T00:00:00Z"), idempotencyKey: randomUUID() },
        { ...base, currencyCode: "USD", signedAmount: "25.00", postedAt: new Date("2025-12-31T00:00:00Z"), idempotencyKey: randomUUID() },
        { ...base, currencyCode: "EUR", signedAmount: "900.00", postedAt: new Date("2026-01-01T00:00:00Z"), idempotencyKey: randomUUID() },
      ] });
      await database.ledgerEntry.create({ data: { ...base, currencyCode: "USD", signedAmount: "-100.00", type: "REVERSAL",
        reversalOfId: charge.id, postedAt: new Date("2026-01-03T00:00:00Z"), idempotencyKey: randomUUID() } });
      await assert.rejects(database.$transaction(async (tx) => {
        await tx.ledgerEntry.create({ data: { ...base, currencyCode: "USD", signedAmount: "999.00",
          postedAt: new Date("2026-01-01T00:00:00Z"), idempotencyKey: randomUUID() } });
        throw new Error("Rollback fixture");
      }));
      const report = await new ReportService().summary({ from: "2026-01-01", to: "2026-01-02", partnerCompanyId: partner.id });
      assert.deepEqual(report.closingBalances, [{ currencyCode: "EUR", signedBalance: "900.00" },
        { currencyCode: "USD", signedBalance: "65.00" }]);
      assert.equal(report.ledgerActivity.find((row) => row.currencyCode === "USD" && row.type === "MANUAL_ADJUSTMENT")?.signedAmount, "100.00");
      assert.equal(report.ledgerActivity.reduce((count, row) => count + row.count, 0), 3);
      const final = await new ReportService().summary({ from: "2026-01-01", to: "2026-01-03", partnerCompanyId: partner.id });
      assert.equal(final.closingBalances.find((row) => row.currencyCode === "USD")?.signedBalance, "-35.00");
      const authority = await database.ledgerEntry.groupBy({ by: ["currencyCode"], where: { partnerCompanyId: partner.id }, _sum: { signedAmount: true } });
      assert.deepEqual(final.closingBalances, authority.sort((a, b) => a.currencyCode.localeCompare(b.currencyCode))
        .map((row) => ({ currencyCode: row.currencyCode.trim(), signedBalance: row._sum.signedAmount!.toFixed(2) })));
    } finally {
      await database.$executeRawUnsafe(`ALTER TABLE "${schema}".ledger_entries DISABLE TRIGGER ledger_entries_immutable_guard`);
      try { await database.ledgerEntry.deleteMany({ where: { partnerCompanyId: partner.id } }); }
      finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}".ledger_entries ENABLE TRIGGER ledger_entries_immutable_guard`); }
      assert.equal(await database.ledgerDailyTotal.count({ where: { partnerCompanyId: partner.id } }), 0);
      await database.partnerCompany.delete({ where: { id: partner.id } });
      await database.$disconnect();
    }
  });
