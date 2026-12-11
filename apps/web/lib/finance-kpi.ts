export type FinanceRole = "admin" | "partner";

export type FinanceDirection = "PARTNER_OWES_FP" | "FP_OWES_PARTNER" | "SETTLED";

export type FinanceBalanceInput = {
  direction: FinanceDirection;
  displayAmount: string | number;
  currencyCode: string;
  role: FinanceRole;
  eligibleCredit?: string | number | null | undefined;
  unavailableNetCredit?: string | number | null | undefined;
  dueDate?: string | null | undefined;
  daysOverdue?: number | null | undefined;
  isDueNow?: boolean | undefined;
  reviewCount?: number | null | undefined;
  termsSummary?: string | undefined;
  overdueAmount?: string | number | null | undefined;
  dueNowAmount?: string | number | null | undefined;
};

export type FinanceCardDescriptor = {
  titleKey: string;
  value: string;
  currencyCode: string;
  badgeKey?: string | undefined;
  badgeVariant?: "action" | "ready" | "warning" | "neutral" | "due" | undefined;
  hintKey: string;
  hintValues?: Record<string, string | number> | undefined;
  footnoteKey?: string | undefined;
  termsSummary?: string | undefined;
  settlementMethod?: string | undefined;
  dueSchedule?: string | undefined;
};

export type ResolvedFinanceBalanceKpis = {
  direction: FinanceDirection;
  role: FinanceRole;
  standingBadge: {
    key: string;
    variant: "warning" | "ready" | "neutral" | "action";
  };
  standingSubtextKey: string;
  standingSubtextValues?: Record<string, string | number> | undefined;
  primaryCard: FinanceCardDescriptor;
  secondaryCard: FinanceCardDescriptor | null;
  heldCard: FinanceCardDescriptor | null;
};

/**
 * Pure, deterministic resolver for Finance balance KPI cards.
 * Translates financial ledger positions into simple, role-aware,
 * jargon-free English answering:
 * 1. What is this money?
 * 2. Is it mine, or do I owe it?
 * 3. Can I use it now?
 * 4. Why is it unavailable?
 * 5. Do I need to do anything?
 */
