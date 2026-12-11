export const bookingListStatuses = ["ALL", "CONFIRMED", "PICKUP_NEEDED", "PICKUP_ASSIGNED", "REVIEW", "CHANGES_REQUESTED",
  "DRAFTS", "COMPLETED", "EXCEPTIONS", "CANCELLED", "REJECTED"] as const;
export const bookingListFilterSchema = z.object({
  status: z.preprocess(value => value === "NO_SHOW" ? "CANCELLED" : value, z.enum(bookingListStatuses)).optional(), search: z.string().trim().max(100).optional(),
  serviceFrom: z.iso.date().optional(), serviceTo: z.iso.date().optional(),
  createdFrom: z.iso.date().optional(), createdTo: z.iso.date().optional(),
  pickup: z.preprocess(v => typeof v === "string" ? v.toUpperCase() : v, z.enum(["ALL", "NEEDED", "ASSIGNED", "UNASSIGNED"])).optional(),
}).refine((value) => (!value.serviceFrom || !value.serviceTo || value.serviceFrom <= value.serviceTo) &&
  (!value.createdFrom || !value.createdTo || value.createdFrom <= value.createdTo),
  "The start date must be on or before the end date.");
export type BookingListFilter = Readonly<z.infer<typeof bookingListFilterSchema>>;

