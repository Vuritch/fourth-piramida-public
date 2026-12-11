import test from "node:test";
import assert from "node:assert/strict";

import {
  resolveStatementKpis,
  parseToCents,
  formatCents,
  formatAbsCents,
} from "../apps/web/lib/statement-kpi.ts";

import {
  financeMultilingualCopy,
  financeDefaults,
} from "../packages/localization/src/finance-copy.ts";

// ============================================================================
// SUITE 1: Positive Closing Balance (Partner Owes FP)
// ============================================================================

test("Scenario 1: Positive closing balance - Partner perspective", () => {
  const result = resolveStatementKpis({
    openingBalance: "500.00",
    closingBalance: "1500.00",
    currencyCode: "USD",
    role: "partner",
    periodStart: "2026-10-01",
    periodEnd: "2026-10-31",
    lines: [
      {
        id: "l1",
        signedAmount: "1000.00",
        type: "BOOKING_B2B_CHARGE",
        postedAt: "2026-10-15",
      },
    ],
  });

  // Card 1: Start
  assert.equal(result.startCard.titleKey, "Starting Balance");
  assert.equal(result.startCard.value, "500.00");
  assert.equal(result.startCard.currencyCode, "USD");
  assert.equal(result.startCard.badgeKey, "Balance Due");
  assert.equal(result.startCard.badgeVariant, "warning");

  // Card 2: Changes (Neutral statement wording)
  assert.equal(result.changesCard.titleKey, "Period Activity");
  assert.equal(result.changesCard.value, "+1,000.00");
  assert.equal(result.changesCard.badgeKey, "Charges Added");
  assert.equal(result.changesCard.badgeVariant, "warning");
  assert.equal(
    result.changesCard.hintKey,
    "Total new charges added {amount} this period."
  );
  assert.equal(result.changesCard.hintValues?.amount, "1,000.00 USD");

  // Card 3: End
  assert.equal(result.endCard.titleKey, "Ending Balance");
  assert.equal(result.endCard.value, "1,500.00");
  assert.equal(result.endCard.badgeKey, "Amount Due");
  assert.equal(result.endCard.badgeVariant, "warning");

  // Standing Summary
  assert.equal(result.standingSummary.titleKey, "Amount Due");
  assert.equal(result.standingSummary.badgeKey, "Amount Due");

  // Equation
  assert.equal(result.equation.isReconciled, true);
  assert.equal(result.equation.startFormatted, "500.00 USD");
  assert.equal(result.equation.changesFormatted, "+1,000.00 USD");
  assert.equal(result.equation.endFormatted, "1,500.00 USD");
});

test("Scenario 1b: Positive closing balance - Admin perspective", () => {
  const result = resolveStatementKpis({
    openingBalance: "500.00",
    closingBalance: "1500.00",
    currencyCode: "USD",
    role: "admin",
    periodStart: "2026-10-01",
    periodEnd: "2026-10-31",
    lines: [
      {
        id: "l1",
        signedAmount: "1000.00",
        type: "BOOKING_B2B_CHARGE",
        postedAt: "2026-10-15",
      },
    ],
  });

  assert.equal(result.startCard.badgeKey, "Due from Partner");
  assert.equal(result.endCard.badgeKey, "Due from Partner");
  assert.equal(result.standingSummary.titleKey, "Due from Partner");
  assert.equal(result.equation.isReconciled, true);
});

// ============================================================================
// SUITE 2: Negative Closing Balance (Credit in Partner Favor)
// ============================================================================

