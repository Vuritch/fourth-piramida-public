import { z } from "zod";
import { database } from "../../database.js";
import { BookingLifecycleConflictError, BookingLifecycleNotFoundError } from "./booking-lifecycle.service.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { BookingQuoteService } from "./booking-quote.service.js";
import { convertUsdCents } from "../finance/commercial-fx.service.js";
import { usdToCents } from "../catalog/promotion-rule.js";
import { activeFrozenLineQuantity } from "./booking-extra-service-cancellation.js";

const decimal = z.string().regex(/^\d+\.\d{2}$/);
const detailsSchema = z.object({ lines: z.array(z.object({
  kind: z.enum(["BASE", "ADDON"]), code: z.string(), label: z.string(),
  quantity: z.number().int().nonnegative(), amountUsd: decimal, totalUsd: decimal,
  choiceId: z.string().optional(), chargeUnit: z.string().optional(), pricingUnit: z.string().optional(),
})).min(1) });
const money = (minor: number) => `${minor < 0 ? "-" : ""}${Math.floor(Math.abs(minor) / 100)}.${String(Math.abs(minor) % 100).padStart(2, "0")}`;
const invalid = () => new BookingLifecycleConflictError("The booking price details are inconsistent. Ask Admin to review this booking.");

/** A read-only presentation of approved commercial terms. Does not post finance or reprice accepted bookings. */
export async function bookingPriceBreakdown(bookingId: string, scope: string | null) {
  return database.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const booking = await tx.booking.findFirst({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) },
      include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision,
        exceptionCases: { where: { status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } }, orderBy: [{ requestedAt: "asc" }, { id: "asc" }] },
        customerCollections: {
          where: { collector: "FOURTH_PIRAMIDA" },
          include: { conversion: true },
          orderBy: { createdAt: "asc" },
        },
        collectionConfirmationRequests: {
          where: { status: "PENDING" },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      } });
    if (!booking) throw new BookingLifecycleNotFoundError();
    const snapshot = effectiveCommercialSnapshot(booking);
    if (!snapshot && (booking.confirmedAt || booking.approvalStatus === "CONFIRMED")) throw invalid();
    const quote = snapshot ? null : await new BookingQuoteService().calculate(tx, bookingId, scope, new Date());
    const details = detailsSchema.safeParse(snapshot?.details ?? quote);
    if (!details.success) throw invalid();
    const base = snapshot?.baseUsdAmount.toFixed(2) ?? quote!.baseUsdAmount;
    const extras = snapshot?.addonUsdAmount.toFixed(2) ?? quote!.addonUsdAmount;
    const discount = snapshot?.discountUsdAmount.toFixed(2) ?? quote!.discountUsdAmount;
    const adjustment = snapshot?.adjustmentUsdAmount.toFixed(2) ?? "0.00";
    const finalUsd = snapshot?.finalUsdAmount.toFixed(2) ?? quote!.finalUsdAmount;
    const currency = snapshot?.settlementCurrencyCode.trim() ?? quote!.settlementCurrencyCode;
    const fx = snapshot?.unitsPerUsd.toFixed(8) ?? quote!.fx.unitsPerUsd;
    const accepted = usdToCents(snapshot?.settlementAmount.toFixed(2) ?? quote!.settlementAmount);
    const signedUsd = Number(adjustment.startsWith("-") ? -usdToCents(adjustment.slice(1)) : usdToCents(adjustment));
    const sum = (kind: "BASE" | "ADDON") => details.data.lines.filter(row => row.kind === kind).reduce((total, row) => total + usdToCents(row.totalUsd), 0);
    if (sum("BASE") !== usdToCents(base) || sum("ADDON") !== usdToCents(extras) ||
      usdToCents(base) + usdToCents(extras) - usdToCents(discount) + signedUsd !== usdToCents(finalUsd) ||
      convertUsdCents(usdToCents(finalUsd), fx) !== accepted) throw invalid();
    const convertSigned = (value: number) => Math.sign(value) * convertUsdCents(Math.abs(value), fx);
    // Unit rates can contain fractions of a settlement cent. Preserve those fractions;
    // totals use the existing commercial FX rounding, never rounded-unit multiplication.
    const exactUnit = (usd: string) => {
      const scaled = (BigInt(usdToCents(usd)) * BigInt(fx.replace(".", ""))).toString().padStart(11, "0");
      return `${scaled.slice(0, -10)}.${scaled.slice(-10).replace(/0+$/, "").padEnd(2, "0")}`;
    };
    if (details.data.lines.some(row => !Number.isSafeInteger(usdToCents(row.amountUsd) * row.quantity) || usdToCents(row.amountUsd) * row.quantity !== usdToCents(row.totalUsd))) throw invalid();
    const lines = details.data.lines.filter(row => row.quantity > 0).map(row => {
      const { activeQuantity, consumed } = activeFrozenLineQuantity(row, booking);
      return {
        ...row,
        activeQuantity,
        consumed,
        unitAmount: exactUnit(row.amountUsd),
        amount: money(convertUsdCents(usdToCents(row.totalUsd), fx)),
      };
    });
    const discountAmount = convertUsdCents(usdToCents(discount), fx), adjustmentAmount = convertSigned(signedUsd);
    const roundingAmount = accepted - (lines.reduce((total, row) => total + usdToCents(row.amount), 0) - discountAmount + adjustmentAmount);
    let released = usdToCents(booking.cancelledEntitlementAmount.toFixed(2));
    if (["CANCELLED", "NO_SHOW"].includes(booking.exceptionStatus)) {
      const terminal = booking.exceptionCases.at(-1);
      if (!terminal) throw invalid();
      if (released < accepted) { const extra = terminal.affectedEntitlementAmount === null ? accepted - released : usdToCents(terminal.affectedEntitlementAmount.toFixed(2)); released = Math.min(accepted, released + extra); }
    }
    let fees = 0;
    for (const row of booking.exceptionCases) {
      if (row.currencyCode.trim() !== currency || row.finalAmount === null) throw invalid();
      fees += usdToCents(row.finalAmount.toFixed(2));
    }
    if (released > accepted || !Number.isSafeInteger(fees + accepted - released)) throw invalid();

    const collectionCurrency = (booking.customerCurrencyCode || booking.settlementCurrencyCode || currency || "USD").trim();
    const isFourthPiramida = booking.customerCollectionMode === "FOURTH_PIRAMIDA";
    const declaredNum = booking.declaredPartnerCollectionAmount ? Number(booking.declaredPartnerCollectionAmount) : 0;
    const expectedFpNum = booking.expectedFpCollectionAmount ? Number(booking.expectedFpCollectionAmount) : 0;
    const targetCollectionNum = isFourthPiramida ? expectedFpNum : declaredNum;

    const isCancelledOrWithdrawn =
      booking.approvalStatus === "WITHDRAWN" ||
      booking.exceptionStatus === "CANCELLED" ||
      booking.exceptionStatus === "NO_SHOW";

    let manualCollectedCents = 0;
    let hasUnconverted = false;
    for (const c of booking.customerCollections) {
      const cCur = c.currencyCode.trim();
      if (cCur === collectionCurrency) {
        manualCollectedCents += usdToCents(c.signedAmount.toFixed(2));
      } else if (c.conversion && c.conversion.settlementCurrencyCode.trim() === collectionCurrency) {
        manualCollectedCents += usdToCents(c.conversion.settlementSignedAmount.toFixed(2));
      } else {
        hasUnconverted = true;
      }
    }

    const hasManualCollection = booking.customerCollections.length > 0 && !hasUnconverted;
    const collectedNum = Math.max(0, manualCollectedCents) / 100;
    const hasExpectedCollection = !isCancelledOrWithdrawn && Number.isFinite(targetCollectionNum) && targetCollectionNum > 0;

    const pendingRequest = booking.collectionConfirmationRequests?.[0] ? {
      amount: booking.collectionConfirmationRequests[0].amount.toFixed(2),
      currencyCode: booking.collectionConfirmationRequests[0].currencyCode.trim(),
    } : null;

    const isAutoCollectedOnFinish =
      !isCancelledOrWithdrawn &&
      !hasManualCollection &&
      !hasUnconverted &&
      !pendingRequest &&
      hasExpectedCollection &&
      isFourthPiramida &&
      booking.completionStatus === "COMPLETED" &&
      Boolean(booking.financialPostedAt);

    const effectiveCollectedNum = isAutoCollectedOnFinish ? targetCollectionNum : (hasManualCollection ? collectedNum : 0);
    const effectiveHasActualCollection = hasManualCollection || isAutoCollectedOnFinish;
    const remainingNum = isAutoCollectedOnFinish
      ? 0
      : effectiveHasActualCollection
      ? Math.max(0, targetCollectionNum - effectiveCollectedNum)
      : (hasExpectedCollection ? targetCollectionNum : 0);

    const isFullyCollected = !isCancelledOrWithdrawn && effectiveHasActualCollection && remainingNum === 0 && effectiveCollectedNum > 0;

    const collectionSummary = {
      mode: booking.customerCollectionMode,
      currency: collectionCurrency,
      expectedAmount: targetCollectionNum.toFixed(2),
      collectedAmount: effectiveCollectedNum.toFixed(2),
      remainingAmount: remainingNum.toFixed(2),
      isFullyCollected,
      hasActualCollection: effectiveHasActualCollection,
      hasExpectedCollection,
      pendingRequest,
    };

    return { bookingId, version: booking.version, source: snapshot ? "FROZEN" as const : "CURRENT_QUOTE" as const,
      currency, lines, discountAmount: money(discountAmount), adjustmentAmount: money(adjustmentAmount),
      roundingAmount: money(roundingAmount), acceptedTotal: money(accepted), releasedAmount: money(released),
      exceptionFeeAmount: money(fees), total: money(accepted - released + fees),
      expectedCollection: booking.customerCollectionMode === "FOURTH_PIRAMIDA" && booking.expectedFpCollectionAmount !== null && booking.customerCurrencyCode ?
        { amount: booking.expectedFpCollectionAmount.toFixed(2), currency: booking.customerCurrencyCode.trim() } : null,
      collection: collectionSummary };
  }, { isolationLevel: "RepeatableRead" });
}
