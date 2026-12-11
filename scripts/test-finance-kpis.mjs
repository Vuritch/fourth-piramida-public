import test from "node:test";
import assert from "node:assert/strict";

import {
  resolveFinanceBalanceKpis,
  resolvePlatformOverviewKpis,
  resolveDebtDeskKpis,
} from "../apps/web/lib/finance-kpi.ts";

import { resolveWalletKpis } from "../apps/web/lib/wallet-kpi.ts";
import { financeDefaults } from "../packages/localization/src/finance-copy.ts";
import { walletDefaults } from "../packages/localization/src/wallet-copy.ts";

const fmt = (v) => `$${Number(v).toFixed(2)}`;

// ============================================================================
// SUITE 1: Partner Role - Money You Owe (Debt Aging & Mixed Due Dates)
// ============================================================================

test("Partner debt within payment terms renders 'Money You Owe' with WITHIN TERMS badge", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "PARTNER_OWES_FP",
    displayAmount: "1250.00",
    currencyCode: "USD",
    role: "partner",
    daysOverdue: 0,
    isDueNow: false,
    termsSummary: "Net 14 Days",
  }, fmt);

  assert.equal(result.direction, "PARTNER_OWES_FP");
  assert.equal(result.role, "partner");
  assert.equal(result.standingBadge.key, "Not Overdue");
  assert.equal(result.standingBadge.variant, "neutral");
  assert.equal(result.primaryCard.titleKey, "Money You Owe");
  assert.equal(result.primaryCard.value, "$1250.00");
  assert.equal(result.primaryCard.badgeKey, "NOT OVERDUE");
  assert.equal(result.primaryCard.badgeVariant, "neutral");
  assert.equal(result.primaryCard.hintKey, "Within agreed payment terms. Not overdue.");
  assert.equal(result.primaryCard.termsSummary, "Net 14 Days");
  assert.equal(result.primaryCard.settlementMethod, "Bank Wire");
  assert.equal(result.secondaryCard, null);
  assert.equal(result.heldCard, null);
});

test("Partner debt due today renders DUE TODAY badge with calculated dueNow hint", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "PARTNER_OWES_FP",
    displayAmount: "850.50",
    currencyCode: "EUR",
    role: "partner",
    daysOverdue: 0,
    isDueNow: true,
  }, fmt);

  assert.equal(result.standingBadge.key, "Payment Due Today");
  assert.equal(result.standingBadge.variant, "warning");
  assert.equal(result.primaryCard.titleKey, "Money You Owe");
  assert.equal(result.primaryCard.badgeKey, "DUE TODAY");
  assert.equal(result.primaryCard.badgeVariant, "warning");
  assert.equal(result.primaryCard.hintKey, "Payment is due today ({dueNow}).");
  assert.equal(result.primaryCard.hintValues?.dueNow, "$850.50 EUR");
});

test("Partner debt fully overdue renders OVERDUE badge with exact days overdue", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "PARTNER_OWES_FP",
    displayAmount: "400.00",
    overdueAmount: "400.00",
    currencyCode: "USD",
    role: "partner",
    daysOverdue: 12,
    isDueNow: false,
  }, fmt);

  assert.equal(result.standingBadge.key, "Payment Overdue");
  assert.equal(result.standingBadge.variant, "action");
  assert.equal(result.primaryCard.titleKey, "Money You Owe");
  assert.equal(result.primaryCard.badgeKey, "OVERDUE");
  assert.equal(result.primaryCard.badgeVariant, "action");
  assert.equal(result.primaryCard.hintKey, "Overdue by {days} days past payment deadline.");
  assert.equal(result.primaryCard.hintValues?.days, 12);
});

