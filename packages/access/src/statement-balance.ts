type StatementBalance = { closingBalance: string; reconciliation?: { correctedClosingBalance: string } | null };
export function effectiveStatementBalance(statement: StatementBalance): string {
  return statement.reconciliation?.correctedClosingBalance ?? statement.closingBalance;
}
function minor(value: string): bigint {
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(value)) throw new Error("Invalid statement amount.");
    const negative = value.startsWith("-");
    const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
    const result = BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, "0"));
    return negative ? -result : result;
}
function money(result: bigint): string {
  const absolute = result < 0n ? -result : result;
  return `${result < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}
export function formatStatementAmount(value: string): string { return money(minor(value)); }
export function statementCollectionMovement(collected: string): string { return money(-minor(collected)); }
/** A frozen breakdown is usable only when it reconciles to this actual charge. */
export function statementChargeParts(charge: string, currency: string, context?: {
  costCurrencyCode?: string | null; tourCost?: string | null; extraCost?: string | null;
  isPartiallyCancelled?: boolean;
} | null): { tour: string; extra: string } {
  const total = minor(charge);
  if (context?.costCurrencyCode?.trim() === currency.trim() && context.tourCost != null) {
    if (context.isPartiallyCancelled) {
      return {
        tour: formatStatementAmount(context.tourCost),
        extra: context.extraCost ? formatStatementAmount(context.extraCost) : "0.00",
      };
    }
    if (context.extraCost != null) {
      const tour = minor(context.tourCost), extra = minor(context.extraCost);
      if (tour >= 0n && extra >= 0n && tour + extra === total) return { tour: money(tour), extra: money(extra) };
    }
  }
  return { tour: money(total), extra: "0.00" };
}
export function frozenStatementBalance(statement: { openingBalance: string; lines: readonly { signedAmount: string }[]; frozenNetMovement?: string }): string {
  if (statement.frozenNetMovement !== undefined) return money(minor(statement.openingBalance) + minor(statement.frozenNetMovement));
  return money(statement.lines.reduce((sum, line) => sum + minor(line.signedAmount), minor(statement.openingBalance)));
}

export function formatStatementBalanceDisplay(amountStr: string | number | null | undefined, currencyCode: string): {
  formattedAmount: string;
  isCredit: boolean;
  isDue: boolean;
  label: string;
  badgeClass: string;
  textClass: string;
} {
  const num = Number(amountStr ?? 0);
  if (isNaN(num)) {
    return {
      formattedAmount: `${amountStr} ${currencyCode}`,
      isCredit: false,
      isDue: false,
      label: "",
      badgeClass: "bg-muted text-muted-foreground",
      textClass: "text-foreground",
    };
  }
  const abs = Math.abs(num).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (num < 0) {
    return {
      formattedAmount: `+${abs} ${currencyCode}`,
      isCredit: true,
      isDue: false,
      label: "Credit",
      badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20",
      textClass: "text-emerald-700 dark:text-emerald-400",
    };
  }
  if (num > 0) {
    return {
      formattedAmount: `${abs} ${currencyCode}`,
      isCredit: false,
      isDue: true,
      label: "Due",
      badgeClass: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20",
      textClass: "text-amber-700 dark:text-amber-400",
    };
  }
  return {
    formattedAmount: `0.00 ${currencyCode}`,
    isCredit: false,
    isDue: false,
    label: "Settled",
    badgeClass: "bg-muted text-muted-foreground border border-border",
    textClass: "text-muted-foreground",
  };
}