function nextDate(value: string) {
  return new Date(Date.parse(`${value}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10);
}

// Apply filters before paging so older matching reservations remain discoverable.
export function bookingListWhere(filter: BookingListFilter = {}) {
  const search = filter.search?.trim();
  const isUuid = Boolean(search && z.string().uuid().safeParse(search).success);
  return {
    ...(filter.serviceFrom || filter.serviceTo ? { serviceDate: {
      ...(filter.serviceFrom ? { gte: new Date(`${filter.serviceFrom}T00:00:00.000Z`) } : {}),
      ...(filter.serviceTo ? { lt: new Date(`${nextDate(filter.serviceTo)}T00:00:00.000Z`) } : {}),
    } } : {}),
    ...(filter.createdFrom || filter.createdTo ? { createdAt: {
      ...(filter.createdFrom ? { gte: localDateTimeToUtc(filter.createdFrom, "00:00", "Africa/Cairo") } : {}),
      ...(filter.createdTo ? { lt: localDateTimeToUtc(nextDate(filter.createdTo), "00:00", "Africa/Cairo") } : {}),
    } } : {}),
    ...(filter.status === "PICKUP_NEEDED" || filter.pickup === "NEEDED" || filter.pickup === "UNASSIGNED" ? {
      approvalStatus: "CONFIRMED" as const,
      completionStatus: { not: "COMPLETED" as const },
      exceptionStatus: "NONE" as const,
      amendments: { none: { status: "PENDING" } },
      OR: [
        { pickupAssignedAt: null },
        { pickupLocalTime: null },
        { pickupNeedsReconfirmation: true },
      ],
    } :
    filter.status === "PICKUP_ASSIGNED" || filter.pickup === "ASSIGNED" ? {
      approvalStatus: "CONFIRMED" as const,
      completionStatus: { not: "COMPLETED" as const },
      exceptionStatus: "NONE" as const,
      pickupAssignedAt: { not: null },
      pickupLocalTime: { not: null },
      pickupNeedsReconfirmation: false,
    } :
    filter.status === "CONFIRMED" ? { approvalStatus: "CONFIRMED" as const,
      completionStatus: { not: "COMPLETED" as const },
      exceptionStatus: "NONE" as const, amendments: { none: { status: "PENDING" } } } :
      filter.status === "REVIEW" ? { OR: [
        { approvalStatus: { in: ["SUBMITTED" as const, "UNDER_REVIEW" as const, "RESUBMITTED" as const] } },
        { approvalStatus: "CONFIRMED" as const, completionStatus: { not: "COMPLETED" as const }, amendments: { some: { status: "PENDING" } } },
      ],
        exceptionStatus: "NONE" as const } :
      filter.status === "CHANGES_REQUESTED" ? { approvalStatus: "CHANGES_REQUESTED" as const,
        exceptionStatus: "NONE" as const } :
      filter.status === "DRAFTS" ? { approvalStatus: "DRAFT" as const } :
      filter.status === "COMPLETED" ? { completionStatus: "COMPLETED" as const,
        exceptionStatus: "NONE" as const } :
      filter.status === "REJECTED" ? { approvalStatus: "REJECTED" as const } :
      filter.status === "CANCELLED" ? { exceptionStatus: { in: ["CANCELLED" as const, "NO_SHOW" as const] } } : {}),
    AND: [
      ...(filter.status === "EXCEPTIONS" ? [{ OR: [
        { exceptionStatus: { not: "NONE" as const } },
        { exceptionCases: { some: { status: "PENDING" as const } } },
      ] }] : []),
      ...(search ? [{ OR: [
        ...(isUuid ? [{ id: search }] : []),
        { officialReference: { contains: search, mode: "insensitive" as const } },
        { leadGuestName: { contains: search, mode: "insensitive" as const } },
        { partnerReference: { contains: search, mode: "insensitive" as const } },
        { product: { name: { contains: search, mode: "insensitive" as const } } },
        { partnerCompany: { OR: [
          { legalName: { contains: search, mode: "insensitive" as const } },
          { displayName: { contains: search, mode: "insensitive" as const } },
        ] } },
      ] }] : []),
    ],
  };
}

export function getBookingSearchRank(
  row: { officialReference?: string | null | undefined; id: string; partnerReference?: string | null | undefined; leadGuestName?: string | null | undefined },
  searchTerm: string
): number {
  const query = searchTerm.trim().toLowerCase();
  if (!query) return 100;

  const ref = (row.officialReference ?? "").trim().toLowerCase();
  const id = row.id.toLowerCase();
  const partnerRef = (row.partnerReference ?? "").trim().toLowerCase();
  const guest = (row.leadGuestName ?? "").trim().toLowerCase();

  // Rank 0: Exact match on officialReference, ID, or partnerReference
  if (ref === query || id === query || partnerRef === query) {
    return 0;
  }

  // Rank 1: Normalized exact reference match without "fp-" prefix (e.g. searched "2026-89" for "FP-2026-89")
  if (ref === `fp-${query}` || (query.startsWith("fp-") && ref === query.slice(3))) {
    return 1;
  }

  // Rank 2: Ends with "-query" on officialReference (e.g. searched "89" for "FP-2026-89")
  if (ref.endsWith(`-${query}`)) {
    return 2;
  }

  // Rank 3: Starts with query on officialReference or partnerReference
  if (ref.startsWith(query) || partnerRef.startsWith(query)) {
    return 10 + Math.min(ref.length - query.length, 20);
  }

  // Suffix number starts with query (e.g. reference is FP-2026-89 and query is "8")
  const suffix = ref.split("-").pop() ?? "";
  if (suffix && suffix.startsWith(query)) {
    return 15 + Math.min(suffix.length - query.length, 10);
  }

  // Rank 4: Exact match on lead guest name
  if (guest === query) {
    return 35;
  }

  // Rank 5: Starts with query on lead guest name
  if (guest.startsWith(query)) {
    return 40;
  }

  // Rank 6: Contains query anywhere
  return 50;
}

export function compareBookingReferencesAscending(
  a: { officialReference?: string | null | undefined; id?: string | null | undefined; createdAt?: Date | string | null | undefined; submittedAt?: Date | string | null | undefined },
  b: { officialReference?: string | null | undefined; id?: string | null | undefined; createdAt?: Date | string | null | undefined; submittedAt?: Date | string | null | undefined }
): number {
  const refA = (a.officialReference ?? "").trim();
  const refB = (b.officialReference ?? "").trim();
  if (refA && refB) {
    const cmp = refA.localeCompare(refB, undefined, { numeric: true, sensitivity: "base" });
    if (cmp !== 0) return cmp;
  } else if (refA) {
    return -1;
  } else if (refB) {
    return 1;
  }
  const idA = (a.id ?? "").trim();
  const idB = (b.id ?? "").trim();
  if (idA && idB) {
    const cmp = idA.localeCompare(idB, undefined, { numeric: true, sensitivity: "base" });
    if (cmp !== 0) return cmp;
  }
  const timeA = a.createdAt ? new Date(a.createdAt).getTime() : a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
  const timeB = b.createdAt ? new Date(b.createdAt).getTime() : b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
  return timeA - timeB;
}

import { z } from "zod";
import { localDateTimeToUtc } from "../catalog/product-availability.service.js";