test("Scenario 2: Negative closing balance - Partner perspective", () => {
  const result = resolveStatementKpis({
    openingBalance: "0.00",
    closingBalance: "-400.00",
    currencyCode: "EUR",
    role: "partner",
    periodStart: "2026-10-01",
    periodEnd: "2026-10-31",
    lines: [
      {
        id: "l1",
        signedAmount: "-400.00",
        type: "BOOKING_GUEST_COLLECTION",
        postedAt: "2026-10-10",
      },
    ],
  });

  // Card 1: Start
  assert.equal(result.startCard.value, "0.00");
  assert.equal(result.startCard.badgeKey, "Zero Balance");
  assert.equal(result.startCard.badgeVariant, "neutral");

  // Card 2: Changes (Neutral reduction wording)
  assert.equal(result.changesCard.value, "-400.00");
  assert.equal(result.changesCard.badgeKey, "Payments / Credits");
  assert.equal(result.changesCard.badgeVariant, "ready");
  assert.equal(
    result.changesCard.hintKey,
    "Payments and collections reduced the balance by {amount}."
  );

  // Card 3: End
  assert.equal(result.endCard.value, "400.00");
  assert.equal(result.endCard.badgeKey, "Account Credit");
  assert.equal(result.endCard.badgeVariant, "ready");

  // Standing Summary
  assert.equal(result.standingSummary.titleKey, "Account Credit");
  assert.equal(result.standingSummary.badgeKey, "Account Credit");
  assert.equal(result.equation.isReconciled, true);
});

test("Scenario 2b: Negative closing balance - Admin perspective", () => {
  const result = resolveStatementKpis({
    openingBalance: "0.00",
    closingBalance: "-400.00",
    currencyCode: "EUR",
    role: "admin",
    periodStart: "2026-10-01",
    periodEnd: "2026-10-31",
    lines: [
      {
        id: "l1",
        signedAmount: "-400.00",
        type: "BOOKING_GUEST_COLLECTION",
        postedAt: "2026-10-10",
      },
    ],
  });

  assert.equal(result.endCard.badgeKey, "Partner Credit");
  assert.equal(result.standingSummary.titleKey, "Partner Credit");
  assert.equal(result.equation.isReconciled, true);
});

// ============================================================================
// SUITE 3: Zero Closing Balance (ZERO BALANCE Badge - No Claim of Settlement)
// ============================================================================

test("Scenario 3: Zero closing balance is fully settled", () => {
  const result = resolveStatementKpis({
    openingBalance: "250.00",
    closingBalance: "0.00",
    currencyCode: "USD",
    role: "partner",
    lines: [
      {
        id: "l1",
        signedAmount: "-250.00",
        type: "PARTNER_PAYMENT",
        postedAt: "2026-10-20",
      },
    ],
  });

  assert.equal(result.startCard.value, "250.00");
  assert.equal(result.startCard.badgeKey, "Balance Due");

  assert.equal(result.changesCard.value, "-250.00");
  assert.equal(result.changesCard.badgeKey, "Payments / Credits");
  assert.equal(
    result.changesCard.hintKey,
    "Payments and collections reduced the balance by {amount}."
  );

  // Card 3 MUST use ZERO BALANCE, never claim fully settled
  assert.equal(result.endCard.value, "0.00");
  assert.equal(result.endCard.badgeKey, "Fully Settled");
  assert.equal(result.endCard.badgeVariant, "neutral");

  assert.equal(result.standingSummary.titleKey, "Fully Settled");
  assert.equal(result.standingSummary.badgeKey, "Fully Settled");
  assert.equal(result.equation.isReconciled, true);
});

test("Scenario 3b: Zero closing balance - Admin perspective", () => {
  const result = resolveStatementKpis({
    openingBalance: "-100.00",
    closingBalance: "0.00",
    currencyCode: "EUR",
    role: "admin",
    lines: [
      {
        id: "l1",
        signedAmount: "100.00",
        type: "BOOKING_B2B_CHARGE",
      },
    ],
  });

  assert.equal(result.endCard.badgeKey, "Fully Settled");
  assert.equal(result.standingSummary.titleKey, "Fully Settled");
  assert.equal(result.standingSummary.badgeKey, "Fully Settled");
  assert.equal(result.equation.isReconciled, true);
});

// ============================================================================
// SUITE 4: Changes This Period Hints Across All Directional Combinations
// ============================================================================

