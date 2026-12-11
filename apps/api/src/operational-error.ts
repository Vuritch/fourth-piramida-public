import { randomUUID } from "node:crypto";
/** PostgreSQL rolls these transactions back. Retrying requires a fresh transaction. */
export function databaseConcurrencyConflict(error: unknown): boolean {
  const seen = new Set<object>();
  const visit = (value: unknown, depth: number): boolean => {
    if (!value || typeof value !== "object" || depth > 8 || seen.has(value)) return false;
    seen.add(value); const row = value as Record<string, unknown>;
    return ["code", "originalCode"].some(key => ["P2034", "40001", "40P01"].includes(String(row[key] ?? "")))
      || ["cause", "meta", "originalError", "driverAdapterError"].some(key => visit(row[key], depth + 1));
  };
  return visit(error, 0);
}

/** Only wrap a single, database-only transaction; external side effects are never replayed. */
export async function retryDatabaseTransaction<T>(transaction: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await transaction(); }
    catch (error) {
      if (attempt >= 2 || !databaseConcurrencyConflict(error)) throw error;
      await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 20 + Math.floor(Math.random() * 30)));
    }
  }
}
export function temporaryDatabaseFailure(error: unknown): boolean {
  const seen = new Set<object>();
  const visit = (value: unknown, depth: number): boolean => {
    if (!value || typeof value !== "object" || depth > 6 || seen.has(value)) return false;
    seen.add(value); const row = value as Record<string, unknown>;
    if (["code", "originalCode"].some(key => ["P2024", "P2037", "53300", "57014", "55P03", "57P03", "08006", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT"].includes(String(row[key] ?? "")))) return true;
    if (["message", "originalMessage"].some(key => typeof row[key] === "string" && /timeout exceeded when trying to connect|timed out fetching a new connection from the connection pool|unable to start a transaction in the given time/i.test(row[key] as string))) return true;
    return ["cause", "meta", "originalError", "driverAdapterError"].some(key => visit(row[key], depth + 1));
  };
  return visit(error, 0);
}
/** Diagnostics deliberately omit raw driver messages, SQL, credentials and guest data. */
export function operationalError(error: unknown) {
  const seen = new Set<object>(); let code: string | null = null; let constraint: string | null = null;
  const visit = (value: unknown, depth: number) => {
    if (!value || typeof value !== "object" || depth > 5 || seen.has(value)) return;
    seen.add(value); const row = value as Record<string, unknown>;
    for (const key of ["code", "originalCode"]) if (typeof row[key] === "string" && /^[A-Z0-9_]{1,40}$/.test(row[key])) code = row[key];
    for (const key of ["constraint", "constraint_name"]) if (typeof row[key] === "string" && /^[a-z0-9_]{1,100}$/i.test(row[key])) constraint = row[key];
    for (const key of ["cause", "meta", "originalError", "driverAdapterError"]) visit(row[key], depth + 1);
  };
  visit(error, 0);
  const name = error instanceof Error && /^[a-z0-9_]{1,80}$/i.test(error.name) ? error.name : "OperationError";
  const hint = name === "FinancialIntegrityError" ? "Financial balances need reconciliation. Run the integrity diagnostic."
    : name === "BookingCompletionError" ? "Review bookings needing timing review or partner ledger accounts for interrupted completion transitions."
    : ["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET"].includes(code ?? "") ? "A dependency connection failed. Check service connectivity and configuration."
    : ["P2034", "40001", "40P01"].includes(code ?? "") ? "Concurrent database updates conflicted. Retry the complete rolled-back transaction using current data."
    : code === "57014" ? "A database query exceeded its time limit. Check query duration and indexes."
    : code === "55P03" ? "A database lock exceeded its wait limit. Check competing operations."
    : code ? "An operation failed. Use the structured error code and constraint to diagnose it."
    : "An operation failed. Run dependency and worker diagnostics using this reference.";
  return { errorRef: randomUUID(), errorName: name, errorCode: code, constraint, hint };
}
