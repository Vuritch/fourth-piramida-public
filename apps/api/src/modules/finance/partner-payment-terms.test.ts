import assert from "node:assert/strict";
import test from "node:test";

import { advanceDueProjection, calculateDues, paymentDueDate, projectionDues } from "./partner-payment-terms.service.js";

const date = (value: string) => new Date(`${value}T12:00:00.000Z`);

test("incremental dues match a full replay across batch boundaries, reversals, credits, and currencies", () => {
  const movements = Array.from({ length: 600 }, (_, index) => ({ id: `entry-${String(index).padStart(4, "0")}`,
    bookingId: index % 5 ? `booking-${index % 13}` : null,
    currencyCode: index % 3 ? "USD" : "EUR",
    signedAmount: index % 4 ? "50.00" : "-70.00", createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
    postedAt: new Date(Date.UTC(2026, 0, 1, 0, index)) }));
  const terms = [{ mode: "WEEKLY" as const, offsetDays: null, effectiveFrom: date("2025-12-01") }];
  const expected = calculateDues(movements, terms, [], date("2026-09-29"));
  for (const batchSize of [1, 7, 50, 199]) {
    let projection = advanceDueProjection(null, [], terms, []);
    for (let offset = 0; offset < movements.length; offset += batchSize) {
      projection = advanceDueProjection(projection, movements.slice(offset, offset + batchSize), terms, []);
      // Rendering must not consume stored booking credits needed by later entries.
      projectionDues(projection, date("2026-09-28"));
    }
    assert.deepEqual(projectionDues(projection, date("2026-09-29")), expected);
  }
});

test("weekly, fortnightly, monthly, and delayed terms use deterministic UTC boundaries", () => {
  assert.equal(paymentDueDate({ mode: "WEEKLY", offsetDays: null }, date("2026-09-28"), null)?.toISOString(),
    "2026-10-05T00:00:00.000Z");
  assert.equal(paymentDueDate({ mode: "EVERY_14_DAYS", offsetDays: null }, date("2026-09-28"), null)?.toISOString(),
    "2026-10-12T00:00:00.000Z");
  assert.equal(paymentDueDate({ mode: "MONTHLY", offsetDays: null }, date("2026-09-29"), null)?.toISOString(),
    "2026-10-05T00:00:00.000Z");
  assert.equal(paymentDueDate({ mode: "DAYS_AFTER_COMPLETION", offsetDays: null }, date("2026-09-29"), null)?.toISOString(),
    "2026-10-05T00:00:00.000Z");
  assert.equal(paymentDueDate({ mode: "DAYS_AFTER_COMPLETION", offsetDays: 5 }, date("2026-09-29"), null)?.toISOString(),
    "2026-10-04T00:00:00.000Z");
  assert.equal(paymentDueDate({ mode: "DAYS_AFTER_STATEMENT", offsetDays: 3 }, date("2026-09-29"), null), null);
  assert.equal(paymentDueDate({ mode: "DAYS_AFTER_STATEMENT", offsetDays: 3 }, date("2026-09-29"),
    date("2026-10-02"))?.toISOString(), "2026-10-05T00:00:00.000Z");
});

test("due allocation applies booking credits first, then general payments, without mixing currencies", () => {
  const movements = [
    { id: "a-charge", bookingId: "A", currencyCode: "USD", signedAmount: "100.00", createdAt: date("2026-09-01") },
    { id: "a-fp", bookingId: "A", currencyCode: "USD", signedAmount: "-60.00", createdAt: date("2026-09-01") },
    { id: "b-charge", bookingId: "B", currencyCode: "USD", signedAmount: "50.00", createdAt: date("2026-09-20") },
    { id: "general-payment", bookingId: null, currencyCode: "USD", signedAmount: "-20.00", createdAt: date("2026-09-21") },
    { id: "other-currency", bookingId: "C", currencyCode: "EUR", signedAmount: "30.00", createdAt: date("2026-09-01") },
  ].map((entry) => ({ ...entry, postedAt: entry.createdAt }));
  const dues = calculateDues(movements, [
    { mode: "DAYS_AFTER_COMPLETION", offsetDays: 10, effectiveFrom: date("2026-08-01") },
    { mode: "DAYS_AFTER_COMPLETION", offsetDays: 20, effectiveFrom: date("2026-09-15") },
  ], [], date("2026-09-29"));
  assert.deepEqual(dues.map((row) => [row.currencyCode, row.signedBalance, row.amountDue]),
    [["EUR", "30.00", "30.00"], ["USD", "70.00", "20.00"]]);
  const usd = dues[1]!;
  assert.equal(usd.overdueAmount, "20.00");
  assert.deepEqual(usd.items.map((item) => [item.bookingId, item.remainingAmount, item.dueDate, item.status]),
    [["A", "20.00", "2026-09-11", "OVERDUE"], ["B", "50.00", "2026-10-10", "UPCOMING"]]);
});