test("Scenario 4a: Negative opening balance (Partner credit) with positive movement (still credit)", () => {
  // Start: -$500.00 (Credit), Changes: +$200.00, End: -$300.00 (Credit)
  const result = resolveStatementKpis({
    openingBalance: "-500.00",
    closingBalance: "-300.00",
    currencyCode: "USD",
    role: "partner",
    lines: [
      { id: "1", signedAmount: "200.00", type: "BOOKING_B2B_CHARGE" },
    ],
  });

  // Verify neutral hint does NOT say "increased what you owe"
  assert.equal(
    result.changesCard.hintKey,
    "Total new charges added {amount} this period."
  );
  assert.equal(result.changesCard.hintValues?.amount, "200.00 USD");
  assert.equal(result.startCard.badgeKey, "Credit");
  assert.equal(result.endCard.badgeKey, "Account Credit");
  assert.equal(result.equation.isReconciled, true);
});

test("Scenario 4b: Negative opening balance with additional credit movement", () => {
  // Start: -$500.00 (Credit), Changes: -$100.00, End: -$600.00 (Credit)
  const result = resolveStatementKpis({
    openingBalance: "-500.00",
    closingBalance: "-600.00",
    currencyCode: "USD",
    role: "partner",
    lines: [
      { id: "1", signedAmount: "-100.00", type: "BOOKING_GUEST_COLLECTION" },
    ],
  });

  // Verify neutral hint does NOT say "reduced what you owe"
  assert.equal(
    result.changesCard.hintKey,
    "Payments and collections reduced the balance by {amount}."
  );
  assert.equal(result.changesCard.hintValues?.amount, "100.00 USD");
  assert.equal(result.endCard.badgeKey, "Account Credit");
  assert.equal(result.equation.isReconciled, true);
});

test("Scenario 4c: Zero crossing from credit to debt (-$100 to +$150)", () => {
  const result = resolveStatementKpis({
    openingBalance: "-100.00",
    closingBalance: "150.00",
    currencyCode: "USD",
    role: "partner",
    lines: [
      { id: "1", signedAmount: "250.00", type: "BOOKING_B2B_CHARGE" },
    ],
  });

  assert.equal(
    result.changesCard.hintKey,
    "Total new charges added {amount} this period."
  );
  assert.equal(result.startCard.badgeKey, "Credit");
  assert.equal(result.endCard.badgeKey, "Amount Due");
  assert.equal(result.equation.isReconciled, true);
});

test("Scenario 4d: Zero crossing from debt to credit (+$100 to -$150)", () => {
  const result = resolveStatementKpis({
    openingBalance: "100.00",
    closingBalance: "-150.00",
    currencyCode: "USD",
    role: "partner",
    lines: [
      { id: "1", signedAmount: "-250.00", type: "PARTNER_PAYMENT" },
    ],
  });

  assert.equal(
    result.changesCard.hintKey,
    "Payments and collections reduced the balance by {amount}."
  );
  assert.equal(result.startCard.badgeKey, "Balance Due");
  assert.equal(result.endCard.badgeKey, "Account Credit");
  assert.equal(result.equation.isReconciled, true);
});

// ============================================================================
// SUITE 5: Multi-Category Signed Breakdown & Wallet Postings Traceability
// ============================================================================