export function resolveFinanceBalanceKpis(
  input: FinanceBalanceInput,
  formatMoney: (val: number | string) => string = (v) => String(v)
): ResolvedFinanceBalanceKpis {
  const {
    direction,
    currencyCode,
    role,
    daysOverdue = 0,
    isDueNow = false,
    reviewCount = 0,
    termsSummary = "Payment Terms",
  } = input;

  const rawAmount = String(input.displayAmount ?? "0.00").trim();
  const numAmount = Math.abs(Number(rawAmount.replace(/,/g, "")) || 0);
  const formattedDisplay = formatMoney(numAmount.toFixed(2));
  const isZero = numAmount === 0 || direction === "SETTLED";

  // =========================================================================
  // 1. SETTLED / ZERO BALANCE STATE
  // =========================================================================
  if (isZero) {
    const hasPendingReviews = (reviewCount ?? 0) > 0;

    return {
      direction: "SETTLED",
      role,
      standingBadge: hasPendingReviews
        ? { key: "Reviews Pending", variant: "warning" }
        : { key: "Balance: 0.00", variant: "neutral" },
      standingSubtextKey: hasPendingReviews
        ? "Balance is zero, but {count} tour review(s) are still in progress."
        : "All completed tours and payments are fully settled.",
      standingSubtextValues: hasPendingReviews ? { count: reviewCount! } : undefined,
      primaryCard: {
        titleKey: "Balance: 0.00",
        value: formatMoney("0.00"),
        currencyCode,
        badgeKey: hasPendingReviews ? "REVIEWS PENDING" : "ZERO",
        badgeVariant: hasPendingReviews ? "warning" : "neutral",
        hintKey: hasPendingReviews
          ? "Balance is zero, but {count} tour review(s) are still in progress."
          : "No open balance.",
        hintValues: hasPendingReviews ? { count: reviewCount! } : undefined,
      },
      secondaryCard: {
        titleKey: "Account Standing",
        value: "Clean",
        currencyCode,
        hintKey: "No open tour charges or overdue balance.",
      },
      heldCard: null,
    };
  }

  // =========================================================================
  // 2. PARTNER OWES FP (Positive commercial balance: Partner owes for tours)
  // =========================================================================
  if (direction === "PARTNER_OWES_FP") {
    const overdueDays = Math.max(0, Number(daysOverdue) || 0);
    const rawOverdue = input.overdueAmount !== undefined && input.overdueAmount !== null
      ? Math.max(0, Number(String(input.overdueAmount).replace(/,/g, "")) || 0)
      : null;
    const rawDueNow = input.dueNowAmount !== undefined && input.dueNowAmount !== null
      ? Math.max(0, Number(String(input.dueNowAmount).replace(/,/g, "")) || 0)
      : null;

    // Detect if we have an exact overdue amount that is less than the total balance
    const isPartiallyOverdue = rawOverdue !== null && rawOverdue > 0.005 && rawOverdue < numAmount - 0.005;
    const isFullyOverdue = (rawOverdue !== null && rawOverdue >= numAmount - 0.005) || (rawOverdue === null && overdueDays > 0);
    const hasAnyOverdue = isPartiallyOverdue || isFullyOverdue;
    const isDueToday = !hasAnyOverdue && (isDueNow || (rawDueNow !== null && rawDueNow > 0.005));

    const formattedOverdue = formatMoney((rawOverdue ?? 0).toFixed(2));
    const withinTermsAmount = Math.max(0, numAmount - (rawOverdue ?? 0));
    const formattedWithinTerms = formatMoney(withinTermsAmount.toFixed(2));

    if (role === "partner") {
      if (isPartiallyOverdue) {
        return {
          direction: "PARTNER_OWES_FP",
          role: "partner",
          standingBadge: { key: "Partially Overdue", variant: "action" as const },
          standingSubtextKey: "Total balance is {total}. {overdue} is overdue past deadline, and {withinTerms} is within agreed payment terms.",
          standingSubtextValues: {
            total: `${formattedDisplay} ${currencyCode}`,
            overdue: `${formattedOverdue} ${currencyCode}`,
            withinTerms: `${formattedWithinTerms} ${currencyCode}`,
          },
          primaryCard: {
            titleKey: "Money You Owe",
            value: formattedDisplay,
            currencyCode,
            badgeKey: "PARTIALLY OVERDUE",
            badgeVariant: "action" as const,
            hintKey: "{overdue} is overdue past deadline. The remaining {withinTerms} is within agreed payment terms.",
            hintValues: {
              overdue: `${formattedOverdue} ${currencyCode}`,
              withinTerms: `${formattedWithinTerms} ${currencyCode}`,
            },
            footnoteKey: "*Payments are recorded after bank verification by platform staff.",
          },
          secondaryCard: {
            titleKey: "Overdue Amount",
            value: formattedOverdue,
            currencyCode,
            badgeKey: "OVERDUE",
            badgeVariant: "action" as const,
            hintKey: "Past agreed payment deadline. Please settle immediately.",
          },
          heldCard: {
            titleKey: "Within Agreed Terms",
            value: formattedWithinTerms,
            currencyCode,
            badgeKey: "WITHIN TERMS",
            badgeVariant: "neutral" as const,
            hintKey: "Payment scheduled according to agreed payment terms.",
          },
        };
      }

      const standingBadge = isFullyOverdue
        ? { key: "Payment Overdue", variant: "action" as const }
        : isDueToday
        ? { key: "Payment Due Today", variant: "warning" as const }
        : { key: "Not Overdue", variant: "neutral" as const };

      const standingSubtextKey = isFullyOverdue
        ? overdueDays > 0
          ? "Payment is overdue by {days} days past the agreed deadline."
          : "Payment is past the agreed deadline."
        : isDueToday
        ? "Payment is due today. Please arrange a bank transfer."
        : "Balance is within agreed payment terms (not overdue).";

      const primaryBadge = isFullyOverdue
        ? "OVERDUE"
        : isDueToday
        ? "DUE TODAY"
        : "NOT OVERDUE";

      const primaryBadgeVariant = isFullyOverdue
        ? ("action" as const)
        : isDueToday
        ? ("warning" as const)
        : ("neutral" as const);

      const primaryHintKey = isFullyOverdue
        ? overdueDays > 0
          ? "Overdue by {days} days past payment deadline."
          : "Entire balance is past agreed payment deadline."
        : isDueToday
        ? "Payment is due today ({dueNow})."
        : "Within agreed payment terms. Not overdue.";

      return {
        direction: "PARTNER_OWES_FP",
        role: "partner",
        standingBadge,
        standingSubtextKey,
        standingSubtextValues: isFullyOverdue && overdueDays > 0 ? { days: overdueDays } : undefined,
        primaryCard: {
          titleKey: "Money You Owe",
          value: formattedDisplay,
          currencyCode,
          badgeKey: primaryBadge,
          badgeVariant: primaryBadgeVariant,
          hintKey: primaryHintKey,
          hintValues: isFullyOverdue && overdueDays > 0
            ? { days: overdueDays }
            : isDueToday
            ? { dueNow: `${formattedDisplay} ${currencyCode}` }
            : undefined,
          footnoteKey: "*Payments are recorded after bank verification by platform staff.",
          termsSummary,
          settlementMethod: "Bank Wire",
          dueSchedule: "Day 5 of Next Month",
        },
        secondaryCard: null,
        heldCard: null,
      };
    }

    // Role === "admin"
    if (isPartiallyOverdue) {
      return {
        direction: "PARTNER_OWES_FP",
        role: "admin",
        standingBadge: { key: "Partially Overdue", variant: "action" as const },
        standingSubtextKey: "Partner balance is {total}. {overdue} is overdue past deadline, and {withinTerms} is within agreed payment terms.",
        standingSubtextValues: {
          total: `${formattedDisplay} ${currencyCode}`,
          overdue: `${formattedOverdue} ${currencyCode}`,
          withinTerms: `${formattedWithinTerms} ${currencyCode}`,
        },
        primaryCard: {
          titleKey: "Partner Owes Us",
          value: formattedDisplay,
          currencyCode,
          badgeKey: "PARTIALLY OVERDUE",
          badgeVariant: "action" as const,
          hintKey: "{overdue} is overdue past deadline. The remaining {withinTerms} is within agreed payment terms.",
          hintValues: {
            overdue: `${formattedOverdue} ${currencyCode}`,
            withinTerms: `${formattedWithinTerms} ${currencyCode}`,
          },
          footnoteKey: "*Settled when verified bank payment is recorded.",
        },
        secondaryCard: {
          titleKey: "Overdue Amount",
          value: formattedOverdue,
          currencyCode,
          badgeKey: "OVERDUE",
          badgeVariant: "action" as const,
          hintKey: "Past agreed payment deadline.",
        },
        heldCard: {
          titleKey: "Within Agreed Terms",
          value: formattedWithinTerms,
          currencyCode,
          badgeKey: "WITHIN TERMS",
          badgeVariant: "neutral" as const,
          hintKey: "Scheduled within agreed payment terms.",
        },
      };
    }

    const standingBadge = isFullyOverdue
      ? { key: "Partner Overdue", variant: "action" as const }
      : isDueToday
      ? { key: "Due Today", variant: "warning" as const }
      : { key: "Not Overdue", variant: "neutral" as const };

    const standingSubtextKey = isFullyOverdue
      ? overdueDays > 0
        ? "Partner is overdue by {days} days past agreed deadline."
        : "Partner is past the agreed deadline."
      : isDueToday
      ? "Payment is due today from partner."
      : "Partner balance is within agreed payment terms (not overdue).";

    const primaryBadge = isFullyOverdue
      ? "OVERDUE"
      : isDueToday
      ? "DUE TODAY"
      : "NOT OVERDUE";

    const primaryBadgeVariant = isFullyOverdue
      ? ("action" as const)
      : isDueToday
      ? ("warning" as const)
      : ("neutral" as const);

    const primaryHintKey = isFullyOverdue
      ? overdueDays > 0
        ? "Overdue by {days} days past deadline."
        : "Entire balance is past agreed payment deadline."
      : isDueToday
      ? "Payment due today ({dueNow})."
      : "Within agreed payment terms. Not overdue.";

    return {
      direction: "PARTNER_OWES_FP",
      role: "admin",
      standingBadge,
      standingSubtextKey,
      standingSubtextValues: isFullyOverdue && overdueDays > 0 ? { days: overdueDays } : undefined,
      primaryCard: {
        titleKey: "Partner Owes Us",
        value: formattedDisplay,
        currencyCode,
        badgeKey: primaryBadge,
        badgeVariant: primaryBadgeVariant,
        hintKey: primaryHintKey,
        hintValues: isFullyOverdue && overdueDays > 0
          ? { days: overdueDays }
          : isDueToday
          ? { dueNow: `${formattedDisplay} ${currencyCode}` }
          : undefined,
        footnoteKey: "*Settled when verified bank payment is recorded.",
        termsSummary,
        settlementMethod: "Bank Wire",
        dueSchedule: "Day 5 of Next Month",
      },
      secondaryCard: null,
      heldCard: null,
    };
  }

  // =========================================================================
  // 3. FP OWES PARTNER (Credit balance: Fourth Piramida owes partner)
  // =========================================================================
  const rawEligible = Number(input.eligibleCredit ?? numAmount);
  const eligibleCreditNum = Math.max(0, Math.min(rawAmount ? numAmount : 0, rawEligible));

  const rawUnavailable = Number(
    input.unavailableNetCredit ?? (numAmount - eligibleCreditNum)
  );
  const unavailableCreditNum = Math.max(0, rawUnavailable);
  const hasPendingClearance = unavailableCreditNum > 0.005;

  if (role === "partner") {
    return {
      direction: "FP_OWES_PARTNER",
      role: "partner",
      standingBadge: { key: "Credit in Your Favor", variant: "ready" },
      standingSubtextKey: "Credit balance calculated from verified bookings and settlements.",
      primaryCard: {
        titleKey: "Credit in Your Favor",
        value: formattedDisplay,
        currencyCode,
        badgeKey: "CREDIT",
        badgeVariant: "ready",
        hintKey:
          "Credit balance on your account. Can be applied to future tours or paid out once cleared.*",
        footnoteKey:
          "*Subject to account verification, clearance periods, and bank transfer limits.",
      },
      secondaryCard: {
        titleKey: "Available Credit",
        value: formatMoney(eligibleCreditNum.toFixed(2)),
        currencyCode,
        badgeKey: "CLEARED",
        badgeVariant: "ready",
        hintKey: "Cleared credit you can move to Wallet for bookings or bank payout.",
      },
      heldCard: hasPendingClearance
        ? {
            titleKey: "Pending Clearance",
            value: formatMoney(unavailableCreditNum.toFixed(2)),
            currencyCode,
            badgeKey: "HELD",
            badgeVariant: "warning",
            hintKey: "Credit temporarily held during routine tour review or open dispute.",
          }
        : null,
    };
  }

  // Role === "admin"
  return {
    direction: "FP_OWES_PARTNER",
    role: "admin",
    standingBadge: { key: "We Owe Partner", variant: "ready" },
    standingSubtextKey: "Commercial credit owed to partner on the platform.",
    primaryCard: {
      titleKey: "We Owe Partner",
      value: formattedDisplay,
      currencyCode,
      badgeKey: "CREDIT",
      badgeVariant: "ready",
      hintKey: "Credit balance on partner's account.",
      footnoteKey: "*Eligible credit can be paid out or transferred to partner wallet.",
    },
    secondaryCard: {
      titleKey: "Eligible for Payout or Transfer",
      value: formatMoney(eligibleCreditNum.toFixed(2)),
      currencyCode,
      badgeKey: "CLEARED",
      badgeVariant: "ready",
      hintKey: "Cleared credit eligible for bank payout or Wallet transfer.",
    },
    heldCard: hasPendingClearance
      ? {
          titleKey: "Pending Clearance",
          value: formatMoney(unavailableCreditNum.toFixed(2)),
          currencyCode,
          badgeKey: "HELD",
          badgeVariant: "warning",
          hintKey: "Credit temporarily held during routine tour review or open dispute.",
        }
      : null,
  };
}

