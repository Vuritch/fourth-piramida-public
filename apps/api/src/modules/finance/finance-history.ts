import { ledgerPeriodWhere } from "./finance-period.js";
import type { FinancePeriodInput } from "@fourth-piramida/access";
import { database } from "../../database.js";

const ledgerTypes = ["MONTHLY_WALLET_TRANSFER", "BOOKING_B2B_CHARGE", "FP_COLLECTION_APPLIED_TO_B2B", "PARTNER_CREDIT",
  "COLLECTION_RECONCILIATION", "MANUAL_ADJUSTMENT", "CANCELLATION_CHARGE",
  "NO_SHOW_CHARGE", "FP_COLLECTION_APPLIED_TO_EXCEPTION", "PARTNER_PAYMENT",
  "PARTNER_PAYOUT", "REVERSAL", "FINANCE_TO_WALLET", "FINANCE_WITHDRAWAL", "PAYOUT_FEE", "WALLET_SETTLEMENT", "WALLET_SETTLEMENT_CORRECTION", "WALLET_RECOVERY_DEBT", "WALLET_RECOVERY_PAYMENT", "FINANCE_RETURN_CREDIT"] as const;
export async function ledgerPage(partnerCompanyId: string, cursor: string | null, limit = 50,
  filter: Readonly<{ kind?: string | undefined; search?: string | undefined }> & FinancePeriodInput = {}) {
  const search = filter.search?.trim();
  const isUuidSearch = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search ?? "");
  const baseWhere = { partnerCompanyId, ...(isUuidSearch ? {} : { AND: [ledgerPeriodWhere(filter)] }) };
  const kindTypes = filter.kind === "CHARGE" ? ledgerTypes.filter((type) => type.includes("CHARGE")) :
    filter.kind === "PAYMENT" ? ledgerTypes.filter((type) => type.includes("PAYMENT")) :
      filter.kind === "PAYOUT" ? ledgerTypes.filter((type) => type.includes("PAYOUT")) :
        filter.kind === "ADJUSTMENT" ? ledgerTypes.filter((type) => type === "MANUAL_ADJUSTMENT") :
          filter.kind === "REVERSAL" ? ledgerTypes.filter((type) => type === "REVERSAL") : null;
  const matchingTypes = ledgerTypes.filter((type) => search && type.toLowerCase().includes(search.toLowerCase()));
  const where = { ...baseWhere,
    ...(kindTypes ? { type: { in: [...kindTypes] } } : {}),
    ...(search ? { OR: [
      { memo: { contains: search, mode: "insensitive" as const } },
      { booking: { officialReference: { contains: search, mode: "insensitive" as const } } },
      { booking: { leadGuestName: { contains: search, mode: "insensitive" as const } } },
      { booking: { product: { name: { contains: search, mode: "insensitive" as const } } } },
      ...(matchingTypes.length ? [{ type: { in: [...matchingTypes] } }] : []),
      ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search) ? [{ id: search }] : []),
      ...(/^-?\d{1,12}(?:\.\d{1,2})?$/.test(search) ? [{ signedAmount: search }] : []),
    ] } : {}) };
  const [found, searchedTotal, byType] = await Promise.all([
    database.ledgerEntry.findMany({ where,
      select: { id: true, currencyCode: true, signedAmount: true, type: true,
        bookingId: true, sourceEntityType: true, sourceEntityId: true,
        postedAt: true, memo: true, reversalOfId: true, reversal: { select: { id: true } },
        booking: {
          select: {
            officialReference: true,
            leadGuestName: true,
            adultCount: true,
            childCount: true,
            infantCount: true,
            departureLocalTime: true,
            serviceDate: true,
            serviceStartsAt: true,
            product: { select: { name: true } },
          },
        },
      },
      orderBy: [{ postedAt: "desc" }, { id: "desc" }], take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
    search ? database.ledgerEntry.count({ where }) : Promise.resolve(0),
    database.ledgerEntry.groupBy({ by: ["type"], where: baseWhere, _count: true }),
  ]);
  const total = search ? searchedTotal : byType.filter((row) => !kindTypes || kindTypes.includes(row.type))
    .reduce((count, row) => count + row._count, 0);
  const items = found.slice(0, limit).map(({ reversal, booking, ...entry }) => ({
    ...entry,
    booking: booking ? {
      officialReference: booking.officialReference,
      leadGuestName: booking.leadGuestName,
      adultCount: booking.adultCount,
      childCount: booking.childCount,
      infantCount: booking.infantCount,
      departureLocalTime: booking.departureLocalTime,
      serviceDate: booking.serviceDate ? booking.serviceDate.toISOString() : null,
      serviceStartsAt: booking.serviceStartsAt ? booking.serviceStartsAt.toISOString() : null,
      product: booking.product ? { name: booking.product.name } : null,
    } : null,
    isReversed: reversal !== null,
  }));
  return { items, total, byType: Object.fromEntries(byType.map((row) => [row.type, row._count])),
    nextCursor: found.length > limit ? items[items.length - 1]?.id ?? null : null };
}