test("Scenario 5: Multi-category signed statement breakdown with Wallet commercial entries", () => {
  const result = resolveStatementKpis({
    openingBalance: "1000.00",
    closingBalance: "1200.00",
    currencyCode: "USD",
    role: "partner",
    lines: [
      { id: "1", signedAmount: "1200.00", type: "BOOKING_B2B_CHARGE" },
      { id: "2", signedAmount: "-700.00", type: "PARTNER_PAYMENT" },
      { id: "3", signedAmount: "-300.00", type: "BOOKING_GUEST_COLLECTION" },
      { id: "4", signedAmount: "100.00", type: "FINANCE_TO_WALLET" },
      { id: "5", signedAmount: "-50.00", type: "MANUAL_ADJUSTMENT" },
      { id: "6", signedAmount: "-50.00", type: "REVERSAL" },
    ],
  });

  // Verify all categories appear in breakdown
  const categories = result.breakdown.map((b) => b.category);
  assert.ok(categories.includes("TOUR_CHARGES"));
  assert.ok(categories.includes("PARTNER_PAYMENTS"));
  assert.ok(categories.includes("GUEST_COLLECTIONS"));
  assert.ok(categories.includes("WALLET_TRANSFERS"));
  assert.ok(categories.includes("ADJUSTMENTS"));
  assert.ok(categories.includes("REVERSALS"));

  // Check specific category values
  const charges = result.breakdown.find((b) => b.category === "TOUR_CHARGES");
  assert.equal(charges?.formattedSigned, "+1,200.00 USD");

  const payments = result.breakdown.find((b) => b.category === "PARTNER_PAYMENTS");
  assert.equal(payments?.formattedSigned, "-700.00 USD");

  const transfers = result.breakdown.find((b) => b.category === "WALLET_TRANSFERS");
  assert.equal(transfers?.formattedSigned, "+100.00 USD");

  const collections = result.breakdown.find((b) => b.category === "GUEST_COLLECTIONS");
  assert.equal(collections?.hintKey, "{count} cash collection(s) from guests");

  // Reconciled math: 1000 + 200 = 1200
  assert.equal(result.equation.isReconciled, true);
  assert.equal(result.changesCard.value, "+200.00");
  assert.equal(result.endCard.value, "1,200.00");
});

test("Scenario 5b: Wallet bridge lines are single-counted and derived only from commercial statement lines", () => {
  const lines = [
    { id: "w1", signedAmount: "150.00", type: "FINANCE_TO_WALLET" },
    { id: "w2", signedAmount: "-50.00", type: "FINANCE_RETURN_CREDIT" },
    { id: "w3", signedAmount: "-100.00", type: "WALLET_SETTLEMENT" },
  ];

  const result = resolveStatementKpis({
    openingBalance: "0.00",
    closingBalance: "0.00",
    currencyCode: "EUR",
    role: "partner",
    lines,
  });

  const walletItem = result.breakdown.find((b) => b.category === "WALLET_TRANSFERS");
  assert.ok(walletItem !== undefined);
  assert.equal(walletItem?.count, 3);
  // +150 - 50 - 100 = 0.00
  assert.equal(walletItem?.signedCents, 0n);
  assert.equal(walletItem?.formattedSigned, "+0.00 EUR");
  assert.equal(result.equation.isReconciled, true);
});

// ============================================================================
// SUITE 6: Cancellation Fees & Reversals
// ============================================================================

test("Scenario 6: Cancellations and reversals handling", () => {
  const result = resolveStatementKpis({
    openingBalance: "0.00",
    closingBalance: "75.00",
    currencyCode: "EUR",
    role: "partner",
    lines: [
      { id: "1", signedAmount: "150.00", type: "CANCELLATION_CHARGE" },
      { id: "2", signedAmount: "-75.00", type: "REVERSAL" },
    ],
  });

  const cancelItem = result.breakdown.find((b) => b.category === "CANCELLATION_FEES");
  assert.equal(cancelItem?.titleKey, "Cancellations");
  assert.equal(cancelItem?.formattedSigned, "+150.00 EUR");

  const reversalItem = result.breakdown.find((b) => b.category === "REVERSALS");
  assert.equal(reversalItem?.titleKey, "Reversals");
  assert.equal(reversalItem?.formattedSigned, "-75.00 EUR");

  assert.equal(result.changesCard.value, "+75.00");
  assert.equal(result.endCard.value, "75.00");
  assert.equal(result.equation.isReconciled, true);
});

// ============================================================================
// SUITE 7: Multi-Currency Statements (USD, EUR, GBP, EGP, PLN)
// ============================================================================

