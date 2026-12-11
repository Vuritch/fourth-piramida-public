/** Canonical nonnegative catalog money without a binary floating-point conversion. */
export function normalizeUsdAmount(value: string): string {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) {
    throw new RangeError("Use a nonnegative USD amount with at most two decimals.");
  }
  const [whole = "0", fraction = ""] = value.split(".");
  return `${BigInt(whole)}.${fraction.padEnd(2, "0")}`;
}
