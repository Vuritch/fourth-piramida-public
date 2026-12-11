import { lockPartnerFinance } from "../wallet/wallet-core.js";
import { guardCreditReversal } from "../wallet/wallet-finance.js";
import { database } from "../../database.js";
import { postLedgerEntry, LedgerConflictError, LedgerNotFoundError } from "./ledger-posting.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";

export class ManualAdjustmentConflictError extends Error {
  constructor(message: string) { super(message); this.name = "ManualAdjustmentConflictError"; }
}
export class ManualAdjustmentNotFoundError extends Error {
  constructor() { super("The financial adjustment target was not found."); this.name = "ManualAdjustmentNotFoundError"; }
}

export type ManualAdjustmentInput = Readonly<{ partnerCompanyId: string; bookingId: string | null;
  currencyCode: string; direction: "DEBIT_PARTNER" | "CREDIT_PARTNER";
  amount: string; reason: string; requestId: string; actorId: string }>;

function signedAmount(value: string, direction: ManualAdjustmentInput["direction"]): string {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) throw new ManualAdjustmentConflictError("Enter a positive adjustment with at most two decimals.");
  const [whole = "0", fraction = ""] = value.split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (cents <= 0n || cents > 99999999999999n) throw new ManualAdjustmentConflictError("The adjustment amount is out of range.");
  return `${direction === "CREDIT_PARTNER" ? "-" : ""}${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}

export class ManualAdjustmentService {
  async record(input: ManualAdjustmentInput) {
    if (!/^[A-Z]{3}$/.test(input.currencyCode) || input.reason.trim().length < 10 ||
      input.reason.length > 500) throw new ManualAdjustmentConflictError("A currency and clear reason are required.");
    return database.$transaction(async (tx) => {
      await lockPartnerFinance(tx, input.partnerCompanyId);
      const [partner, currency, booking] = await Promise.all([
        tx.partnerCompany.findUnique({ where: { id: input.partnerCompanyId }, select: { id: true } }),
        tx.settlementCurrency.findUnique({ where: { code: input.currencyCode }, select: { code: true } }),
        input.bookingId ? tx.booking.findUnique({ where: { id: input.bookingId },
          include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } }) : Promise.resolve(null),
      ]);
      if (!partner || !currency || (input.bookingId && !booking)) throw new ManualAdjustmentNotFoundError();
      if (booking) {
        const snapshot = effectiveCommercialSnapshot(booking);
        if (booking.partnerCompanyId !== input.partnerCompanyId ||
          snapshot?.settlementCurrencyCode.trim() !== input.currencyCode) {
          throw new ManualAdjustmentConflictError("The booking must belong to this Partner and have a confirmed snapshot in this currency.");
        }
      }
      try {
        return await postLedgerEntry(tx, { data: {
          partnerCompanyId: input.partnerCompanyId,
          currencyCode: input.currencyCode,
          signedAmount: signedAmount(input.amount, input.direction),
          type: "MANUAL_ADJUSTMENT",
          sourceEntityType: "MANUAL_ADJUSTMENT",
          sourceEntityId: input.requestId,
          bookingId: input.bookingId,
          postedAt: new Date(),
          origin: "PLATFORM_ADMIN",
          createdByUserId: input.actorId,
          memo: input.reason.trim(),
          idempotencyKey: `manual-adjustment:${input.requestId}`,
        } });
      } catch (error) {
        if (error instanceof LedgerConflictError) throw new ManualAdjustmentConflictError(error.message);
        throw error;
      }
    }, { isolationLevel: "Serializable" });
  }

  async reverse(entryId: string, actorId: string, reason: string) {
    if (reason.trim().length < 2 || reason.length > 500) {
      throw new ManualAdjustmentConflictError("A reversal requires a reason.");
    }
    const idempotencyKey = `manual-adjustment:${entryId}:reversal`;
    try {
      return await database.$transaction(async (tx) => {
        const original = await tx.ledgerEntry.findUnique({ where: { id: entryId } });
        if (!original) throw new ManualAdjustmentNotFoundError();
        if (original.type !== "MANUAL_ADJUSTMENT") {
          throw new ManualAdjustmentConflictError("Only manual adjustments can be reversed through this action.");
        }
        await lockPartnerFinance(tx, original.partnerCompanyId);
        const existingReversal = await tx.ledgerEntry.findUnique({ where: { reversalOfId: original.id } });
        if (existingReversal) {
          if (existingReversal.idempotencyKey === idempotencyKey) {
            return existingReversal;
          }
          throw new ManualAdjustmentConflictError("This ledger entry has already been reversed.");
        }
        await guardCreditReversal(tx, original.id);
        try {
          return await postLedgerEntry(tx, { data: {
            partnerCompanyId: original.partnerCompanyId,
            currencyCode: original.currencyCode,
            signedAmount: original.signedAmount.negated().toFixed(2),
            type: "REVERSAL",
            sourceEntityType: "LEDGER_ENTRY",
            sourceEntityId: original.id,
            bookingId: original.bookingId,
            postedAt: new Date(),
            origin: "PLATFORM_ADMIN",
            createdByUserId: actorId,
            memo: reason.trim(),
            reversalOfId: original.id,
            idempotencyKey,
          } });
        } catch (error) {
          if (error instanceof LedgerConflictError || error instanceof LedgerNotFoundError) {
            throw new ManualAdjustmentConflictError(error.message);
          }
          throw error;
        }
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      const raced = await database.ledgerEntry.findUnique({ where: { reversalOfId: entryId } });
      if (raced && raced.idempotencyKey === idempotencyKey) {
        return raced;
      }
      throw error;
    }
  }
}
