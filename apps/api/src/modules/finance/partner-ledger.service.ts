import { postLedgerEntry, LedgerConflictError, LedgerNotFoundError } from "./ledger-posting.js";
import { database } from "../../database.js";

export type NormalLedgerType = "BOOKING_B2B_CHARGE" | "FP_COLLECTION_APPLIED_TO_B2B" |
  "PARTNER_CREDIT" | "PARTNER_PAYMENT" | "PARTNER_PAYOUT" | "MANUAL_ADJUSTMENT";
export type LedgerOrigin = "SYSTEM" | "PLATFORM_ADMIN" | "PARTNER_ADMIN";
export type LedgerAppendInput = Readonly<{
  partnerCompanyId: string; currencyCode: string; signedAmount: string;
  type: NormalLedgerType; sourceEntityType: string; sourceEntityId: string;
  bookingId: string | null; postedAt: Date; origin: LedgerOrigin;
  createdByUserId: string | null; memo: string | null; idempotencyKey: string;
}>;

export { LedgerConflictError, LedgerNotFoundError } from "./ledger-posting.js";

function cents(value: string): bigint {
  if (!/^-?\d{1,12}\.\d{2}$/.test(value)) throw new LedgerConflictError("Ledger amounts require exactly two decimal places.");
  const negative = value.startsWith("-");
  const [whole, fraction] = (negative ? value.slice(1) : value).split(".");
  return (negative ? -1n : 1n) * (BigInt(whole!) * 100n + BigInt(fraction!));
}

function sameEntry(existing: Readonly<{
  partnerCompanyId: string; currencyCode: string; signedAmount: { toFixed(digits: number): string };
  type: string; sourceEntityType: string; sourceEntityId: string; bookingId: string | null;
  origin: string; createdByUserId: string | null; memo: string | null;
}>, input: LedgerAppendInput): boolean {
  return existing.partnerCompanyId === input.partnerCompanyId && existing.currencyCode === input.currencyCode &&
    existing.signedAmount.toFixed(2) === input.signedAmount && existing.type === input.type &&
    existing.sourceEntityType === input.sourceEntityType && existing.sourceEntityId === input.sourceEntityId &&
    existing.bookingId === input.bookingId && existing.origin === input.origin &&
    existing.createdByUserId === input.createdByUserId && existing.memo === input.memo;
}

export class PartnerLedgerService {
  async append(input: LedgerAppendInput) {
    const amount = cents(input.signedAmount);
    if (amount === 0n ||
      (["BOOKING_B2B_CHARGE", "PARTNER_PAYOUT"].includes(input.type) && amount < 0n) ||
      (["FP_COLLECTION_APPLIED_TO_B2B", "PARTNER_CREDIT", "PARTNER_PAYMENT"].includes(input.type) && amount > 0n)) {
      throw new LedgerConflictError("The ledger entry type and signed amount disagree.");
    }
    if (!/^[A-Z]{3}$/.test(input.currencyCode) || !input.idempotencyKey || input.idempotencyKey.length > 200 ||
      !input.sourceEntityType || input.sourceEntityType.length > 64 ||
      input.origin !== "SYSTEM" && !input.createdByUserId || input.memo !== null && input.memo.length > 500) {
      throw new LedgerConflictError("The ledger posting metadata is invalid.");
    }
    if (["BOOKING_B2B_CHARGE", "FP_COLLECTION_APPLIED_TO_B2B", "PARTNER_CREDIT"].includes(input.type) && !input.bookingId) {
      throw new LedgerConflictError("Booking charges and credits must be linked to a booking.");
    }
    if (input.bookingId) {
      const booking = await database.booking.findUnique({ where: { id: input.bookingId },
        select: { partnerCompanyId: true } });
      if (booking?.partnerCompanyId !== input.partnerCompanyId) {
        throw new LedgerConflictError("The ledger Partner does not own the linked booking.");
      }
    }
    const existing = await database.ledgerEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      if (!sameEntry(existing, input)) throw new LedgerConflictError("The idempotency key already belongs to a different ledger entry.");
      return existing;
    }
    try {
      return await postLedgerEntry(database, { data: input });
    } catch (error) {
      const raced = await database.ledgerEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (raced) {
        if (!sameEntry(raced, input)) throw new LedgerConflictError("The idempotency key already belongs to a different ledger entry.");
        return raced;
      }
      throw error;
    }
  }

  async reverse(entryId: string, actorId: string, reason: string, idempotencyKey: string) {
    if (reason.trim().length < 2 || reason.length > 500) {
      throw new LedgerConflictError("A reversal requires a reason.");
    }
    const original = await database.ledgerEntry.findUnique({ where: { id: entryId } });
    if (!original) throw new LedgerNotFoundError();
    const previous = await database.ledgerEntry.findUnique({ where: { reversalOfId: entryId } });
    if (previous) {
      if (previous.idempotencyKey === idempotencyKey) return previous;
      throw new LedgerConflictError("This ledger entry has already been reversed.");
    }
    try {
      return await postLedgerEntry(database, { data: {
        partnerCompanyId: original.partnerCompanyId, currencyCode: original.currencyCode,
        signedAmount: original.signedAmount.negated(), type: "REVERSAL",
        sourceEntityType: "LEDGER_ENTRY", sourceEntityId: original.id,
        bookingId: original.bookingId, postedAt: new Date(), origin: "PLATFORM_ADMIN",
        createdByUserId: actorId, memo: reason.trim(), reversalOfId: original.id,
        idempotencyKey,
      } });
    } catch (error) {
      const raced = await database.ledgerEntry.findUnique({ where: { reversalOfId: entryId } });
      if (raced) {
        if (raced.idempotencyKey === idempotencyKey) return raced;
        throw new LedgerConflictError("This ledger entry has already been reversed.");
      }
      throw error;
    }
  }

  async balance(partnerCompanyId: string, currencyCode: string, bookingId: string | null = null): Promise<string> {
    const result = await database.ledgerEntry.aggregate({
      where: { partnerCompanyId, currencyCode, ...(bookingId ? { bookingId } : {}) },
      _sum: { signedAmount: true },
    });
    return result._sum.signedAmount?.toFixed(2) ?? "0.00";
  }

  async balances(partnerCompanyId: string) {
    const rows = await database.ledgerDailyTotal.groupBy({
      by: ["currencyCode"], where: { partnerCompanyId }, _sum: { signedAmount: true },
      orderBy: { currencyCode: "asc" },
    });
    return rows.map((row) => ({ currencyCode: row.currencyCode,
      signedBalance: row._sum.signedAmount?.toFixed(2) ?? "0.00" }));
  }
}
