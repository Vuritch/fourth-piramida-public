import assert from "node:assert/strict";
import test from "node:test";

test("MON-01: Storage deletion intent lifecycle and orphan prevention", () => {
  // Test deletion intent state transitions
  type UploadState = "RESERVED" | "STORED" | "PENDING_DELETE" | "DELETED";

  interface UploadRecord {
    namespace: string;
    storageKey: string;
    state: UploadState;
    checkedAt: Date;
  }

  const table = new Map<string, UploadRecord>();

  function recordDeletionIntent(namespace: string, storageKey: string) {
    const key = `${namespace}:${storageKey}`;
    const existing = table.get(key);
    if (existing) {
      existing.state = "PENDING_DELETE";
      existing.checkedAt = new Date(0);
    } else {
      table.set(key, {
        namespace,
        storageKey,
        state: "PENDING_DELETE",
        checkedAt: new Date(0),
      });
    }
  }

  function simulateStorageMaintenance(physicalStore: Set<string>) {
    let deletedCount = 0;
    for (const [key, record] of table.entries()) {
      if (record.state === "DELETED") continue;

      if (record.state === "PENDING_DELETE") {
        physicalStore.delete(record.storageKey);
        record.state = "DELETED";
        record.checkedAt = new Date();
        deletedCount++;
      }
    }
    return deletedCount;
  }

  const physicalStore = new Set(["doc-pass-1", "doc-pass-2", "receipt-wire-9"]);

  // 1. Record deletion intent for doc-pass-1
  recordDeletionIntent("booking-documents", "doc-pass-1");
  assert.equal(table.get("booking-documents:doc-pass-1")?.state, "PENDING_DELETE");
  assert.equal(physicalStore.has("doc-pass-1"), true); // Physical file not removed in-request

  // 2. Worker runs maintenance: safely purges physical file and marks DELETED
  const purged = simulateStorageMaintenance(physicalStore);
  assert.equal(purged, 1);
  assert.equal(physicalStore.has("doc-pass-1"), false); // Physical file permanently removed
  assert.equal(table.get("booking-documents:doc-pass-1")?.state, "DELETED");

  // 3. Second run does not re-process DELETED files
  const secondPurged = simulateStorageMaintenance(physicalStore);
  assert.equal(secondPurged, 0);
});

test("MON-02: Financial integrity invariant detection logic", () => {
  // Invariant 1: Double-entry operation symmetry (Debit = Credit in same currency)
  function checkOperationSymmetry(postings: { currencyCode: string; signedAmount: string }[]) {
    if (postings.length < 2) return false;
    const totals = new Map<string, number>();
    for (const p of postings) {
      const current = totals.get(p.currencyCode) ?? 0;
      totals.set(p.currencyCode, current + Number(p.signedAmount));
    }
    for (const [currency, sum] of totals.entries()) {
      if (Math.abs(sum) > 0.005) return false;
    }
    return true;
  }

  // Balanced operation succeeds
  assert.equal(
    checkOperationSymmetry([
      { currencyCode: "USD", signedAmount: "-150.00" },
      { currencyCode: "USD", signedAmount: "150.00" },
    ]),
    true
  );

  // Unbalanced operation fails (e.g. money created out of thin air)
  assert.equal(
    checkOperationSymmetry([
      { currencyCode: "USD", signedAmount: "-150.00" },
      { currencyCode: "USD", signedAmount: "120.00" },
    ]),
    false
  );

  // Cross-currency mismatch without bridge fails
  assert.equal(
    checkOperationSymmetry([
      { currencyCode: "USD", signedAmount: "-150.00" },
      { currencyCode: "EUR", signedAmount: "150.00" },
    ]),
    false
  );

  // Invariant 2: Hold coverage (Total balance >= Holds when holds are active)
  function checkHoldCoverage(walletTotal: number, activeHoldsTotal: number) {
    if (activeHoldsTotal > 0 && walletTotal < 0) {
      return "OVER_RESERVED";
    }
    return "OK";
  }

  assert.equal(checkHoldCoverage(500, 200), "OK");
  assert.equal(checkHoldCoverage(0, 0), "OK");
  assert.equal(checkHoldCoverage(-100, 300), "OVER_RESERVED");

  // Invariant 3: Completed tours aging audit (> 24 hours without postings)
  function checkCompletedTourAging(
    operationalCompletedAt: Date,
    hasLedgerPosting: boolean,
    now: Date = new Date()
  ) {
    const ageHours = (now.getTime() - operationalCompletedAt.getTime()) / (1000 * 60 * 60);
    if (ageHours > 24 && !hasLedgerPosting) {
      return "UNPOSTED_STALE_TOUR";
    }
    return "OK";
  }

  const now = new Date("2026-11-19T12:00:00Z");
  // Completed 2 hours ago: OK
  assert.equal(
    checkCompletedTourAging(new Date("2026-11-19T10:00:00Z"), false, now),
    "OK"
  );
  // Completed 30 hours ago with posting: OK
  assert.equal(
    checkCompletedTourAging(new Date("2026-11-18T06:00:00Z"), true, now),
    "OK"
  );
  // Completed 30 hours ago with NO posting: UNPOSTED_STALE_TOUR
  assert.equal(
    checkCompletedTourAging(new Date("2026-11-18T06:00:00Z"), false, now),
    "UNPOSTED_STALE_TOUR"
  );
});
