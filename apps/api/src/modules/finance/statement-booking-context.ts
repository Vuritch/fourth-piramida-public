import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";
import { activeFrozenLineQuantity } from "../bookings/booking-extra-service-cancellation.js";
import { convertMinorAtRate } from "./collection-fx.service.js";

/** Operational context and actual period receipts. Estimates are never treated as receipts. */
export async function statementBookingContext(client: any,
  ids: string[], currencyCode: string, start: Date, end: Date) {
  const bookings = await client.booking.findMany({ where: { id: { in: ids } }, select: {
    id: true, officialReference: true, serviceDate: true, departureLocalTime: true,
    leadGuestName: true, pickupHotelName: true, roomNumber: true, adultCount: true,
    childCount: true, infantCount: true, customerSellingAmount: true,
    expectedFpCollectionAmount: true, declaredPartnerCollectionAmount: true,
    notes: true, pickupPartnerNote: true, product: { select: { id: true, name: true, code: true } },
    approvalStatus: true, exceptionStatus: true, cancelledEntitlementAmount: true,
    selectedOptionChoiceIds: true, selectedOptionPassengerQuantities: true, consumedOptionChoiceIds: true,
    commercialSnapshot: true, commercialRevisions: latestCommercialRevision,
    exceptionCases: {
      where: { kind: "CANCELLATION", status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } },
      select: {
        id: true, kind: true, status: true, currencyCode: true, decisionReason: true,
        affectedAdultCount: true, affectedChildCount: true, affectedInfantCount: true,
        affectedEntitlementAmount: true, finalAmount: true, proposedAmount: true, policySnapshot: true
      }
    },
  } });
  const collections = await client.bookingCustomerCollection.findMany({ where: {
    bookingId: { in: ids }, occurredAt: { gte: start, lt: end },
  }, select: { id: true, bookingId: true, collector: true, signedAmount: true, currencyCode: true,
    conversion: { select: { settlementSignedAmount: true, settlementCurrencyCode: true } } } });
  const minor = (n: any) => {
    if (n == null) return 0n;
    if (typeof n === "object" && typeof n.mul === "function") return BigInt(n.mul(100).toFixed(0));
    const num = typeof n === "number" ? n : parseFloat(String(n)) || 0;
    return BigInt(Math.round(num * 100));
  };
  const money = (n: bigint) => `${n < 0 ? "-" : ""}${(n < 0 ? -n : n) / 100n}.${String((n < 0 ? -n : n) % 100n).padStart(2, "0")}`;
  return Object.fromEntries((bookings as any[]).map(b => {
    const { commercialSnapshot, commercialRevisions, ...context } = b;
    const snapshot = effectiveCommercialSnapshot({ commercialSnapshot, commercialRevisions });
    const costMatches = snapshot?.settlementCurrencyCode.trim() === currencyCode;
    let fp = 0n, partner = 0n, unconverted = 0;
    const actualCollections = (collections as any[]).filter((c: any) => c.bookingId === b.id).map((c: any) => {
      const converted = c.currencyCode.trim() === currencyCode ? c.signedAmount :
        c.conversion?.settlementCurrencyCode.trim() === currencyCode ? c.conversion.settlementSignedAmount : null;
      if (converted === null) unconverted++;
      else if (c.collector === "FOURTH_PIRAMIDA") fp += minor(converted);
      else partner += minor(converted);
      return { id: c.id, collector: c.collector, amount: c.signedAmount.toFixed(2),
        currencyCode: c.currencyCode.trim(), settlementAmount: converted?.toFixed(2) ?? null };
    });
    const details = snapshot?.details as {
      lines?: Array<{
        kind?: string;
        code?: string;
        choiceId?: string;
        chargeUnit?: string;
        pricingUnit?: string;
        label?: string;
        quantity?: number;
        amountUsd?: string;
        totalUsd?: string;
      }>;
    } | null;

    let origAdults = 0, origChildren = 0, origInfants = 0;
    const baseLines = (details?.lines ?? []).filter((l) => l.kind === "BASE");
    for (const line of baseLines) {
      const q = line.quantity ?? 0;
      const unit = (line.chargeUnit ?? line.code ?? "").toUpperCase();
      if (unit === "ADULT") origAdults += q;
      else if (unit === "CHILD") origChildren += q;
      else if (unit === "INFANT") origInfants += q;
    }

    const activeException = b.exceptionCases?.[0];
    let cancelledAdults = activeException?.affectedAdultCount ?? 0;
    let cancelledChildren = activeException?.affectedChildCount ?? 0;
    let cancelledInfants = activeException?.affectedInfantCount ?? 0;

    if (origAdults > b.adultCount && cancelledAdults === 0) {
      cancelledAdults = origAdults - b.adultCount;
    }
    if (origChildren > b.childCount && cancelledChildren === 0) {
      cancelledChildren = origChildren - b.childCount;
    }
    if (origInfants > b.infantCount && cancelledInfants === 0) {
      cancelledInfants = origInfants - b.infantCount;
    }

    const exceptionCurrencyMatches = Boolean(
      activeException && activeException.currencyCode && activeException.currencyCode.trim() === currencyCode.trim()
    );

    let cancelFeeMinor: bigint | null = null;
    let cancellationFeeStatus: string | null = null;
    let cancellationFeeDecision: {
      finalAmount: string | null;
      proposedAmount: string | null;
      status: string;
      currencyCode: string;
      decisionReason: string | null;
    } | null = null;

    if (activeException && exceptionCurrencyMatches) {
      cancellationFeeDecision = {
        finalAmount: activeException.finalAmount != null ? Number(activeException.finalAmount).toFixed(2) : null,
        proposedAmount: activeException.proposedAmount != null ? Number(activeException.proposedAmount).toFixed(2) : null,
        status: activeException.status,
        currencyCode: activeException.currencyCode.trim(),
        decisionReason: activeException.decisionReason ?? null,
      };
      if (activeException.finalAmount != null) {
        cancelFeeMinor = minor(activeException.finalAmount);
        cancellationFeeStatus = activeException.status;
      } else if (activeException.status === "WAIVED") {
        cancelFeeMinor = 0n;
        cancellationFeeStatus = "WAIVED";
      } else if (activeException.proposedAmount != null) {
        cancelFeeMinor = minor(activeException.proposedAmount);
        cancellationFeeStatus = activeException.status;
      }
    }

    const totalActivePax = b.adultCount + b.childCount + b.infantCount;
    const cancelledPaxTotal = cancelledAdults + cancelledChildren + cancelledInfants;
    const isPartiallyCancelled =
      (cancelledPaxTotal > 0 || Number(b.cancelledEntitlementAmount ?? 0) > 0) &&
      !["CANCELLED", "NO_SHOW"].includes(b.exceptionStatus) &&
      totalActivePax > 0;

    const cancelledParts: string[] = [];
    if (cancelledAdults > 0) cancelledParts.push(`${cancelledAdults} AD`);
    if (cancelledChildren > 0) cancelledParts.push(`${cancelledChildren} CH`);
    if (cancelledInfants > 0) cancelledParts.push(`${cancelledInfants} INF`);
    const cancelledBreakdown = cancelledParts.join(" · ");

    let activeTourCostMinor: bigint | null = null;
    if (snapshot && costMatches) {
      const fullBaseMinor = minor(snapshot.baseUsdAmount);
      const totalOrigPax = (origAdults + origChildren + origInfants) || (totalActivePax + cancelledPaxTotal);
      if (isPartiallyCancelled && totalOrigPax > 0 && totalActivePax > 0 && totalOrigPax > totalActivePax) {
        let activeBaseUsdCents = 0n;
        if (baseLines.length > 0) {
          for (const line of baseLines) {
            const unit = (line.chargeUnit ?? line.code ?? "").toUpperCase();
            const unitAmtMinor = minor(Number(line.amountUsd ?? "0"));
            if (unit === "ADULT") activeBaseUsdCents += BigInt(b.adultCount) * unitAmtMinor;
            else if (unit === "CHILD") activeBaseUsdCents += BigInt(b.childCount) * unitAmtMinor;
            else if (unit === "INFANT") activeBaseUsdCents += BigInt(b.infantCount) * unitAmtMinor;
          }
        }
        if (activeBaseUsdCents === 0n) {
          activeBaseUsdCents = (fullBaseMinor * BigInt(totalActivePax)) / BigInt(totalOrigPax);
        }
        activeTourCostMinor = convertMinorAtRate(activeBaseUsdCents, snapshot.unitsPerUsd.toFixed(8));
      } else {
        activeTourCostMinor = convertMinorAtRate(fullBaseMinor, snapshot.unitsPerUsd.toFixed(8));
      }
    }

    return [b.id, { ...context, serviceDate: b.serviceDate?.toISOString().slice(0, 10) ?? null,
      approvalStatus: b.approvalStatus,
      exceptionStatus: b.exceptionStatus,
      cancelledEntitlementAmount: b.cancelledEntitlementAmount?.toFixed(2) ?? "0.00",
      isPartiallyCancelled,
      cancelledPaxCount: cancelledPaxTotal,
      cancelledPaxBreakdown: cancelledBreakdown || null,
      cancelledAdultCount: cancelledAdults,
      cancelledChildCount: cancelledChildren,
      cancelledInfantCount: cancelledInfants,
      cancellationFee: cancelFeeMinor != null ? money(cancelFeeMinor) : null,
      cancellationFeeStatus,
      cancellationFeeDecision,
      activeTourCost: activeTourCostMinor != null ? money(activeTourCostMinor) : null,
      customerSellingAmount: b.customerSellingAmount?.toFixed(2) ?? null,
      expectedFpCollectionAmount: b.expectedFpCollectionAmount?.toFixed(2) ?? null,
      declaredPartnerCollectionAmount: b.declaredPartnerCollectionAmount?.toFixed(2) ?? null,
      actualCollectionAmount: money(fp + partner), actualFpCollectionAmount: money(fp),
      actualPartnerCollectionAmount: money(partner), collectionCurrencyCode: currencyCode,
      unconvertedCollectionCount: unconverted, actualCollections,
      costCurrencyCode: costMatches ? currencyCode : null,
      tourCost: activeTourCostMinor != null ? money(activeTourCostMinor) : null,
      extraCost: (() => {
        if (!costMatches || !snapshot) return null;
        const addonLines = (details?.lines ?? []).filter((l) => l.kind === "ADDON");
        if (isPartiallyCancelled && addonLines.length > 0) {
          let activeAddonUsdCents = 0n;
          for (const l of addonLines) {
            const { activeQuantity } = activeFrozenLineQuantity(l, b);
            activeAddonUsdCents += BigInt(activeQuantity) * minor(Number(l.amountUsd ?? "0"));
          }
          return money(convertMinorAtRate(activeAddonUsdCents, snapshot.unitsPerUsd.toFixed(8)));
        }
        return money(convertMinorAtRate(minor(snapshot.addonUsdAmount), snapshot.unitsPerUsd.toFixed(8)));
      })(),
      extraServices: (() => {
        return (details?.lines ?? [])
          .filter((l) => l.kind === "ADDON")
          .map((l) => {
            const qty = isPartiallyCancelled ? activeFrozenLineQuantity(l, b).activeQuantity : (l.quantity ?? 1);
            const unitUsd = Number(l.amountUsd ?? "0");
            return {
              label: l.label ?? "Extra Service",
              quantity: qty,
              amountUsd: l.amountUsd ?? "0.00",
              totalUsd: isPartiallyCancelled ? (qty * unitUsd).toFixed(2) : (l.totalUsd ?? "0.00"),
            };
          })
          .filter((l) => !isPartiallyCancelled || l.quantity > 0);
      })() }];
  }));
}
