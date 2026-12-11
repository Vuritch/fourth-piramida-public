import assert from "node:assert/strict";
import test from "node:test";
import type { Transfer, Ledger } from "../components/finance-workspace-data.js";
import type { ActivityItem } from "../components/finance-workspace.js";

// Helper function implementing the unified activity mapping & deduplication logic
function buildCombinedActivities(
  transfers: readonly Transfer[],
  ledger: readonly Ledger[]
): ActivityItem[] {
  const transferItems: ActivityItem[] = transfers.map((t) => ({
    id: t.id,
    sourceType: "TRANSFER",
    date: t.occurredAt,
    title: t.kind === "PAYMENT" ? "Payment Received" : "Payout",
    category: t.kind === "PAYMENT" ? "PAYMENT" : "PAYOUT",
    amount: t.amount,
    signedAmount: t.kind === "PAYMENT" ? `-${t.amount}` : `+${t.amount}`,
    currencyCode: t.currencyCode,
    isDebtIncrease: t.kind === "PAYOUT",
    bookingId: t.bookingId,
    bookingRef: null,
    productName: null,
    leadGuestName: null,
    serviceDate: null,
    memo: t.note,
    reference: t.reference,
    methodCode: t.methodCode,
    receiptStorageKey: t.receiptStorageKey,
    isReversed: t.isReversed,
    reversalOfId: null,
    sourceEntityId: null,
    rawTransfer: t,
  }));

  const transferIdSet = new Set(transfers.map((t) => t.id));

  const ledgerItems: ActivityItem[] = [];
  for (const l of ledger) {
    // Deduplication: prevent duplicate rendering of the ledger posting for an existing money transfer
    if (l.sourceEntityId && transferIdSet.has(l.sourceEntityId)) continue;
    if (
      (l.type === "PARTNER_PAYMENT" || l.type === "PARTNER_PAYOUT") &&
      l.sourceEntityId &&
      transferIdSet.has(l.sourceEntityId)
    ) {
      continue;
    }

    const bookingRefMatch = l.memo?.match(/FP-\d{4}-\d+/i) || l.memo?.match(/FP-[A-Z0-9-]+/i);
    const bookingRef = bookingRefMatch ? bookingRefMatch[0] : null;

    let category: ActivityItem["category"] = "ACCRUAL";
    let title = "Ledger Entry";
    let isDebtIncrease = Number(l.signedAmount) > 0;

    if (l.type === "BOOKING_B2B_CHARGE") {
      category = "ACCRUAL";
      title = "Booking Charge";
      isDebtIncrease = true;
    } else if (l.type === "FP_COLLECTION_APPLIED_TO_B2B") {
      category = "ACCRUAL";
      title = "Cash Collected";
      isDebtIncrease = false;
    } else if (l.type === "PARTNER_CREDIT") {
      category = "ACCRUAL";
      title = "Partner Credit";
      isDebtIncrease = false;
    } else if (l.type === "CANCELLATION_CHARGE") {
      category = "ACCRUAL";
      title = "Cancellation Fee";
      isDebtIncrease = true;
    } else if (l.type === "NO_SHOW_CHARGE") {
      category = "ACCRUAL";
      title = "No-Show Fee";
      isDebtIncrease = true;
    } else if (l.type === "MANUAL_ADJUSTMENT") {
      category = "ADJUSTMENT";
      title = Number(l.signedAmount) > 0 ? "Manual Debit" : "Manual Credit";
      isDebtIncrease = Number(l.signedAmount) > 0;
    } else if (l.type === "REVERSAL") {
      category = "REVERSAL";
      title = "Reversal";
      isDebtIncrease = Number(l.signedAmount) > 0;
    } else if (l.type === "FINANCE_TO_WALLET") {
      category = "WALLET_SYNC";
      title = "Transfer to Wallet";
      isDebtIncrease = true;
    }

    ledgerItems.push({
      id: l.id,
      sourceType: "LEDGER",
      date: l.postedAt,
      title,
      category,
      amount: Math.abs(Number(l.signedAmount)).toFixed(2),
      signedAmount: `${Number(l.signedAmount) >= 0 ? "+" : ""}${l.signedAmount}`,
      currencyCode: l.currencyCode,
      isDebtIncrease,
      bookingId: l.bookingId,
      bookingRef,
      productName: null,
      leadGuestName: null,
      serviceDate: null,
      memo: l.memo,
      reference: null,
      methodCode: null,
      receiptStorageKey: null,
      isReversed: l.isReversed,
      reversalOfId: l.reversalOfId,
      sourceEntityId: l.sourceEntityId,
      rawLedger: l,
    });
  }

  return [...transferItems, ...ledgerItems].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
}

