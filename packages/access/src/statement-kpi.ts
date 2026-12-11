export type StatementRole = "admin" | "partner";

export type StatementKpiInput = {
  openingBalance: string;
  closingBalance: string;
  currencyCode: string;
  role: StatementRole;
  periodStart?: string | undefined;
  periodEnd?: string | undefined;
  lines: readonly {
    signedAmount: string;
    count?: number;
    type: string;
    memo?: string | null | undefined;
    bookingId?: string | null | undefined;
  }[];
  reconciliation?: {
    originalOpeningBalance: string;
    originalClosingBalance: string;
    correctedClosingBalance: string;
    reason: string;
  } | null | undefined;
};

export type StatementCardDescriptor = {
  titleKey: string;
  value: string;
  currencyCode: string;
  badgeKey: string;
  badgeVariant: "action" | "ready" | "warning" | "neutral";
  hintKey: string;
  hintValues?: Record<string, string | number> | undefined;
  footnoteKey?: string | undefined;
  rawCents: bigint;
};

export type StatementBreakdownCategory =
  | "TOUR_CHARGES"
  | "CANCELLATION_FEES"
  | "GUEST_COLLECTIONS"
  | "PARTNER_PAYMENTS"
  | "WALLET_TRANSFERS"
  | "ADJUSTMENTS"
  | "REVERSALS"
  | "AUDIT_CORRECTION";

export type StatementBreakdownItem = {
  category: StatementBreakdownCategory;
  titleKey: string;
  count: number;
  signedCents: bigint;
  formattedSigned: string;
  hintKey: string;
  hintValues?: Record<string, string | number> | undefined;
};

export type ResolvedStatementKpis = {
  role: StatementRole;
  currencyCode: string;
  startCard: StatementCardDescriptor;
  changesCard: StatementCardDescriptor;
  endCard: StatementCardDescriptor;
  breakdown: readonly StatementBreakdownItem[];
  equation: {
    startFormatted: string;
    changesFormatted: string;
    endFormatted: string;
    isReconciled: boolean;
    formula: string;
  };
  standingSummary: {
    titleKey: string;
    hintKey: string;
    badgeKey: string;
    badgeVariant: "action" | "ready" | "warning" | "neutral";
  };
};

/**
 * Converts decimal currency string to exact integer cents (bigint).
 * Strictly avoids floating point inaccuracies.
 */
export function parseToCents(value: string | number | null | undefined): bigint {
  const str = String(value ?? "0.00").trim().replace(/,/g, "");
  if (!str || str === "0") return 0n;
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(str);
  if (!match) return 0n;
  const isNeg = Boolean(match[1]);
  const whole = BigInt(match[2]!);
  const fractionStr = (match[3] ?? "").padEnd(2, "0").slice(0, 2);
  const fraction = BigInt(fractionStr);
  const total = whole * 100n + fraction;
  return isNeg ? -total : total;
}

/**
 * Formats exact integer cents to signed 2-decimal money string.
 */
export function formatCents(cents: bigint, currencyCode = ""): string {
  const isNeg = cents < 0n;
  const abs = isNeg ? -cents : cents;
  const whole = abs / 100n;
  const fraction = String(abs % 100n).padStart(2, "0");
  const wholeFmt = whole.toLocaleString("en-US");
  const prefix = isNeg ? "-" : "+";
  const suffix = currencyCode ? ` ${currencyCode}` : "";
  return `${prefix}${wholeFmt}.${fraction}${suffix}`;
}

/**
 * Formats exact integer cents to unsigned absolute 2-decimal money string.
 */
export function formatAbsCents(cents: bigint, currencyCode = ""): string {
  const abs = cents < 0n ? -cents : cents;
  const whole = abs / 100n;
  const fraction = String(abs % 100n).padStart(2, "0");
  const wholeFmt = whole.toLocaleString("en-US");
  const suffix = currencyCode ? ` ${currencyCode}` : "";
  return `${wholeFmt}.${fraction}${suffix}`;
}

