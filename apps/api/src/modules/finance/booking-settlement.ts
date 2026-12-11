export type CurrencyAmount = Readonly<{
  currencyCode: string;
  minorUnits: bigint;
}>;

export type BookingSettlement = Readonly<{
  currencyCode: string;
  signedMinorUnits: bigint;
  direction: "PARTNER_OWES_FP" | "FP_OWES_PARTNER" | "SETTLED";
}>;

export class BookingSettlementInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingSettlementInputError";
  }
}

function validateAmount(amount: CurrencyAmount, label: string): void {
  if (!/^[A-Z]{3}$/.test(amount.currencyCode)) {
    throw new BookingSettlementInputError(`${label} must have a three-letter currency code.`);
  }

  if (amount.minorUnits < 0n) {
    throw new BookingSettlementInputError(`${label} cannot be negative.`);
  }
}

/**
 * Derives the obligation before Partner payments or Fourth Piramida payouts.
 * Callers must use actual, posted Fourth Piramida customer collections, never
 * expected collections or the amount collected by the Partner.
 */
export function calculateBookingSettlement(input: Readonly<{
  confirmedB2bEntitlement: CurrencyAmount;
  confirmedCustomerSellingPrice?: CurrencyAmount;
  actualCustomerCollectionsReceivedByFp: CurrencyAmount;
}>): BookingSettlement {
  const entitlement = input.confirmedB2bEntitlement;
  const sellingPrice = input.confirmedCustomerSellingPrice;
  const fpCollections = input.actualCustomerCollectionsReceivedByFp;

  validateAmount(entitlement, "Confirmed B2B entitlement");
  if (sellingPrice) validateAmount(sellingPrice, "Confirmed customer selling price");
  validateAmount(fpCollections, "Actual Fourth Piramida customer collections");

  if (
    sellingPrice && entitlement.currencyCode !== sellingPrice.currencyCode ||
    entitlement.currencyCode !== fpCollections.currencyCode
  ) {
    throw new BookingSettlementInputError("Booking settlement amounts must use one currency.");
  }

  const signedMinorUnits = entitlement.minorUnits - fpCollections.minorUnits;

  return {
    currencyCode: entitlement.currencyCode,
    signedMinorUnits,
    direction: signedMinorUnits > 0n
      ? "PARTNER_OWES_FP"
      : signedMinorUnits < 0n
        ? "FP_OWES_PARTNER"
        : "SETTLED",
  };
}
