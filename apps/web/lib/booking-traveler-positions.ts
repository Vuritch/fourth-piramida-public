type Counts = Readonly<{ adultCount: number; childCount: number; infantCount: number }>;

// Keep labels/ages on the same traveler when an earlier category changes size.
// This matches the API's identity and document remapping convention.
export function remapTravelerLabels<T extends { ordinal: number }>(passengers: readonly T[], previous: Counts, next: Counts): T[] {
  return passengers.flatMap((passenger) => {
    const kind = passenger.ordinal < previous.adultCount ? "adult" :
      passenger.ordinal < previous.adultCount + previous.childCount ? "child" : "infant";
    const offset = passenger.ordinal - (kind === "adult" ? 0 : kind === "child" ? previous.adultCount : previous.adultCount + previous.childCount);
    if (offset < 0 || offset >= next[`${kind}Count`]) return [];
    return [{ ...passenger, ordinal: offset + (kind === "adult" ? 0 : kind === "child" ? next.adultCount : next.adultCount + next.childCount) }];
  }).sort((left, right) => left.ordinal - right.ordinal);
}
