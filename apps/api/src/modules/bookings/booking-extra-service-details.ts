import { database } from "../../database.js";
import { BookingLifecycleNotFoundError, BookingLifecycleConflictError } from "./booking-lifecycle.service.js";
import { BookingQuoteService } from "./booking-quote.service.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { frozenExtraLines, frozenPassengerSelections } from "./booking-extra-service-cancellation.js";
import { passengerAgeUnits, passengerCountKey } from "./booking-extra-services.js";
import { convertUsdCents } from "../finance/commercial-fx.service.js";
import { usdToCents } from "../catalog/promotion-rule.js";

export async function bookingExtraServiceDetails(bookingId: string, scope: string | null) {
  return database.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const booking = await tx.booking.findFirst({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) },
      include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
    if (!booking) throw new BookingLifecycleNotFoundError();
    const snapshot = effectiveCommercialSnapshot(booking);
    const quote = snapshot ? null : await new BookingQuoteService().calculate(tx, bookingId, scope, new Date());
    const lines = snapshot ? frozenExtraLines(snapshot.details) : frozenExtraLines(quote);
    if (booking.selectedOptionChoiceIds.length && !lines.length) throw new BookingLifecycleConflictError("The accepted extra-service details are missing. Ask Admin to review this booking.");
    const currency = snapshot?.settlementCurrencyCode.trim() ?? quote!.settlementCurrencyCode;
    const unitsPerUsd = snapshot?.unitsPerUsd.toFixed(8) ?? quote!.fx.unitsPerUsd;
    const amount = (minor: number) => `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
    const cancellationPending = Boolean(await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } }));
    const participants = frozenPassengerSelections(snapshot?.details ?? quote, booking, booking.selectedOptionPassengerQuantities, booking.consumedOptionChoiceIds);
    return { bookingId, version: booking.version, approvalStatus: booking.approvalStatus, exceptionStatus: booking.exceptionStatus, cancellationPending,
      source: snapshot ? "FROZEN" : "CURRENT_QUOTE", currency,
      lines: lines.filter(line => line.kind === "ADDON").map(line => {
        const consumed = Boolean(line.choiceId && booking.consumedOptionChoiceIds.includes(line.choiceId));
        const age = passengerAgeUnits.find(age => line.chargeUnit === age), counts = line.choiceId ? participants[line.choiceId] : null;
        const remainingQuantity = !consumed && line.pricingUnit === "PER_PASSENGER" && counts ?
          (age ? counts[passengerCountKey[age]] : counts.adultCount + counts.childCount + counts.infantCount) : line.quantity;
        return { id: line.code, choiceId: line.choiceId ?? null, label: String(line["label"] ?? line.code), chargeUnit: line.chargeUnit ?? null,
          pricingUnit: line.pricingUnit ?? null, quantity: line.quantity, remainingQuantity, unitUsd: line.amountUsd, totalUsd: line.totalUsd,
          totalSettlement: amount(convertUsdCents(usdToCents(line.totalUsd), unitsPerUsd)),
          remainingGrossSettlement: amount(convertUsdCents(usdToCents(line.amountUsd) * remainingQuantity, unitsPerUsd)), consumed };
      }), fx: { unitsPerUsd, rateVersionId: snapshot?.fxRateVersionId ?? quote?.fx.rateVersionId ?? null } };
  }, { isolationLevel: "RepeatableRead" });
}
