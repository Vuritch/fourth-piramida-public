import { statementChargeParts } from "./statement-balance.js";
export type StatementProjectionLine = {
 id: string; ledgerEntryId: string; signedAmount: string; type: string; bookingId: string | null; postedAt: string; memo: string | null;
 booking?: any; bookingChargeAmount?: string; cancellationChargeAmount?: string; isCancelled?: boolean; hasCancellationCharge?: boolean;
};
export function statementStatistics(selected: { lines: readonly StatementProjectionLine[]; currencyCode: string }) {
    let excursionCount = 0;
    let totalPax = 0;
    let totalAd = 0;
    let totalChd = 0;
    let totalInf = 0;
    let totalTourCharges = 0;
    let totalCancellationCharges = 0;
    let totalExtra = 0;
    let totalCashCollected = 0;
    let totalFpCashCollected = 0;
    let totalPartnerCashCollected = 0;
    let totalPaymentsReceived = 0;
    let totalWalletTransfers = 0;
    let walletTotal = 0;
    let walletCreditsTotal = 0;
    let walletDebtsTotal = 0;
    let totalAdjustments = 0;
    let totalNetMovement = 0;
    let unconvertedCollectionCount = 0;

    const charges = new Map<string, number>();
    const cancellationCharges = new Map<string, number>();
    for (const line of selected.lines) {
      if (line.bookingId) {
        if (line.type === "BOOKING_B2B_CHARGE") {
          charges.set(line.bookingId, (charges.get(line.bookingId) ?? 0) + Number(line.signedAmount));
        } else if (line.type === "CANCELLATION_CHARGE" || line.type === "NO_SHOW_CHARGE") {
          cancellationCharges.set(line.bookingId, (cancellationCharges.get(line.bookingId) ?? 0) + Number(line.signedAmount));
        }
      }
    }
    const isWallet = (type: string) => {
      const norm = type.toUpperCase();
      return norm.includes("WALLET") || norm === "FINANCE_TO_WALLET" || norm === "FINANCE_WITHDRAWAL";
    };

    const seen = new Set<string>();
    let ledgerBookingCharges = 0;
    for (const line of selected.lines) {
      const amt = Number(line.signedAmount) || 0;
      totalNetMovement += amt;
      const isWalletTransfer = isWallet(line.type);
      if (line.bookingId && !isWalletTransfer && !seen.has(line.bookingId)) {
        seen.add(line.bookingId); excursionCount++;
        const ad = line.booking?.adultCount ?? 0;
        const ch = line.booking?.childCount ?? 0;
        const inf = line.booking?.infantCount ?? 0;
        totalAd += ad;
        totalChd += ch;
        totalInf += inf;
        totalPax += ad + ch + inf;
        totalCashCollected += Number(line.booking?.actualCollectionAmount ?? 0);
        totalFpCashCollected += Number(line.booking?.actualFpCollectionAmount ?? 0);
        totalPartnerCashCollected += Number(line.booking?.actualPartnerCollectionAmount ?? 0);
        unconvertedCollectionCount += line.booking?.unconvertedCollectionCount ?? 0;
        const rawBookingCharge = charges.get(line.bookingId) ?? 0;
        const rawCancelCharge = cancellationCharges.get(line.bookingId) ?? 0;
        ledgerBookingCharges += rawBookingCharge + rawCancelCharge;
        const parts = statementChargeParts(rawBookingCharge.toFixed(2), selected.currencyCode, line.booking);
        totalTourCharges += Number(parts.tour);
        totalExtra += Number(parts.extra);
        totalCancellationCharges += rawCancelCharge;
      }
      if (line.type === "PARTNER_PAYMENT") totalPaymentsReceived -= amt;
      if (isWalletTransfer) {
        totalWalletTransfers += amt;
        walletTotal += Math.abs(amt);
        if (amt > 0) walletCreditsTotal += amt;
        else if (amt < 0) walletDebtsTotal += Math.abs(amt);
      }
      if (line.type === "MANUAL_ADJUSTMENT") totalAdjustments += amt;
    }

    const activeBookingsCharges = Math.round((totalTourCharges + totalCancellationCharges + totalExtra) * 100) / 100;
    const totalBookingsCharges = Math.round(ledgerBookingCharges * 100) / 100;
    const ledgerAdjustmentDelta = Math.round((totalBookingsCharges - activeBookingsCharges) * 100) / 100;
    const totalBookingsNet = Math.round((totalBookingsCharges - totalFpCashCollected) * 100) / 100;

    return {
      excursionCount,
      totalPax,
      totalAd,
      totalChd,
      totalInf,
      totalTourCharges,
      totalCancellationCharges,
      totalBookingsCharges,
      activeBookingsCharges,
      ledgerAdjustmentDelta,
      totalBookingsNet,
      totalExtra,
      totalCashCollected,
      totalFpCashCollected,
      totalPartnerCashCollected,
      totalPaymentsReceived,
      totalWalletTransfers,
      walletTotal,
      walletCreditsTotal,
      walletDebtsTotal,
      totalAdjustments,
      totalNetMovement,
      unconvertedCollectionCount,
    };
}