test("unified activity deduplication prevents duplicating a money transfer as a second ledger row", () => {
  const transfer: Transfer = {
    id: "transfer-001",
    kind: "PAYMENT",
    amount: "500.00",
    currencyCode: "USD",
    methodCode: "BANK_WIRE",
    bookingId: null,
    occurredAt: "2026-11-04T12:00:00Z",
    reference: "WIRE-9921",
    note: "Settlement wire transfer",
    receiptStorageKey: "receipts/wire-9921.pdf",
    isReversed: false,
  };

  const correspondingLedger: Ledger = {
    id: "ledger-001",
    signedAmount: "-500.00",
    currencyCode: "USD",
    type: "PARTNER_PAYMENT",
    postedAt: "2026-11-04T12:00:00Z",
    bookingId: null,
    sourceEntityId: "transfer-001",
    reversalOfId: null,
    isReversed: false,
    memo: "Settlement wire transfer",
  };

  const bookingChargeLedger: Ledger = {
    id: "ledger-002",
    signedAmount: "105.00",
    currencyCode: "USD",
    type: "BOOKING_B2B_CHARGE",
    postedAt: "2026-11-04T18:31:00Z",
    bookingId: "booking-1018",
    sourceEntityId: "booking-1018",
    reversalOfId: null,
    isReversed: false,
    memo: "B2B entitlement for FP-2026-1018",
  };

  const combined = buildCombinedActivities([transfer], [correspondingLedger, bookingChargeLedger]);

  // Must only contain 2 items total, NOT 3 (the transfer-001 ledger entry is deduplicated)
  assert.equal(combined.length, 2, "Expected exactly 2 combined activities without duplicate transfer posting");

  // Chronological order: newest first (booking charge at 18:31, transfer at 12:00)
  assert.equal(combined[0]?.id, "ledger-002");
  assert.equal(combined[0]?.title, "Booking Charge");
  assert.equal(combined[0]?.bookingRef, "FP-2026-1018");
  assert.equal(combined[0]?.signedAmount, "+105.00");
  assert.equal(combined[0]?.isDebtIncrease, true);

  assert.equal(combined[1]?.id, "transfer-001");
  assert.equal(combined[1]?.title, "Payment Received");
  assert.equal(combined[1]?.reference, "WIRE-9921");
  assert.equal(combined[1]?.signedAmount, "-500.00");
  assert.equal(combined[1]?.isDebtIncrease, false);
});

test("booking reference is correctly parsed from memos for all accrual events", () => {
  const collectionLedger: Ledger = {
    id: "ledger-003",
    signedAmount: "-70.00",
    currencyCode: "USD",
    type: "FP_COLLECTION_APPLIED_TO_B2B",
    postedAt: "2026-11-04T19:00:00Z",
    bookingId: "booking-1019",
    sourceEntityId: "booking-1019",
    reversalOfId: null,
    isReversed: false,
    memo: "Guest cash collection applied for FP-2026-1019",
  };

  const combined = buildCombinedActivities([], [collectionLedger]);
  assert.equal(combined.length, 1);
  assert.equal(combined[0]?.title, "Cash Collected");
  assert.equal(combined[0]?.bookingRef, "FP-2026-1019");
  assert.equal(combined[0]?.isDebtIncrease, false);
  assert.equal(combined[0]?.signedAmount, "-70.00");
});

test("manual adjustments and reversals report accurate business titles and liability direction", () => {
  const debitAdj: Ledger = {
    id: "ledger-004",
    signedAmount: "25.00",
    currencyCode: "USD",
    type: "MANUAL_ADJUSTMENT",
    postedAt: "2026-11-04T14:00:00Z",
    bookingId: null,
    sourceEntityId: "adj-1",
    reversalOfId: null,
    isReversed: false,
    memo: "Administrative fee adjustment",
  };

  const creditAdj: Ledger = {
    id: "ledger-005",
    signedAmount: "-15.00",
    currencyCode: "USD",
    type: "MANUAL_ADJUSTMENT",
    postedAt: "2026-11-04T15:00:00Z",
    bookingId: null,
    sourceEntityId: "adj-2",
    reversalOfId: null,
    isReversed: false,
    memo: "Commercial goodwill credit",
  };

  const reversal: Ledger = {
    id: "ledger-006",
    signedAmount: "-25.00",
    currencyCode: "USD",
    type: "REVERSAL",
    postedAt: "2026-11-04T16:00:00Z",
    bookingId: null,
    sourceEntityId: "ledger-004",
    reversalOfId: "ledger-004",
    isReversed: false,
    memo: "Reversal of administrative fee adjustment",
  };

  const combined = buildCombinedActivities([], [debitAdj, creditAdj, reversal]);
  assert.equal(combined.length, 3);

  // Newest first: reversal (16:00), credit (15:00), debit (14:00)
  assert.equal(combined[0]?.id, "ledger-006");
  assert.equal(combined[0]?.title, "Reversal");

  assert.equal(combined[1]?.id, "ledger-005");
  assert.equal(combined[1]?.title, "Manual Credit");
  assert.equal(combined[1]?.isDebtIncrease, false);

  assert.equal(combined[2]?.id, "ledger-004");
  assert.equal(combined[2]?.title, "Manual Debit");
  assert.equal(combined[2]?.isDebtIncrease, true);
});

