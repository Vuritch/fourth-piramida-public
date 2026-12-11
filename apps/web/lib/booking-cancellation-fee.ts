export type CancellationFeeInput = {
  mode: string;
  value?: string;
  adultFeeUsd?: string;
  childFeeUsd?: string;
  infantFeeUsd?: string;
};

export type CancellationFeeValidationContext = {
  entitlement?: number | null;
  policyFee?: number | null;
  travelerCount?: number | null;
};

/** Keep invalid drafts visible; never parse partial text or silently clamp a fee. */
export function cancellationFeeError(
  fee: CancellationFeeInput,
  context?: CancellationFeeValidationContext
): string | null {
  const valid = (value: string | undefined, digits: number) =>
    typeof value === "string" && new RegExp(`^\\d{1,${digits}}(?:\\.\\d{1,2})?$`).test(value.trim());

  if (["FIXED", "CUSTOM", "REDUCTION", "PERCENTAGE"].includes(fee.mode)) {
    if (!valid(fee.value, 12)) {
      return fee.mode === "PERCENTAGE"
        ? "Enter a percentage between 0 and 100."
        : "Enter a fee of 0 or more with no more than 2 decimal places.";
    }

    const num = Number(fee.value!.trim());

    if (fee.mode === "PERCENTAGE") {
      if (num < 0 || num > 100) return "Percentage must be between 0 and 100.";
    }

    if (fee.mode === "CUSTOM") {
      if (num < 0) return "Fee cannot be negative.";
      if (context?.entitlement != null && context.entitlement > 0 && num > context.entitlement) {
        return "Cancellation charge cannot exceed the canceled travelers' tour entitlement.";
      }
    }

    if (fee.mode === "REDUCTION") {
      if (num < 0) return "Discount cannot be negative.";
      if (context?.policyFee != null && num > context.policyFee) {
        return "Discount cannot exceed the standard policy fee.";
      }
    }

    if (fee.mode === "FIXED") {
      if (num < 0) return "Fee per traveler cannot be negative.";
      if (
        context?.entitlement != null &&
        context.entitlement > 0 &&
        context?.travelerCount != null &&
        context.travelerCount > 0 &&
        num * context.travelerCount > context.entitlement
      ) {
        return "Total fee across all travelers cannot exceed the tour entitlement.";
      }
    }
  }

  if (fee.mode === "AGE_FEES") {
    if (![fee.adultFeeUsd, fee.childFeeUsd, fee.infantFeeUsd].every((value) => valid(value, 10))) {
      return "Enter adult, child and infant USD fees of 0 or more with no more than 2 decimal places.";
    }
  }

  return null;
}