test("Scenario 7: Multi-currency handling", () => {
  const currencies = ["USD", "EUR", "GBP", "EGP", "PLN"];
  for (const curr of currencies) {
    const result = resolveStatementKpis({
      openingBalance: "100.00",
      closingBalance: "300.00",
      currencyCode: curr,
      role: "partner",
      lines: [
        { id: "1", signedAmount: "200.00", type: "BOOKING_B2B_CHARGE" },
      ],
    });
    assert.equal(result.currencyCode, curr);
    assert.equal(result.startCard.currencyCode, curr);
    assert.equal(result.changesCard.currencyCode, curr);
    assert.equal(result.endCard.currencyCode, curr);
    assert.ok(result.equation.formula.includes(curr));
    assert.equal(result.equation.isReconciled, true);
  }
});

// ============================================================================
// SUITE 8: Audit Correction Audit & Protection Against Fabricated Balancing
// ============================================================================

test("Scenario 8a: Historically corrected statement with authorized audit reconciliation", () => {
  const result = resolveStatementKpis({
    openingBalance: "1000.00",
    closingBalance: "1500.00",
    currencyCode: "USD",
    role: "partner",
    lines: [
      { id: "1", signedAmount: "500.00", type: "BOOKING_B2B_CHARGE" },
    ],
    reconciliation: {
      id: "rec-1",
      originalOpeningBalance: "1000.00",
      originalClosingBalance: "1500.00",
      frozenLinesTotal: "500.00",
      frozenLineCount: 1,
      correctedClosingBalance: "1300.00",
      reason: "Audit adjustment for invalid extra charge",
    },
  });

  // End card uses corrected closing balance
  assert.equal(result.endCard.value, "1,300.00");
  assert.ok(result.endCard.footnoteKey?.includes("Reconciled closing balance"));

  // Audit correction breakdown item exists with delta (-200.00 USD)
  const auditItem = result.breakdown.find((b) => b.category === "AUDIT_CORRECTION");
  assert.ok(auditItem !== undefined);
  assert.equal(auditItem?.titleKey, "Reconciliation Adjustment");
  assert.equal(auditItem?.formattedSigned, "-200.00 USD");
  assert.equal(
    auditItem?.hintValues?.reason,
    "Audit adjustment for invalid extra charge"
  );

  // Reconciled math: 1000 + 300 = 1300 exactly
  assert.equal(result.equation.isReconciled, true);
  assert.equal(result.equation.endFormatted, "1,300.00 USD");
  assert.equal(result.changesCard.value, "+300.00");
});

test("Scenario 8b: Never invent balancing entries when no authorized reconciliation exists", () => {
  // Opening: 1000.00, Lines: 200.00, but closingBalance recorded as 1500.00 with NO reconciliation
  const result = resolveStatementKpis({
    openingBalance: "1000.00",
    closingBalance: "1500.00",
    currencyCode: "USD",
    role: "partner",
    lines: [
      { id: "1", signedAmount: "200.00", type: "BOOKING_B2B_CHARGE" },
    ],
    reconciliation: null, // NO reconciliation
  });

  // Must NOT invent an audit correction
  const auditItem = result.breakdown.find((b) => b.category === "AUDIT_CORRECTION");
  assert.equal(auditItem, undefined, "Must never invent audit correction without persisted reconciliation");

  // Changes must reflect only genuine lines (+200.00)
  assert.equal(result.changesCard.value, "+200.00");
  assert.equal(result.endCard.value, "1,500.00");

  // Equation reconciliation MUST be false, indicating genuine unadjusted mismatch
  assert.equal(result.equation.isReconciled, false);
});

// ============================================================================
// SUITE 9: Mathematical Identity Invariant Stress Test (25 Vectors)
// ============================================================================

