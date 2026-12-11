import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
const url = process.env["TEST_DATABASE_URL"];
test("Reference bursts coalesce only within scope and continue to broader matches without duplicates", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../../database.js");
  const { SearchService } = await import("./search.service.js");
  const { closeSearchDatabase } = await import("./search-budget.js");
  const { requestAccess } = await import("../../access-context.js");
  const { resolveAccess } = await import("../access/access.service.js");
  try {
    const owner = await db.user.create({ data: { name: "Search owner", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
    const a = await db.partnerCompany.create({ data: { legalName: "Company A", status: "ACTIVE" } });
    const b = await db.partnerCompany.create({ data: { legalName: "Company B", status: "ACTIVE" } });
    const reference = `FP-2026-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
    const exact = await db.booking.create({ data: { partnerCompanyId: a.id, partnerReference: reference, createdByUserId: owner.id, updatedByUserId: owner.id } });
    const ledgerBookingReference = `LEDGER-BOOKING-${randomUUID().slice(0, 8)}`;
    const broad = await db.booking.create({ data: { partnerCompanyId: a.id, officialReference: ledgerBookingReference, leadGuestName: reference + " Guest", createdByUserId: owner.id, updatedByUserId: owner.id } });
    const foreign = await db.booking.create({ data: { partnerCompanyId: b.id, partnerReference: reference, createdByUserId: owner.id, updatedByUserId: owner.id } });
    const service = new SearchService();
    const burst = await Promise.all(Array.from({ length: 20 }, () => service.search(reference, a.id, { kind: "BOOKING", limit: 1, cursor: null })));
    assert.ok(burst.every(page => page.items.length === 1 && page.items[0]?.id === exact.id));
    const seen = [exact.id]; let cursor = burst[0]!.nextCursor;
    for (let page = 0; cursor && page < 10; page++) {
      const next = await service.search(reference, a.id, { kind: "BOOKING", limit: 1, cursor });
      seen.push(...next.items.map(item => item.id)); cursor = next.nextCursor;
    }
    assert.equal(cursor, null); assert.equal(new Set(seen).size, seen.length); assert.ok(seen.includes(broad.id)); assert.ok(!seen.includes(foreign.id));
    assert.equal((await service.search(reference, b.id, { kind: "BOOKING", limit: 10, cursor: null })).items[0]?.id, foreign.id);
    const role = await db.accessRole.create({ data: { name: "Assigned search", workspace: "PLATFORM", permissions: ["bookings.view"], bookingScope: "ASSIGNED" } });
    const staff = await db.user.create({ data: { name: "Assigned reader", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_STAFF", accessRoleId: role.id } });
    await db.bookingStaffAssignment.create({ data: { bookingId: exact.id, userId: staff.id, assignedByUserId: owner.id } });
    const access = await resolveAccess(staff.id); assert.ok(access);
    const allowed = await requestAccess.run(access, () => service.search(reference, null, { kind: "BOOKING", limit: 10, cursor: null }));
    assert.equal(allowed.items.length, 1); assert.equal(allowed.items[0]?.id, exact.id);
    await db.bookingStaffAssignment.delete({ where: { bookingId_userId: { bookingId: exact.id, userId: staff.id } } });
    const denied = await requestAccess.run(access, () => service.search(reference, null, { kind: "BOOKING", limit: 10, cursor: null }));
    assert.equal(denied.items.length, 0);
    const memo = `Ferry_25%-${randomUUID()}`;
    const ledgerRows = await Promise.all([a.id, b.id].map(partnerCompanyId => db.ledgerEntry.create({ data: {
      partnerCompanyId, currencyCode: "USD", signedAmount: "18.50", type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN",
      sourceEntityType: "SEARCH_TEST", sourceEntityId: randomUUID(), idempotencyKey: randomUUID(), createdByUserId: owner.id,
      ...(partnerCompanyId === a.id ? { bookingId: broad.id } : {}),
      postedAt: new Date(), memo,
    } })));
    const ledgerPage = { kind: "LEDGER_ENTRY", limit: 10, cursor: null } as const;
    for (const query of [memo, "manual adjustment 18.50", "Company USD", memo + " usd", ledgerBookingReference, ledgerRows[0]!.id, ledgerRows[0]!.sourceEntityId, "·"]) {
      const matches = await service.search(query, a.id, ledgerPage);
      assert.deepEqual(matches.items.map(item => item.id), [ledgerRows[0]!.id]);
    }
    assert.deepEqual((await service.search(memo.replace("_", "X"), a.id, ledgerPage)).items, []);
    assert.deepEqual((await requestAccess.run(access, () => service.search(memo, null, ledgerPage))).items, []);
    console.log(JSON.stringify({ finding: "F7", concurrentIdenticalSearches: 20, exactAndBroaderResults: seen.length, scopesIsolated: true }));
  } finally { await closeSearchDatabase(); await db.$disconnect(); }
});