export type PlatformOverviewKpiInput = {
  currencies: readonly { currencyCode: string; receivable: string; payable: string }[];
  debtorCount: number;
  totalPartners: number;
  reviewCount: number;
};

export type ResolvedPlatformOverviewKpis = {
  unpaidBalancesTitle: string;
  unpaidBalancesHint: string;
  unpaidCurrenciesSummary: string;
  openAgenciesTitle: string;
  openAgenciesHint: string;
  openAgenciesCount: number;
  payableCreditsTitle: string;
  payableCreditsHint: string;
  payableCurrenciesSummary: string;
  hasPayableCredits: boolean;
};

export function resolvePlatformOverviewKpis(
  input: PlatformOverviewKpiInput
): ResolvedPlatformOverviewKpis {
  const { currencies, debtorCount } = input;

  const unpaidCurrencies = currencies
    .filter((c) => (parseFloat(c.receivable) || 0) > 0)
    .map((c) => {
      const num = parseFloat(c.receivable) || 0;
      const fmt = num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return `${c.currencyCode === "USD" ? "$" : ""}${fmt} ${c.currencyCode}`;
    });

  const payableCurrencies = currencies
    .filter((c) => (parseFloat(c.payable) || 0) > 0)
    .map((c) => {
      const num = parseFloat(c.payable) || 0;
      const fmt = num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return `${c.currencyCode === "USD" ? "$" : ""}${fmt} ${c.currencyCode}`;
    });

  return {
    unpaidBalancesTitle: "Total Unpaid Commercial Balances",
    unpaidBalancesHint: "Net unpaid receivables across all partner agencies",
    unpaidCurrenciesSummary: unpaidCurrencies.length ? unpaidCurrencies.join(" · ") : "$0.00 USD",
    openAgenciesTitle: "Agencies with Open Balances",
    openAgenciesHint: "{count} agencies currently have open tour balances.",
    openAgenciesCount: debtorCount,
    payableCreditsTitle: "Total Credits Owed to Partners",
    payableCreditsHint: "Credit balances owed to partners across the platform.",
    payableCurrenciesSummary: payableCurrencies.length ? payableCurrencies.join(" · ") : "$0.00 USD",
    hasPayableCredits: payableCurrencies.length > 0,
  };
}