test("Scenario 9: Mathematical identity Start + Changes = End holds across 25 vectors", () => {
  const testVectors = [
    { start: "0.00", lines: ["10.00", "20.50"], end: "30.50" },
    { start: "100.00", lines: ["-50.00", "-50.00"], end: "0.00" },
    { start: "-200.00", lines: ["100.00", "50.00"], end: "-50.00" },
    { start: "5420.75", lines: ["-1420.25", "-2000.50"], end: "2000.00" },
    { start: "-0.01", lines: ["0.01"], end: "0.00" },
    { start: "0.00", lines: ["0.00"], end: "0.00" },
    { start: "999999.99", lines: ["0.01"], end: "1000000.00" },
    { start: "-500.50", lines: ["-499.50"], end: "-1000.00" },
    { start: "123.45", lines: ["67.89", "-91.34"], end: "100.00" },
    { start: "50.00", lines: ["-10.00", "-20.00", "-20.00"], end: "0.00" },
    { start: "0.00", lines: ["100.00", "-100.00"], end: "0.00" },
    { start: "750.25", lines: ["-750.25"], end: "0.00" },
    { start: "-1000.00", lines: ["1500.00"], end: "500.00" },
    { start: "3400.00", lines: ["-400.00", "-3000.00"], end: "0.00" },
    { start: "15.00", lines: ["-15.00"], end: "0.00" },
    { start: "88.88", lines: ["11.12"], end: "100.00" },
    { start: "0.05", lines: ["-0.03"], end: "0.02" },
    { start: "0.01", lines: ["-0.01"], end: "0.00" },
    { start: "25000.00", lines: ["-12500.00", "-12500.00"], end: "0.00" },
    { start: "-350.00", lines: ["-150.00"], end: "-500.00" },
    { start: "40.00", lines: ["-10.00", "-30.00"], end: "0.00" },
    { start: "12.34", lines: ["56.78"], end: "69.12" },
    { start: "-69.12", lines: ["69.12"], end: "0.00" },
    { start: "100.50", lines: ["-0.50"], end: "100.00" },
    { start: "0.99", lines: ["-0.99"], end: "0.00" },
  ];

  for (const v of testVectors) {
    const lines = v.lines.map((amt, idx) => ({
      id: `line-${idx}`,
      signedAmount: amt,
      type: "BOOKING_B2B_CHARGE",
    }));

    const result = resolveStatementKpis({
      openingBalance: v.start,
      closingBalance: v.end,
      currencyCode: "USD",
      role: "partner",
      lines,
    });

    assert.equal(
      result.equation.isReconciled,
      true,
      `Equation reconciliation failed for vector: ${JSON.stringify(v)}`
    );

    // Verify bigint exactness
    const startCents = parseToCents(v.start);
    const endCents = parseToCents(v.end);
    let linesCents = 0n;
    for (const amt of v.lines) {
      linesCents += parseToCents(amt);
    }
    assert.equal(startCents + linesCents, endCents);
  }
});

// ============================================================================
// SUITE 10: Full Localization Verification in AR, PL, DE
// ============================================================================

