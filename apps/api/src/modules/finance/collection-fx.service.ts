import { lockBookingFinance } from "../wallet/wallet-booking.js";
import { database } from "../../database.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";

export class CollectionFxConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CollectionFxConflictError";
  }
}

type DecimalAmount = { mul(value: number): { toFixed(digits: number): string }; toFixed(digits: number): string };
type ConversionRecord = Readonly<{
  id: string;
  collector: "PARTNER" | "FOURTH_PIRAMIDA";
  kind: "PAYMENT" | "REFUND" | "REVERSAL";
  signedAmount: DecimalAmount;
  currencyCode: string;
  reversedBy: { id: string } | null;
  conversion: null | Readonly<{
    sourceSignedAmount: DecimalAmount;
    sourceCurrencyCode: string;
    settlementSignedAmount: DecimalAmount;
    settlementCurrencyCode: string;
  }>;
}>;

export const collectionFxInclude = {
  conversion: true,
  reversedBy: { select: { id: true } },
} as const;

export function amountMinor(amount: DecimalAmount): bigint {
  return BigInt(amount.mul(100).toFixed(0));
}

export function formatMinor(value: bigint): string {
  const positive = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${positive / 100n}.${String(positive % 100n).padStart(2, "0")}`;
}

export function settlementCollections(
  records: readonly ConversionRecord[],
  customerCurrencyCode: string,
  settlementCurrencyCode: string,
): Readonly<{ fpSettlementMinor: bigint; missingConversionIds: readonly string[] }> {
  let fpSettlementMinor = 0n;
  const missingConversionIds: string[] = [];
  for (const record of records) {
    if (record.collector !== "FOURTH_PIRAMIDA" || record.kind === "REVERSAL" || record.reversedBy) continue;
    const recordCurrency = record.currencyCode.trim();
    if (recordCurrency === settlementCurrencyCode) {
      fpSettlementMinor += amountMinor(record.signedAmount);
      continue;
    }
    const conversion = record.conversion;
    if (!conversion || conversion.sourceCurrencyCode.trim() !== recordCurrency ||
      conversion.settlementCurrencyCode.trim() !== settlementCurrencyCode ||
      amountMinor(conversion.sourceSignedAmount) !== amountMinor(record.signedAmount)) {
      missingConversionIds.push(record.id);
      continue;
    }
    fpSettlementMinor += amountMinor(conversion.settlementSignedAmount);
  }
  return { fpSettlementMinor, missingConversionIds };
}

function rateUnits(rate: string): bigint {
  if (!/^\d{1,8}(?:\.\d{1,8})?$/.test(rate)) {
    throw new CollectionFxConflictError("Enter a positive conversion rate with at most eight decimal places.");
  }
  const [whole = "0", fraction = ""] = rate.split(".");
  const units = BigInt(whole) * 100000000n + BigInt(fraction.padEnd(8, "0"));
  if (units === 0n) throw new CollectionFxConflictError("The conversion rate must be positive.");
  return units;
}

export function convertMinorAtRate(sourceMinor: bigint, rate: string): bigint {
  const units = rateUnits(rate);
  const absolute = sourceMinor < 0n ? -sourceMinor : sourceMinor;
  const convertedAbsolute = (absolute * units + 50000000n) / 100000000n;
  return sourceMinor < 0n ? -convertedAbsolute : convertedAbsolute;
}

export class CollectionFxService {
  async approve(bookingId: string, collectionId: string, rate: string, reason: string, actorId: string) {
    rateUnits(rate);
    if (reason.trim().length < 10 || reason.length > 1000) {
      throw new CollectionFxConflictError("Explain the rate source and approval in at least ten characters.");
    }
    return database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      const locked = await tx.booking.updateMany({ where: { id: bookingId, approvalStatus: "CONFIRMED" },
        data: { updatedAt: new Date() } });
      if (locked.count !== 1) throw new CollectionFxConflictError("Only confirmed bookings can have collection conversions.");
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId },
        include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
      const sourceCurrency = booking.customerCurrencyCode?.trim();
      const snapshot = effectiveCommercialSnapshot(booking);
      const settlementCurrency = snapshot?.settlementCurrencyCode.trim();
      if (!sourceCurrency || !settlementCurrency || sourceCurrency === settlementCurrency) {
        throw new CollectionFxConflictError("This booking does not need a cross-currency collection conversion.");
      }
      const collection = await tx.bookingCustomerCollection.findFirst({
        where: { id: collectionId, bookingId, collector: "FOURTH_PIRAMIDA", kind: { not: "REVERSAL" } },
        include: collectionFxInclude,
      });
      if (!collection || collection.reversedBy || collection.currencyCode.trim() !== sourceCurrency) {
        throw new CollectionFxConflictError("Choose an active Fourth Piramida customer collection in the selling currency.");
      }
      if (collection.conversion) throw new CollectionFxConflictError("This collection already has an immutable conversion approval.");
      const sourceMinor = amountMinor(collection.signedAmount);
      const convertedMinor = convertMinorAtRate(sourceMinor, rate);
      const convertedAbsolute = convertedMinor < 0n ? -convertedMinor : convertedMinor;
      if (convertedAbsolute === 0n || convertedAbsolute > 99999999999999n) {
        throw new CollectionFxConflictError("The converted amount is outside the supported money range.");
      }
      const conversion = await tx.bookingCustomerCollectionConversion.create({ data: {
        collectionId, sourceSignedAmount: collection.signedAmount, sourceCurrencyCode: sourceCurrency,
        settlementSignedAmount: formatMinor(convertedMinor), settlementCurrencyCode: settlementCurrency,
        unitsPerSource: rate, reason: reason.trim(), approvedByUserId: actorId,
      } });
      if (booking.financialPostedAt) {
        const reviewReason = booking.exceptionStatus === "NONE" ?
          "POST_COMPLETION_COLLECTION_FX" : "POST_EXCEPTION_COLLECTION_FX";
        await tx.bookingFinancialReview.upsert({ where: { bookingId },
          create: { bookingId, reasonCodes: [reviewReason] },
          update: { status: "PENDING", reasonCodes: { set: [reviewReason] },
            resolvedAt: null, resolvedByUserId: null },
        });
      }
      return conversion;
    }, { isolationLevel: "Serializable" });
  }
}