test("statement terms remain unbilled until issue, and an earlier credit cancels later debt", () => {
  const movements = [
    { id: "credit", bookingId: "A", currencyCode: "USD", signedAmount: "-40.00", createdAt: date("2026-09-01") },
    { id: "charge", bookingId: "A", currencyCode: "USD", signedAmount: "100.00", createdAt: date("2026-09-02") },
  ].map((entry) => ({ ...entry, postedAt: entry.createdAt }));
  const terms = [{ mode: "DAYS_AFTER_STATEMENT" as const, offsetDays: 3,
    effectiveFrom: date("2026-08-01") }];
  const unbilled = calculateDues(movements, terms, [], date("2026-09-29"))[0]!;
  assert.equal(unbilled.signedBalance, "60.00");
  assert.equal(unbilled.unbilledAmount, "60.00");
  assert.equal(unbilled.amountDue, "0.00");
  const issued = calculateDues(movements, terms,
    [{ ledgerEntryId: "charge", issuedAt: date("2026-09-20") }], date("2026-09-29"))[0]!;
  assert.equal(issued.unbilledAmount, "0.00");
  assert.equal(issued.overdueAmount, "60.00");
  assert.equal(issued.items[0]?.daysOverdue, 6);
});

test("due dates use the posting date while the incremental checkpoint uses the recorded date", () => {
  const movements = [{ id: "backdated-charge", bookingId: null, currencyCode: "USD", signedAmount: "100.00",
    postedAt: date("2026-09-01"), createdAt: date("2026-09-20") }];
  const terms = [{ mode: "DAYS_AFTER_COMPLETION" as const, offsetDays: 5, effectiveFrom: date("2026-08-01") }];
  const projection = advanceDueProjection(null, movements, terms, []);
  assert.equal(projection.lastCreatedAt, date("2026-09-20").toISOString());
  assert.equal(projectionDues(projection, date("2026-09-21"))[0]?.items[0]?.dueDate, "2026-09-06");
});

test("backdated charges retain terms effective when entered while due dates use the financial date", () => {
  const terms = [
    { mode: "DAYS_AFTER_COMPLETION" as const, offsetDays: 5, effectiveFrom: date("2026-09-01") },
    { mode: "DAYS_AFTER_COMPLETION" as const, offsetDays: 10, effectiveFrom: date("2026-09-27") },
    { mode: "DAYS_AFTER_COMPLETION" as const, offsetDays: 30, effectiveFrom: date("2026-09-30") },
  ];
  const movement = { id: "backdated-policy-charge", bookingId: null, currencyCode: "USD", signedAmount: "100.00",
    postedAt: date("2026-09-25"), createdAt: date("2026-09-29") };
  const projection = advanceDueProjection(null, [movement], terms, []);
  const due = projectionDues(projection, date("2026-10-06"))[0]!;
  assert.equal(due.items[0]?.dueDate, "2026-10-05");
  assert.equal(due.items[0]?.daysOverdue, 1);
  assert.equal(due.overdueAmount, "100.00");
  assert.deepEqual(projectionDues(advanceDueProjection(projection, [], terms, []), date("2026-10-06")), [due]);
});
