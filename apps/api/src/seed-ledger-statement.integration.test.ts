import { cleanupOwnedUsers } from "./test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("sample statements derive balances and lines from the ledger and use real review transitions", async () => {
  const schema = new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema");
  assert.match(schema ?? "", /^fp_test_[a-z0-9_]+$/);
  const previous = process.env["ALLOW_LOCAL_SAMPLE_SEED"]; process.env["ALLOW_LOCAL_SAMPLE_SEED"] = "true";
  const { database } = await import("./database.js");
  const { seedLedgerStatement } = await import("./scripts/seed-ledger-statement.js");
  const partner = await database.partnerCompany.create({ data: { legalName: `Statement seed ${randomUUID()}`, status: "ACTIVE" } });
  const actor = await database.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: "Seed fixture", role: "PLATFORM_ADMIN" } });
  const reviewer = await database.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: "Seed reviewer", role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  const day = 86400000; const today = Date.parse(new Date().toISOString().slice(0, 10));
  const start = new Date(today - 5 * day), end = new Date(today - day);
  try {
    for (const [signedAmount, postedAt] of [["20.00", new Date(start.getTime() - day)], ["100.00", new Date(start.getTime() + day)]] as const) {
      await database.ledgerEntry.create({ data: { partnerCompanyId: partner.id, currencyCode: "USD", signedAmount, postedAt,
        type: "MANUAL_ADJUSTMENT", sourceEntityType: "PARTNER_ACCOUNT", sourceEntityId: partner.id,
        origin: "PLATFORM_ADMIN", createdByUserId: actor.id, idempotencyKey: `seed-fixture:${randomUUID()}` } });
    }
    const statement = await seedLedgerStatement({ partnerCompanyId: partner.id, currencyCode: "USD", actorId: actor.id,
      start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10), status: "CLOSED" });
    assert.equal(statement.status, "CLOSED"); assert.equal(statement.openingBalance.toFixed(2), "20.00");
    assert.equal(statement.closingBalance.toFixed(2), "120.00");
    const lines = await database.partnerStatementLine.findMany({ where: { statementId: statement.id } });
    assert.equal(lines.length, 1); assert.equal(lines[0]?.signedAmount.toFixed(2), "100.00");
    const events = await database.partnerStatementEvent.findMany({ where: { statementId: statement.id }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(events.map((row) => row.action), ["PREPARED", "ISSUE", "ACCEPT"]);
    assert.equal(events.at(-1)?.actorId, reviewer.id);
  } finally {
    for (const table of ["partner_statement_events", "partner_statement_lines", "ledger_entries"]) await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."${table}" DISABLE TRIGGER "${table}_immutable_guard"`);
    try {
      await database.notification.deleteMany({ where: { recipientUserId: { in: [actor.id, reviewer.id] } } });
      await database.partnerStatementEvent.deleteMany({ where: { statement: { partnerCompanyId: partner.id } } });
      await database.partnerStatementLine.deleteMany({ where: { statement: { partnerCompanyId: partner.id } } });
      await database.partnerStatement.deleteMany({ where: { partnerCompanyId: partner.id } });
      await database.ledgerEntry.deleteMany({ where: { partnerCompanyId: partner.id } });
    } finally { for (const table of ["partner_statement_events", "partner_statement_lines", "ledger_entries"]) await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."${table}" ENABLE TRIGGER "${table}_immutable_guard"`); }
    await cleanupOwnedUsers(database, "deleteMany", { where: { id: { in: [actor.id, reviewer.id] } } });
    await database.partnerCompany.delete({ where: { id: partner.id } }); await database.$disconnect();
    if (previous === undefined) delete process.env["ALLOW_LOCAL_SAMPLE_SEED"]; else process.env["ALLOW_LOCAL_SAMPLE_SEED"] = previous;
  }
});
