/** A rejected/expired transaction must not become a generic server error or an automatic replay. */
export function bookingContentionMessage(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const row = error as { code?: unknown; message?: unknown; meta?: { error?: unknown } };
  const detail = String(row.meta?.error ?? row.message ?? "");
  if (row.code === "P2024" || row.code === "P2028" && /unable to start a transaction|expired transaction|transaction.*tim(?:e|ed)[ -]?out/i.test(detail)) {
    return "This booking action could not finish while the service was busy. Refresh the booking to check its current status, then try again.";
  }
  return null;
}
