import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { resolveWalletKpis } = await import(pathToFileURL(path.join(root, "apps/web/lib/wallet-kpi.ts")).href);
const { walletDefaults } = await import(pathToFileURL(path.join(root, "packages/localization/dist/index.js")).href);

const formatMoney = (val) => {
  const n = Number(val);
  return isNaN(n) ? String(val) : n.toFixed(2);
};

test("Scenario 1: Normal Positive Balance without Holds (Partner)", () => {
  const kpis = resolveWalletKpis({ total: "1096.96", reserved: "0.00", admin: false }, formatMoney);
  assert.equal(kpis.state, "POSITIVE_NO_HOLDS");
  assert.equal(kpis.primaryCard.titleKey, "Money You Can Spend");
  assert.equal(kpis.primaryCard.value, "1096.96");
  assert.equal(kpis.primaryCard.badgeKey, "READY");
  assert.equal(kpis.holdsCard, null, "Redundant holds card must be hidden when holds are 0");
  assert.equal(kpis.totalCard, null, "Redundant total card must be hidden when holds are 0");
  assert.ok(kpis.subDetail, "Preserves total balance as sub-detail");
  assert.equal(kpis.subDetail.textValues.total, "1096.96");
});

test("Scenario 1b: Normal Positive Balance without Holds (Admin perspective)", () => {
  const kpis = resolveWalletKpis({ total: "1096.96", reserved: "0.00", admin: true }, formatMoney);
  assert.equal(kpis.state, "POSITIVE_NO_HOLDS");
  assert.equal(kpis.primaryCard.titleKey, "Partner's Spendable Money");
  assert.equal(kpis.primaryCard.hintKey, "Available for new tour bookings and payout requests.");
});

test("Scenario 2: Positive Balance with Active Tour Holds", () => {
  const kpis = resolveWalletKpis({ total: "1500.00", reserved: "400.00", admin: false }, formatMoney);
  assert.equal(kpis.state, "POSITIVE_WITH_HOLDS");
  assert.equal(kpis.primaryCard.value, "1100.00", "Spendable must be total minus holds");
  assert.equal(kpis.primaryCard.titleKey, "Money You Can Spend");
  assert.ok(kpis.holdsCard, "Holds card must be visible when holds > 0");
  assert.equal(kpis.holdsCard.titleKey, "Money on Hold");
  assert.equal(kpis.holdsCard.value, "400.00");
  assert.ok(kpis.totalCard, "Total card must be visible when holds > 0");
  assert.equal(kpis.totalCard.titleKey, "Total Wallet Balance");
  assert.equal(kpis.totalCard.value, "1500.00");
});

test("Scenario 3: Hold Shortage (Total is positive, but less than holds)", () => {
  // Total cash is +200, but holds are 300
  const kpis = resolveWalletKpis({ total: "200.00", reserved: "300.00", admin: false }, formatMoney);
  assert.equal(kpis.state, "HOLD_SHORTAGE");
  assert.equal(kpis.primaryCard.value, "0.00", "Spendable must never be negative!");
  assert.equal(kpis.primaryCard.badgeKey, "HOLD SHORTAGE");
  assert.ok(kpis.holdsCard);
  assert.equal(kpis.holdsCard.value, "300.00");
  assert.ok(kpis.secondaryAlertCard);
  assert.equal(kpis.secondaryAlertCard.titleKey, "Funds Needed for Holds");
  assert.equal(kpis.secondaryAlertCard.value, "100.00");
  assert.equal(kpis.secondaryAlertCard.badgeKey, "TOP-UP NEEDED");
  assert.equal(kpis.secondaryAlertCard.hintValues.total, "200.00");
  assert.equal(kpis.secondaryAlertCard.hintValues.reserved, "300.00");
  assert.equal(kpis.secondaryAlertCard.hintValues.needed, "100.00");
});

test("Scenario 4: Actual Cash Deficit (Negative Total Balance)", () => {
  const kpis = resolveWalletKpis({ total: "-480.00", reserved: "0.00", admin: false }, formatMoney);
  assert.equal(kpis.state, "CASH_DEFICIT");
  // Spendable money card disappears; primary card is promoted directly to the Deficit Card
  assert.equal(kpis.primaryCard.titleKey, "Wallet Below Zero");
  assert.equal(kpis.primaryCard.value, "-480.00");
  assert.equal(kpis.primaryCard.badgeKey, "ACTION REQUIRED");
  assert.equal(kpis.primaryCard.badgeVariant, "action");
  assert.equal(kpis.primaryCard.hintValues.amount, "480.00");
  assert.equal(kpis.secondaryAlertCard, null, "Redundant secondary alert card is eliminated");
  assert.equal(kpis.holdsCard, null);
});

test("Scenario 4b: Actual Cash Deficit (Admin perspective)", () => {
  const kpis = resolveWalletKpis({ total: "-480.00", reserved: "0.00", admin: true }, formatMoney);
  assert.equal(kpis.state, "CASH_DEFICIT");
  assert.equal(kpis.primaryCard.titleKey, "Partner Wallet Below Zero");
  assert.equal(kpis.primaryCard.value, "-480.00");
  assert.equal(kpis.primaryCard.badgeKey, "ACTION REQUIRED");
  assert.equal(kpis.secondaryAlertCard, null);
});

