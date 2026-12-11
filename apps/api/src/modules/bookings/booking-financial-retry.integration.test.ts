import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

test("financial retry scheduling is fair across held reviews and restart-safe", async t => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_/);
  const { database } = await import("../../database.js");
  const { BookingOperationalCompletionService } = await import("./booking-operational-completion.service.js");
  const { BookingCompletionService } = await import("../finance/booking-completion.service.js");
  const at = new Date("2099-01-01T12:00:00Z");
  // Query/completion boundaries are mocked; this tests the actual worker's
  // bounded passes and persisted scheduling, not database throughput.
  const rows = Array.from({ length: 1001 }, (_, i) => ({ id: String(i).padStart(8, "0"), updatedByUserId: randomUUID(), createdByUserId: randomUUID(), attempted: null as Date | null, retry: null as Date | null, posted: false }));
  const visited: string[] = [];
  const model = database.booking;
  const originals = { findMany: model.findMany, count: model.count, updateMany: model.updateMany };
  model.findMany = (async (args: any) => {
    if (args.where.financialPostedAt !== null) return [];
    return rows.filter(r => !r.posted && (!r.retry || r.retry <= at)).sort((a, b) => (a.attempted?.getTime() ?? 0) - (b.attempted?.getTime() ?? 0) || a.id.localeCompare(b.id)).slice(0, args.take);
  }) as any;
  model.count = (async () => 0) as any;
  model.updateMany = (async (args: any) => {
    const row = rows.find(r => r.id === args.where.id)!;
    row.attempted = args.data.financialCompletionAttemptedAt ?? row.attempted;
    row.retry = args.data.financialCompletionNextAttemptAt ?? row.retry;
    return { count: 1 };
  }) as any;
  t.mock.method(BookingCompletionService.prototype, "complete", async (id: string) => {
    visited.push(id); const row = rows.find(r => r.id === id)!;
    row.posted = id === rows[1000]!.id;
    return { status: row.posted ? "COMPLETED" : "REVIEW_REQUIRED", reasons: [] } as any;
  });
  try {
    const first = await new BookingOperationalCompletionService().run(at);
    assert.equal(first.financialPosted, 0); assert.equal(first.financialDeferred, 1000); assert.equal(visited.length, 1000);
    const second = await new BookingOperationalCompletionService().run(at);
    assert.equal(second.financialPosted, 1); assert.equal(second.financialDeferred, 0); assert.equal(visited.length, 1001);
    await new BookingOperationalCompletionService().run(at); assert.equal(visited.length, 1001);
    assert.ok(rows.every(r => r.attempted));
  } finally { Object.assign(model, originals); t.mock.restoreAll(); await database.$disconnect(); }
});