test("Mixed Due Dates: $3,400 total with $400 overdue and $3,000 not due yet does not mislabel entire balance", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "PARTNER_OWES_FP",
    displayAmount: "3400.00",
    overdueAmount: "400.00",
    currencyCode: "USD",
    role: "partner",
    daysOverdue: 12,
    isDueNow: false,
  }, fmt);

  // 1. Standing badge indicates partial overdue, not blanket overdue
  assert.equal(result.standingBadge.key, "Partially Overdue");
  assert.equal(result.standingBadge.variant, "action");
  assert.equal(
    result.standingSubtextKey,
    "Total balance is {total}. {overdue} is overdue past deadline, and {withinTerms} is within agreed payment terms."
  );
  assert.deepEqual(result.standingSubtextValues, {
    total: "$3400.00 USD",
    overdue: "$400.00 USD",
    withinTerms: "$3000.00 USD",
  });

  // 2. Primary card shows total owed but clearly labels it PARTIALLY OVERDUE
  assert.equal(result.primaryCard.titleKey, "Money You Owe");
  assert.equal(result.primaryCard.value, "$3400.00");
  assert.equal(result.primaryCard.badgeKey, "PARTIALLY OVERDUE");
  assert.equal(result.primaryCard.badgeVariant, "action");
  assert.equal(
    result.primaryCard.hintKey,
    "{overdue} is overdue past deadline. The remaining {withinTerms} is within agreed payment terms."
  );
  assert.deepEqual(result.primaryCard.hintValues, {
    overdue: "$400.00 USD",
    withinTerms: "$3000.00 USD",
  });

  // 3. Tile 2 specifically isolates the overdue portion ($400)
  assert.equal(result.secondaryCard?.titleKey, "Overdue Amount");
  assert.equal(result.secondaryCard?.value, "$400.00");
  assert.equal(result.secondaryCard?.badgeKey, "OVERDUE");
  assert.equal(result.secondaryCard?.badgeVariant, "action");

  // 4. Tile 3 specifically isolates the within-terms portion ($3,000)
  assert.equal(result.heldCard?.titleKey, "Within Agreed Terms");
  assert.equal(result.heldCard?.value, "$3000.00");
  assert.equal(result.heldCard?.badgeKey, "WITHIN TERMS");
  assert.equal(result.heldCard?.badgeVariant, "neutral");
});

test("Mixed Due Dates: Admin perspective of $3,400 total with $400 overdue renders PARTIALLY OVERDUE", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "PARTNER_OWES_FP",
    displayAmount: "3400.00",
    overdueAmount: "400.00",
    currencyCode: "USD",
    role: "admin",
    daysOverdue: 12,
    isDueNow: false,
  }, fmt);

  assert.equal(result.primaryCard.titleKey, "Partner Owes Us");
  assert.equal(result.primaryCard.value, "$3400.00");
  assert.equal(result.primaryCard.badgeKey, "PARTIALLY OVERDUE");
  assert.equal(result.standingBadge.key, "Partially Overdue");
  assert.equal(result.standingBadge.variant, "action");
  assert.equal(
    result.standingSubtextKey,
    "Partner balance is {total}. {overdue} is overdue past deadline, and {withinTerms} is within agreed payment terms."
  );
  assert.deepEqual(result.standingSubtextValues, {
    total: "$3400.00 USD",
    overdue: "$400.00 USD",
    withinTerms: "$3000.00 USD",
  });
  assert.equal(result.secondaryCard?.titleKey, "Overdue Amount");
  assert.equal(result.secondaryCard?.value, "$400.00");
  assert.equal(result.heldCard?.titleKey, "Within Agreed Terms");
  assert.equal(result.heldCard?.value, "$3000.00");
});

// ============================================================================
// SUITE 2: Admin Role - Partner Owes Us
// ============================================================================

test("Admin view of partner debt renders 1st-person staff perspective 'Partner Owes Us'", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "PARTNER_OWES_FP",
    displayAmount: "5000.00",
    currencyCode: "USD",
    role: "admin",
    daysOverdue: 5,
  }, fmt);

  assert.equal(result.direction, "PARTNER_OWES_FP");
  assert.equal(result.role, "admin");
  assert.equal(result.standingBadge.key, "Partner Overdue");
  assert.equal(result.standingBadge.variant, "action");
  assert.equal(result.primaryCard.titleKey, "Partner Owes Us");
  assert.equal(result.primaryCard.badgeKey, "OVERDUE");
  assert.equal(result.primaryCard.hintKey, "Overdue by {days} days past deadline.");
  assert.equal(result.primaryCard.hintValues?.days, 5);
  assert.equal(result.secondaryCard, null);
  assert.equal(result.heldCard, null);
});

// ============================================================================
// SUITE 3: Partner Role - Credit in Your Favor
// ============================================================================

test("Partner credit with all funds cleared renders 2 cards and no held card", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "FP_OWES_PARTNER",
    displayAmount: "1200.00",
    currencyCode: "USD",
    role: "partner",
    eligibleCredit: "1200.00",
    unavailableNetCredit: "0.00",
  }, fmt);

  assert.equal(result.direction, "FP_OWES_PARTNER");
  assert.equal(result.role, "partner");
  assert.equal(result.standingBadge.key, "Credit in Your Favor");
  assert.equal(result.primaryCard.titleKey, "Credit in Your Favor");
  assert.equal(result.primaryCard.value, "$1200.00");
  assert.equal(result.primaryCard.badgeKey, "CREDIT");
  assert.equal(result.secondaryCard?.titleKey, "Available Credit");
  assert.equal(result.secondaryCard?.value, "$1200.00");
  assert.equal(result.secondaryCard?.badgeKey, "CLEARED");
  assert.equal(result.secondaryCard?.hintKey, "Cleared credit you can move to Wallet for bookings or bank payout.");
  assert.equal(result.heldCard, null, "Should not render held card when unavailable credit is zero");
});

