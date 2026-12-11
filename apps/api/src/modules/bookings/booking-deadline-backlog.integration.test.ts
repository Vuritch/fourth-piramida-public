import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("deadline lanes drain 1000 old warnings and recover competing workers without duplicate effects", { timeout: 240000 }, async () => {
  const url = process.env["TEST_DATABASE_URL"]!;
  assert.match(new URL(url).searchParams.get("schema") ?? "", /^fp_test_[a-z0-9_]+$/);
  const { database: db } = await import("../../database.js");
  const { BookingRequirementsService } = await import("./booking-requirements.service.js");
  const company = await db.partnerCompany.create({ data: { legalName: `Deadline backlog ${randomUUID()}`, status: "ACTIVE" } });
  const admin = await db.user.create({ data: { name: "Deadline fixture", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const category = await db.productCategory.create({ data: { code: `DEAD_${randomUUID().slice(0, 8).toUpperCase()}`, name: "Deadline fixture" } });
  const product = await db.product.create({ data: { code: `DEAD_${randomUUID().slice(0, 8).toUpperCase()}`, name: "Deadline fixture", categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", durationMinutes: 120 } });
  const req = new BookingRequirementsService(), at = new Date("2030-10-28T06:00:00Z"), wallStart = performance.now();
  async function enqueue(count: number, warning: Date) {
    const ids = Array.from({ length: count }, () => randomUUID()), start = new Date(warning.getTime() + 12 * 3600000);
    await db.booking.createMany({ data: ids.map(id => ({ id, partnerCompanyId: company.id, productId: product.id,
      officialReference: `DB-${id}`, approvalStatus: "CONFIRMED", businessRulesVersion: 2, adultCount: 1,
      documentCancellationEnabled: false, serviceStartsAt: start, serviceEndsAt: new Date(start.getTime() + 7200000),
      createdByUserId: admin.id, updatedByUserId: admin.id })) });
    await db.bookingCommercialSnapshot.createMany({ data: ids.map(bookingId => ({ bookingId, baseUsdAmount: "1", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "1", settlementAmount: "1", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id,
      details: { requirements: { documents: [], hotelName: true, roomNumber: false } } })) });
    await db.bookingReadinessWork.updateMany({ where: { bookingId: { in: ids } }, data: { nextAttemptAt: warning } });
    return ids;
  }
  try {
    const old = await enqueue(1000, new Date(at.getTime() - 6 * 3600000)), oldProcessed = [];
    for (let tick = 1; tick <= 8; tick++) {
      const now = new Date(at.getTime() + tick * 15000);
      await enqueue(50, now);
      const fast = await req.runDeadlines(now); assert.equal(fast.failed, 0);
      if (tick % 4 === 0) { const recovery = await req.run(now); assert.equal(recovery.failed, 0); }
      oldProcessed.push(await db.booking.count({ where: { id: { in: old }, readinessEvaluatedAt: { not: null } } }));
    }
    assert.equal(oldProcessed[3], 500); assert.equal(oldProcessed[7], 1000);
    const finalAt = new Date(at.getTime() + 130000), concurrent = await enqueue(100, finalAt);
    const runs = await Promise.allSettled([req.runDeadlines(finalAt), req.runDeadlines(finalAt)]);
    // Competing serializable transactions may be deferred by the durable retry
    // queue. Verify the documented recovery path instead of assuming no abort.
    let concurrentLaneRetries = 0;
    for (const run of runs) {
      if (run.status === "fulfilled") assert.equal(run.value.failed, 0);
      else { assert.match(String(run.reason?.message), /^\d+ deadline evaluations need recovery\.$/); concurrentLaneRetries++; }
    }
    const recovered = await req.run(new Date(finalAt.getTime() + 60000));
    assert.equal(recovered.failed, 0); assert.equal(recovered.attention, 0); assert.equal(recovered.pending, 0);
    assert.equal(await db.booking.count({ where: { id: { in: concurrent }, readinessEvaluatedAt: { not: null } } }), 100);
    const warned = await db.administrativeAuditEvent.count({ where: { action: { startsWith: "REQUIREMENTS_WARNING_" } } });
    assert.equal(warned, 1500);
    assert.equal((await req.runDeadlines(finalAt)).checked, 0);
    assert.equal(await db.administrativeAuditEvent.count({ where: { action: { startsWith: "REQUIREMENTS_WARNING_" } } }), warned);
    assert.equal(await db.ledgerEntry.count(), 0); assert.equal(await db.financialPosting.count(), 0);
    console.log(JSON.stringify({ event: "deadline_backlog_regression", oldBacklog: 1000, newArrivals: 400,
      concurrentWarningBookings: 100, oldProcessedByTick: oldProcessed, simulatedSeconds: 130,
      recoveryWindowSeconds: 60, concurrentLaneRetries, warnings: warned, duplicateWarnings: 0,
      financialPostings: 0, wallDurationMs: Math.round(performance.now() - wallStart) }));
  } finally { await db.$disconnect(); }
});
