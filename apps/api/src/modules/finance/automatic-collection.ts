import type { WalletTx } from "../wallet/wallet-core.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";
import { LiveFxService } from "./live-fx.service.js";
import { LiveFxUnavailableError } from "./live-fx.provider.js";

/** Caller holds the booking/company finance lock. Manual history always wins. */
export async function recordAutomaticCompletionCollection(tx: WalletTx, bookingId: string, actorId: string | null, at = new Date()) {
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId },
    include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
  if (booking.customerCollectionMode !== "FOURTH_PIRAMIDA" || !booking.expectedFpCollectionAmount?.gt(0)) return;
  const existing = await tx.bookingCustomerCollection.findMany({
    where: { bookingId },
    include: { conversion: true },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
  });
  const unreversedAuto = existing.filter(
    (row) => row.recordingSource === "AUTO_COMPLETION" && !existing.some((rev) => rev.reversalOfId === row.id)
  ).at(-1);
  let automatic = unreversedAuto;
  const actor = actorId ?? booking.updatedByUserId ?? booking.createdByUserId;
  const currency = booking.customerCurrencyCode?.trim() ?? booking.settlementCurrencyCode?.trim() ?? "USD";
  const hasPendingConfirmation =
    (await tx.bookingCollectionConfirmationRequest.count({
      where: { bookingId, status: "PENDING" },
    })) > 0;

  if (existing.length === 0 && !hasPendingConfirmation) {
    await tx.paymentMethod.upsert({ where: { code: "AUTO_COMPLETION" }, update: {}, create: {
      code: "AUTO_COMPLETION", name: "Automatic tour completion", isActive: false,
      forCustomerCollection: true, forPartnerPayment: false, forPartnerPayout: false,
      requiresReference: false, requiresReceipt: false, createdByUserId: null } });
    automatic = await tx.bookingCustomerCollection.create({ data: {
      bookingId, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", recordingSource: "AUTO_COMPLETION",
      signedAmount: booking.expectedFpCollectionAmount, currencyCode: currency, methodCode: "AUTO_COMPLETION",
      occurredAt: booking.serviceEndsAt ?? at, note: "Automatic collection recorded upon tour completion",
      recordedByUserId: actor }, include: { conversion: true } });
    await tx.administrativeAuditEvent.create({ data: { actorId, partnerCompanyId: booking.partnerCompanyId,
      category: "FINANCE", entityType: "BOOKING_CUSTOMER_COLLECTION", entityId: automatic.id,
      action: "EXPECTED_COLLECTION_RECORDED_AT_COMPLETION", detail: JSON.stringify({ bookingId,
        amount: automatic.signedAmount.toFixed(2), currencyCode: currency, source: "AUTO_COMPLETION" }) } });
  }
  const targetCurrency = effectiveCommercialSnapshot(booking)?.settlementCurrencyCode.trim() ?? "USD";
  const autoToConvert = automatic;
  if (autoToConvert && !autoToConvert.conversion) {
    const nativeCurrency = autoToConvert.currencyCode.trim();
    if (nativeCurrency !== targetCurrency) {
      try { await new LiveFxService().freezeCollection(tx, autoToConvert, actor, at, targetCurrency); }
      catch (error) { if (!(error instanceof LiveFxUnavailableError)) throw error; /* Finance remains in review until FX is available. */ }
    }
  }
}
