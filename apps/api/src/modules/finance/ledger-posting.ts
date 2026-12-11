import type { DatabaseClient, Prisma } from "@fourth-piramida/database";
import type { database } from "../../database.js";

export class LedgerConflictError extends Error {
  constructor(message: string) { super(message); this.name = "LedgerConflictError"; }
}
export class LedgerNotFoundError extends Error {
  constructor() { super("The ledger entry was not found."); this.name = "LedgerNotFoundError"; }
}
type LedgerData = Parameters<DatabaseClient["ledgerEntry"]["create"]>[0]["data"];
type PostingClient = Pick<typeof database, "ledgerEntry" | "booking">;

function validatePosting(data: LedgerData) {
  if (!data.partnerCompanyId || !data.currencyCode || !/^[A-Z]{3}$/.test(data.currencyCode) ||
    !data.idempotencyKey || data.idempotencyKey.length > 200 ||
    !data.sourceEntityType || data.sourceEntityType.length > 64 || !data.sourceEntityId ||
    data.origin !== "SYSTEM" && !data.createdByUserId || data.memo && data.memo.length > 500) {
    throw new LedgerConflictError("The ledger posting metadata is invalid.");
  }
  const amount = typeof data.signedAmount === "object" ? data.signedAmount.toFixed(2) : String(data.signedAmount);
  if (!/^-?\d{1,12}\.\d{2}$/.test(amount)) throw new LedgerConflictError("Ledger amounts require exactly two decimal places.");
  const minor = BigInt(amount.replace(".", ""));
  const positive = ["BOOKING_B2B_CHARGE", "CANCELLATION_CHARGE", "NO_SHOW_CHARGE", "PARTNER_PAYOUT", "FINANCE_TO_WALLET", "FINANCE_WITHDRAWAL", "PAYOUT_FEE", "WALLET_RECOVERY_DEBT"];
  const negative = ["MONTHLY_WALLET_TRANSFER", "FP_COLLECTION_APPLIED_TO_B2B", "FP_COLLECTION_APPLIED_TO_EXCEPTION", "PARTNER_CREDIT", "PARTNER_PAYMENT", "WALLET_SETTLEMENT", "WALLET_RECOVERY_PAYMENT", "FINANCE_RETURN_CREDIT"];
  if (!minor || positive.includes(data.type) && minor < 0n || negative.includes(data.type) && minor > 0n) {
    throw new LedgerConflictError("The ledger entry type and signed amount disagree.");
  }
  if ((["BOOKING_B2B_CHARGE", "CANCELLATION_CHARGE", "NO_SHOW_CHARGE", "FP_COLLECTION_APPLIED_TO_B2B", "FP_COLLECTION_APPLIED_TO_EXCEPTION", "PARTNER_CREDIT"].includes(data.type)) && !data.bookingId) {
    throw new LedgerConflictError("Booking charges and credits must be linked to a booking.");
  }
  return amount;
}

/** Uses the caller's transaction: booking state and money commit or roll back together. */
export async function postLedgerEntry(tx: PostingClient, args: { data: LedgerData }) {
  const data = args.data, amount = validatePosting(data);
  if (data.bookingId) {
    const booking = await tx.booking.findUnique({ where: { id: data.bookingId }, select: { partnerCompanyId: true } });
    if (booking?.partnerCompanyId !== data.partnerCompanyId) throw new LedgerConflictError("The ledger Partner does not own the linked booking.");
  }
  if (data.type === "REVERSAL") {
    const original = data.reversalOfId && await tx.ledgerEntry.findUnique({ where: { id: data.reversalOfId } });
    if (original && original.type === "REVERSAL") throw new LedgerConflictError("A reversal cannot reverse another reversal.");
    if (!original || original.partnerCompanyId !== data.partnerCompanyId || original.currencyCode !== data.currencyCode ||
      original.bookingId !== (data.bookingId ?? null) || original.signedAmount.negated().toFixed(2) !== amount) {
      throw new LedgerConflictError("A reversal must exactly negate its original ledger entry.");
    }
  } else if (data.reversalOfId) throw new LedgerConflictError("Only reversal entries may reference an original entry.");
  const existing = await tx.ledgerEntry.findUnique({ where: { idempotencyKey: data.idempotencyKey } });
  if (existing) {
    if (existing.signedAmount.toFixed(2) !== amount ||
      ["partnerCompanyId", "currencyCode", "type", "sourceEntityType", "sourceEntityId", "origin"].some((key) => existing[key as keyof typeof existing] !== data[key as keyof LedgerData]) ||
      ["bookingId", "createdByUserId", "memo", "reversalOfId"].some((key) => existing[key as keyof typeof existing] !== (data[key as keyof LedgerData] ?? null))) {
      throw new LedgerConflictError("The idempotency key already belongs to a different ledger entry.");
    }
    return existing;
  }
  // Do not query after a unique error inside a PostgreSQL transaction: it is aborted.
  return tx.ledgerEntry.create({ data });
}

/** Bounded monthly bridge batch with the same metadata, sign and ownership rules.
 * Caller holds the company lock and atomically writes the monthly source links.
 * Existing keys fail closed; the enclosing monthly business key handles retries.
 */
export async function postMonthlyLedgerEntries(tx: PostingClient, entries: Prisma.LedgerEntryCreateManyInput[]) {
  if (!entries.length || entries.length > 500) throw new LedgerConflictError("Monthly posting batches require 1 to 500 entries.");
  for (const entry of entries) {
    validatePosting(entry);
    if (entry.type !== "MONTHLY_WALLET_TRANSFER" || entry.origin !== "SYSTEM" || entry.sourceEntityType !== "MONTHLY_FINANCE" || entry.reversalOfId) throw new LedgerConflictError("Invalid monthly transfer metadata.");
  }
  const keys = entries.map(e => e.idempotencyKey), ids = [...new Set(entries.flatMap(e => e.bookingId ? [e.bookingId] : []))];
  if (new Set(keys).size !== keys.length || await tx.ledgerEntry.count({ where: { idempotencyKey: { in: keys } } })) throw new LedgerConflictError("A monthly posting key is already in use.");
  const bookings = new Map((await tx.booking.findMany({ where: { id: { in: ids } }, select: { id: true, partnerCompanyId: true } })).map(b => [b.id, b.partnerCompanyId]));
  for (const entry of entries) if (entry.bookingId && bookings.get(entry.bookingId) !== entry.partnerCompanyId) throw new LedgerConflictError("The ledger Partner does not own the linked booking.");
  return tx.ledgerEntry.createMany({ data: entries });
}
