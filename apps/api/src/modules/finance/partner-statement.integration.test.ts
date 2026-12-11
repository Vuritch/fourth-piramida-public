import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const schemaName = testDatabaseUrl ? new URL(testDatabaseUrl).searchParams.get("schema") : null;
const isolatedSchema = schemaName !== null && /^fp_test_[A-Za-z0-9_]+$/.test(schemaName);

test("statements freeze one currency and preserve Partner review history", { skip: !isolatedSchema }, async () => {
  if (!testDatabaseUrl || !schemaName) throw new Error("An isolated TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;
  const { database } = await import("../../database.js");
  const { PartnerStatementService, PartnerStatementConflictError,
    PartnerStatementNotFoundError } = await import("./partner-statement.service.js");
  const { BusinessMessageService, BusinessMessageConflictError,
    BusinessMessageNotFoundError } = await import("./business-message.service.js");
  const { NotificationService } = await import("../notifications/notification.service.js");
  const service = new PartnerStatementService();
  const messages = new BusinessMessageService();
  const notifications = new NotificationService();
  const suffix = randomUUID().replaceAll("-", "");
  const start = new Date(Date.now() - 3 * 86400000);
  const end = new Date(Date.now() - 86400000);
  const before = new Date(start.getTime() - 86400000);
  const within = new Date(start.getTime() + 86400000);
  const partners: string[] = [];
  const userIds: string[] = [];
  try {
    const partner = await database.partnerCompany.create({ data: { legalName: `Statement ${suffix}`, status: "ACTIVE" } });
    const other = await database.partnerCompany.create({ data: { legalName: `Other ${suffix}`, status: "ACTIVE" } });
    partners.push(partner.id, other.id);
    const actor = await database.user.create({ data: { name: "Statement actor",
      email: `statement-${suffix}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
    userIds.push(actor.id);
    const partnerUser = await database.user.create({ data: { name: "Partner reviewer",
      email: `statement-partner-${suffix}@example.invalid`, role: "PARTNER_ADMIN",
      partnerCompanyId: partner.id, emailVerified: true } });
    userIds.push(partnerUser.id);
    const outsider = await database.user.create({ data: { name: "Other Partner reviewer",
      email: `statement-other-${suffix}@example.invalid`, role: "PARTNER_ADMIN",
      partnerCompanyId: other.id, emailVerified: true } });
    userIds.push(outsider.id);
    async function post(amount: string, currencyCode: string, postedAt: Date, createdAt = new Date()) {
      return database.ledgerEntry.create({ data: { partnerCompanyId: partner.id, currencyCode,
        signedAmount: amount, type: "MANUAL_ADJUSTMENT", sourceEntityType: "PARTNER_ACCOUNT",
        sourceEntityId: partner.id, postedAt, createdAt, origin: "PLATFORM_ADMIN",
        createdByUserId: actor.id, idempotencyKey: `statement-test:${randomUUID()}` } });
    }
    await post("50.00", "USD", before, within);
    await post("100.00", "USD", within, new Date(end.getTime() + 86400000));
    await post("-60.00", "USD", within);
    await post("900.00", "EUR", within);
    const concurrent = await Promise.allSettled([0, 1].map(() => service.prepare({ partnerCompanyId: partner.id, currencyCode: "USD",
      periodStart: start, periodEnd: end, actorId: actor.id })));
    assert.equal(concurrent.filter((row) => row.status === "fulfilled").length, 1);
    assert.ok(concurrent.some((row) => row.status === "rejected" && row.reason instanceof PartnerStatementConflictError));
    const winner = concurrent.find((row) => row.status === "fulfilled");
    if (!winner || winner.status !== "fulfilled") throw new Error("Expected one prepared statement.");
    const voided = winner.value;
    await service.transition(voided.id, null, "VOID", actor.id, "Wrong statement preparation period");
    assert.equal((await service.detail(voided.id, null)).status, "VOIDED");
    await assert.rejects(service.detail(voided.id, partner.id), PartnerStatementNotFoundError);
    const prepared = await service.prepare({ partnerCompanyId: partner.id, currencyCode: "USD",
      periodStart: start, periodEnd: end, actorId: actor.id });
    assert.equal(prepared.openingBalance.toFixed(2), "50.00");
    assert.equal(prepared.closingBalance.toFixed(2), "90.00");
    assert.equal((await service.detail(prepared.id, null)).lines.length, 2);
    assert.deepEqual(await service.list(partner.id, true), []);
    await assert.rejects(service.detail(prepared.id, other.id), PartnerStatementNotFoundError);
    await messages.create({ bookingId: null, statementId: prepared.id }, null,
      "INTERNAL", "Platform preparation note", actor.id);
    await assert.rejects(messages.list({ bookingId: null, statementId: prepared.id }, partner.id),
      BusinessMessageNotFoundError);
    await assert.rejects(service.prepare({ partnerCompanyId: partner.id, currencyCode: "USD",
      periodStart: start, periodEnd: end, actorId: actor.id }), PartnerStatementConflictError);
    await service.transition(prepared.id, null, "ISSUE", actor.id, null);
    const { financialPeriodConflict } = await import("../../financial-period-error.js");
    await assert.rejects(post("1.00", "USD", within), (error) =>
      financialPeriodConflict(error)?.includes("closed") === true);
    // The opening balance is frozen too; an earlier posting must also be rejected.
    await assert.rejects(post("1.00", "USD", before), (error) =>
      financialPeriodConflict(error)?.includes("closed") === true);
    await post("1.00", "USD", end); // Half-open period: the end boundary remains open.
    await post("1.00", "EUR", within); // Closing USD never closes a different currency.
    assert.equal((await service.list(partner.id, true)).length, 1);
    const issuedNotifications = await notifications.list(partnerUser.id,
      { unreadOnly: true, archived: false, category: "STATEMENT" });
    assert.equal(issuedNotifications.rows.length, 1, JSON.stringify(issuedNotifications.rows));
    assert.equal((await notifications.list(outsider.id,
      { unreadOnly: false, archived: false, category: "STATEMENT" })).rows.length, 0);
    await notifications.markRead(partnerUser.id, issuedNotifications.rows[0]!.id);
    assert.equal((await notifications.list(partnerUser.id,
      { unreadOnly: true, archived: false, category: "STATEMENT" })).unreadCount, 0);
    await notifications.setPreference(partnerUser.id, "STATEMENT", false);
    await messages.create({ bookingId: null, statementId: prepared.id }, partner.id,
      "SHARED", "Please review line two", partnerUser.id);
    assert.deepEqual((await messages.list({ bookingId: null, statementId: prepared.id }, partner.id))
      .map((item) => item.visibility), ["SHARED"]);
    assert.equal((await messages.list({ bookingId: null, statementId: prepared.id }, null)).length, 2);
    await assert.rejects(messages.create({ bookingId: null, statementId: prepared.id }, partner.id,
      "INTERNAL", "Attempted hidden note", partnerUser.id), BusinessMessageConflictError);
    await assert.rejects(messages.list({ bookingId: null, statementId: prepared.id }, other.id),
      BusinessMessageNotFoundError);
    await service.transition(prepared.id, partner.id, "DISPUTE", partnerUser.id,
      "Collection allocation needs verification");
    assert.equal((await notifications.list(actor.id,
      { unreadOnly: true, archived: false, category: "STATEMENT" })).rows.length, 1);
    await service.transition(prepared.id, null, "RESOLVE", actor.id,
      "Reviewed source records and confirmed allocation");
    assert.equal((await notifications.list(partnerUser.id,
      { unreadOnly: false, archived: false, category: "STATEMENT" })).rows.length, 1);
    await service.transition(prepared.id, partner.id, "ACCEPT", partnerUser.id, null);
    const closed = await service.detail(prepared.id, partner.id);
    assert.equal(closed.status, "CLOSED");
    assert.deepEqual(closed.events.map((event) => event.action), ["PREPARED", "ISSUE", "DISPUTE", "RESOLVE", "ACCEPT"]);
    await assert.rejects(service.transition(prepared.id, partner.id, "ACCEPT", partnerUser.id, null),
      PartnerStatementConflictError);
    await assert.rejects(database.partnerStatementLine.update({ where: { id: closed.lines[0]!.id },
      data: { memo: "Tampered" } }));
    await assert.rejects(database.partnerStatement.update({ where: { id: prepared.id },
      data: { closingBalance: "1.00" } }));
    await assert.rejects(database.partnerStatement.update({ where: { id: prepared.id },
      data: { status: "PREPARED" } }));
    const nextStart = end;
    const nextEnd = new Date(end.getTime() + 43200000);
    const stale = await service.prepare({ partnerCompanyId: partner.id, currencyCode: "USD",
      periodStart: nextStart, periodEnd: nextEnd, actorId: actor.id });
    await post("2.00", "USD", nextStart);
    await assert.rejects(service.transition(stale.id, null, "ISSUE", actor.id, null), (error) =>
      financialPeriodConflict(error)?.includes("prepare") === true);
    assert.equal((await service.detail(stale.id, null)).status, "PREPARED");
    await service.transition(stale.id, null, "VOID", actor.id, "Financial movements changed after preparation");
    const fresh = await service.prepare({ partnerCompanyId: partner.id, currencyCode: "USD",
      periodStart: nextStart, periodEnd: nextEnd, actorId: actor.id });
    const race = await Promise.allSettled([
      service.transition(fresh.id, null, "ISSUE", actor.id, null),
      post("3.00", "USD", nextStart),
    ]);
    assert.equal(race.filter((result) => result.status === "fulfilled").length, 1);
    const loser = race.find((result) => result.status === "rejected");
    assert.ok(loser?.status === "rejected" && financialPeriodConflict(loser.reason));
  } finally {
    if (partners.length) {
      await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."business_messages" DISABLE TRIGGER "business_messages_immutable_guard"`);
      try { await database.businessMessage.deleteMany({ where: { statement: { partnerCompanyId: { in: partners } } } }); }
      finally { await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."business_messages" ENABLE TRIGGER "business_messages_immutable_guard"`); }
      await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."partner_statement_events" DISABLE TRIGGER "partner_statement_events_immutable_guard"`);
      await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."partner_statement_lines" DISABLE TRIGGER "partner_statement_lines_immutable_guard"`);
      try {
        await database.partnerStatementEvent.deleteMany({ where: { statement: { partnerCompanyId: { in: partners } } } });
        await database.partnerStatementLine.deleteMany({ where: { statement: { partnerCompanyId: { in: partners } } } });
        await database.partnerStatement.deleteMany({ where: { partnerCompanyId: { in: partners } } });
      } finally {
        await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."partner_statement_events" ENABLE TRIGGER "partner_statement_events_immutable_guard"`);
        await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."partner_statement_lines" ENABLE TRIGGER "partner_statement_lines_immutable_guard"`);
      }
      await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."ledger_entries" DISABLE TRIGGER "ledger_entries_immutable_guard"`);
      try { await database.ledgerEntry.deleteMany({ where: { partnerCompanyId: { in: partners } } }); }
      finally { await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."ledger_entries" ENABLE TRIGGER "ledger_entries_immutable_guard"`); }
    }
    if (userIds.length) await cleanupOwnedUsers(database, "deleteMany", { where: { id: { in: userIds } } });
    if (partners.length) await database.partnerCompany.deleteMany({ where: { id: { in: partners } } });
    await database.$disconnect();
  }
});
