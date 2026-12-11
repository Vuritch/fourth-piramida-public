export function databaseErrorDetails(error: unknown): string {
  const seen = new Set<object>();
  const values: string[] = [];
  function visit(value: unknown, depth: number) {
    if (depth > 6 || value === null || value === undefined) return;
    if (typeof value === "string") { values.push(value.slice(0, 20000)); return; }
    if (typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    for (const key of ["message", "code", "meta", "cause", "originalError", "driverAdapterError", "database_error", "constraint", "constraint_name"]) {
      visit((value as Record<string, unknown>)[key], depth + 1);
    }
  }
  visit(error, 0);
  return values.join(" ");
}
export function financialPeriodConflict(error: unknown): string | null {
  // Prisma's driver adapter wraps database constraint errors. Only match our
  // fixed markers; never send driver messages or SQL text to the browser.
  const details = databaseErrorDetails(error);
  if (details.includes("partner_statements_active_period_excl")) return "This period overlaps an existing statement in this currency.";
  if (details.includes("STATEMENT_RECONCILIATION_INVALID")) return "The reconciliation does not match the issued statement and its frozen lines.";
  if (details.includes("FINANCIAL_PERIOD_CLOSED")) {
    return "This financial period is closed. Post a separate correction dated in an open period.";
  }
  if (details.includes("STATEMENT_SNAPSHOT_STALE")) {
    return "Financial movements changed after preparation. Void this statement and prepare it again before issuing.";
  }
  return null;
}
