export type WalletKpiInputs = {
  total: string | number;
  reserved: string | number;
  available?: string | number | undefined;
  outgoingRestricted?: boolean | undefined;
  status?: string | undefined;
  admin?: boolean | undefined;
  tourProfits?: string | number | undefined;
};

export type WalletKpiState =
  | "POSITIVE_NO_HOLDS"
  | "POSITIVE_WITH_HOLDS"
  | "HOLD_SHORTAGE"
  | "CASH_DEFICIT"
  | "SAFETY_PAUSED";

export type WalletCardDescriptor = {
  titleKey: string;
  value: string;
  badgeKey?: string | undefined;
  badgeVariant?: "ready" | "paused" | "action" | "neutral" | "warning" | undefined;
  hintKey: string;
  hintValues?: Record<string, string | number> | undefined;
  footnoteKey?: string | undefined;
};

export type ResolvedWalletKpis = {
  state: WalletKpiState;
  numTotal: number;
  numReserved: number;
  numSpendable: number;
  numDeficit: number;
  numHoldShortage: number;
  numTourProfits?: number;
  primaryCard: WalletCardDescriptor;
  holdsCard: WalletCardDescriptor | null;
  secondaryAlertCard: WalletCardDescriptor | null;
  totalCard: WalletCardDescriptor | null;
  tourProfitsCard: WalletCardDescriptor | null;
  subDetail: {
    textKey: string;
    textValues?: Record<string, string | number> | undefined;
  } | null;
};