/**
 * Pure, deterministic resolver for Statement KPIs and exact signed breakdown.
 * Ensures the fundamental accounting identity:
 *   Balance at Start + Changes This Period = Balance at End
 * is preserved down to the cent without floating-point errors.
 */
export function resolveStatementKpis(input: StatementKpiInput): ResolvedStatementKpis {
  const {
    openingBalance,
    closingBalance,
    currencyCode,
    role,
    lines = [],
    reconciliation,
    periodStart,
    periodEnd,
  } = input;

  const startCents = parseToCents(openingBalance);

  // Group and sum actual signed ledger lines
  let tourChargesCents = 0n;
  let tourChargesCount = 0;

  let cancellationCents = 0n;
  let cancellationCount = 0;

  let guestCollectionsCents = 0n;
  let guestCollectionsCount = 0;

  let partnerPaymentsCents = 0n;
  let partnerPaymentsCount = 0;

  let walletTransfersCents = 0n;
  let walletTransfersCount = 0;

  let adjustmentsCents = 0n;
  let adjustmentsCount = 0;

  let reversalsCents = 0n;
  let reversalsCount = 0;

  let totalChangesCents = 0n;

  for (const line of lines) {
    const lineCents = parseToCents(line.signedAmount);
    totalChangesCents += lineCents;

    const t = line.type ?? "";
    if (t.includes("REVERSAL")) {
      reversalsCents += lineCents;
      reversalsCount += line.count ?? 1;
    } else if (t === "CANCELLATION_CHARGE" || t === "NO_SHOW_CHARGE") {
      cancellationCents += lineCents;
      cancellationCount += line.count ?? 1;
    } else if (t.endsWith("CHARGE")) {
      tourChargesCents += lineCents;
      tourChargesCount += line.count ?? 1;
    } else if (t.includes("COLLECTION")) {
      guestCollectionsCents += lineCents;
      guestCollectionsCount += line.count ?? 1;
    } else if (t === "PARTNER_PAYMENT") {
      partnerPaymentsCents += lineCents;
      partnerPaymentsCount += line.count ?? 1;
    } else if (
      t.includes("WALLET") ||
      t === "FINANCE_TO_WALLET" ||
      t === "FINANCE_WITHDRAWAL" ||
      t === "FINANCE_RETURN_CREDIT"
    ) {
      walletTransfersCents += lineCents;
      walletTransfersCount += line.count ?? 1;
    } else {
      adjustmentsCents += lineCents;
      adjustmentsCount += line.count ?? 1;
    }
  }

  // Handle audit reconciliation if present and authorized with valid correctedClosingBalance
  const hasAuthorizedReconciliation = Boolean(
    reconciliation &&
      typeof reconciliation.correctedClosingBalance === "string" &&
      reconciliation.correctedClosingBalance.trim() !== ""
  );

  const endCents = hasAuthorizedReconciliation
    ? parseToCents(reconciliation!.correctedClosingBalance)
    : parseToCents(closingBalance);

  const rawAuditCorrection = hasAuthorizedReconciliation
    ? endCents - (startCents + totalChangesCents)
    : 0n;

  const effectiveChangesCents = totalChangesCents + rawAuditCorrection;
  const isReconciled = startCents + effectiveChangesCents === endCents;

  // Build the breakdown array with non-zero or active categories
  const breakdown: StatementBreakdownItem[] = [];

  if (tourChargesCount > 0 || tourChargesCents !== 0n) {
    breakdown.push({
      category: "TOUR_CHARGES",
      titleKey: "Tour Bookings",
      count: tourChargesCount,
      signedCents: tourChargesCents,
      formattedSigned: formatCents(tourChargesCents, currencyCode),
      hintKey: "{count} booking charge(s)",
      hintValues: { count: tourChargesCount },
    });
  }

  if (cancellationCount > 0 || cancellationCents !== 0n) {
    breakdown.push({
      category: "CANCELLATION_FEES",
      titleKey: "Cancellations",
      count: cancellationCount,
      signedCents: cancellationCents,
      formattedSigned: formatCents(cancellationCents, currencyCode),
      hintKey: "{count} cancellation charge(s)",
      hintValues: { count: cancellationCount },
    });
  }

  if (guestCollectionsCount > 0 || guestCollectionsCents !== 0n) {
    breakdown.push({
      category: "GUEST_COLLECTIONS",
      titleKey: "Guest Collections",
      count: guestCollectionsCount,
      signedCents: guestCollectionsCents,
      formattedSigned: formatCents(guestCollectionsCents, currencyCode),
      hintKey: "{count} cash collection(s) from guests",
      hintValues: { count: guestCollectionsCount },
    });
  }

  if (partnerPaymentsCount > 0 || partnerPaymentsCents !== 0n) {
    breakdown.push({
      category: "PARTNER_PAYMENTS",
      titleKey: "Bank Payments",
      count: partnerPaymentsCount,
      signedCents: partnerPaymentsCents,
      formattedSigned: formatCents(partnerPaymentsCents, currencyCode),
      hintKey: "{count} direct bank payment(s) received",
      hintValues: { count: partnerPaymentsCount },
    });
  }

  if (walletTransfersCount > 0 || walletTransfersCents !== 0n) {
    breakdown.push({
      category: "WALLET_TRANSFERS",
      titleKey: "Wallet Transfers",
      count: walletTransfersCount,
      signedCents: walletTransfersCents,
      formattedSigned: formatCents(walletTransfersCents, currencyCode),
      hintKey: "{count} transfer(s) between Wallet and Statement",
      hintValues: { count: walletTransfersCount },
    });
  }

  if (adjustmentsCount > 0 || adjustmentsCents !== 0n) {
    breakdown.push({
      category: "ADJUSTMENTS",
      titleKey: "Adjustments",
      count: adjustmentsCount,
      signedCents: adjustmentsCents,
      formattedSigned: formatCents(adjustmentsCents, currencyCode),
      hintKey: "{count} manual accounting adjustment(s)",
      hintValues: { count: adjustmentsCount },
    });
  }

  if (reversalsCount > 0 || reversalsCents !== 0n) {
    breakdown.push({
      category: "REVERSALS",
      titleKey: "Reversals",
      count: reversalsCount,
      signedCents: reversalsCents,
      formattedSigned: formatCents(reversalsCents, currencyCode),
      hintKey: "{count} reversed entry(ies)",
      hintValues: { count: reversalsCount },
    });
  }

  if (rawAuditCorrection !== 0n) {
    breakdown.push({
      category: "AUDIT_CORRECTION",
      titleKey: "Reconciliation Adjustment",
      count: 1,
      signedCents: rawAuditCorrection,
      formattedSigned: formatCents(rawAuditCorrection, currencyCode),
      hintKey: "Reconciliation adjustment ({reason})",
      hintValues: { reason: reconciliation?.reason ?? "Reconciliation" },
    });
  }

  // =========================================================================
  // CARD 1: Starting Balance
  // =========================================================================
  const startCard: StatementCardDescriptor = {
    titleKey: "Starting Balance",
    value: formatAbsCents(startCents),
    currencyCode,
    badgeKey:
      startCents > 0n
        ? role === "partner"
          ? "Balance Due"
          : "Due from Partner"
        : startCents < 0n
        ? "Credit"
        : "Zero Balance",
    badgeVariant:
      startCents > 0n ? "warning" : startCents < 0n ? "ready" : "neutral",
    hintKey:
      startCents > 0n
        ? role === "partner"
          ? "Outstanding balance at the start of this period."
          : "Outstanding balance partner owed at the start of this period."
        : startCents < 0n
        ? role === "partner"
          ? "Credit balance in your favor at the start of this period."
          : "Credit balance owed to partner at the start of this period."
        : "Account had a zero balance at the start of this period.",
    rawCents: startCents,
  };

  // =========================================================================
  // CARD 2: Period Activity
  // =========================================================================
  const changesCard: StatementCardDescriptor = {
    titleKey: "Period Activity",
    value:
      effectiveChangesCents > 0n
        ? `+${formatAbsCents(effectiveChangesCents)}`
        : effectiveChangesCents < 0n
        ? `-${formatAbsCents(effectiveChangesCents)}`
        : "0.00",
    currencyCode,
    badgeKey:
      effectiveChangesCents > 0n
        ? "Charges Added"
        : effectiveChangesCents < 0n
        ? "Payments / Credits"
        : "No Change",
    badgeVariant:
      effectiveChangesCents > 0n
        ? "warning"
        : effectiveChangesCents < 0n
        ? "ready"
        : "neutral",
    hintKey:
      effectiveChangesCents > 0n
        ? "Total new charges added {amount} this period."
        : effectiveChangesCents < 0n
        ? "Payments and collections reduced the balance by {amount}."
        : "No net change across this period's activity.",
    hintValues: {
      amount: `${formatAbsCents(effectiveChangesCents)} ${currencyCode}`,
    },
    rawCents: effectiveChangesCents,
  };

  // =========================================================================
  // CARD 3: Ending Balance
  // =========================================================================
  const endCard: StatementCardDescriptor = {
    titleKey: "Ending Balance",
    value: formatAbsCents(endCents),
    currencyCode,
    badgeKey:
      endCents > 0n
        ? role === "partner"
          ? "Amount Due"
          : "Due from Partner"
        : endCents < 0n
        ? role === "partner"
          ? "Account Credit"
          : "Partner Credit"
        : "Fully Settled",
    badgeVariant:
      endCents > 0n ? "warning" : endCents < 0n ? "ready" : "neutral",
    hintKey:
      endCents > 0n
        ? role === "partner"
          ? "Total balance due for settlement for this period."
          : "Total balance owed by partner for settlement for this period."
        : endCents < 0n
        ? role === "partner"
          ? "Credit balance in your favor for this period."
          : "Credit balance owed to partner for this period."
        : "All charges, payments, and movements balanced to zero.",
    footnoteKey: hasAuthorizedReconciliation
      ? "*Reconciled closing balance reflecting verified audit correction."
      : undefined,
    rawCents: endCents,
  };

  // Standing Summary Box
  const standingSummary = {
    titleKey:
      endCents > 0n
        ? role === "partner"
          ? "Amount Due"
          : "Due from Partner"
        : endCents < 0n
        ? role === "partner"
          ? "Account Credit"
          : "Partner Credit"
        : "Fully Settled",
    hintKey:
      endCents > 0n
        ? role === "partner"
          ? "Please arrange bank transfer for the ending balance by your payment deadline."
          : "Partner has an outstanding ending balance for this period."
        : endCents < 0n
        ? role === "partner"
          ? "Credit balance can be transferred to Wallet once cleared."
          : "Commercial credit owed to partner for this period."
        : "Zero balance remaining for this statement period.",
    badgeKey:
      endCents > 0n ? "Amount Due" : endCents < 0n ? "Account Credit" : "Fully Settled",
    badgeVariant:
      endCents > 0n ? ("warning" as const) : endCents < 0n ? ("ready" as const) : ("neutral" as const),
  };

  const startFormatted = `${startCents < 0n ? "-" : ""}${formatAbsCents(startCents)} ${currencyCode}`;
  const changesFormatted = `${effectiveChangesCents < 0n ? "-" : "+"}${formatAbsCents(effectiveChangesCents)} ${currencyCode}`;
  const endFormatted = `${endCents < 0n ? "-" : ""}${formatAbsCents(endCents)} ${currencyCode}`;

  return {
    role,
    currencyCode,
    startCard,
    changesCard,
    endCard,
    breakdown,
    equation: {
      startFormatted,
      changesFormatted,
      endFormatted,
      isReconciled,
      formula: `${startFormatted} ${changesFormatted.startsWith("-") ? "-" : "+"} ${formatAbsCents(effectiveChangesCents)} ${currencyCode} = ${endFormatted}`,
    },
    standingSummary,
  };
}
