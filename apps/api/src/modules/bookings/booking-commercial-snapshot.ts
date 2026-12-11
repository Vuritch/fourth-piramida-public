export const latestCommercialRevision = { orderBy: { bookingVersion: "desc" as const }, take: 1 };
export function effectiveCommercialSnapshot<T>(booking: { commercialSnapshot: T | null; commercialRevisions: readonly T[] }): T | null {
  return booking.commercialRevisions[0] ?? booking.commercialSnapshot;
}