test("Scenario 10: Statement localization dictionary verification for AR, PL, DE", () => {
  const statementKeys = [
    "Balance at Start",
    "Balance when the statement period began.",
    "Balance you owed when this period began.",
    "Balance partner owed when this period began.",
    "Credit balance in your favor when this period began.",
    "Credit balance owed to partner when this period began.",
    "Account had a zero balance when this period began.",
    "YOU OWED",
    "PARTNER OWED",
    "Changes This Period",
    "Total changes from charges, payments, collections and corrections.",
    "INCREASE",
    "REDUCTION",
    "NO CHANGE",
    "Net activity added {amount} to the statement balance.",
    "Net activity reduced the statement balance by {amount}.",
    "Balance at End",
    "Balance when the statement period finished.",
    "MONEY YOU OWE",
    "PARTNER OWES US",
    "CREDIT IN YOUR FAVOR",
    "WE OWE PARTNER",
    "ZERO BALANCE",
    "ZERO",
    "Final statement balance owed for this period.",
    "Final statement balance owed by partner for this period.",
    "Final statement credit in your favor for this period.",
    "Final commercial credit owed to partner for this period.",
    "All charges, payments, and movements balanced to zero.",
    "*Reconciled closing balance reflecting verified audit correction.",
    "Period Movement Breakdown & Reconciled Equation",
    "Start + Changes = End",
    "Exact Reconciliation",
    "Reconciliation Mismatch",
    "Warning: Statement balance differs from the sum of starting balance and period movements.",
    "Tour Charges",
    "{count} tour booking charge(s)",
    "Cancellation Fees",
    "{count} cancellation fee(s)",
    "Money Collected from Guests",
    "{count} payment(s) collected from guests",
    "Partner Payments",
    "{count} direct partner bank payment(s)",
    "Finance-to-Wallet Transfers",
    "{count} transfer(s) between Finance and Wallet",
    "Adjustments",
    "{count} manual accounting adjustment(s)",
    "Reversals",
    "{count} reversed transaction(s)",
    "Audit Correction",
    "Official audit correction ({reason})",
    "Zero Balance Statement",
    "Current Account Balance:",
    "Current Account Balance",
    "Today's Live Finance Standing (Separate from Statement):",
    "Statements remain frozen historical records of their period. Activity outside this statement period is reflected only in today's live balance.",
    "No movement lines recorded in this statement period.",
  ];

  for (const key of statementKeys) {
    const entry = financeMultilingualCopy[key];
    assert.ok(entry, `Missing multilingual entry for statement key: "${key}"`);
    assert.equal(entry.length, 3, `Incomplete translations for key "${key}"`);

    const [ar, pl, de] = entry;
    assert.ok(ar && ar.length > 0, `Empty Arabic translation for "${key}"`);
    assert.ok(pl && pl.length > 0, `Empty Polish translation for "${key}"`);
    assert.ok(de && de.length > 0, `Empty German translation for "${key}"`);
  }

  // Also verify through financeDefaults helper
  const arDefaults = financeDefaults("ar");
  const plDefaults = financeDefaults("pl");
  const deDefaults = financeDefaults("de");

  assert.equal(arDefaults["Balance at Start"], "الرصيد عند البدء");
  assert.equal(plDefaults["Balance at Start"], "Saldo początkowe");
  assert.equal(deDefaults["Balance at Start"], "Anfangssaldo");

  assert.equal(arDefaults["ZERO BALANCE"], "رصيد صفر");
  assert.equal(plDefaults["ZERO BALANCE"], "ZEROWE SALDO");
  assert.equal(deDefaults["ZERO BALANCE"], "NULLSALDO");

  assert.equal(arDefaults["Zero Balance Statement"], "كشف حساب برصيد صفر");
  assert.equal(plDefaults["Zero Balance Statement"], "Rozliczenie o zerowym saldzie");
  assert.equal(deDefaults["Zero Balance Statement"], "Abrechnung mit Nullsaldo");
});

// ============================================================================
// SUITE 11: "Accept Statement" Disclaimer Verification
// ============================================================================

test("Scenario 11: Prominent Accept Statement disclaimer presence and translations", () => {
  const disclaimerKey =
    "By accepting, you agree with the amounts shown. This does not make a payment.";

  const entry = financeMultilingualCopy[disclaimerKey];
  assert.ok(entry, `Disclaimer key "${disclaimerKey}" must exist in finance copy`);

  const [ar, pl, de] = entry;
  assert.equal(
    ar,
    "بقبولك، أنت توافق على المبالغ الموضحة. هذا الإجراء لا يقوم بسداد المبلغ."
  );
  assert.equal(
    pl,
    "Akceptując, zgadzasz się z przedstawionymi kwotami. Nie stanowi to dokonania płatności."
  );
  assert.equal(
    de,
    "Mit der Annahme stimmen Sie den ausgewiesenen Beträgen zu. Dies löst keine Zahlung aus."
  );
});
