import { database } from "../../database.js";

export async function bookingAllocationLookup(partnerCompanyId: string, currencyCode: string,
  cursor: string | null, search: string, selectedId: string | null, limit = 50) {
  const base = { partnerCompanyId, commercialSnapshot: { is: { settlementCurrencyCode: currencyCode } } };
  const where = { ...base, ...(search ? { OR: [
    { officialReference: { contains: search, mode: "insensitive" as const } },
    { partnerReference: { contains: search, mode: "insensitive" as const } },
    { leadGuestName: { contains: search, mode: "insensitive" as const } },
  ] } : {}) };
  const select = { id: true, officialReference: true, leadGuestName: true } as const;
  const [found, selected] = await Promise.all([
    database.booking.findMany({ where, select, orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
    selectedId ? database.booking.findFirst({ where: { ...base, id: selectedId }, select }) : null,
  ]);
  const items = found.slice(0, limit);
  return { items, selected, nextCursor: found.length > limit ? items.at(-1)?.id ?? null : null };
}