export type DebtDeskKpiInput = {
  totalLiabilityUsd: string | number;
  debtorCount: number;
  oldestUnsettledTourDate?: string | null | undefined;
  daysOverdue?: number | undefined;
};

export type ResolvedDebtDeskKpis = {
  deskTitle: string;
  deskSubtitle: string;
  totalOverdueTitle: string;
  totalOverdueValue: string;
  totalOverdueHint: string;
  agenciesCountTitle: string;
  agenciesCount: number;
  oldestOverdueTitle: string;
  oldestOverdueDate: string | null;
  oldestOverdueHint: string;
  rowLiabilityTitle: string;
  emptyStateTitle: string;
  emptyStateHint: string;
};

export function resolveDebtDeskKpis(input: DebtDeskKpiInput): ResolvedDebtDeskKpis {
  const numTotal = Number(input.totalLiabilityUsd) || 0;
  const formattedTotal = numTotal.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return {
    deskTitle: "Wallets Below Zero",
    deskSubtitle: "Monitor partner agencies with negative Wallet balances linked to operated tours and dispatch balance reminders.",
    totalOverdueTitle: "Total Wallet Deficit:",
    totalOverdueValue: `$${formattedTotal} USD`,
    totalOverdueHint: "Total negative cash balance owed across partner wallets.",
    agenciesCountTitle: "Agencies in Deficit",
    agenciesCount: input.debtorCount,
    oldestOverdueTitle: "Earliest Tour Operated:",
    oldestOverdueDate: input.oldestUnsettledTourDate ?? null,
    oldestOverdueHint: "Earliest tour date linked to an unrecovered wallet deficit.",
    rowLiabilityTitle: "Deficit Owed",
    emptyStateTitle: "No Negative Wallet Balances",
    emptyStateHint: "All partner agency wallets are currently in good standing with zero or positive funds.",
  };
}