export function resolveWalletKpis(
  inputs: WalletKpiInputs,
  formatMoney: (val: number | string) => string
): ResolvedWalletKpis {
  const numTotal = Number(inputs.total) || 0;
  const numReserved = Math.max(0, Number(inputs.reserved) || 0);
  const admin = Boolean(inputs.admin);
  const outgoingRestricted = Boolean(inputs.outgoingRestricted);
  const numTourProfits = Math.max(0, Number(inputs.tourProfits) || 0);

  const spendableTitle = admin ? "Partner's Spendable Money" : "Money You Can Spend";
  const spendableHint = admin
    ? "Available for new tour bookings and payout requests."
    : "Available for your tour bookings and withdrawals.";
  const footnoteKey = undefined;

  // 1. Actual Cash Deficit (Total < 0)
  // When cash is below zero, deficit takes absolute priority so the user is never
  // shown a confusing "$0.00 Money You Can Spend [SPENDING PAUSED]" card next to their deficit.
  if (numTotal < 0) {
    const deficit = Math.abs(numTotal);
    return {
      state: "CASH_DEFICIT",
      numTotal,
      numReserved,
      numSpendable: 0,
      numDeficit: deficit,
      numHoldShortage: 0,
      numTourProfits,
      primaryCard: {
        titleKey: admin ? "Partner Wallet Below Zero" : "Wallet Below Zero",
        value: formatMoney(numTotal),
        badgeKey: "ACTION REQUIRED",
        badgeVariant: "action",
        hintKey: "Top up to clear this deficit and restore active wallet balance.",
        hintValues: { amount: formatMoney(deficit) },
      },
      holdsCard:
        numReserved > 0
          ? {
              titleKey: "Money on Hold",
              value: formatMoney(numReserved),
              badgeKey: "LOCKED",
              badgeVariant: "warning",
              hintKey: "Reserved for upcoming tours and pending payouts.",
            }
          : null,
      tourProfitsCard:
        numTourProfits > 0
          ? {
              titleKey: "Tour Profits",
              value: `+ ${formatMoney(numTourProfits)}`,
              badgeKey: "Credited",
              badgeVariant: "ready",
              hintKey: "Already applied to your balance.",
            }
          : null,
      secondaryAlertCard: null,
      totalCard: null,
      subDetail: null,
    };
  }

  // 2. Safety Paused / Restricted Account (Total >= 0)
  if (outgoingRestricted) {
    return {
      state: "SAFETY_PAUSED",
      numTotal,
      numReserved,
      numSpendable: 0,
      numDeficit: 0,
      numHoldShortage: 0,
      numTourProfits,
      primaryCard: {
        titleKey: spendableTitle,
        value: formatMoney(0),
        badgeKey: "Spending Paused",
        badgeVariant: "paused",
        hintKey: "Wallet spending and payouts are temporarily paused by platform safety control.",
      },
      holdsCard:
        numReserved > 0
          ? {
              titleKey: "Money on Hold",
              value: formatMoney(numReserved),
              badgeKey: "LOCKED",
              badgeVariant: "warning",
              hintKey: "Reserved for upcoming tours and pending payouts.",
            }
          : null,
      secondaryAlertCard: null,
      totalCard: {
        titleKey: "Total Wallet Balance",
        value: formatMoney(numTotal),
        hintKey: "Total wallet balance (Available + On Hold).",
      },
      tourProfitsCard: null,
      subDetail: null,
    };
  }

  // 3. Hold Shortage (Total >= 0, but Total < Reserved)
  if (numTotal < numReserved) {
    const needed = numReserved - numTotal;
    return {
      state: "HOLD_SHORTAGE",
      numTotal,
      numReserved,
      numSpendable: 0,
      numDeficit: 0,
      numHoldShortage: needed,
      numTourProfits,
      primaryCard: {
        titleKey: spendableTitle,
        value: formatMoney(0),
        badgeKey: "HOLD SHORTAGE",
        badgeVariant: "warning",
        hintKey: "All wallet cash is locked for holds.",
      },
      holdsCard: {
        titleKey: "Money on Hold",
        value: formatMoney(numReserved),
        badgeKey: "LOCKED",
        badgeVariant: "warning",
        hintKey: "Locked for confirmed upcoming tours.",
      },
      secondaryAlertCard: {
        titleKey: "Funds Needed for Holds",
        value: formatMoney(needed),
        badgeKey: "TOP-UP NEEDED",
        badgeVariant: "warning",
        hintKey:
          "Your wallet has {total} USD, but {reserved} USD is on hold for tours. Add {needed} USD to fully secure your holds.",
        hintValues: {
          total: formatMoney(numTotal),
          reserved: formatMoney(numReserved),
          needed: formatMoney(needed),
        },
      },
      totalCard: null,
      tourProfitsCard: null,
      subDetail: {
        textKey: "Total Wallet Cash: {total} USD (less than active holds)",
        textValues: { total: formatMoney(numTotal) },
      },
    };
  }

  // 4. Positive Balance with Active Holds (Total >= Reserved > 0)
  if (numReserved > 0) {
    const spendable = numTotal - numReserved;
    return {
      state: "POSITIVE_WITH_HOLDS",
      numTotal,
      numReserved,
      numSpendable: spendable,
      numDeficit: 0,
      numHoldShortage: 0,
      numTourProfits,
      primaryCard: {
        titleKey: spendableTitle,
        value: formatMoney(spendable),
        badgeKey: "READY",
        badgeVariant: "ready",
        hintKey: spendableHint,
        footnoteKey,
      },
      holdsCard: {
        titleKey: "Money on Hold",
        value: formatMoney(numReserved),
        badgeKey: "LOCKED",
        badgeVariant: "warning",
        hintKey: "Reserved for upcoming tours and pending payouts.",
      },
      secondaryAlertCard: null,
      totalCard: {
        titleKey: "Total Wallet Balance",
        value: formatMoney(numTotal),
        hintKey: "Total wallet balance (Available + On Hold).",
      },
      tourProfitsCard: null,
      subDetail: null,
    };
  }

  // 5. Positive or Zero with No Holds (Reserved === 0)
  const zeroSpendableHint = admin
    ? "Partner wallet has no cash. Add funds to spend with wallet cash, or use commercial credit terms if eligible.*"
    : "Your wallet has no cash. Add funds to spend with wallet cash, or use commercial credit terms if eligible.*";
  const zeroFootnote = "*Subject to account safety status, hold requirements, and booking rules.";

  return {
    state: "POSITIVE_NO_HOLDS",
    numTotal,
    numReserved: 0,
    numSpendable: numTotal,
    numDeficit: 0,
    numHoldShortage: 0,
    numTourProfits,
    primaryCard: {
      titleKey: spendableTitle,
      value: formatMoney(numTotal),
      badgeKey: numTotal > 0 ? "READY" : "ZERO",
      badgeVariant: numTotal > 0 ? "ready" : "neutral",
      hintKey: numTotal > 0 ? spendableHint : zeroSpendableHint,
      footnoteKey: numTotal > 0 ? undefined : zeroFootnote,
    },
    holdsCard: null,
    secondaryAlertCard: null,
    totalCard: null,
    tourProfitsCard: null,
    subDetail: {
      textKey: "Total Wallet Balance: {total} USD (no active holds)",
      textValues: { total: formatMoney(numTotal) },
    },
  };
}
