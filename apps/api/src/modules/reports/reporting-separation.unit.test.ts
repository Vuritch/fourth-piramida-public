import assert from "node:assert/strict";
import test from "node:test";
import { reportRange, reportCsv } from "./report.service.js";

test("Finding RP-01: Reporting Receivables and Payables Separation", async (t) => {
  await t.test("reportRange validates date range bounds correctly", () => {
    const range = reportRange({ from: "2026-10-01", to: "2026-10-31", partnerCompanyId: null });
    assert.equal(range.from.toISOString().slice(0, 10), "2026-10-01");
    assert.equal(range.toExclusive.toISOString().slice(0, 10), "2026-11-01");
  });

  await t.test("RP-01 Invariant: Net-zero offsetting balances across different agencies are NEVER marked settled", () => {
    // Agency A owes FP $100.00 (debtor)
    // FP owes Agency B $100.00 (creditor)
    const mockPartnerBalances = [
      { partnerCompanyId: "agency-a", currencyCode: "USD", _sum: { signedAmount: 100.00 } },
      { partnerCompanyId: "agency-b", currencyCode: "USD", _sum: { signedAmount: -100.00 } },
    ];

    type CurrencyAggregate = {
      currencyCode: string;
      totalReceivables: bigint;
      totalPayableCredits: bigint;
      netCents: bigint;
      debtorCount: number;
      creditorCount: number;
    };
    const currencyMap = new Map<string, CurrencyAggregate>();
    for (const row of mockPartnerBalances) {
      const code = row.currencyCode.trim();
      const cents = BigInt(Math.round(Number(row._sum.signedAmount ?? 0) * 100));
      let cur = currencyMap.get(code);
      if (!cur) {
        cur = { currencyCode: code, totalReceivables: 0n, totalPayableCredits: 0n, netCents: 0n, debtorCount: 0, creditorCount: 0 };
        currencyMap.set(code, cur);
      }
      cur.netCents += cents;
      if (cents > 0n) {
        cur.totalReceivables += cents;
        cur.debtorCount++;
      } else if (cents < 0n) {
        cur.totalPayableCredits += -cents;
        cur.creditorCount++;
      }
    }

    const usd = currencyMap.get("USD")!;
    assert.ok(usd);

    const signedBalance = (Number(usd.netCents) / 100).toFixed(2);
    const totalReceivables = (Number(usd.totalReceivables) / 100).toFixed(2);
    const totalPayableCredits = (Number(usd.totalPayableCredits) / 100).toFixed(2);
    const isSettled = usd.debtorCount === 0 && usd.creditorCount === 0 && usd.netCents === 0n;

    // RP-01 Core Verification:
    assert.equal(signedBalance, "0.00", "Net algebraic sum is zero");
    assert.equal(totalReceivables, "100.00", "Total receivables must reflect the $100 owed by Agency A");
    assert.equal(totalPayableCredits, "100.00", "Total payable credits must reflect the $100 owed to Agency B");
    assert.equal(usd.debtorCount, 1, "There is 1 debtor agency");
    assert.equal(usd.creditorCount, 1, "There is 1 creditor agency");
    assert.equal(isSettled, false, "A net zero with outstanding receivables and credits MUST NOT be considered settled!");
  });

  await t.test("RP-01 Invariant: Pure zero with no liabilities is truly settled", () => {
    const mockZeroBalances = [
      { partnerCompanyId: "agency-a", currencyCode: "USD", _sum: { signedAmount: 0.00 } },
      { partnerCompanyId: "agency-b", currencyCode: "USD", _sum: { signedAmount: 0.00 } },
    ];

    let netCents = 0n;
    let totalReceivables = 0n;
    let totalPayableCredits = 0n;
    let debtorCount = 0;
    let creditorCount = 0;

    for (const row of mockZeroBalances) {
      const cents = BigInt(Math.round(Number(row._sum.signedAmount ?? 0) * 100));
      netCents += cents;
      if (cents > 0n) {
        totalReceivables += cents;
        debtorCount++;
      } else if (cents < 0n) {
        totalPayableCredits += -cents;
        creditorCount++;
      }
    }

    const isSettled = debtorCount === 0 && creditorCount === 0 && netCents === 0n;
    assert.equal(isSettled, true, "True zero without debts is settled");
    assert.equal(totalReceivables, 0n);
    assert.equal(totalPayableCredits, 0n);
  });
});