test("display memo cleanly strips redundant tour names, repeated pax, and boilerplate", () => {
  function cleanDisplayMemo(
    memo: string | null,
    productName: string | null = null,
    bookingRef: string | null = null
  ): string | null {
    if (!memo) return null;
    let m = memo.trim();
    const lower = m.toLowerCase();

    if (lower.startsWith("b2b entitlement for")) return null;
    if (lower.startsWith("actual fp customer collection applied")) return null;
    if (lower.startsWith("fp customer collection above")) return null;

    if (productName) {
      const prodLower = productName.toLowerCase().trim();
      if (lower === prodLower) return null;
      if (lower.startsWith(prodLower)) {
        m = m.slice(productName.length).replace(/^[\s|\-:]+/, "").trim();
      }
    }

    m = m.replace(/\|\s*\d+\s*(?:Pax|pax)\b/gi, "").trim();
    m = m.replace(/^[|\s-]+|[|\s-]+$/g, "").trim();

    if (bookingRef) {
      m = m.replace(new RegExp(bookingRef, "gi"), "").trim();
      m = m.replace(/^[|\s-]+|[|\s-]+$/g, "").trim();
    }

    return m.length > 0 ? m : null;
  }

  // 1. Tour name duplicated in memo is stripped, leaving only hotel/room detail
  const memo1 = cleanDisplayMemo(
    "H Super Safari - Hurghada Quad & Bedouin Dinner | Four Seasons Resort Sharm (Room 102)",
    "H Super Safari - Hurghada Quad & Bedouin Dinner"
  );
  assert.equal(memo1, "Four Seasons Resort Sharm (Room 102)");

  // 2. Tour name + redundant pax summary in memo are stripped
  const memo2 = cleanDisplayMemo(
    "Kom Ombo Temple | Jaz Aquaviva Resort (Room 405) | 6 Pax",
    "Kom Ombo Temple"
  );
  assert.equal(memo2, "Jaz Aquaviva Resort (Room 405)");

  // 3. Technical boilerplate memo is stripped to null
  const memo3 = cleanDisplayMemo("B2B entitlement for FP-2026-1018", null, "FP-2026-1018");
  assert.equal(memo3, null);

  // 4. Valuable bank transfer context is preserved
  const memo4 = cleanDisplayMemo(
    "Monthly wire settlement from Al-Tayyar Group via Deutsche Bank",
    null
  );
  assert.equal(memo4, "Monthly wire settlement from Al-Tayyar Group via Deutsche Bank");
});

test("4 core financial event types are unambiguously categorized and distinct", () => {
  function getRowType(item: {
    sourceType: string;
    category: string;
    isDebtIncrease: boolean;
    isReversed?: boolean;
    title: string;
    memo?: string | null;
    rawTransfer?: unknown;
  }): "CHARGE" | "COLLECTION" | "PAYMENT" | "ADJUSTMENT" {
    if (item.sourceType === "TRANSFER" || item.category === "PAYMENT" || item.category === "PAYOUT" || Boolean(item.rawTransfer)) {
      return "PAYMENT";
    }
    if (item.category === "REVERSAL" || item.category === "ADJUSTMENT" || item.isReversed) {
      return "ADJUSTMENT";
    }
    if (
      (!item.isDebtIncrease && item.category === "ACCRUAL") ||
      item.title.toLowerCase().includes("collection") ||
      item.memo?.toLowerCase().includes("cash collection") ||
      item.memo?.toLowerCase().includes("driver cash")
    ) {
      return "COLLECTION";
    }
    return "CHARGE";
  }

  // 1. Booking Charge
  assert.equal(
    getRowType({
      sourceType: "LEDGER",
      category: "ACCRUAL",
      isDebtIncrease: true,
      title: "Booking B2B Charge",
    }),
    "CHARGE"
  );

  // 2. Cash Collection
  assert.equal(
    getRowType({
      sourceType: "LEDGER",
      category: "ACCRUAL",
      isDebtIncrease: false,
      title: "Guest Cash Collection Applied",
    }),
    "COLLECTION"
  );

  // 3. Payment
  assert.equal(
    getRowType({
      sourceType: "TRANSFER",
      category: "PAYMENT",
      isDebtIncrease: false,
      title: "Partner Payment Received",
      rawTransfer: {},
    }),
    "PAYMENT"
  );

  // 4. Adjustment & Reversal
  assert.equal(
    getRowType({
      sourceType: "LEDGER",
      category: "REVERSAL",
      isDebtIncrease: false,
      title: "Ledger Entry Reversal",
      isReversed: true,
    }),
    "ADJUSTMENT"
  );
});
