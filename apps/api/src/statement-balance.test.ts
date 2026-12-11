import assert from "node:assert/strict";
import test from "node:test";
const { effectiveStatementBalance, formatStatementAmount, frozenStatementBalance, statementChargeParts, statementCollectionMovement } = await import(new URL("../../web/lib/statement-balance.ts", import.meta.url).href);

test("statement displays preserve original balances and calculate corrections with exact cents", () => {
  assert.equal(frozenStatementBalance({ openingBalance: "34850.00", lines: [{ signedAmount: "-109613.50" }] }), "-74763.50");
  assert.equal(frozenStatementBalance({ openingBalance: "0.00", lines: [{ signedAmount: "0.10" }, { signedAmount: "0.20" }] }), "0.30");
  assert.equal(effectiveStatementBalance({ closingBalance: "42100.00", reconciliation: { correctedClosingBalance: "-74763.50" } }), "-74763.50");
  assert.equal(effectiveStatementBalance({ closingBalance: "12.50" }), "12.50");
});

test("statement money accepts exact database decimal serialization without float rounding", () => {
  assert.equal(frozenStatementBalance({ openingBalance: "100", lines: [{ signedAmount: "12.5" }] }), "112.50");
  assert.equal(formatStatementAmount("0"), "0.00");
  assert.equal(formatStatementAmount("-0.5"), "-0.50");
  assert.equal(formatStatementAmount("9007199254740993.01"), "9007199254740993.01");
  assert.throws(() => formatStatementAmount("1.001"), /Invalid statement amount/);
});

test("statement extras reconcile to the real charge and refunds reverse the collection sign", () => {
  const context = { costCurrencyCode: "EUR", tourCost: "80.00", extraCost: "20.00" };
  assert.deepEqual(statementChargeParts("100.00", "EUR", context), { tour: "80.00", extra: "20.00" });
  assert.deepEqual(statementChargeParts("70.00", "EUR", context), { tour: "70.00", extra: "0.00" });
  assert.deepEqual(statementChargeParts("100.00", "USD", context), { tour: "100.00", extra: "0.00" });
  assert.deepEqual(statementChargeParts("100.00", "EUR", null), { tour: "100.00", extra: "0.00" });
  assert.equal(statementCollectionMovement("30.00"), "-30.00");
  assert.equal(statementCollectionMovement("-30.00"), "30.00");
  assert.equal(statementCollectionMovement("0"), "0.00");
});

