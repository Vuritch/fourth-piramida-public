import { database } from "../../database.js";

/** Guest presence cannot be inferred from money: free and fully discounted guests count too. */
export async function bookingsWithCancelledGuests(ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const [cases, corrections] = await Promise.all([
    database.bookingExceptionCase.findMany({ where: { bookingId: { in: [...ids] }, kind: "CANCELLATION", status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } },
      select: { id: true, bookingId: true, affectedAdultCount: true, affectedChildCount: true, affectedInfantCount: true } }),
    database.bookingStatusCorrection.findMany({ where: { bookingId: { in: [...ids] }, operation: "RESTORE_GUESTS" }, select: { after: true } }),
  ]);
  const restored = new Map<string, Set<string>>();
  for (const correction of corrections) {
    const allocations = (correction.after as { allocations?: { caseId: string; travelerKeys: string[] }[] } | null)?.allocations;
    if (!Array.isArray(allocations)) continue;
    for (const allocation of allocations) {
      const keys = restored.get(allocation.caseId) ?? new Set<string>();
      allocation.travelerKeys.forEach(key => keys.add(key)); restored.set(allocation.caseId, keys);
    }
  }
  return new Set(cases.filter(item => item.affectedAdultCount + item.affectedChildCount + item.affectedInfantCount > (restored.get(item.id)?.size ?? 0)).map(item => item.bookingId));
}
