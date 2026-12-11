import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
const url = process.env["TEST_DATABASE_URL"], schema = url ? new URL(url).searchParams.get("schema") : null;
const isolated = schema && /^fp_test_[a-z0-9_]+$/.test(schema);
test("legacy duration backfill is audited and idempotent while historical completed records stay unchanged", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { backfillLegacyBookingTiming } = await import("./booking-timing-backfill.js");
  const suffix = randomUUID().replaceAll("-", "").toUpperCase();
  const actor = await database.user.create({ data: { name: "Backfill admin", email: `backfill-${suffix}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await database.partnerCompany.create({ data: { legalName: `Backfill ${suffix}`, status: "ACTIVE" } });
  const category = await database.productCategory.create({ data: { code: `BACK_${suffix}`, name: "Historical timing" } });
  const product = await database.product.create({ data: { code: `BACK_${suffix}`, name: "Historical timing", categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", durationMinutes: 240, status: "PUBLISHED" } });
  const ids: string[] = [], at = new Date();
  const past = new Date(at.getTime() - 7 * 86400000), future = new Date(at.getTime() + 7 * 86400000);
  async function booking(start: Date, duration: number | null, completed = false) {
    const row = await database.booking.create({ data: { productId: product.id, partnerCompanyId: partner.id, serviceStartsAt: start,
      approvalStatus: "CONFIRMED", completionStatus: completed ? "COMPLETED" : "NOT_READY", createdByUserId: actor.id, updatedByUserId: actor.id } });
    ids.push(row.id);
    await database.bookingCommercialSnapshot.create({ data: { bookingId: row.id, baseUsdAmount: "100", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "100",
      settlementAmount: "100", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: actor.id,
      details: duration === null ? { exceptionPolicy: { serviceStartsAt: start.toISOString() } } : { serviceTiming: { serviceStartsAt: start.toISOString(), durationMinutes: duration } } } });
    return row;
  }
  try {
    const historical = await booking(past, 120), upcoming = await booking(future, null), ambiguous = await booking(past, null), completed = await booking(past, null, true);
    const snapshotsBefore = JSON.stringify(await database.bookingCommercialSnapshot.findMany({ where: { bookingId: { in: ids } }, orderBy: { bookingId: "asc" } }));
    const completedBefore = JSON.stringify(completed);
    const preview = await backfillLegacyBookingTiming({ apply: false, at, bookingIds: ids });
    assert.equal(preview.candidates, 3); assert.equal(preview.backfilled, 2); assert.equal(preview.flagged, 1);
    assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: { in: ids } } }), 0);
    const results = await Promise.all([1, 2].map(() => backfillLegacyBookingTiming({ apply: true, at, bookingIds: ids })));
    assert.equal(results.reduce((sum, result) => sum + result.backfilled, 0), 2);
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: historical.id } })).serviceEndsAt!.getTime(), past.getTime() + 120 * 60000);
    const futureRow = await database.booking.findUniqueOrThrow({ where: { id: upcoming.id } });
    assert.equal(futureRow.serviceTimingSource, "CURRENT_PRODUCT_UPCOMING");
    assert.equal(futureRow.serviceEndsAt!.getTime(), future.getTime() + 240 * 60000);
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: ambiguous.id } })).serviceEndsAt, null);
    assert.ok((await database.booking.findUniqueOrThrow({ where: { id: ambiguous.id } })).serviceTimingReviewReason);
    assert.equal(JSON.stringify(await database.booking.findUniqueOrThrow({ where: { id: completed.id } })), completedBefore);
    assert.equal(JSON.stringify(await database.bookingCommercialSnapshot.findMany({ where: { bookingId: { in: ids } }, orderBy: { bookingId: "asc" } })), snapshotsBefore);
    assert.equal(await database.ledgerEntry.count({ where: { bookingId: { in: ids } } }), 0);
    assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: { in: ids }, action: "LEGACY_TIMING_BACKFILLED" } }), 2);
    assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: ambiguous.id, action: "LEGACY_TIMING_REVIEW_REQUIRED" } }), 1);
    assert.equal((await backfillLegacyBookingTiming({ apply: true, at, bookingIds: ids })).backfilled, 0);
    const seed = await backfillLegacyBookingTiming({ apply: true, at, bookingIds: ids, seedCurrentDuration: true });
    assert.equal(seed.backfilled, 1);
    const seedRow = await database.booking.findUniqueOrThrow({ where: { id: ambiguous.id } });
    assert.equal(seedRow.serviceTimingSource, "SEED_CURRENT_PRODUCT");
    assert.equal(seedRow.serviceEndsAt!.getTime(), past.getTime() + 240 * 60000);
    assert.equal(JSON.stringify(await database.booking.findUniqueOrThrow({ where: { id: completed.id } })), completedBefore);
    assert.equal(JSON.stringify(await database.bookingCommercialSnapshot.findMany({ where: { bookingId: { in: ids } }, orderBy: { bookingId: "asc" } })), snapshotsBefore);
  } finally {
    await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."booking_commercial_snapshots" DISABLE TRIGGER "booking_financial_snapshot_no_update_delete"`);
    try { await database.bookingCommercialSnapshot.deleteMany({ where: { bookingId: { in: ids } } }); }
    finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."booking_commercial_snapshots" ENABLE TRIGGER "booking_financial_snapshot_no_update_delete"`); }
    await database.booking.deleteMany({ where: { id: { in: ids } } });
    await database.product.delete({ where: { id: product.id } }); await database.productCategory.delete({ where: { id: category.id } });
    await cleanupOwnedUsers(database, "delete", { where: { id: actor.id } }); await database.partnerCompany.delete({ where: { id: partner.id } }); await database.$disconnect();
  }
});