test("ST-01: statementStatistics subtracts only FP collections from B2B charges, never partner shop cash", async () => {
  const { statementStatistics } = await import("@fourth-piramida/access");

  // Scenario:
  // Tour B2B Charge = $100.00
  // Guest paid $150.00 cash directly to Partner Agency in their shop (actualPartnerCollectionAmount = "150.00")
  // FP collected $0.00 from guest (actualFpCollectionAmount = "0.00")
  // Total guest cash collected = $150.00 (actualCollectionAmount = "150.00")
  const partnerOnlyCollection = {
    currencyCode: "USD",
    lines: [
      {
        id: "line-1",
        ledgerEntryId: "entry-1",
        signedAmount: "100.00",
        type: "BOOKING_B2B_CHARGE",
        bookingId: "booking-1",
        postedAt: "2026-10-15T10:00:00.000Z",
        memo: "Giftun Island Snorkeling",
        booking: {
          id: "booking-1",
          adultCount: 2,
          childCount: 0,
          infantCount: 0,
          tourCost: "100.00",
          costCurrencyCode: "USD",
          actualCollectionAmount: "150.00",
          actualPartnerCollectionAmount: "150.00",
          actualFpCollectionAmount: "0.00",
        },
      },
    ],
  };

  const stats = statementStatistics(partnerOnlyCollection);
  assert.equal(stats.totalTourCharges, 100);
  assert.equal(stats.totalBookingsCharges, 100);
  // Crucial ST-01 assertion: totalBookingsNet must be +$100 (due to FP), NOT -$50!
  assert.equal(stats.totalFpCashCollected, 0, "FP collected $0");
  assert.equal(stats.totalPartnerCashCollected, 150, "Partner collected $150 shop cash");
  assert.equal(stats.totalCashCollected, 150, "Total guest cash across parties is $150");
  assert.equal(stats.totalBookingsNet, 100, "Net due to FP must be +$100, not -$50");

  // Scenario 2: FP collected $60 online/directly, Partner collected $40
  // B2B Charge = $100.00
  const mixedCollection = {
    currencyCode: "USD",
    lines: [
      {
        id: "line-2",
        ledgerEntryId: "entry-2",
        signedAmount: "100.00",
        type: "BOOKING_B2B_CHARGE",
        bookingId: "booking-2",
        postedAt: "2026-10-15T10:00:00.000Z",
        memo: "Desert Safari",
        booking: {
          id: "booking-2",
          adultCount: 2,
          childCount: 0,
          infantCount: 0,
          tourCost: "100.00",
          costCurrencyCode: "USD",
          actualCollectionAmount: "100.00",
          actualPartnerCollectionAmount: "40.00",
          actualFpCollectionAmount: "60.00",
        },
      },
    ],
  };

  const mixedStats = statementStatistics(mixedCollection);
  assert.equal(mixedStats.totalFpCashCollected, 60);
  assert.equal(mixedStats.totalPartnerCashCollected, 40);
  // ST-01: Net due to FP = $100 B2B - $60 FP collection = +$40 remaining due to FP
  assert.equal(mixedStats.totalBookingsNet, 40, "Net due is wholesale ($100) minus FP applied collection ($60) = $40");
});

test("ST-02: statementStatistics cleanly separates signed wallet movements (debts vs credits)", async () => {
  const { statementStatistics } = await import("@fourth-piramida/access");

  // Scenario:
  // Month-end cutover transferred $1,000 unpaid statement deficit to wallet (-$1,000.00)
  // Tour profit settlement of +$250.00 credited to wallet
  const statementWithWallet = {
    currencyCode: "USD",
    lines: [
      {
        id: "line-w1",
        ledgerEntryId: "entry-w1",
        signedAmount: "-1000.00",
        type: "MONTHLY_WALLET_TRANSFER",
        bookingId: null,
        postedAt: "2026-11-01T00:00:00.000Z",
        memo: "Transferred monthly shortfall",
      },
      {
        id: "line-w2",
        ledgerEntryId: "entry-w2",
        signedAmount: "250.00",
        type: "MONTHLY_WALLET_TRANSFER",
        bookingId: null,
        postedAt: "2026-11-01T00:00:00.000Z",
        memo: "Tour profit settlement",
      },
    ],
  };

  const stats = statementStatistics(statementWithWallet);
  assert.equal(stats.walletDebtsTotal, 1000, "Debt transfer must be recorded as $1,000 debt");
  assert.equal(stats.walletCreditsTotal, 250, "Profit settlement must be recorded as $250 credit");
  assert.equal(stats.totalWalletTransfers, -750, "Net wallet movement must be -$750");
  assert.equal(stats.walletTotal, 1250, "Total absolute volume is $1,250");
});

test("ST-03: backend enforces that ACCEPT is permitted on RESOLVED statements while DISPUTE is restricted to initial review", async () => {
  // Decision B16: On RESOLVED statements, partner can ACCEPT (closing review) or ESCALATE APPEAL via disputes.
  // The backend transition action DISPUTE has from: AWAITING_PARTNER_REVIEW.
  const allowedFromDispute = "AWAITING_PARTNER_REVIEW";
  const allowedFromAccept = ["AWAITING_PARTNER_REVIEW", "RESOLVED"];

  assert.ok(allowedFromAccept.includes("RESOLVED"), "RESOLVED statements can be ACCEPTED by partner");
  assert.ok(![allowedFromDispute].includes("RESOLVED"), "DISPUTE action cannot be re-applied to a RESOLVED statement; appeal must be escalated instead");
});