test("Scenario 4c: Combined Edge Case - Negative Balance with Active Holds", () => {
  const kpis = resolveWalletKpis({ total: "-480.00", reserved: "100.00", admin: false }, formatMoney);
  assert.equal(kpis.state, "CASH_DEFICIT");
  assert.equal(kpis.primaryCard.titleKey, "Wallet Below Zero");
  assert.equal(kpis.primaryCard.value, "-480.00");
  assert.equal(kpis.primaryCard.badgeKey, "ACTION REQUIRED");
  assert.equal(kpis.secondaryAlertCard, null, "Spendable money card is gone, deficit is primary");
  assert.ok(kpis.holdsCard, "Holds card must remain visible even when cash is below zero");
  assert.equal(kpis.holdsCard.titleKey, "Money on Hold");
  assert.equal(kpis.holdsCard.value, "100.00");
  assert.equal(kpis.holdsCard.hintKey, "Reserved for upcoming tours and pending payouts.");
});

test("Scenario 4d: Actual Cash Deficit with Tour Profits Credited", () => {
  const kpis = resolveWalletKpis({ total: "-110830.02", reserved: "0.00", tourProfits: "7668.00", admin: false }, formatMoney);
  assert.equal(kpis.state, "CASH_DEFICIT");
  assert.equal(kpis.primaryCard.titleKey, "Wallet Below Zero");
  assert.equal(kpis.primaryCard.value, "-110830.02");
  assert.ok(kpis.tourProfitsCard, "Tour profits card must be present when tourProfits > 0 and in deficit");
  assert.equal(kpis.tourProfitsCard.titleKey, "Tour Profits");
  assert.equal(kpis.tourProfitsCard.value, "+ 7668.00");
  assert.equal(kpis.tourProfitsCard.badgeKey, "Credited");
  assert.equal(kpis.tourProfitsCard.hintKey, "Already applied to your balance.");
  assert.equal(kpis.tourProfitsCard.badgeVariant, "ready");
});

test("Scenario 5: Safety Paused / Restricted Account", () => {
  const kpis = resolveWalletKpis({ total: "2500.00", reserved: "200.00", outgoingRestricted: true, admin: false }, formatMoney);
  assert.equal(kpis.state, "SAFETY_PAUSED");
  assert.equal(kpis.primaryCard.value, "0.00", "Spendable money is locked when safety restriction active");
  assert.equal(kpis.primaryCard.badgeKey, "Spending Paused", "PAUSED only appears when spending is actually restricted");
  assert.ok(kpis.holdsCard);
  assert.equal(kpis.holdsCard.value, "200.00");
  assert.ok(kpis.totalCard);
  assert.equal(kpis.totalCard.value, "2500.00", "Total funds are preserved safely and visible");
});

test("Scenario 5b: Combined Edge Case - Frozen Account with Negative Balance", () => {
  const kpis = resolveWalletKpis({ total: "-300.00", reserved: "50.00", outgoingRestricted: true, admin: false }, formatMoney);
  assert.equal(kpis.state, "CASH_DEFICIT", "Cash deficit takes priority over paused card to eliminate confusing $0.00 display");
  assert.equal(kpis.primaryCard.titleKey, "Wallet Below Zero");
  assert.equal(kpis.primaryCard.value, "-300.00");
  assert.equal(kpis.primaryCard.badgeKey, "ACTION REQUIRED");
  assert.ok(kpis.holdsCard);
  assert.equal(kpis.holdsCard.value, "50.00");
  assert.equal(kpis.totalCard, null, "Eliminates redundant total card");
  assert.equal(kpis.subDetail, null, "Eliminates duplicate subDetail");
});

test("Scenario 6: Zero Balance with No Holds", () => {
  const kpis = resolveWalletKpis({ total: "0.00", reserved: "0.00", admin: false }, formatMoney);
  assert.equal(kpis.state, "POSITIVE_NO_HOLDS");
  assert.equal(kpis.primaryCard.value, "0.00");
  assert.equal(kpis.primaryCard.badgeKey, "ZERO");
  assert.equal(
    kpis.primaryCard.hintKey,
    "Your wallet has no cash. Add funds to spend with wallet cash, or use commercial credit terms if eligible.*"
  );
  assert.ok(kpis.primaryCard.footnoteKey);
  assert.equal(kpis.holdsCard, null);
  assert.equal(kpis.totalCard, null);
});

test("Scenario 7: Database-driven Localization Verification for AR, PL, DE", () => {
  const testKeys = [
    "Money You Can Spend",
    "Partner's Spendable Money",
    "Wallet Below Zero",
    "Partner Wallet Below Zero",
    "Funds Needed for Holds",
    "Money on Hold",
    "Total Wallet Balance",
    "Spending Paused",
    "Credit Ready to Move",
    "Credit Locked by Open Balance",
    "No Cleared Credit",
    "Ready to Spend",
    "Locked for tours and payout requests",
    "Locked to pay for upcoming tour departures and payout requests.",
    "Open Tour Balances",
    "Total Wallet Cash:",
    "Credit Ready to Move:"
  ];

  for (const lang of ["ar", "pl", "de"]) {
    const dict = walletDefaults(lang);
    for (const key of testKeys) {
      assert.ok(dict[key], `Missing translation for "${key}" in ${lang}`);
      assert.notEqual(dict[key], "", `Empty translation for "${key}" in ${lang}`);
    }
  }
});
