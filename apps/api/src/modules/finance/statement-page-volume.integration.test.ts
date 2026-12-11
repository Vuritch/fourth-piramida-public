import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { statementStatistics, resolveStatementKpis, frozenStatementBalance } from "@fourth-piramida/access";

const url = process.env["TEST_DATABASE_URL"];
test("Large frozen statements page rows while preserving complete totals, currency, search and exports", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../../database.js");
  const { PartnerStatementService, PartnerStatementNotFoundError } = await import("./partner-statement.service.js");
  try {
    const actor = await db.user.create({ data: { name: "Statement volume owner", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
    const company = await db.partnerCompany.create({ data: { legalName: "Statement volume company", status: "ACTIVE" } });
    const other = await db.partnerCompany.create({ data: { legalName: "Unrelated company", status: "ACTIVE" } });
    await db.settlementCurrency.upsert({ where: { code: "USD" }, create: { code: "USD", displayName: "USD", isEnabled: true }, update: {} });
    const bookings = Array.from({ length: 120 }, (_, i) => ({ id: randomUUID(), partnerCompanyId: company.id,
      approvalStatus: "CONFIRMED" as const, completionStatus: "COMPLETED" as const, officialReference: `FP-VOLUME-${i}`,
      adultCount: 2, childCount: 1, leadGuestName: `Guest ${i}`, serviceDate: new Date("2026-09-15"),
      serviceStartsAt: new Date("2026-09-15T07:00:00Z"), serviceEndsAt: new Date("2026-09-15T10:00:00Z"),
      createdByUserId: actor.id, updatedByUserId: actor.id }));
    await db.booking.createMany({ data: bookings });
    await db.ledgerEntry.createMany({ data: bookings.flatMap(booking => Array.from({ length: 25 }, (_, i) => ({
      partnerCompanyId: company.id, bookingId: booking.id, currencyCode: "USD", signedAmount: i === 0 ? "100.00" : "-1.00",
      type: i === 0 ? "BOOKING_B2B_CHARGE" as const : "MANUAL_ADJUSTMENT" as const,
      origin: "PLATFORM_ADMIN" as const, createdByUserId: actor.id, sourceEntityType: "VOLUME_TEST", sourceEntityId: randomUUID(),
      memo: `Volume ${booking.officialReference}`, idempotencyKey: randomUUID(), postedAt: new Date("2026-09-15T12:00:00Z"),
    }))) });
    const service = new PartnerStatementService();
    const prepared = await service.prepare({ partnerCompanyId: company.id, currencyCode: "USD", periodStart: new Date("2026-09-01"), periodEnd: new Date("2026-10-01"), actorId: actor.id });
    await assert.rejects(service.detailPage(prepared.id, company.id, { page: 1, limit: 25, view: "LEDGER", search: "" }), PartnerStatementNotFoundError);
    await service.transition(prepared.id, null, "ISSUE", actor.id, null);
    const full = await service.detail(prepared.id, company.id);
    const normalized = { ...full, openingBalance: full.openingBalance.toFixed(2), lines: full.lines.map(line => ({ ...line, signedAmount: line.signedAmount.toFixed(2), postedAt: line.postedAt.toISOString() })) };
    const expectedStats = statementStatistics(normalized);
    const page = await service.detailPage(prepared.id, company.id, { page: 1, limit: 25, view: "EXCURSIONS", search: "" });
    assert.equal(page.lines.length, 25); assert.equal(page.linePage.total, 120);
    assert.equal(page.summary.lineCount, 3000);
    assert.ok(!("bookingSnapshots" in page));
    for (const [key, value] of Object.entries(expectedStats)) assert.equal((page.summary.stats as Record<string, number>)[key], value, key);
    assert.equal(frozenStatementBalance({ ...page, openingBalance: page.openingBalance.toFixed(2) }), frozenStatementBalance(normalized));
    const kpiInput = { openingBalance: full.openingBalance.toFixed(2), closingBalance: full.closingBalance.toFixed(2), currencyCode: "USD", role: "partner" as const };
    assert.deepEqual(resolveStatementKpis({ ...kpiInput, lines: page.summary.kpiLines }), resolveStatementKpis({ ...kpiInput, lines: normalized.lines }));
    const ids = new Set<string>();
    for (let index = 1; index <= 120; index++) {
      const result = await service.detailPage(prepared.id, company.id, { page: index, limit: 25, view: "LEDGER", search: "" });
      assert.equal(result.linePage.total, 3000); assert.equal(result.lines.length, 25);
      for (const line of result.lines) { assert.ok(!ids.has(line.id)); ids.add(line.id); }
      if (index === 120) assert.equal(result.linePage.nextPage, null);
    }
    assert.equal(ids.size, 3000);
    const search = await service.detailPage(prepared.id, company.id, { page: 1, limit: 25, view: "EXCURSIONS", search: "FP-VOLUME-119" });
    assert.equal(search.lines.length, 1); assert.equal(search.lines[0]?.bookingId, bookings[119]!.id);
    assert.equal(search.summary.stats.totalPax, expectedStats.totalPax);
    await assert.rejects(service.detailPage(prepared.id, other.id, { page: 1, limit: 25, view: "LEDGER", search: "" }), PartnerStatementNotFoundError);
    assert.equal((await service.detail(prepared.id, company.id)).lines.length, 3000, "The export/PDF path retains the complete immutable history.");
    // A legacy statement with no frozen booking JSON still uses the historical
    // resolver, while returning a bounded page and complete summaries.
    const legacyCompany = await db.partnerCompany.create({ data: { legalName: "Legacy statement context", status: "ACTIVE" } });
    const legacyBooking = await db.booking.create({ data: { partnerCompanyId: legacyCompany.id, leadGuestName: "Legacy guest", adultCount: 3, createdByUserId: actor.id, updatedByUserId: actor.id } });
    const legacyEntry = await db.ledgerEntry.create({ data: { partnerCompanyId: legacyCompany.id, bookingId: legacyBooking.id, currencyCode: "USD", signedAmount: "5.00", type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN", createdByUserId: actor.id, sourceEntityType: "VOLUME_TEST", sourceEntityId: randomUUID(), idempotencyKey: randomUUID(), postedAt: new Date("2026-09-15") } });
    const legacy = await db.partnerStatement.create({ data: { partnerCompanyId: legacyCompany.id, currencyCode: "USD", periodStart: new Date("2026-09-01"), periodEnd: new Date("2026-10-01"), openingBalance: "0.00", closingBalance: "5.00", preparedByUserId: actor.id,
      lines: { create: { ledgerEntryId: legacyEntry.id, bookingId: legacyBooking.id, signedAmount: "5.00", type: legacyEntry.type, postedAt: legacyEntry.postedAt } } } });
    await service.transition(legacy.id, null, "ISSUE", actor.id, null);
    const legacyPage = await service.detailPage(legacy.id, legacyCompany.id, { page: 1, limit: 25, view: "EXCURSIONS", search: "" });
    assert.equal(legacyPage.contextMode, "LIVE_HISTORICAL_CONTEXT"); assert.equal(legacyPage.lines.length, 1);
    assert.equal(legacyPage.lines[0]?.booking?.leadGuestName, "Legacy guest"); assert.equal(legacyPage.summary.stats["totalPax"], 3);
    assert.equal(legacyPage.frozenNetMovement, "5.00"); assert.ok(!("bookingSnapshots" in legacyPage));
    console.log(JSON.stringify({ finding: "F6", sourceLines: 3000, bookingRows: 120, visibleRows: page.lines.length, responseBytes: Buffer.byteLength(JSON.stringify(page)) }));
  } finally { await db.$disconnect(); }
});
