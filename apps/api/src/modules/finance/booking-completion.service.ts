import { lockBookingFinance, reconcileWalletBooking } from "../wallet/wallet-booking.js";
import { settleTourExcessEarnings } from "../wallet/wallet-finance.js";
import { balance, retryableFinancialConflict } from "../wallet/wallet-core.js";
import { applyCorrectionRecoveryCredits } from "../wallet/booking-earnings.js";
import { postLedgerEntry } from "./ledger-posting.js";
import { database } from "../../database.js";
import { calculateBookingSettlement } from "./booking-settlement.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";
import { collectionFxInclude, settlementCollections } from "./collection-fx.service.js";
import { completeBookingOperation } from "../bookings/booking-operational-completion.service.js";
import { recordAutomaticCompletionCollection } from "./automatic-collection.js";
import { LiveFxService } from "./live-fx.service.js";
import { createHash } from "node:crypto";

export class BookingCompletionConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BookingCompletionConflictError"; }
}

function minor(value: { mul(value: number): { toFixed(digits: number): string } }): bigint {
  return BigInt(value.mul(100).toFixed(0));
}
function money(value: bigint): string {
  const positive = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${positive / 100n}.${String(positive % 100n).padStart(2, "0")}`;
}
function cairoToday(): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo",
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
const serializationConflict = retryableFinancialConflict;

export async function reconcileCompletedCollectionsInTransaction(tx: import("../wallet/wallet-core.js").WalletTx, bookingId: string, actorId: string, reason: string, origin: "PLATFORM_ADMIN" | "PARTNER_ADMIN" = "PLATFORM_ADMIN") {
  if (reason.trim().length < 10 || reason.length > 1000) throw new BookingCompletionConflictError("Explain the collection correction.");
      await lockBookingFinance(tx, bookingId);
      const locked = await tx.booking.updateMany({ where: { id: bookingId,
        approvalStatus: "CONFIRMED", financialPostedAt: { not: null }, OR: [{ completionStatus: "COMPLETED" },
          { exceptionStatus: { in: ["CANCELLED", "NO_SHOW"] } }] },
      data: { updatedAt: new Date() } });
      if (locked.count !== 1) throw new BookingCompletionConflictError("Only posted completed or exceptional bookings can be reconciled here.");
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId },
        include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision, financialReview: true } });
      const review = booking.financialReview;
      if (!review || review.status !== "PENDING" || !review.reasonCodes.length ||
        !review.reasonCodes.every((code) => code.startsWith("POST_COMPLETION_COLLECTION") ||
          code.startsWith("POST_EXCEPTION_COLLECTION"))) {
        throw new BookingCompletionConflictError("This booking has no eligible post-completion collection review.");
      }
      const currency = effectiveCommercialSnapshot(booking)?.settlementCurrencyCode.trim();
      const customerCurrency = booking.customerCurrencyCode?.trim() || currency;
      if (!currency || !customerCurrency) throw new BookingCompletionConflictError("The customer and settlement currencies must be known.");
      const records = await tx.bookingCustomerCollection.findMany({ where: { bookingId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: collectionFxInclude });
      if (!records.length) {
        throw new BookingCompletionConflictError("Resolve missing collection records first.");
      }
      const converted = settlementCollections(records, customerCurrency, currency);
      if (converted.missingConversionIds.length) {
        throw new BookingCompletionConflictError("Approve the conversion of every active Fourth Piramida collection before reconciliation.");
      }
      const totals = { PARTNER: 0n, FOURTH_PIRAMIDA: 0n };
      for (const record of records) totals[record.collector] += minor(record.signedAmount);
      const selling = booking.customerSellingAmount === null ? null : minor(booking.customerSellingAmount);
      if (totals.PARTNER < 0n || totals.FOURTH_PIRAMIDA < 0n) {
        throw new BookingCompletionConflictError("Correct negative collection balance before reconciliation.");
      }
      const posted = await tx.ledgerEntry.findMany({ where: { bookingId, reversal: null,
        type: { in: ["FP_COLLECTION_APPLIED_TO_B2B", "FP_COLLECTION_APPLIED_TO_EXCEPTION",
          "PARTNER_CREDIT", "COLLECTION_RECONCILIATION"] } },
        select: { signedAmount: true } });
      const currentCollectionEffect = posted.reduce((sum, entry) => sum + minor(entry.signedAmount), 0n);
      const adjustment = -converted.fpSettlementMinor - currentCollectionEffect;
      let correction = null;
      if (adjustment !== 0n) {
        correction = await postLedgerEntry(tx, { data: {
          partnerCompanyId: booking.partnerCompanyId, currencyCode: currency,
          signedAmount: money(adjustment), type: "COLLECTION_RECONCILIATION",
          sourceEntityType: "BOOKING_CUSTOMER_COLLECTION", sourceEntityId: records.at(-1)!.id,
          bookingId, postedAt: new Date(), origin, createdByUserId: actorId,
          memo: reason.trim().slice(0, 500),
          idempotencyKey: `booking:${bookingId}:collection-reconcile:${records.at(-1)!.id}`,
        } });
      }
      const beforeWallet = await balance(tx, booking.partnerCompanyId);
      const charges = await tx.ledgerEntry.aggregate({ where: { bookingId, currencyCode: currency, reversal: null,
        type: { in: ["BOOKING_B2B_CHARGE", "CANCELLATION_CHARGE", "NO_SHOW_CHARGE"] } }, _sum: { signedAmount: true } });
      const entitlement = charges._sum.signedAmount ? minor(charges._sum.signedAmount) : 0n;
      if (booking.exceptionStatus === "NONE") await settleTourExcessEarnings(tx, { bookingId, partnerCompanyId: booking.partnerCompanyId,
        currencyCode: currency, excessMinor: converted.fpSettlementMinor > entitlement ? converted.fpSettlementMinor - entitlement : 0n,
        creditLedgerEntryId: adjustment < 0n ? correction?.id ?? null : null, officialReference: booking.officialReference ?? booking.id,
        actorId, sourceKey: records.at(-1)!.id });
      await tx.bookingFinancialReview.update({ where: { bookingId }, data: {
        status: "RESOLVED", note: reason.trim(), resolvedAt: new Date(), resolvedByUserId: actorId,
      } });
      await reconcileWalletBooking(tx, bookingId, actorId);
      await applyCorrectionRecoveryCredits(tx, bookingId, booking.partnerCompanyId, actorId,
        (await balance(tx, booking.partnerCompanyId)).total - beforeWallet.total);
      return { status: "RECONCILED" as const, bookingId, currencyCode: currency,
        signedCorrection: money(adjustment), ledgerEntryId: correction?.id ?? null };
}

export class BookingCompletionService {
  async bulkComplete(bookingIds: readonly string[], actorId: string) {
    if (!bookingIds.length || bookingIds.length > 50 || new Set(bookingIds).size !== bookingIds.length) {
      throw new BookingCompletionConflictError("Choose 1 to 50 distinct bookings for bulk completion.");
    }
    const results: { bookingId: string; status: "COMPLETED" | "REVIEW_REQUIRED" | "FAILED";
      reasons: readonly string[]; canApprove?: boolean; message?: string }[] = [];
    for (const bookingId of bookingIds) {
      try {
        const result = await this.complete(bookingId, actorId);
        results.push({ bookingId, status: result.status, reasons: result.reasons,
          ...(result.status === "REVIEW_REQUIRED" ? { canApprove: result.canApprove } : {}) });
      } catch (error) {
        if (!(error instanceof BookingCompletionConflictError)) throw error;
        results.push({ bookingId, status: "FAILED", reasons: [], message: error.message });
      }
    }
    return results;
  }

  async reconcileCompletedCollections(bookingId: string, actorId: string, reason: string) {
    if (reason.trim().length < 10 || reason.length > 1000) {
      throw new BookingCompletionConflictError("Explain why the completed booking's collection balance is being reconciled.");
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try { return await database.$transaction(async (tx) => {
      return reconcileCompletedCollectionsInTransaction(tx, bookingId, actorId, reason);
      }, { isolationLevel: "Serializable", timeout: 15000 }); }
      catch (error) {
        if (serializationConflict(error) && attempt < 2) continue;
        if (serializationConflict(error)) throw new BookingCompletionConflictError("The collection review changed concurrently; retry.");
        throw error;
      }
    }
    throw new BookingCompletionConflictError("The collection review could not be reconciled; retry.");
  }

  async markReady(bookingId: string, actorId: string) {
    return database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      const booking = await tx.booking.findUnique({ where: { id: bookingId } });
      if (!booking || booking.approvalStatus !== "CONFIRMED" || booking.exceptionStatus !== "NONE" ||
        !booking.serviceDate) throw new BookingCompletionConflictError("Only an active confirmed booking can be prepared for completion.");
      if (booking.completionStatus === "COMPLETED") return booking;
      if (await tx.bookingExceptionCase.count({ where: { bookingId, kind: "NO_SHOW", status: { not: "REJECTED" } } })) {
        throw new BookingCompletionConflictError("Exceptional bookings need separate financial review before completion.");
      }
      const now = new Date();
      if (booking.serviceEndsAt ? booking.serviceEndsAt > now :
        booking.serviceDate.toISOString().slice(0, 10) >= cairoToday()) {
        throw new BookingCompletionConflictError("The tour must finish before marking it Completed.");
      }
      await completeBookingOperation(tx, bookingId, now, actorId, booking.serviceEndsAt !== null);
      const completed = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
      if (completed.completionStatus !== "COMPLETED") throw new BookingCompletionConflictError("Missing booking requirements must be resolved through the cancellation workflow.");
      return completed;
    });
  }

  async complete(bookingId: string, actorId: string, approveReviewReason: string | null = null, expectedVersion?: number, expectedReviewToken?: string) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try { return await database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      const lock = await tx.booking.updateMany({ where: { id: bookingId,
        approvalStatus: "CONFIRMED", completionStatus: { in: ["READY_TO_COMPLETE", "COMPLETED"] } },
      data: { updatedAt: new Date() } });
      if (lock.count !== 1) throw new BookingCompletionConflictError("Prepare this confirmed booking before completing it.");
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId },
        include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
      if (booking.financialPostedAt) return { status: "COMPLETED" as const, booking, reasons: [] };
      if (expectedVersion !== undefined && booking.version !== expectedVersion) throw new BookingCompletionConflictError("The booking changed. Reload and review its finances before approving.");
      if (booking.serviceEndsAt && booking.serviceEndsAt > new Date()) {
        throw new BookingCompletionConflictError("The tour must finish before posting completion finances.");
      }
      const snapshot = effectiveCommercialSnapshot(booking);
      if (booking.exceptionStatus !== "NONE" || !snapshot ||
        await tx.bookingExceptionCase.findFirst({ where: { bookingId, status: "PENDING" } })) {
        throw new BookingCompletionConflictError("Exceptional bookings need separate financial review before completion.");
      }
      const currency = snapshot.settlementCurrencyCode.trim();
      const customerCurrency = booking.customerCurrencyCode?.trim() || currency;
      await recordAutomaticCompletionCollection(tx, bookingId, actorId);
      const records = await tx.bookingCustomerCollection.findMany({ where: { bookingId }, include: collectionFxInclude });
      const totals = { PARTNER: 0n, FOURTH_PIRAMIDA: 0n };
      const reasons: string[] = [];
      for (const record of records) {
        if (record.currencyCode.trim() !== customerCurrency) reasons.push("COLLECTION_CURRENCY_MISMATCH");
        totals[record.collector] += minor(record.signedAmount);
      }
      const freezeActorId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(actorId)
        ? actorId
        : (booking.updatedByUserId ?? booking.createdByUserId);
      for (const record of records) {
        if (!record.conversion && record.currencyCode.trim() !== currency && !record.reversedBy && record.kind !== "REVERSAL") {
          try {
            await new LiveFxService().freezeCollection(tx, record, freezeActorId, new Date(), currency);
          } catch {
            // If live FX is unavailable, converted?.missingConversionIds will report it
          }
        }
      }
      const activeRecords = await tx.bookingCustomerCollection.findMany({ where: { bookingId }, include: collectionFxInclude });
      const converted = customerCurrency ? settlementCollections(activeRecords, customerCurrency, currency) : null;
      if (converted?.missingConversionIds.length) reasons.push("MISSING_COLLECTION_FX_CONVERSION");
      if (totals.PARTNER < 0n || totals.FOURTH_PIRAMIDA < 0n) reasons.push("NEGATIVE_COLLECTION_BALANCE");
      if (!booking.customerCurrencyCode?.trim()) reasons.push("MISSING_CUSTOMER_CURRENCY");
      const b2b = minor(snapshot.settlementAmount) - minor(booking.cancelledEntitlementAmount);
      if (b2b < 0n) throw new BookingCompletionConflictError("The remaining B2B entitlement is invalid. Review cancellation history.");
      const selling = booking.customerSellingAmount !== null ? minor(booking.customerSellingAmount) : null;
      if (selling !== null && totals.PARTNER + totals.FOURTH_PIRAMIDA > selling) reasons.push("CUSTOMER_OVER_COLLECTION");
      if (selling !== null && totals.PARTNER + totals.FOURTH_PIRAMIDA < selling) reasons.push("CUSTOMER_OUTSTANDING");
      if (booking.expectedFpCollectionAmount !== null && minor(booking.expectedFpCollectionAmount) !== totals.FOURTH_PIRAMIDA) {
        reasons.push("EXPECTED_FP_COLLECTION_MISMATCH");
      }
      const uniqueReasons = [...new Set(reasons)];
      const fpSettlement = converted?.fpSettlementMinor ?? 0n;
      // Collections above the customer quote are Partner earnings. Only the FP-held excess is transferred to the Wallet.
      const blocking = uniqueReasons.some((reason) => ["NEGATIVE_COLLECTION_BALANCE", "MISSING_COLLECTION_FX_CONVERSION"].includes(reason));
      const reviewToken = createHash("sha256").update(JSON.stringify({ bookingId, version: booking.version, b2b: money(b2b), currency,
        expected: booking.expectedFpCollectionAmount?.toFixed(2), selling: selling === null ? null : money(selling),
        records: records.map(r => [r.id, r.signedAmount.toFixed(2), r.currencyCode, r.conversion]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))) })).digest("hex");
      if (expectedReviewToken && expectedReviewToken !== reviewToken) throw new BookingCompletionConflictError("The collection amounts or financial terms changed. Review the updated finances before approving.");
      const financialPreview = { currencyCode: currency, b2bEntitlement: money(b2b), fpCollections: money(fpSettlement),
        settlementBeforeTransfers: money(b2b - fpSettlement), expectedFpCollection: booking.expectedFpCollectionAmount?.toFixed(2) ?? null,
        customerCurrencyCode: customerCurrency, version: booking.version, reviewToken };
      if (blocking) {
        await tx.bookingFinancialReview.upsert({ where: { bookingId },
          create: { bookingId, reasonCodes: uniqueReasons },
          update: { status: "PENDING", reasonCodes: { set: uniqueReasons },
            resolvedAt: null, resolvedByUserId: null, note: null } });
        return { status: "REVIEW_REQUIRED" as const, booking, reasons: uniqueReasons,
          canApprove: false, financialPreview };
      } else {
        await tx.bookingFinancialReview.updateMany({ where: { bookingId, status: "PENDING" }, data: {
          status: "RESOLVED", note: approveReviewReason?.trim() || "Posted automatically on tour completion under Decision B1.",
          resolvedAt: new Date(), resolvedByUserId: actorId,
        } });
      }
      const settlement = calculateBookingSettlement({
        confirmedB2bEntitlement: { currencyCode: currency, minorUnits: b2b },
        ...(customerCurrency === currency && selling !== null ? {
          confirmedCustomerSellingPrice: { currencyCode: currency, minorUnits: selling },
        } : {}),
        actualCustomerCollectionsReceivedByFp: { currencyCode: currency, minorUnits: fpSettlement },
      });
      const now = new Date();
      const common = { partnerCompanyId: booking.partnerCompanyId, currencyCode: currency,
        sourceEntityType: "BOOKING", sourceEntityId: bookingId, bookingId,
        postedAt: now, origin: "SYSTEM" as const, createdByUserId: null };
      if (b2b > 0n) await postLedgerEntry(tx, { data: { ...common, signedAmount: money(b2b),
        type: "BOOKING_B2B_CHARGE", memo: `B2B entitlement for ${booking.officialReference}`,
        idempotencyKey: `booking:${bookingId}:${booking.settlementGeneration ? `generation:${booking.settlementGeneration}:` : ""}completion:b2b` } });
      const applied = fpSettlement < b2b ? fpSettlement : b2b;
      if (applied > 0n) await postLedgerEntry(tx, { data: { ...common, signedAmount: money(-applied),
        type: "FP_COLLECTION_APPLIED_TO_B2B", memo: "Actual FP customer collection applied to B2B entitlement",
        idempotencyKey: `booking:${bookingId}:${booking.settlementGeneration ? `generation:${booking.settlementGeneration}:` : ""}completion:fp-applied` } });
      const beforeWallet = await balance(tx, booking.partnerCompanyId);
      const excess = fpSettlement - applied;
      if (excess > 0n) {
        const creditEntry = await postLedgerEntry(tx, { data: { ...common, signedAmount: money(-excess),
          type: "PARTNER_CREDIT", memo: "FP customer collection above B2B entitlement belongs to Partner",
          idempotencyKey: `booking:${bookingId}:${booking.settlementGeneration ? `generation:${booking.settlementGeneration}:` : ""}completion:partner-credit` } });

        await settleTourExcessEarnings(tx, {
          bookingId,
          partnerCompanyId: booking.partnerCompanyId,
          currencyCode: currency,
          excessMinor: excess,
          creditLedgerEntryId: creditEntry.id,
          officialReference: booking.officialReference ?? booking.id,
          actorId,
          now,
        });
      }
      const completed = await tx.booking.update({ where: { id: bookingId }, data: {
        completionStatus: "COMPLETED", operationalCompletedAt: booking.operationalCompletedAt ?? now,
        financialPostedAt: now, updatedByUserId: actorId, version: { increment: 1 } } });
      await reconcileWalletBooking(tx, bookingId, actorId);
      await applyCorrectionRecoveryCredits(tx, bookingId, booking.partnerCompanyId, actorId,
        (await balance(tx, booking.partnerCompanyId)).total - beforeWallet.total);
      return { status: "COMPLETED" as const, booking: completed, reasons: uniqueReasons,
        signedSettlement: money(settlement.signedMinorUnits) };
      }, { isolationLevel: "Serializable", timeout: 15000 }); }
      catch (error) {
        if (serializationConflict(error) && attempt < 2) continue;
        if (serializationConflict(error)) throw new BookingCompletionConflictError("This booking changed concurrently; retry completion.");
        throw error;
      }
    }
    throw new BookingCompletionConflictError("Completion could not finish; retry.");
  }
}