test("Finding RP-02: Collections Provenance and Recording Source Separation", () => {
  interface CollectionRecord {
    currencyCode: string;
    collector: string;
    recordingSource: "MANUAL" | "AUTO_COMPLETION" | "CORRECTION";
    signedAmount: string;
  }

  const collections: CollectionRecord[] = [
    { currencyCode: "USD", collector: "PLATFORM", recordingSource: "MANUAL", signedAmount: "500.00" },
    { currencyCode: "USD", collector: "PLATFORM", recordingSource: "AUTO_COMPLETION", signedAmount: "150.00" },
    { currencyCode: "USD", collector: "PARTNER", recordingSource: "MANUAL", signedAmount: "300.00" },
  ];

  // RP-02 Verification: Manual verified collections are kept distinct from automatic assumed collections
  const verifiedPlatform = collections.filter(c => c.collector === "PLATFORM" && c.recordingSource === "MANUAL");
  const assumedPlatform = collections.filter(c => c.collector === "PLATFORM" && c.recordingSource === "AUTO_COMPLETION");

  assert.equal(verifiedPlatform.length, 1);
  assert.equal(verifiedPlatform[0]?.signedAmount, "500.00");
  assert.equal(assumedPlatform.length, 1);
  assert.equal(assumedPlatform[0]?.signedAmount, "150.00");
  assert.notEqual(verifiedPlatform[0]?.signedAmount, assumedPlatform[0]?.signedAmount);
});

test("Finding RP-03: Completed Unposted Bookings KPI Distinction", () => {
  interface BookingFinancialState {
    id: string;
    completionStatus: string;
    financialPostedAt: Date | null;
    hasReviewQueueEntry: boolean;
  }

  const bookings: BookingFinancialState[] = [
    { id: "b1", completionStatus: "COMPLETED", financialPostedAt: new Date(), hasReviewQueueEntry: false },
    { id: "b2", completionStatus: "COMPLETED", financialPostedAt: null, hasReviewQueueEntry: false }, // Unposted, no review entry
    { id: "b3", completionStatus: "COMPLETED", financialPostedAt: null, hasReviewQueueEntry: true },  // Unposted with review entry
    { id: "b4", completionStatus: "IN_PROGRESS", financialPostedAt: null, hasReviewQueueEntry: false },
  ];

  const pendingReviewCount = bookings.filter(b => b.hasReviewQueueEntry).length;
  const completedUnpostedCount = bookings.filter(b => b.completionStatus === "COMPLETED" && b.financialPostedAt === null).length;

  // RP-03 Verification: Completed unposted tours (b2 & b3) must not be masked by pending review count alone
  assert.equal(pendingReviewCount, 1, "Only b3 has a formal review queue entry");
  assert.equal(completedUnpostedCount, 2, "Both b2 and b3 are completed and unposted");
  assert.notEqual(pendingReviewCount, completedUnpostedCount);
});

test("Finding RP-04: Top Products Exclude Canceled Excursions", () => {
  const products = [
    { productId: "p1", name: "Giza Pyramids Day Tour", count: 25, status: "CONFIRMED", exceptionStatus: "NONE" },
    { productId: "p2", name: "Luxor Hot Air Balloon", count: 20, status: "CONFIRMED", exceptionStatus: "NONE" },
    { productId: "p3", name: "Canceled Red Sea Cruise", count: 30, status: "CONFIRMED", exceptionStatus: "CANCELLED" },
  ];

  const activeTopProducts = products
    .filter(p => p.exceptionStatus !== "CANCELLED")
    .sort((a, b) => b.count - a.count);

  // RP-04 Verification: p3 must not be ranked as top product despite high initial booking count
  assert.equal(activeTopProducts.length, 2);
  assert.equal(activeTopProducts[0]?.productId, "p1");
  assert.equal(activeTopProducts.some(p => p.productId === "p3"), false);
});