test("Partner credit with held/pending clearance renders 3 cards with Pending Clearance tile", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "FP_OWES_PARTNER",
    displayAmount: "1500.00",
    currencyCode: "USD",
    role: "partner",
    eligibleCredit: "1000.00",
    unavailableNetCredit: "500.00",
  }, fmt);

  assert.equal(result.primaryCard.titleKey, "Credit in Your Favor");
  assert.equal(result.secondaryCard?.titleKey, "Available Credit");
  assert.equal(result.secondaryCard?.value, "$1000.00");
  assert.equal(result.secondaryCard?.hintKey, "Cleared credit you can move to Wallet for bookings or bank payout.");
  assert.notEqual(result.heldCard, null, "Must render held card when clearance is pending");
  assert.equal(result.heldCard?.titleKey, "Pending Clearance");
  assert.equal(result.heldCard?.value, "$500.00");
  assert.equal(result.heldCard?.badgeKey, "HELD");
  assert.equal(result.heldCard?.hintKey, "Credit temporarily held during routine tour review or open dispute.");
});

// ============================================================================
// SUITE 4: Admin Role - We Owe Partner
// ============================================================================

test("Admin view of partner credit renders 'We Owe Partner' and 'Eligible for Payout or Transfer'", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "FP_OWES_PARTNER",
    displayAmount: "2500.00",
    currencyCode: "EUR",
    role: "admin",
    eligibleCredit: "2000.00",
    unavailableNetCredit: "500.00",
  }, fmt);

  assert.equal(result.role, "admin");
  assert.equal(result.standingBadge.key, "We Owe Partner");
  assert.equal(result.primaryCard.titleKey, "We Owe Partner");
  assert.equal(result.secondaryCard?.titleKey, "Eligible for Payout or Transfer");
  assert.equal(result.secondaryCard?.value, "$2000.00");
  assert.equal(result.secondaryCard?.hintKey, "Cleared credit eligible for bank payout or Wallet transfer.");
  assert.equal(result.heldCard?.titleKey, "Pending Clearance");
  assert.equal(result.heldCard?.value, "$500.00");
});

// ============================================================================
// SUITE 5: Zero Balance States (Clean vs Reviews Pending)
// ============================================================================

test("Clean zero balance renders 'Balance: 0.00' and 'No open balance.'", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "SETTLED",
    displayAmount: "0.00",
    currencyCode: "USD",
    role: "partner",
    reviewCount: 0,
  }, fmt);

  assert.equal(result.direction, "SETTLED");
  assert.equal(result.standingBadge.key, "Balance: 0.00");
  assert.equal(result.primaryCard.titleKey, "Balance: 0.00");
  assert.equal(result.primaryCard.badgeKey, "ZERO");
  assert.equal(result.primaryCard.hintKey, "No open balance.");
  assert.equal(result.secondaryCard?.titleKey, "Account Standing");
  assert.equal(result.secondaryCard?.value, "Clean");
  assert.equal(result.heldCard, null);
});

test("Zero balance with pending tour reviews alerts user without claiming account is clean", () => {
  const result = resolveFinanceBalanceKpis({
    direction: "SETTLED",
    displayAmount: "0.00",
    currencyCode: "USD",
    role: "partner",
    reviewCount: 3,
  }, fmt);

  assert.equal(result.standingBadge.key, "Reviews Pending");
  assert.equal(result.standingBadge.variant, "warning");
  assert.equal(result.primaryCard.titleKey, "Balance: 0.00");
  assert.equal(result.primaryCard.badgeKey, "REVIEWS PENDING");
  assert.equal(result.primaryCard.hintKey, "Balance is zero, but {count} tour review(s) are still in progress.");
  assert.equal(result.primaryCard.hintValues?.count, 3);
});

// ============================================================================
// SUITE 6: Admin Platform Overview Cards
// ============================================================================

test("Platform Overview cards render jargon-free titles and segregation by currency", () => {
  const overview = resolvePlatformOverviewKpis({
    currencies: [
      { currencyCode: "USD", receivable: "12000.00", payable: "0.00" },
      { currencyCode: "EUR", receivable: "4500.50", payable: "1500.00" },
    ],
    debtorCount: 8,
    totalPartners: 42,
    reviewCount: 2,
  });

  assert.equal(overview.unpaidBalancesTitle, "Total Unpaid Commercial Balances");
  assert.equal(overview.unpaidBalancesHint, "Net unpaid receivables across all partner agencies");
  assert.match(overview.unpaidCurrenciesSummary, /\$12,000\.00 USD/);
  assert.match(overview.unpaidCurrenciesSummary, /4,500\.50 EUR/);
  assert.equal(overview.openAgenciesTitle, "Agencies with Open Balances");
  assert.equal(overview.openAgenciesCount, 8);
  assert.equal(overview.payableCreditsTitle, "Total Credits Owed to Partners");
  assert.equal(overview.hasPayableCredits, true);
  assert.match(overview.payableCurrenciesSummary, /1,500\.00 EUR/);
});