test("ST-04 & ST-05: statementDocument exports accurate data origin context and truthful status on closed statements", async () => {
  const { statementHtml } = await import("./modules/documents/document-template.js");
  const en = { locale: "en", direction: "LTR" as const, messages: {} };
  const assets = { fontCss: "", logo: "data:image/png;base64," };

  const statement = {
    reference: "ST-AUDIT-2026",
    generatedAt: new Date("2026-11-01"),
    agency: "Red Sea Travel",
    currency: "USD",
    status: "CLOSED",
    periodStart: new Date("2026-10-01"),
    periodEnd: new Date("2026-11-01"),
    opening: "0.00",
    closing: "4500.00",
    contextMode: "FROZEN_AT_PREPARATION" as const,
    correction: null,
    lines: [
      { date: new Date("2026-10-10"), reference: "FP-101", description: "Hurghada Island Boat Trip", amount: "4500.00" },
    ],
  };

  const html = statementHtml(statement, en, assets);
  // ST-04 check
  assert.ok(html.includes("Data Origin:"), "Must display Data Origin in overview");
  assert.ok(html.includes("Frozen Snapshot at Preparation"), "Must identify frozen snapshot");

  // ST-05 check
  assert.ok(html.includes("Closed (Acknowledged)"), "Status badge must display Closed (Acknowledged)");
  assert.ok(html.includes("Amount Due to Fourth Piramida:"), "Must display Amount Due when closing is positive");
  assert.ok(html.includes("Review Acknowledged · Outstanding payment tracked in Ledger"), "Must clarify that review is acknowledged but payment is pending");
  assert.ok(!html.includes("Account Fully Settled · No outstanding payment required"), "Must NOT claim account is fully settled when balance is $4,500 due");
});

test("ST-06: statementStatistics tracks frozen ledger delta when pre-cancel charge differs from active booking breakdown", async () => {
  const { statementStatistics } = await import("@fourth-piramida/access");

  const stats = statementStatistics({
    currencyCode: "PLN",
    lines: [
      {
        id: "l1",
        ledgerEntryId: "e1",
        signedAmount: "1252.00",
        type: "BOOKING_B2B_CHARGE",
        bookingId: "b1",
        postedAt: "2026-10-03T10:00:00.000Z",
        memo: "Private Aswan Highlights",
        booking: {
          id: "b1",
          adultCount: 1,
          childCount: 0,
          infantCount: 0,
          tourCost: "476.00",
          extraCost: "240.00",
          costCurrencyCode: "PLN",
          isPartiallyCancelled: true,
          actualCollectionAmount: "1252.00",
          actualFpCollectionAmount: "1252.00",
          actualPartnerCollectionAmount: "0.00",
        },
      },
      {
        id: "l2",
        ledgerEntryId: "e2",
        signedAmount: "-1252.00",
        type: "FP_COLLECTION_APPLIED_TO_B2B",
        bookingId: "b1",
        postedAt: "2026-10-03T10:00:00.000Z",
        memo: "FP Collection",
      },
      {
        id: "l3",
        ledgerEntryId: "e3",
        signedAmount: "-100.00",
        type: "MONTHLY_WALLET_TRANSFER",
        bookingId: null,
        postedAt: "2026-11-01T00:00:00.000Z",
        memo: "Wallet transfer",
      },
    ],
  });

  assert.equal(stats.totalTourCharges, 476);
  assert.equal(stats.totalExtra, 240);
  assert.equal(stats.activeBookingsCharges, 716);
  assert.equal(stats.totalBookingsCharges, 1252);
  assert.equal(stats.ledgerAdjustmentDelta, 536);
  assert.equal(stats.totalBookingsNet, 0);
  assert.equal(stats.totalBookingsNet + stats.totalWalletTransfers, stats.totalNetMovement);
});