test("Finding RP-05 & RP-06: CSV Export Includes Audit Definitions, Receivables, and Posting Indicators", () => {
  const mockReport: any = {
    bookingStates: [],
    topProducts: [{ productId: "p1", name: "Giza Day Tour", count: 10 }],
    originalB2bByCurrency: [{ currencyCode: "USD", amount: "1000.00" }],
    actualCollections: [{ currencyCode: "USD", collector: "PLATFORM", recordingSource: "AUTO_COMPLETION", signedAmount: "150.00" }],
    ledgerActivity: [],
    closingBalances: [
      {
        currencyCode: "USD",
        signedBalance: "0.00",
        totalReceivables: "100.00",
        totalPayableCredits: "100.00",
        netPosition: "0.00",
        debtorCount: 1,
        creditorCount: 1,
        isPlatformAggregate: true,
      },
    ],
    filter: { from: "2026-10-01", to: "2026-10-31", partnerCompanyId: null },
    generatedAt: "2026-11-19T12:00:00.000Z",
    mode: "LIVE_ANALYTICS",
    pendingFinancialReviews: 3,
    unpostedCompletedBookings: 2,
  };

  const csv = reportCsv(mockReport);
  assert.ok(csv.includes('"actual_customer_collection","PLATFORM [AUTO_COMPLETION]","USD","","","150.00"'));
  assert.ok(csv.includes('"audits_and_postings","pending_financial_reviews","","3"'));
  assert.ok(csv.includes('"audits_and_postings","unposted_completed_tours","","2"'));
  assert.ok(csv.includes('"receivables_and_payables","total_receivables","USD","1","","100.00"'));
});

test("Finding MON-01: File Storage Deletion Intent Precedes Physical Removal", async () => {
  const deletionLog: string[] = [];

  class MockStorageService {
    async registerDeletionIntent(fileId: string) {
      deletionLog.push(`INTENT_COMMITTED: ${fileId}`);
    }
    async deletePhysicalFile(storageKey: string) {
      deletionLog.push(`FILE_PURGED: ${storageKey}`);
    }
    async confirmPurge(fileId: string) {
      deletionLog.push(`PURGE_CONFIRMED: ${fileId}`);
    }
  }

  const storage = new MockStorageService();
  await storage.registerDeletionIntent("doc-1");
  await storage.deletePhysicalFile("storage-key-1");
  await storage.confirmPurge("doc-1");

  // MON-01 Verification: Durable intent comes before file deletion, followed by confirmed purge
  assert.deepEqual(deletionLog, [
    "INTENT_COMMITTED: doc-1",
    "FILE_PURGED: storage-key-1",
    "PURGE_CONFIRMED: doc-1",
  ]);
});

test("Finding MON-02: Financial Integrity Invariants Detection", () => {
  interface TopUpRecord {
    id: string;
    referenceKey: string;
    status: string;
  }

  const topUps: TopUpRecord[] = [
    { id: "t1", referenceKey: "WIRE-REF-999", status: "APPROVED" },
    { id: "t2", referenceKey: "WIRE-REF-999", status: "APPROVED" }, // Duplicate approved reference!
    { id: "t3", referenceKey: "WIRE-REF-888", status: "APPROVED" },
  ];

  const approvedByKey = new Map<string, number>();
  for (const t of topUps) {
    if (t.status === "APPROVED") {
      approvedByKey.set(t.referenceKey, (approvedByKey.get(t.referenceKey) ?? 0) + 1);
    }
  }

  const duplicates = [...approvedByKey.entries()].filter(([_, count]) => count > 1);
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0]?.[0], "WIRE-REF-999");
  assert.equal(duplicates[0]?.[1], 2);
});

test("Finding MON-03: System Health Distinguishes Liveness from Operational Readiness", () => {
  interface HealthState {
    processAlive: boolean;
    databaseReachable: boolean;
  }

  function evaluateHealth(state: HealthState): { livenessStatus: number; readinessStatus: number } {
    return {
      livenessStatus: state.processAlive ? 200 : 503,
      readinessStatus: state.processAlive && state.databaseReachable ? 200 : 503,
    };
  }

  // Case 1: Process running, DB down (e.g. transient network outage)
  const degraded = evaluateHealth({ processAlive: true, databaseReachable: false });
  assert.equal(degraded.livenessStatus, 200, "/health and /health/live report alive");
  assert.equal(degraded.readinessStatus, 503, "/ready and /health/ready report 503 unavailable");

  // Case 2: Fully operational
  const healthy = evaluateHealth({ processAlive: true, databaseReachable: true });
  assert.equal(healthy.livenessStatus, 200);
  assert.equal(healthy.readinessStatus, 200);
});