// ============================================================================
// SUITE 7: Debt Desk Cards & Overdue Aging
// ============================================================================

test("Debt desk displays 'Total Wallet Deficit:' and non-pejorative agency status", () => {
  const desk = resolveDebtDeskKpis({
    totalLiabilityUsd: "7480.00",
    debtorCount: 3,
    oldestUnsettledTourDate: "2026-10-14",
  });

  assert.equal(desk.deskTitle, "Wallets Below Zero");
  assert.equal(desk.totalOverdueTitle, "Total Wallet Deficit:");
  assert.equal(desk.totalOverdueValue, "$7,480.00 USD");
  assert.equal(desk.totalOverdueHint, "Total negative cash balance owed across partner wallets.");
  assert.equal(desk.agenciesCountTitle, "Agencies in Deficit");
  assert.equal(desk.agenciesCount, 3);
  assert.equal(desk.oldestOverdueTitle, "Earliest Tour Operated:");
  assert.equal(desk.oldestOverdueDate, "2026-10-14");
  assert.equal(desk.rowLiabilityTitle, "Deficit Owed");
  assert.equal(desk.emptyStateTitle, "No Negative Wallet Balances");
});

// ============================================================================
// SUITE 8: Wallet UX Clarification ($0 balance with Commercial Credit)
// ============================================================================

test("Wallet $0 balance hint explicitly notes commercial credit eligibility", () => {
  const walletPartner = resolveWalletKpis({ total: 0, reserved: 0, admin: false }, fmt);
  assert.equal(walletPartner.state, "POSITIVE_NO_HOLDS");
  assert.equal(walletPartner.primaryCard.value, "$0.00");
  assert.equal(walletPartner.primaryCard.badgeKey, "ZERO");
  assert.match(walletPartner.primaryCard.hintKey, /use commercial credit terms if eligible/);
  assert.ok(walletPartner.primaryCard.footnoteKey, "Footnote must remain present when total is 0");

  const walletAdmin = resolveWalletKpis({ total: 0, reserved: 0, admin: true }, fmt);
  assert.match(walletAdmin.primaryCard.hintKey, /use commercial credit terms if eligible/);
});

// ============================================================================
// SUITE 9: Localization Integrity (EN, AR, PL, DE)
// ============================================================================

test("Finance translations exist for Arabic, Polish, and German without missing keys", () => {
  const locales = ["ar", "pl", "de"];
  const criticalKeys = [
    "Money You Owe",
    "Partner Owes Us",
    "Credit in Your Favor",
    "We Owe Partner",
    "Balance: 0.00",
    "Total Unpaid Commercial Balances",
    "Agencies with Open Balances",
    "Total Credits Owed to Partners",
    "Total Wallet Deficit:",
    "Earliest Tour Operated:",
    "Agencies in Deficit",
    "Deficit Owed",
    "No Negative Wallet Balances",
    "Payment Overdue",
    "Payment Due Today",
    "Open Balance",
    "WITHIN TERMS",
    "DUE TODAY",
    "OVERDUE",
    "PARTIALLY OVERDUE",
    "Partially Overdue",
    "Within Agreed Terms",
    "Available Credit",
    "Eligible for Payout or Transfer",
    "Move Credit to Wallet",
    "CLEARED",
    "HELD",
  ];

  for (const locale of locales) {
    const dict = financeDefaults(locale);
    for (const key of criticalKeys) {
      assert.ok(
        dict[key] && dict[key].length > 0,
        `Missing ${locale} translation for critical key: "${key}"`
      );
      assert.notEqual(
        dict[key],
        key,
        `Translation for "${key}" in ${locale} must not be identical to English source`
      );
    }
  }
});

test("Wallet $0 clarification has valid translations across AR, PL, and DE", () => {
  const locales = ["ar", "pl", "de"];
  const walletClarificationKey = "Your wallet has no cash. Add funds to spend with wallet cash, or use commercial credit terms if eligible.*";

  for (const locale of locales) {
    const dict = walletDefaults(locale);
    assert.ok(
      dict[walletClarificationKey] && dict[walletClarificationKey].length > 0,
      `Missing ${locale} translation for: "${walletClarificationKey}"`
    );
  }
});
