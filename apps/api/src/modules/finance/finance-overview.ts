import type { FinancePeriodInput } from "@fourth-piramida/access";
import { ledgerPeriodWhere } from "./finance-period.js";
import { database } from "../../database.js";

/** Net each agency/currency before classifying it. Never add unlike currencies. */
export async function financeOverview(input: FinancePeriodInput = {}) {
  const [rows, completedUnpostedCount, pendingReviewCount] = await Promise.all([
    database.ledgerEntry.groupBy({
      by: ["partnerCompanyId", "currencyCode"],
      where: ledgerPeriodWhere(input),
      _sum: { signedAmount: true },
    }),
    database.booking.count({
      where: { approvalStatus: "CONFIRMED", completionStatus: "COMPLETED", financialPostedAt: null, exceptionCases: { none: { status: "PENDING" } } },
    }),
    database.bookingFinancialReview.count({
      where: { status: "PENDING" },
    }),
  ]);
  const agencies = new Map<string, { currencyCode: string; signedBalance: string }[]>();
  const totals = new Map<string, { receivable: bigint; payable: bigint }>();
  for (const row of rows) {
    const n = BigInt(row._sum.signedAmount?.mul(100).toFixed(0) ?? "0");
    const currency = row.currencyCode.trim();
    const total = totals.get(currency) ?? { receivable: 0n, payable: 0n };
    if (n > 0n) total.receivable += n;
    if (n < 0n) total.payable -= n;
    totals.set(currency, total);
    const balances = agencies.get(row.partnerCompanyId) ?? [];
    balances.push({ currencyCode: currency, signedBalance: row._sum.signedAmount?.toFixed(2) ?? "0.00" });
    agencies.set(row.partnerCompanyId, balances);
  }
  const money = (n: bigint) => `${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
  const debtors = [...agencies].filter(([, balances]) => balances.some(b => Number(b.signedBalance) > 0))
    .map(([partnerId, balances]) => ({ partnerId, balances }));
  const creditors = [...agencies].filter(([, balances]) => balances.some(b => Number(b.signedBalance) < 0))
    .map(([partnerId, balances]) => ({ partnerId, balances }));
  return {
    debtorCount: debtors.length,
    debtors,
    creditorCount: creditors.length,
    creditors,
    completedUnpostedCount,
    pendingReviewCount,
    currencies: [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([currencyCode, n]) =>
      ({ currencyCode, receivable: money(n.receivable), payable: money(n.payable) }))
  };
}
