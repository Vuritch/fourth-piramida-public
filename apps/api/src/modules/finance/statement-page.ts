import { statementStatistics, type StatementProjectionLine } from "@fourth-piramida/access";

export type StatementPageFilter = { page: number; limit: number; view: "EXCURSIONS" | "COLLECTIONS" | "OTHER" | "WALLET" | "LEDGER"; search: string };
const wallet = (type: string) => type.toUpperCase().includes("WALLET") || ["FINANCE_TO_WALLET", "FINANCE_WITHDRAWAL"].includes(type.toUpperCase());

export function statementPage<T extends { lines: readonly StatementProjectionLine[]; currencyCode: string; bookingSnapshots?: unknown }>(detail: T, filter: StatementPageFilter) {
  const bookings = new Map<string, StatementProjectionLine>();
  const byType = new Map<string, { type: string; signedAmount: string; count: number }>();
  // Integer cents preserve the immutable signed ledger identity.
  const cents = (amount: string) => BigInt(amount.replace(".", ""));
  const money = (value: bigint) => `${value < 0 ? "-" : ""}${(value < 0 ? -value : value) / 100n}.${String((value < 0 ? -value : value) % 100n).padStart(2, "0")}`;
  let net = 0n, walletTotal = 0;
  for (const line of detail.lines) {
    net += cents(line.signedAmount);
    const prior = byType.get(line.type);
    byType.set(line.type, { type: line.type, signedAmount: money(cents(prior?.signedAmount ?? "0.00") + cents(line.signedAmount)), count: (prior?.count ?? 0) + 1 });
    if (wallet(line.type)) { walletTotal += Math.abs(Number(line.signedAmount)); continue; }
    if (!line.bookingId) continue;
    const previous = bookings.get(line.bookingId), cancellation = ["CANCELLATION_CHARGE", "NO_SHOW_CHARGE"].includes(line.type);
    bookings.set(line.bookingId, { ...line,
      signedAmount: money(cents(previous?.signedAmount ?? "0.00") + cents(line.signedAmount)),
      bookingChargeAmount: money(cents(previous?.bookingChargeAmount ?? "0.00") + (line.type === "BOOKING_B2B_CHARGE" ? cents(line.signedAmount) : 0n)),
      cancellationChargeAmount: money(cents(previous?.cancellationChargeAmount ?? "0.00") + (cancellation ? cents(line.signedAmount) : 0n)),
      hasCancellationCharge: Boolean(previous?.hasCancellationCharge || cancellation),
      isCancelled: Boolean(previous?.isCancelled || cancellation || line.booking?.status === "CANCELLED" || line.booking?.exceptionStatus === "CANCELLED"),
    });
  }
  let rows = filter.view === "LEDGER" ? [...detail.lines] : filter.view === "WALLET" ? detail.lines.filter(line => wallet(line.type)) : filter.view === "OTHER" ? detail.lines.filter(line => !line.bookingId && !wallet(line.type)) : [...bookings.values()];
  if (filter.view === "COLLECTIONS") rows = rows.filter(line => Number(line.booking?.actualCollectionAmount ?? 0) !== 0);
  if (filter.search) {
    const query = filter.search.toLocaleLowerCase();
    rows = rows.filter(line => [line.booking?.pickupHotelName, line.booking?.roomNumber, line.booking?.product?.name, line.booking?.officialReference, line.booking?.leadGuestName, line.memo, line.bookingId, line.type].some(value => typeof value === "string" && value.toLocaleLowerCase().includes(query)));
  }
  const start = (filter.page - 1) * filter.limit;
  const { bookingSnapshots: _snapshots, lines: _lines, ...header } = detail;
  return { ...header, lines: rows.slice(start, start + filter.limit), frozenNetMovement: money(net),
    linePage: { total: rows.length, nextPage: start + filter.limit < rows.length ? filter.page + 1 : null, view: filter.view },
    summary: { stats: statementStatistics(detail), kpiLines: [...byType.values()], walletTotal, walletCount: detail.lines.filter(line => wallet(line.type)).length, lineCount: detail.lines.length } };
}
