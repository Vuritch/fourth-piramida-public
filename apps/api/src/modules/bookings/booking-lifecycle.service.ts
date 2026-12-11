import { bookingStatusCapabilities } from "./booking-status-capabilities.js";
import { bookingsWithCancelledGuests } from "./booking-cancelled-guests.js";
import { frozenPassengerSelections, frozenExtraLines } from "./booking-extra-service-cancellation.js";
import { lockBookingFinance, submitWalletFunding, confirmWalletBooking, releaseWalletBooking } from "../wallet/wallet-booking.js";
import { retryableFinancialConflict } from "../wallet/wallet-core.js";
import { databaseConcurrencyConflict } from "../../operational-error.js";
import { readinessFreshness } from "./booking-readiness-work.js";
import { bookingRequirementsSummaries } from "./booking-requirements-summary.js";
import { lockAmendmentInputs } from "./booking-amendment-locks.js";
import { database, databaseSchemaSql } from "../../database.js";
import { requestAccess } from "../../access-context.js";
import { hasPermission } from "@fourth-piramida/access";
import { bookingListCollections } from "./booking-list-collections.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { freezeVoucherContent } from "./booking-voucher-content.js";
import { bookingListWhere, type BookingListFilter } from "./booking-list-filter.js";
import { exactBookingIds, rankedBookingIds } from "./booking-ranked-search.js";
import { mapDraft } from "./prisma-booking-draft.repository.js";
import { BookingCapacityConflictError, BookingCapacityService } from "./booking-capacity.service.js";
import { BookingDuplicateService } from "./booking-duplicate.service.js";
import { BookingQuoteConflictError, BookingQuoteService } from "./booking-quote.service.js";
import { applyBookingAdjustment, BookingAdjustmentError,
  type BookingConfirmationAdjustment, type BookingConfirmationFxOverride } from "./booking-adjustment.js";
import { normalizeBookingPassengers, validateChildAges, validatePassengerAgeBands, validatePassengers } from "./booking-passengers.js";
import { localDateTimeToUtc } from "../catalog/product-availability.service.js";
import { notifyBookingEvent } from "./booking-notifications.js";
import { validateBookingGuide, GuideConflictError } from "../catalog/guide.service.js";
import { generateBookingReference } from "./booking-reference.js";
import { wasBookingConfirmed, invalidatePendingAmendments } from "./booking-amendment-state.js";
import { bookingPickupState } from "./booking-pickup-state.js";
import { bookingDeparture } from "./booking-edit-window.js";
import { countDefaultApprovalQueue } from "./approval-queue-count.js";

export class BookingLifecycleConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BookingLifecycleConflictError"; }
}
export class BookingLifecycleNotFoundError extends Error {
  constructor() { super("The booking was not found."); this.name = "BookingLifecycleNotFoundError"; }
}

const quoteService = new BookingQuoteService();
const capacityService = new BookingCapacityService();
const duplicateService = new BookingDuplicateService();
// Policy details are read only to assess freshness; list responses contain totals only.
function commercialSummary<T extends { details: unknown }>(value: T | null) {
  if (!value) return null;
  const { details: _details, ...summary } = value;
  return summary;
}
function serializationConflict(error: unknown): boolean {
  return databaseConcurrencyConflict(error) || retryableFinancialConflict(error);
}

async function requireReviewedVersion(tx: Pick<typeof database, "administrativeAuditEvent">, booking: { id: string; version: number }, expectedVersion?: number) {
  if (expectedVersion !== undefined && expectedVersion !== booking.version || expectedVersion === undefined &&
    await tx.administrativeAuditEvent.count({ where: { entityType: "BOOKING", entityId: booking.id, action: "BOOKING_REQUEST_UPDATED" } }))
    throw new BookingLifecycleConflictError("The Partner updated this booking. Reload and review the latest details before deciding.");
}

export type SubmittedListFilter = BookingListFilter & Readonly<{ tab?: "ALL" | "ACTION_REQUIRED" | "RESUBMITTED" |
  "URGENT" | "UNDER_REVIEW" | "CANCELLATIONS" | "RESTORATIONS" | undefined; search?: string | undefined }>;

function submittedWhere(scopePartnerCompanyId: string | null, queueOnly: boolean,
  filter: SubmittedListFilter = {}, sidebar?: { includeRestorations: boolean; at: Date }) {
  const cairoParts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo",
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => cairoParts.find((item) => item.type === type)?.value ?? "";
  const cairo = `${part("year")}-${part("month")}-${part("day")}`;
  const urgentEnd = new Date(Date.parse(`${cairo}T00:00:00.000Z`) + 2 * 86400000);

  if (!queueOnly) {
    return {
      approvalStatus: { notIn: ["DRAFT", "CHANGES_REQUESTED"] as ("DRAFT" | "CHANGES_REQUESTED")[] },
      AND: [bookingListWhere(filter)],
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}),
    };
  }

  const pendingAmendment = { approvalStatus: "CONFIRMED" as const, exceptionStatus: "NONE" as const,
    completionStatus: { not: "COMPLETED" as const }, amendments: { some: { status: "PENDING" } } };
  const pendingCancellation = {
    exceptionCases: { some: { status: "PENDING" as const, kind: "CANCELLATION" as const } }
  };
  const pendingRestoration = {
    restorationRequests: { some: { status: "PENDING" as const, ...(sidebar ? { expiresAt: { gt: sidebar.at } } : {}) } }
  };
  const queueConditions =
    filter.tab === "CANCELLATIONS"
      ? [pendingCancellation]
      : filter.tab === "RESTORATIONS"
      ? [pendingRestoration]
      : filter.tab === "RESUBMITTED"
      ? [{ approvalStatus: "RESUBMITTED" as const }, pendingAmendment]
      : filter.tab === "UNDER_REVIEW"
      ? [{ approvalStatus: "UNDER_REVIEW" as const }]
      : filter.tab === "ACTION_REQUIRED"
      ? [{ approvalStatus: { in: ["SUBMITTED" as const, "RESUBMITTED" as const] } }, pendingAmendment, pendingCancellation]
      : [{ approvalStatus: { in: ["SUBMITTED" as const, "UNDER_REVIEW" as const, "RESUBMITTED" as const] } }, pendingAmendment, pendingCancellation,
        ...(!sidebar || sidebar.includeRestorations ? [pendingRestoration] : [])];

  return {
    OR: queueConditions,
    AND: [bookingListWhere(filter)],
    ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}),
    ...(filter.tab === "URGENT" ? { serviceDate: { lt: urgentEnd } } : {}),
  };
}

export function countApprovalQueue(includeRestorations: boolean, at = new Date()) {
  return database.booking.count({ where: submittedWhere(null, true, {}, { includeRestorations, at }) });
}

export class BookingLifecycleService {
  async unifiedPage(scopePartnerCompanyId: string | null, cursor: string | null, pageSize: number, filter: BookingListFilter, includeFinance = scopePartnerCompanyId === null, currentUserId?: string | null, isPartner = Boolean(scopePartnerCompanyId)) {
    const adminDraftExclusion = !isPartner ? { approvalStatus: { not: "DRAFT" as const } } : {};
    const search = filter.search?.trim();
    const exactIds = search ? await exactBookingIds({ AND: [bookingListWhere({ ...filter, search: undefined }), adminDraftExclusion], ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) }, search) : null;
    const where = { AND: [bookingListWhere(filter), adminDraftExclusion, ...(exactIds ? [{ id: { in: exactIds } }] : [])], ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) };
    if (cursor && !await database.booking.findFirst({ where: { ...where, id: cursor }, select: { id: true } })) {
      throw new BookingLifecycleConflictError("This page changed. Return to the first page and try again.");
    }
    const rankedIds = search && !exactIds ? await rankedBookingIds(where, search, pageSize + 1, cursor) : null;
    const orderBy = search
      ? [{ officialReference: "asc" as const }, { id: "asc" as const }]
      : [{ createdAt: "desc" as const }, { id: "desc" as const }];

    const [found, total] = await Promise.all([
      database.booking.findMany({
        where: rankedIds ? { AND: [where, { id: { in: rankedIds } }] } : where,
        orderBy,
        take: pageSize + 1,
        ...(!rankedIds && cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: {
          restorationRequests: { where: { status: "PENDING" }, select: { id: true, status: true, expiresAt: true, reason: true, createdAt: true }, take: 1 },
          readinessWork: true,
          amendments: { where: { status: "PENDING" }, select: { id: true, proposedFields: true, requestedAt: true }, take: 1 },
          product: { select: { name: true, availabilityPolicy: { select: { localStartTime: true, timeZone: true } } } },
          _count: { select: { exceptionCases: { where: { status: "PENDING" } } } },
          partnerCompany: { select: { legalName: true, displayName: true } },
          lifecycleEvents: {
            where: { toStatus: { in: ["CHANGES_REQUESTED", "REJECTED", "WITHDRAWN"] } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 3,
            select: { toStatus: true, reason: true, affectedSections: true },
          },
          financialReview: { select: { status: true } },
          commercialSnapshot: { select: { settlementCurrencyCode: true, settlementAmount: true, finalUsdAmount: true, unitsPerUsd: true, details: true } },
          commercialRevisions: { ...latestCommercialRevision, select: { settlementCurrencyCode: true, settlementAmount: true, finalUsdAmount: true, unitsPerUsd: true, details: true } },
          collectionConfirmationRequests: { where: { status: "PENDING" }, select: { id: true, amount: true, currencyCode: true, kind: true }, take: 1 },
          exceptionCases: { select: { kind: true, status: true, proposedAmount: true, currencyCode: true }, orderBy: { requestedAt: "desc" }, take: 1 },
        },
      }),
      database.booking.count({ where }),
    ]);

    if (rankedIds) { const positions = new Map(rankedIds.map((id, index) => [id, index])); found.sort((a, b) => positions.get(a.id)! - positions.get(b.id)!); }
    const items = found.slice(0, pageSize);
    // Read a bounded aggregate once per company; never return complete ledger
    // histories with every booking or add unlike settlement currencies together.
    const access = requestAccess.getStore();
    const canViewSettlement = !access || access.owner || access.bookingScope === "ALL" && hasPermission(access, "finance.view");
    const canViewCollections = !access || hasPermission(access, "collections.view");
    const collectionCurrency = (row: typeof items[number]) => row.customerCurrencyCode?.trim() || effectiveCommercialSnapshot(row)?.settlementCurrencyCode.trim() || row.settlementCurrencyCode?.trim() || "USD";
    const collected = canViewCollections ? await bookingListCollections(items.map(row => ({ id: row.id, currency: collectionCurrency(row) }))) : new Map<string, { amount: string; unconverted: number }>();
    const companyIds = [...new Set(items.filter(row => row.completionStatus === "COMPLETED").map(row => row.partnerCompanyId))];
    const outstanding = new Set<string>();
    if (canViewSettlement && companyIds.length) {
      const totals = await database.ledgerDailyTotal.groupBy({ by: ["partnerCompanyId", "currencyCode"],
        where: { partnerCompanyId: { in: companyIds } }, _sum: { signedAmount: true } });
      for (const total of totals) if (total._sum.signedAmount?.gt(0)) outstanding.add(total.partnerCompanyId);
    }
    const requirementsSummaries = await bookingRequirementsSummaries(items.filter(row => row.approvalStatus === "CONFIRMED" && row.exceptionStatus === "NONE").map(row => row.id));
    const cancelledGuestBookings = await bookingsWithCancelledGuests(items.map(row => row.id));
    const unreadMap = new Map<string, number>();
    if (items.length > 0) {
      const access = requestAccess.getStore();
      // The authorized page bounds both the result and parameter population. A
      // message sent to several company recipients still counts only once.
      const unread = await database.$queryRawUnsafe<{ booking_id: string; count: number }[]>(`
        SELECT m.booking_id, count(*)::integer AS count
        FROM ${databaseSchemaSql}.business_messages m
        WHERE m.booking_id = ANY($1::uuid[]) AND EXISTS (
          SELECT 1 FROM ${databaseSchemaSql}.notifications n
          JOIN ${databaseSchemaSql}."user" u ON u.id = n.recipient_user_id
          WHERE n.source_entity_id = m.id AND n.source_entity_type = 'BUSINESS_MESSAGE'
            AND n.category = 'MESSAGE' AND n.read_at IS NULL AND n.archived_at IS NULL
            AND ($4::uuid IS NULL OR n.recipient_user_id = $4::uuid AND n.required_permission = ANY($5::text[]))
            AND (n.recipient_user_id = $3::uuid OR
              CASE WHEN $2::uuid IS NOT NULL THEN u.partner_company_id = $2::uuid ELSE u.role = 'PLATFORM_ADMIN' END)
        ) GROUP BY m.booking_id`, items.map(row => row.id), scopePartnerCompanyId, currentUserId ?? null,
        access && !access.owner ? access.userId : null, access ? [...access.permissions] : []);
      for (const row of unread) unreadMap.set(row.booking_id, row.count);
    }
    return {
      drafts: items.filter((row) => (isPartner ? ["DRAFT", "CHANGES_REQUESTED"] : ["CHANGES_REQUESTED"]).includes(row.approvalStatus)).map((row) => ({
        ...mapDraft(row),
        unreadMessageCount: unreadMap.get(row.id) ?? 0,
        rejectionReason: row.approvalStatus === "REJECTED" ? (row.lifecycleEvents.find((e) => e.toStatus === "REJECTED")?.reason ?? row.notes ?? null) : null,
        withdrawalReason: row.approvalStatus === "WITHDRAWN" ? (row.lifecycleEvents.find((e) => e.toStatus === "WITHDRAWN")?.reason ?? row.notes ?? null) : null,
        changeRequest: row.approvalStatus === "CHANGES_REQUESTED" ? row.lifecycleEvents[0] ?? null : null })),
      submitted: items.filter((row) => !["DRAFT", "CHANGES_REQUESTED"].includes(row.approvalStatus)).map((row) => ({
        ...bookingPickupState(row, row._count.exceptionCases > 0), ...bookingStatusCapabilities({ ...row, hasCancelledGuests: cancelledGuestBookings.has(row.id) },scopePartnerCompanyId),
        id: row.id, officialReference: row.officialReference, partnerCompanyId: row.partnerCompanyId, productId: row.productId,
        approvalStatus: row.approvalStatus, version: row.version, completionStatus: row.completionStatus, exceptionStatus: row.exceptionStatus,
        displayStatus: row.amendments.length ? "REVIEW" : row.approvalStatus,
        editedByPartner: row.amendments.length > 0, pendingChange: row.amendments[0] ?? null,
        notes: row.notes, tagIds: row.tagIds, customTags: row.customTags,
        cancelledEntitlementAmount: row.cancelledEntitlementAmount ? Number(row.cancelledEntitlementAmount).toFixed(2) : null,
        isPartiallyCancelled: (cancelledGuestBookings.has(row.id) || row.cancelledEntitlementAmount.gt(0)) && !["CANCELLED", "NO_SHOW"].includes(row.exceptionStatus),
        serviceDate: row.serviceDate, departureLocalTime: row.departureLocalTime, leadGuestName: row.leadGuestName, leadGuestPhone: row.leadGuestPhone,
        serviceStartsAt: row.serviceStartsAt, serviceEndsAt: row.serviceEndsAt, operationalCompletedAt: row.operationalCompletedAt,
        pickupHotelName: row.pickupHotelName, roomNumber: row.roomNumber, pickupLocalTime: row.pickupLocalTime, pickupPartnerNote: row.pickupPartnerNote,
        readinessStatus: row.readinessStatus, missingRequirements: row.missingRequirements, readinessFreshness: readinessFreshness(row),
        requirementsSummary: requirementsSummaries.get(row.id),
        adultCount: row.adultCount, childCount: row.childCount, infantCount: row.infantCount, submittedAt: row.submittedAt, confirmedAt: row.confirmedAt,
        customerCollectionMode: row.customerCollectionMode,
        customerCurrencyCode: collectionCurrency(row),
        customerSellingAmount: row.customerSellingAmount?.toFixed(2) ?? null,
        declaredPartnerCollectionAmount: row.declaredPartnerCollectionAmount?.toFixed(2) ?? null,
        expectedFpCollectionAmount: row.expectedFpCollectionAmount?.toFixed(2) ?? null,
        ...(canViewCollections ? {
          actualCollectedAmount: collected.get(row.id)?.unconverted ? null : collected.get(row.id)?.amount ?? null,
          actualCollectionUnconverted: Boolean(collected.get(row.id)?.unconverted),
        } : {}),
        isPartnerSettled: canViewSettlement && row.completionStatus === "COMPLETED" && !outstanding.has(row.partnerCompanyId),
        ...(canViewCollections ? { pendingCollectionRequest: row.collectionConfirmationRequests?.[0] ? {
          id: row.collectionConfirmationRequests[0].id,
          amount: Number(row.collectionConfirmationRequests[0].amount).toFixed(2),
          currencyCode: row.collectionConfirmationRequests[0].currencyCode,
          kind: row.collectionConfirmationRequests[0].kind,
        } : null } : {}),
        commercialSnapshot: commercialSummary(effectiveCommercialSnapshot(row)), exceptionCase: row.exceptionCases[0] ?? null,
        unreadMessageCount: unreadMap.get(row.id) ?? 0,
        rejectionReason: row.approvalStatus === "REJECTED" ? (row.lifecycleEvents.find((e) => e.toStatus === "REJECTED")?.reason ?? row.notes ?? null) : null,
        withdrawalReason: row.approvalStatus === "WITHDRAWN" ? (row.lifecycleEvents.find((e) => e.toStatus === "WITHDRAWN")?.reason ?? row.notes ?? null) : null,
        ...(includeFinance && (!access || hasPermission(access, "finance.view")) ? { financialPostedAt: row.financialPostedAt,
          financeStatus: row.financialReview?.status === "PENDING" ? "REVIEW_REQUIRED" : row.financialPostedAt ? "POSTED" : "PENDING" } : {}) })),
      order: items.map((row) => row.id),
      products: [...new Map(items.flatMap(row => row.productId && row.product ? [[row.productId, { id: row.productId, name: row.product.name }] as const] : [])).values()],
      partners: [...new Map(items.map(row => [row.partnerCompanyId, { id: row.partnerCompanyId, legalName: row.partnerCompany.legalName, displayName: row.partnerCompany.displayName }] as const)).values()],
      total,
      nextCursor: found.length > pageSize ? items.at(-1)?.id ?? null : null,
    };
  }
  async summary(scopePartnerCompanyId: string | null, isPartner = Boolean(scopePartnerCompanyId)) {
    const groups = await database.booking.groupBy({ by: ["approvalStatus", "completionStatus", "exceptionStatus"],
      where: {
        ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}),
        ...(!isPartner ? { approvalStatus: { not: "DRAFT" as const } } : {}),
      },
      _count: { _all: true } });
    const stats = { total: 0, confirmed: 0, review: 0, changesRequested: 0, draftCount: 0, completed: 0, cancelled: 0, rejected: 0 };
    for (const row of groups) {
      const count = row._count._all;
      stats.total += count;
      if (row.approvalStatus === "REJECTED") stats.rejected += count;
      if (["CANCELLED", "NO_SHOW"].includes(row.exceptionStatus)) { stats.cancelled += count; continue; }
      if (row.approvalStatus === "CHANGES_REQUESTED") stats.changesRequested += count;
      if (row.approvalStatus === "DRAFT") stats.draftCount += count;
      if (["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(row.approvalStatus)) stats.review += count;
      if (row.approvalStatus === "CONFIRMED") {
        if (row.completionStatus === "COMPLETED") stats.completed += count;
        else stats.confirmed += count;
      }
    }
    const [pendingEdits, pickupsNeeded, pickupsAssigned] = await Promise.all([
      database.booking.count({
        where: {
          ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}),
          approvalStatus: "CONFIRMED",
          exceptionStatus: "NONE",
          completionStatus: { not: "COMPLETED" },
          amendments: { some: { status: "PENDING" } },
        },
      }),
      database.booking.count({
        where: {
          ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}),
          approvalStatus: "CONFIRMED",
          exceptionStatus: "NONE",
          completionStatus: { not: "COMPLETED" },
          amendments: { none: { status: "PENDING" } },
          OR: [
            { pickupAssignedAt: null },
            { pickupLocalTime: null },
            { pickupNeedsReconfirmation: true },
          ],
        },
      }),
      database.booking.count({
        where: {
          ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}),
          approvalStatus: "CONFIRMED",
          exceptionStatus: "NONE",
          completionStatus: { not: "COMPLETED" },
          pickupAssignedAt: { not: null },
          pickupLocalTime: { not: null },
          pickupNeedsReconfirmation: false,
        },
      }),
    ]);
    stats.confirmed -= pendingEdits;
    stats.review += pendingEdits;
    return { ...stats, pickupsNeeded, pickupsAssigned };
  }
  async quote(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await database.booking.findFirst({ where: { id: bookingId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      select: { approvalStatus: true } });
    if (!booking) throw new BookingLifecycleNotFoundError();
    if (!["DRAFT", "CHANGES_REQUESTED"].includes(booking.approvalStatus)) {
      const snapshot = await database.bookingCommercialRevision.findFirst({ where: { bookingId }, orderBy: { bookingVersion: "desc" } }) ??
        await database.bookingCommercialSnapshot.findUnique({ where: { bookingId } });
      if (snapshot) return snapshot;
    }
    return quoteService.quote(bookingId, scopePartnerCompanyId);
  }

  async list(scopePartnerCompanyId: string | null, offset = 0, limit = 200,
    queueOnly = false, cursor?: string, filter: SubmittedListFilter = {}) {
    const whereClause = submittedWhere(scopePartnerCompanyId, queueOnly, filter);
    if (cursor && !await database.booking.findFirst({ where: { ...whereClause, id: cursor }, select: { id: true } })) {
      throw new BookingLifecycleConflictError("This page changed. Return to the first page and try again.");
    }
    const search = filter.search?.trim();
    const rankedIds = search ? await rankedBookingIds(whereClause, search, limit, cursor, cursor ? 0 : offset) : null;
    const orderBy = search
      ? [{ officialReference: "asc" as const }, { id: "asc" as const }]
      : queueOnly
      ? [{ updatedAt: "desc" as const }, { submittedAt: "desc" as const }, { id: "desc" as const }]
      : [{ submittedAt: "desc" as const }, { id: "desc" as const }];

    const rows = await database.booking.findMany({
      where: rankedIds ? { AND: [whereClause, { id: { in: rankedIds } }] } : whereClause,
      select: { id: true, officialReference: true, partnerCompanyId: true, productId: true,
        product: { select: { id: true, name: true, availabilityPolicy: { select: { localStartTime: true, timeZone: true } } } },
        _count: { select: { exceptionCases: { where: { status: "PENDING" } } } }, partnerCompany: { select: { id: true, legalName: true, displayName: true } },
        restorationRequests: { where: { status: "PENDING" }, select: { id: true, status: true, expiresAt: true, reason: true, createdAt: true }, take: 1 },
        cancelledEntitlementAmount: true, approvalStatus: true, version: true, completionStatus: true, exceptionStatus: true,
        serviceDate: true, departureLocalTime: true, leadGuestName: true, leadGuestPhone: true,
        serviceStartsAt: true, serviceEndsAt: true, operationalCompletedAt: true, financialPostedAt: true,
        financialReview: { select: { status: true } },
        pickupHotelName: true, roomNumber: true, pickupLocalTime: true, pickupPartnerNote: true,
        readinessStatus: true, missingRequirements: true, readinessInputRevision: true, readinessEvaluatedRevision: true, readinessEvaluatedAt: true, readinessWork: true,
        adultCount: true, childCount: true, infantCount: true, submittedAt: true, confirmedAt: true,
        customerCurrencyCode: true, customerSellingAmount: true,
        declaredPartnerCollectionAmount: true, expectedFpCollectionAmount: true,
        commercialSnapshot: { select: { settlementCurrencyCode: true, settlementAmount: true, finalUsdAmount: true, unitsPerUsd: true, details: true } },
        commercialRevisions: { ...latestCommercialRevision, select: { settlementCurrencyCode: true, settlementAmount: true, finalUsdAmount: true, unitsPerUsd: true, details: true } },
        amendments: { where: { status: "PENDING" }, select: { id: true, proposedFields: true, requestedAt: true }, take: 1 },
        exceptionCases: { select: { id: true, kind: true, status: true, proposedAmount: true, currencyCode: true, requestNote: true, requestedAt: true },
          orderBy: { requestedAt: "desc" }, take: 1 } },
      orderBy,
      take: limit,
      ...(!rankedIds ? cursor ? { cursor: { id: cursor }, skip: 1 } : { skip: offset } : {}),
    });

    if (rankedIds) { const positions = new Map(rankedIds.map((id, index) => [id, index])); rows.sort((a, b) => positions.get(a.id)! - positions.get(b.id)!); }
    const requirementsSummaries = await bookingRequirementsSummaries(rows.filter(row => row.approvalStatus === "CONFIRMED" && row.exceptionStatus === "NONE").map(row => row.id));
    const cancelledGuestBookings = await bookingsWithCancelledGuests(rows.map(row => row.id));
    return rows.map(({ exceptionCases, financialReview, financialPostedAt, commercialRevisions, amendments, customerSellingAmount, declaredPartnerCollectionAmount, expectedFpCollectionAmount, ...booking }) => ({
      ...booking, ...bookingPickupState(booking, booking._count.exceptionCases > 0), ...bookingStatusCapabilities({ ...booking, hasCancelledGuests: cancelledGuestBookings.has(booking.id) },scopePartnerCompanyId),
      isPartiallyCancelled: (cancelledGuestBookings.has(booking.id) || booking.cancelledEntitlementAmount.gt(0)) && !["CANCELLED", "NO_SHOW"].includes(booking.exceptionStatus),
      customerSellingAmount: customerSellingAmount?.toFixed(2) ?? null,
      declaredPartnerCollectionAmount: declaredPartnerCollectionAmount?.toFixed(2) ?? null,
      expectedFpCollectionAmount: expectedFpCollectionAmount?.toFixed(2) ?? null,
      readinessFreshness: readinessFreshness({ ...booking, commercialRevisions }),
      requirementsSummary: requirementsSummaries.get(booking.id),
      commercialSnapshot: commercialSummary(effectiveCommercialSnapshot({ ...booking, commercialRevisions })),
      ...(!scopePartnerCompanyId ? { financialPostedAt,
        financeStatus: financialReview?.status === "PENDING" ? "REVIEW_REQUIRED" :
          financialPostedAt ? "POSTED" : "PENDING" } : {}),
      exceptionCase: exceptionCases[0] ?? null,
      displayStatus: amendments.length ? "REVIEW" : exceptionCases.some(item => item.status === "PENDING" && item.kind === "CANCELLATION") ? "CANCELLATION" : booking.approvalStatus,
      editedByPartner: amendments.length > 0, pendingChange: amendments[0] ?? null,
      pendingAmendmentCount: amendments.length,
      hasPendingAmendment: amendments.length > 0,
      hasPendingCancellation: exceptionCases.some(item => item.status === "PENDING" && item.kind === "CANCELLATION") || booking._count.exceptionCases > 0,
      pendingCancellation: exceptionCases.find(item => item.status === "PENDING" && item.kind === "CANCELLATION") ?? null }));
  }

  async page(scopePartnerCompanyId: string | null, page: number, pageSize: number, queueOnly = false) {
    const [items, total] = await Promise.all([
      this.list(scopePartnerCompanyId, (page - 1) * pageSize, pageSize, queueOnly),
      queueOnly ? countDefaultApprovalQueue(scopePartnerCompanyId) : database.booking.count({ where: submittedWhere(scopePartnerCompanyId, false, {}) }),
    ]);
    return { items, total, page, pageSize, hasMore: page * pageSize < total };
  }

  async cursorPage(scopePartnerCompanyId: string | null, cursor: string | null,
    pageSize: number, queueOnly = false, filter: SubmittedListFilter = {}) {
    const [found, total] = await Promise.all([
      this.list(scopePartnerCompanyId, 0, pageSize + 1, queueOnly, cursor ?? undefined, filter),
      queueOnly && Object.entries(filter).every(([key, value]) => value === undefined || ["tab", "status"].includes(key) && value === "ALL" || key === "search" && value === "")
        ? countDefaultApprovalQueue(scopePartnerCompanyId)
        : database.booking.count({ where: submittedWhere(scopePartnerCompanyId, queueOnly, filter) }),
    ]);
    const items = found.slice(0, pageSize);
    return { items, total, hasMore: found.length > pageSize,
      nextCursor: found.length > pageSize ? items[items.length - 1]?.id ?? null : null };
  }

  async detail(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await database.booking.findFirst({ where: { id: bookingId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      include: { restorationRequests: { where: { status: "PENDING" }, select: { id: true, status: true, expiresAt: true, reason: true, createdAt: true }, take: 1 }, _count: { select: { exceptionCases: { where: { status: "PENDING" } } } }, readinessWork: true, product: { select: { id: true, name: true, availabilityPolicy: true } }, partnerCompany: { select: { id: true, legalName: true, displayName: true } }, lifecycleEvents: { orderBy: { createdAt: "asc" } },
        amendments: { where: { status: "PENDING" }, select: { id: true, proposedFields: true, requestedAt: true }, take: 1 },
        commercialSnapshot: true, commercialRevisions: latestCommercialRevision, capacityReservation: true,
        walletFunding: { select: { source: true, capturedUsd: true, refundedUsd: true, appliedUsd: true } },
        exceptionCases: { orderBy: { requestedAt: "desc" }, take: 1 } } });
    if (!booking) throw new BookingLifecycleNotFoundError();
    const activeWalletReservation = await database.walletReservation.findFirst({
      where: { sourceType: "BOOKING", sourceId: bookingId, status: "ACTIVE" },
      select: { amount: true },
    });
    const { exceptionCases, commercialRevisions, amendments, ...original } = booking;
    const departure = bookingDeparture(booking);
    const acceptedDetails = effectiveCommercialSnapshot(booking)?.details;
    const participants = acceptedDetails ? frozenPassengerSelections(acceptedDetails, booking, booking.selectedOptionPassengerQuantities, booking.consumedOptionChoiceIds) : null;
    const acceptedExtras = frozenExtraLines(acceptedDetails).filter(line => line.choiceId && booking.consumedOptionChoiceIds.includes(line.choiceId));
    const hasCancelledGuests = (await bookingsWithCancelledGuests([booking.id])).has(booking.id);
    const rest = { ...original, isPartiallyCancelled: (hasCancelledGuests || booking.cancelledEntitlementAmount.gt(0)) && !["CANCELLED", "NO_SHOW"].includes(booking.exceptionStatus), ...bookingPickupState(booking, booking._count.exceptionCases > 0), ...bookingStatusCapabilities({ ...booking, hasCancelledGuests },scopePartnerCompanyId),
      selectedOptionPassengerQuantities: participants ?? booking.selectedOptionPassengerQuantities,
      consumedExtraServices: [...new Set(acceptedExtras.map(line => line.choiceId!))].map(id => {
        const rows = acceptedExtras.filter(line => line.choiceId === id), first = rows[0]!;
        return { id, label: String(first["label"] ?? first.code), extraPricingUnit: first.pricingUnit,
          eligibleAdults: first.eligibility?.adults ?? true, eligibleChildren: first.eligibility?.children ?? true, eligibleInfants: first.eligibility?.infants ?? false,
          prices: rows.map(line => ({ unit: line.chargeUnit ?? (line.pricingUnit === "PER_PASSENGER" ? "PERSON" : line.pricingUnit === "PER_BOOKING" ? "BOOKING" : "FLAT"), amount: line.amountUsd })) };
      }), hasPendingAmendment: amendments.length > 0,
      hasPendingCancellation: exceptionCases.some(item => item.status === "PENDING" && item.kind === "CANCELLATION") || booking._count.exceptionCases > 0,
      pendingCancellation: exceptionCases.find(item => item.status === "PENDING" && item.kind === "CANCELLATION") ?? null,
      displayStatus: amendments.length ? "REVIEW" : exceptionCases.some(item => item.status === "PENDING" && item.kind === "CANCELLATION") ? "CANCELLATION" : booking.approvalStatus, editedByPartner: amendments.length > 0,
      pendingChange: amendments[0] ?? null,
      editClosesAt: departure?.toISOString() ?? null,
      canEditBeforeConfirmation: Boolean(scopePartnerCompanyId && ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(booking.approvalStatus) &&
        booking.exceptionStatus === "NONE" && booking.completionStatus !== "COMPLETED" && booking.capacityReservation?.status === "HELD" &&
        departure && departure > new Date() && !exceptionCases.some(item => item.status === "PENDING") && !await wasBookingConfirmed(database, booking)),
      hasConfirmedCommitment: booking.approvalStatus === "CONFIRMED" ||
      Boolean(booking.confirmedAt || booking.commercialSnapshot || booking.commercialRevisions.length),
      commercialSnapshot: effectiveCommercialSnapshot(booking) };
    const lastChangesRequestedEvent = booking.lifecycleEvents
      .filter((event) => event.toStatus === "CHANGES_REQUESTED")
      .at(-1);

    const partnerAuditEvents = await database.administrativeAuditEvent.findMany({
      where: {
        entityType: "BOOKING",
        entityId: bookingId,
        action: { in: ["BOOKING_DRAFT_UPDATED", "BOOKING_REQUEST_UPDATED"] },
        ...(lastChangesRequestedEvent ? { createdAt: { gte: lastChangesRequestedEvent.createdAt } } : {}),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        actorId: true,
        createdAt: true,
        detail: true,
      },
    });

    if (partnerAuditEvents.length === 0) {
      const fallback = await database.administrativeAuditEvent.findFirst({
        where: {
          entityType: "BOOKING",
          entityId: bookingId,
          action: { in: ["BOOKING_DRAFT_UPDATED", "BOOKING_REQUEST_UPDATED"] },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          actorId: true,
          createdAt: true,
          detail: true,
        },
      });
      if (fallback) partnerAuditEvents.push(fallback);
    }

    let latestPartnerUpdate: {
      id: string;
      createdAt: string;
      actorName: string | null;
      reason: string | null;
      before: Record<string, unknown> | null;
      after: Record<string, unknown> | null;
    } | null = null;

    if (partnerAuditEvents.length > 0) {
      const parsedEvents = partnerAuditEvents.map((event) => {
        try {
          return {
            event,
            parsed: event.detail ? (JSON.parse(event.detail) as {
              before?: Record<string, unknown>;
              after?: Record<string, unknown>;
              reason?: string | null;
              actor?: { name?: string | null };
            }) : null,
          };
        } catch {
          return { event, parsed: null };
        }
      }).filter((item) => item.parsed && (item.parsed.before || item.parsed.after));

      if (parsedEvents.length > 0) {
        const initialBefore = { ...(parsedEvents[0]?.parsed?.before ?? {}) };
        const finalAfter = { ...(parsedEvents[0]?.parsed?.after ?? {}) };
        for (let i = 1; i < parsedEvents.length; i++) {
          Object.assign(finalAfter, parsedEvents[i]?.parsed?.after ?? {});
        }

        const lastEvent = parsedEvents[parsedEvents.length - 1]!.event;
        const lastParsed = parsedEvents[parsedEvents.length - 1]!.parsed;

        let actorName = lastParsed?.actor?.name ?? null;
        if (!actorName && lastEvent.actorId) {
          const actorUser = await database.user.findUnique({
            where: { id: lastEvent.actorId },
            select: { name: true, email: true },
          });
          actorName = actorUser?.name || actorUser?.email || null;
        }

        const choiceIds = Array.from(new Set([
          ...((Array.isArray(initialBefore["selectedOptionChoiceIds"]) ? initialBefore["selectedOptionChoiceIds"] : []) as string[]),
          ...((Array.isArray(finalAfter["selectedOptionChoiceIds"]) ? finalAfter["selectedOptionChoiceIds"] : []) as string[]),
        ])).filter((id): id is string => typeof id === "string" && id.length > 0);

        let choiceMap = new Map<string, string>();
        if (choiceIds.length > 0) {
          const choices = await database.productOptionChoice.findMany({
            where: { id: { in: choiceIds } },
            select: { id: true, label: true, code: true },
          });
          choiceMap = new Map(choices.map((c) => [c.id, c.label || c.code]));
        }

        const formatExtraServicesText = (choiceIds: unknown, quantities: unknown) => {
          const ids = Array.isArray(choiceIds) ? (choiceIds as string[]) : [];
          const qMap = (quantities && typeof quantities === "object" ? quantities : {}) as Record<string, number>;
          if (ids.length === 0) return "None";
          return ids.map((id) => {
            const label = choiceMap.get(id) ?? "Extra Service";
            const qty = qMap[id] ?? 1;
            return `${qty}x ${label}`;
          }).join(", ");
        };

        initialBefore["extraServices"] = formatExtraServicesText(
          initialBefore["selectedOptionChoiceIds"],
          initialBefore["selectedOptionQuantities"]
        );
        finalAfter["extraServices"] = formatExtraServicesText(
          finalAfter["selectedOptionChoiceIds"],
          finalAfter["selectedOptionQuantities"]
        );

        latestPartnerUpdate = {
          id: lastEvent.id,
          createdAt: lastEvent.createdAt.toISOString(),
          actorName,
          reason: lastParsed?.reason ?? parsedEvents.map((p) => p.parsed?.reason).find(Boolean) ?? null,
          before: initialBefore,
          after: finalAfter,
        };
      }
    }

    const passengers = normalizeBookingPassengers(rest.passengers);
    const tags = await database.bookingTag.findMany({ where: { id: { in: booking.tagIds } }, select: { id: true, label: true } });
    const walletFunding = booking.walletFunding ? {
      source: booking.walletFunding.source,
      capturedUsd: booking.walletFunding.capturedUsd.toFixed(2),
      refundedUsd: booking.walletFunding.refundedUsd.toFixed(2),
      appliedUsd: booking.walletFunding.appliedUsd.toFixed(2),
      currentlyReservedUsd: activeWalletReservation?.amount ? activeWalletReservation.amount.toFixed(2) : "0.00",
    } : null;

    if (scopePartnerCompanyId) {
      const { pickupInternalNote: _internalNote, pickupAssignedById: _assignedBy,
        financialPostedAt: _financialPostedAt, ...partnerView } = rest;
      return { ...partnerView, passengers, tags, exceptionCase: exceptionCases[0] ?? null, latestPartnerUpdate, walletFunding };
    }
    return { ...rest, passengers, tags, exceptionCase: exceptionCases[0] ?? null, latestPartnerUpdate, walletFunding };
  }

  async changeRequest(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await database.booking.findFirst({ where: { id: bookingId,
      approvalStatus: "CHANGES_REQUESTED",
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      select: { lifecycleEvents: { where: { toStatus: "CHANGES_REQUESTED" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1,
        select: { reason: true, affectedSections: true } } } });
    if (!booking) throw new BookingLifecycleNotFoundError();
    const event = booking.lifecycleEvents[0];
    if (!event?.reason) throw new BookingLifecycleConflictError("The review instructions are missing. Contact the Platform team.");
    return { reason: event.reason, affectedSections: event.affectedSections };
  }

  async submit(bookingId: string, scopePartnerCompanyId: string | null, expectedVersion: number,
    acknowledgeDuplicate: boolean, actorId: string, quoteToken?: string, fundingSource?: "ACCOUNT" | "WALLET") {
    const draft = await database.booking.findFirst({ where: { id: bookingId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      select: { id: true, approvalStatus: true } });
    if (!draft) throw new BookingLifecycleNotFoundError();
    if (!["DRAFT", "CHANGES_REQUESTED"].includes(draft.approvalStatus))
      throw new BookingLifecycleConflictError("This booking has already been submitted or changed. Refresh the booking to review its current status.");
    try {
      return await database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
        const changed = await tx.booking.updateMany({ where: { id: bookingId,
          approvalStatus: { in: ["DRAFT", "CHANGES_REQUESTED"] },
          version: expectedVersion,
          ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
        data: { updatedAt: new Date() } });
        if (changed.count !== 1) throw new BookingLifecycleConflictError("The draft changed; reload and review it before submitting.");
        const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
        if (await wasBookingConfirmed(tx, booking)) throw new BookingLifecycleConflictError("A previously confirmed booking must use the confirmed amendment or cancellation workflow.");
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('booking-duplicate'), hashtext(${booking.partnerCompanyId}))::text`;
        const duplicates = await duplicateService.check(bookingId, scopePartnerCompanyId, tx);
        if (duplicates.length && !acknowledgeDuplicate) {
          throw new BookingLifecycleConflictError("Review the possible duplicate and acknowledge it before submission.");
        }
        if (!booking.productId || !booking.serviceDate) throw new BookingLifecycleConflictError("Choose a product and service date.");
        if (!booking.pickupHotelName?.trim()) throw new BookingLifecycleConflictError("Hotel name is required.");
        if (!booking.leadGuestName?.trim() || !booking.leadGuestPhone?.trim() && !booking.leadGuestEmail?.trim()) {
          throw new BookingLifecycleConflictError("Enter a lead guest name and phone or email.");
        }
        if (booking.businessRulesVersion >= 2 && !/^\+[1-9]\d{6,14}$/.test(booking.leadGuestPhone?.replace(/[\s()-]/g, "") ?? "")) {
          throw new BookingLifecycleConflictError("Enter a WhatsApp number with its country calling code.");
        }
        if (booking.customerCollectionMode === "FOURTH_PIRAMIDA") {
          const expected = booking.expectedFpCollectionAmount ? Number(booking.expectedFpCollectionAmount) : 0;
          if (!booking.expectedFpCollectionAmount || Number.isNaN(expected) || expected <= 0) {
            throw new BookingLifecycleConflictError("Expected FP Collection amount is required when Fourth Piramida collects.");
          }
          if (!booking.customerCurrencyCode || !["USD", "EUR", "GBP", "EGP"].includes(booking.customerCurrencyCode)) {
            throw new BookingLifecycleConflictError("Collection currency must be USD, EUR, GBP, or EGP when Fourth Piramida collects.");
          }
        }
        const passengerPolicy = await tx.product.findUniqueOrThrow({ where: { id: booking.productId }, select: {
          passengerNameMode: true, nationalityMode: true, birthDateMode: true,
          identityNumberMode: true, identityExpiryMode: true } });
        const passengers = normalizeBookingPassengers(booking.passengers);
        if (booking.businessRulesVersion < 2) validatePassengers(passengers,
          booking.adultCount + booking.childCount + booking.infantCount,
          passengerPolicy, true, booking.serviceDate);
        const ageBands = await tx.productAgeBand.findMany({ where: { productId: booking.productId },
          select: { code: true, minAgeYears: true, maxAgeYears: true } });
        validatePassengerAgeBands(passengers,
          booking.adultCount, booking.childCount, booking.serviceDate, ageBands);
        if (booking.businessRulesVersion >= 2) validateChildAges(passengers, booking.adultCount, booking.childCount, ageBands);
        // Required documents and pickup hotel are followed up after confirmation, never a booking gate.
        await lockAmendmentInputs(tx, bookingId);
        const reviewedQuote = await quoteService.calculate(tx, bookingId, scopePartnerCompanyId, new Date());
        await submitWalletFunding(tx, bookingId, booking.partnerCompanyId, reviewedQuote.finalUsdAmount, actorId, fundingSource);
        const hasExtras = reviewedQuote.lines.some(line => Boolean(line.choiceId));
        if ((hasExtras || quoteToken) && quoteToken !== reviewedQuote.quoteToken)
          throw new BookingLifecycleConflictError("The extra-service quote changed. Refresh and review the current quote before submitting.");
        let reference = booking.officialReference;
        if (!reference) {
          reference = await generateBookingReference(tx);
        }
        if (!reference) throw new BookingLifecycleConflictError("The booking reference is missing.");
        const nextStatus = booking.approvalStatus === "DRAFT" ? "SUBMITTED" : "RESUBMITTED";
        const updateData: {
          approvalStatus: "SUBMITTED" | "RESUBMITTED";
          officialReference: string;
          submittedAt: Date;
          updatedByUserId: string;
          version: { increment: number };
          submittedQuoteToken: string | null;
          expectedFpCollectionAmount?: null;
          customerCurrencyCode?: null;
        } = {
          approvalStatus: nextStatus,
          officialReference: reference,
          submittedAt: booking.submittedAt ?? new Date(),
          submittedQuoteToken: hasExtras ? reviewedQuote.quoteToken! : null,
          updatedByUserId: actorId,
          version: { increment: 1 },
        };
        if (booking.customerCollectionMode === "PARTNER") {
          updateData.expectedFpCollectionAmount = null;
          updateData.customerCurrencyCode = null;
        }
        const submitted = await tx.booking.update({ where: { id: bookingId }, data: updateData });
        await capacityService.reserveInTransaction(tx, bookingId, actorId, booking.requestedCapacityUnits);
        const event = await tx.bookingLifecycleEvent.create({ data: { bookingId, fromStatus: booking.approvalStatus,
          toStatus: nextStatus, actorId, duplicateAcknowledged: duplicates.length > 0 } });
        const isResubmit = nextStatus === "RESUBMITTED";
        const title = isResubmit ? "Booking resubmitted with updates" : "New booking submitted for approval";
        const submitBody = isResubmit
          ? `Booking ${submitted.officialReference ?? "reservation"} was resubmitted with updates for approval.`
          : `New booking ${submitted.officialReference ?? "reservation"} was submitted for approval.`;
        await notifyBookingEvent(tx, submitted, event.id, title, "ADMIN", submitBody);
        return submitted;
      }, { timeout: 15000 });
    } catch (error) {
      if (error instanceof BookingQuoteConflictError || error instanceof BookingCapacityConflictError) {
        throw new BookingLifecycleConflictError(error.message);
      }
      throw error;
    }
  }

  async requestChanges(bookingId: string, actorId: string, reason: string,
    affectedSections: readonly string[] = [], expectedVersion?: number) {
    if (reason.trim().length < 10 || reason.length > 1000 || affectedSections.length > 8 ||
      affectedSections.some((section) => !["CONTEXT", "SERVICE", "GUESTS", "PICKUP", "OPTIONS", "DOCUMENTS", "COMMERCIAL", "NO_AVAILABILITY"].includes(section))) {
      throw new BookingLifecycleConflictError("Give a clear reason between 10 and 1000 characters and valid optional sections.");
    }
    return database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      await tx.booking.updateMany({ where: { id: bookingId }, data: { updatedAt: new Date() } });
      const booking = await tx.booking.findUnique({ where: { id: bookingId } });
      if (!booking || await wasBookingConfirmed(tx, booking) || !["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(booking.approvalStatus)) {
        throw new BookingLifecycleConflictError("Only an active submitted booking can be returned for changes.");
      }
      await requireReviewedVersion(tx, booking, expectedVersion);
      const changed = await tx.booking.updateMany({ where: { id: bookingId, version: booking.version,
        approvalStatus: booking.approvalStatus, exceptionStatus: "NONE" }, data: { approvalStatus: "CHANGES_REQUESTED",
        updatedByUserId: actorId, version: { increment: 1 } } });
      if (changed.count !== 1) throw new BookingLifecycleConflictError("This booking changed. Reload it before requesting changes.");
      await releaseWalletBooking(tx, bookingId, actorId, "Initial booking returned, rejected or withdrawn");
      await capacityService.transitionInTransaction(tx, bookingId, "RELEASED", actorId,
        "Changes requested by Platform Admin");
      const event = await tx.bookingLifecycleEvent.create({ data: { bookingId, fromStatus: booking.approvalStatus,
        toStatus: "CHANGES_REQUESTED", actorId, reason: reason.trim(),
        affectedSections: [...affectedSections] } });
      const sectionsLabel = affectedSections.length > 0 ? ` (${affectedSections.join(", ")})` : "";
      await notifyBookingEvent(tx, booking, event.id, "Booking changes requested", "PARTNER",
        `Admin requested changes for ${booking.officialReference ?? "booking"}${sectionsLabel}: ${reason.trim()}`);
      return tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
    });
  }

  async reject(bookingId: string, actorId: string, reason: string, expectedVersion?: number) {
    if (reason.trim().length < 10 || reason.length > 1000) {
      throw new BookingLifecycleConflictError("Give a clear rejection reason.");
    }
    return database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      await tx.booking.updateMany({ where: { id: bookingId }, data: { updatedAt: new Date() } });
      const booking = await tx.booking.findUnique({ where: { id: bookingId } });
      if (!booking || await wasBookingConfirmed(tx, booking) || !["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(booking.approvalStatus)) {
        throw new BookingLifecycleConflictError("Only an active submitted booking can be rejected.");
      }
      await requireReviewedVersion(tx, booking, expectedVersion);
      const changed = await tx.booking.updateMany({ where: { id: bookingId, version: booking.version,
        approvalStatus: booking.approvalStatus, exceptionStatus: "NONE" }, data: { approvalStatus: "REJECTED",
        updatedByUserId: actorId, version: { increment: 1 } } });
      if (changed.count !== 1) throw new BookingLifecycleConflictError("This booking changed. Reload it before rejecting it.");
      await releaseWalletBooking(tx, bookingId, actorId, "Initial booking returned, rejected or withdrawn");
      await capacityService.transitionInTransaction(tx, bookingId, "RELEASED", actorId,
        "Booking rejected by Platform Admin");
      await invalidatePendingAmendments(tx, bookingId, actorId, "Pending amendment closed because the booking was rejected.");
      const event = await tx.bookingLifecycleEvent.create({ data: { bookingId, fromStatus: booking.approvalStatus,
        toStatus: "REJECTED", actorId, reason: reason.trim() } });
      await notifyBookingEvent(tx, booking, event.id, "Booking rejected", "PARTNER",
        `Booking ${booking.officialReference ?? "reservation"} was rejected. Reason: ${reason.trim()}`);
      return tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
    });
  }

  async withdraw(bookingId: string, actorId: string, reason?: string | null, scopePartnerCompanyId?: string | null) {
    return database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      await tx.booking.updateMany({ where: { id: bookingId, ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) }, data: { updatedAt: new Date() } });
      const booking = await tx.booking.findFirst({
        where: { id: bookingId, ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      });
      if (!booking) throw new BookingLifecycleNotFoundError();
      const allowable = ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "CHANGES_REQUESTED", "RESUBMITTED"];
      if (await wasBookingConfirmed(tx, booking) || !allowable.includes(booking.approvalStatus)) {
        throw new BookingLifecycleConflictError("Only a pre-confirmation booking can be withdrawn.");
      }
      if (booking.exceptionStatus !== "NONE") {
        throw new BookingLifecycleConflictError("A booking with an exception cannot be withdrawn.");
      }
      const actor = await tx.user.findUnique({ where: { id: actorId }, select: { role: true, partnerCompanyId: true } });
      const byAdmin = actor?.role === "PLATFORM_ADMIN" || actor?.role === "PLATFORM_STAFF";
      if (!actor || !byAdmin && (!["PARTNER_ADMIN", "PARTNER_STAFF"].includes(actor.role ?? "") || actor.partnerCompanyId !== booking.partnerCompanyId)) {
        throw new BookingLifecycleConflictError("You do not have permission to withdraw this booking.");
      }
      const title = byAdmin ? "Booking withdrawn by Platform Admin" : "Booking withdrawn by Partner";
      const note = (reason?.trim() || (byAdmin ? "Withdrawn by Platform Admin" : "Withdrawn by Partner")).slice(0, 500);
      const changed = await tx.booking.updateMany({
        where: { id: bookingId, version: booking.version, approvalStatus: booking.approvalStatus, exceptionStatus: "NONE" },
        data: { approvalStatus: "WITHDRAWN", updatedByUserId: actorId, version: { increment: 1 } },
      });
      if (changed.count !== 1) throw new BookingLifecycleConflictError("This booking changed. Reload it before withdrawing it.");
      const updated = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
      const reservation = await tx.capacityReservation.findUnique({ where: { bookingId } });
      if (reservation && ["HELD", "CONFIRMED"].includes(reservation.status)) {
        await releaseWalletBooking(tx, bookingId, actorId, "Initial booking returned, rejected or withdrawn");
      await capacityService.transitionInTransaction(tx, bookingId, "RELEASED", actorId, `Booking withdrawn: ${note}`);
      }
      await invalidatePendingAmendments(tx, bookingId, actorId, "Pending amendment closed because the booking was withdrawn.");
      const event = await tx.bookingLifecycleEvent.create({
        data: { bookingId, fromStatus: booking.approvalStatus, toStatus: "WITHDRAWN", actorId, reason: note },
      });
      await tx.administrativeAuditEvent.create({
        data: {
          actorId, partnerCompanyId: booking.partnerCompanyId, category: "BOOKING", entityType: "BOOKING",
          entityId: bookingId, action: "BOOKING_WITHDRAWN", detail: JSON.stringify({ fromStatus: booking.approvalStatus, reason: note }),
        },
      });
      await notifyBookingEvent(tx, updated, event.id, title, byAdmin ? "PARTNER" : "ADMIN",
        note ? `Booking ${updated.officialReference ?? "reservation"} was withdrawn: ${note}` : `Booking ${updated.officialReference ?? "reservation"} was withdrawn.`);
      return updated;
    });
  }

  async confirm(bookingId: string, actorId: string, adjustment: BookingConfirmationAdjustment | null = null,
    expected: Readonly<{ finalUsdAmount: string; settlementAmount: string; fxRateVersionId: string | null; quoteToken?: string | undefined }> | null = null, expectedVersion?: number,
    fxOverride: BookingConfirmationFxOverride | null = null) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
        const locked = await tx.booking.updateMany({ where: { id: bookingId,
          approvalStatus: { in: ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"] }, exceptionStatus: "NONE" },
        data: { updatedAt: new Date() } });
        if (locked.count !== 1) throw new BookingLifecycleConflictError("Only an active submitted booking can be confirmed.");
        const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
        if (await wasBookingConfirmed(tx, booking)) throw new BookingLifecycleConflictError("This booking was already confirmed. Use the amendment decision workflow.");
        await requireReviewedVersion(tx, booking, expectedVersion);
        // Submission must acquire capacity through the validated reservation path.
        // Do not silently manufacture a hold for legacy or inconsistent bookings.
        const reservation = await tx.capacityReservation.findUnique({ where: { bookingId } });
        if (reservation?.status !== "HELD") throw new BookingLifecycleConflictError("The booking has no active capacity hold.");
        if (booking.promotionCode) {
          const promoLock = await tx.promotion.updateMany({ where: { code: booking.promotionCode },
            data: { updatedAt: new Date() } });
          if (promoLock.count !== 1) throw new BookingLifecycleConflictError("The promotion is no longer available.");
        }
        await lockAmendmentInputs(tx, bookingId);
        const now = new Date();
        const baseQuote = await quoteService.calculate(tx, bookingId, null, now);
        if (booking.submittedQuoteToken && booking.submittedQuoteToken !== baseQuote.quoteToken && expected?.quoteToken !== baseQuote.quoteToken)
          throw new BookingLifecycleConflictError("Extra-service terms changed after submission. Review the current quote before confirmation.");
        if (expected?.quoteToken && expected.quoteToken !== baseQuote.quoteToken)
          throw new BookingLifecycleConflictError("The quote changed after review. Refresh before confirmation.");
        const quote = applyBookingAdjustment(baseQuote, adjustment, fxOverride);
        if (expected && (quote.finalUsdAmount !== expected.finalUsdAmount ||
          quote.settlementAmount !== expected.settlementAmount || (!fxOverride && quote.fx.rateVersionId !== expected.fxRateVersionId))) {
          throw new BookingLifecycleConflictError("The B2B quote changed since the adjustment preview. Review the new amount before confirmation.");
        }
        if (!booking.pickupHotelName?.trim()) throw new BookingLifecycleConflictError("Hotel name is required.");
        const policy = await tx.productAvailabilityPolicy.findUnique({ where: { productId: booking.productId! } });
        if (!policy || !booking.serviceDate) throw new BookingLifecycleConflictError("The product availability policy is missing.");
        const serviceStartsAt = localDateTimeToUtc(booking.serviceDate.toISOString().slice(0, 10),
          booking.departureLocalTime ?? policy.localStartTime, policy.timeZone);
        const product = await tx.product.findUniqueOrThrow({ where: { id: booking.productId! },
          select: { durationMinutes: true } });
        const durationMinutes = product.durationMinutes;
        if (!durationMinutes || durationMinutes <= 0) {
          throw new BookingLifecycleConflictError("Set the tour duration before confirming this booking.");
        }
        const serviceEndsAt = new Date(serviceStartsAt.getTime() + durationMinutes * 60000);
        const guideAssignment = await validateBookingGuide(tx, { ...booking, productId: booking.productId!,
          serviceDate: booking.serviceDate }, policy.localStartTime);
        const exceptionRules = await tx.productExceptionRule.findMany({ where: { productId: booking.productId! },
          orderBy: [{ kind: "asc" }, { minimumHoursBeforeService: "desc" }] });
        const documentRequirements = await tx.productDocumentRequirement.findMany({ where: { productId: booking.productId!, isActive: true, visibility: "PARTNER_AND_PLATFORM" },
          select: { id: true, code: true, title: true, scope: true, isRequired: true, allowMultiple: true, allowedMimeTypes: true, maxSizeBytes: true, adultRequirement: true, childRequirement: true, infantRequirement: true } });
        await tx.bookingCommercialSnapshot.create({ data: {
          bookingId, baseUsdAmount: quote.baseUsdAmount, addonUsdAmount: quote.addonUsdAmount,
          discountUsdAmount: quote.discountUsdAmount, finalUsdAmount: quote.finalUsdAmount,
          adjustmentKind: quote.adjustment?.kind ?? null,
          adjustmentValue: quote.adjustment?.value ?? null,
          adjustmentUsdAmount: quote.adjustment?.adjustmentUsdAmount ?? "0.00",
          adjustmentReason: quote.adjustment?.reason ?? null,
          settlementCurrencyCode: quote.settlementCurrencyCode, settlementAmount: quote.settlementAmount,
          fxRateVersionId: fxOverride ? null : quote.fx.rateVersionId, unitsPerUsd: quote.fx.unitsPerUsd,
          details: JSON.parse(JSON.stringify({ ...quote, fxOverride: fxOverride ?? null, customerInformation: await freezeVoucherContent(tx, booking.productId!, booking.selectedOptionChoiceIds, quote.lines), requirements: { documents: documentRequirements, roomNumber: booking.businessRulesVersion >= 2, hotelName: booking.businessRulesVersion >= 2 }, guestLanguageCode: booking.guestLanguageCode,
            guideAssignmentId: guideAssignment?.id ?? null, serviceTiming: {
            serviceStartsAt: serviceStartsAt.toISOString(), serviceEndsAt: serviceEndsAt?.toISOString() ?? null,
            durationMinutes, timeZone: policy.timeZone,
          }, exceptionPolicy: {
            serviceStartsAt: serviceStartsAt.toISOString(), rules: exceptionRules.map((rule) => ({
              kind: rule.kind, minimumHoursBeforeService: rule.minimumHoursBeforeService,
              chargeKind: rule.chargeKind, chargeValue: rule.chargeValue.toFixed(2),
              adultFeeUsd: rule.adultFeeUsd?.toFixed(2) ?? null, childFeeUsd: rule.childFeeUsd?.toFixed(2) ?? null, infantFeeUsd: rule.infantFeeUsd?.toFixed(2) ?? null,
            })) } })) as object,
          confirmedByUserId: actorId, confirmedAt: now,
        } });
        if (fxOverride) {
          await tx.administrativeAuditEvent.create({ data: {
            actorId, category: "FINANCE", entityType: "BOOKING", entityId: bookingId,
            action: "FX_RATE_OVERRIDDEN",
            detail: JSON.stringify({ bookingId, currencyCode: quote.settlementCurrencyCode, unitsPerUsd: fxOverride.unitsPerUsd, reason: fxOverride.reason })
          } });
        }
        if (quote.promotion) await tx.promotionRedemption.create({ data: {
          bookingId, promotionId: quote.promotion.id, partnerCompanyId: booking.partnerCompanyId,
          discountUsdAmount: quote.promotion.discountUsdAmount,
        } });
        await confirmWalletBooking(tx, bookingId, quote.finalUsdAmount, actorId);
        await capacityService.transitionInTransaction(tx, bookingId, "CONFIRMED", actorId);
        const confirmed = await tx.booking.update({ where: { id: bookingId }, data: {
          approvalStatus: "CONFIRMED", confirmedAt: now, updatedByUserId: actorId,
          documentCancellationEnabled: serviceStartsAt > now,
          serviceStartsAt, serviceEndsAt, serviceTimingSource: "CONFIRMATION", serviceTimingReviewReason: null,
          guideAssignmentId: guideAssignment?.id ?? null,
          version: { increment: 1 } } });
        const confirmedEvent = await tx.bookingLifecycleEvent.create({ data: { bookingId,
          fromStatus: booking.approvalStatus, toStatus: "CONFIRMED", actorId,
          reason: quote.adjustment ? `Booking-specific B2B ${quote.adjustment.kind}: ${quote.adjustment.reason}`.slice(0, 1000) : null } });
        await notifyBookingEvent(tx, confirmed, confirmedEvent.id, "Booking confirmed", "PARTNER",
          `Booking ${confirmed.officialReference ?? "reservation"} has been confirmed by Admin and is ready for tour service.`);
        return { booking: confirmed, quote };
        }, { isolationLevel: "Serializable", timeout: 15000 });
      } catch (error) {
        if (serializationConflict(error) && attempt < 2) continue;
        if (error instanceof BookingQuoteConflictError || error instanceof BookingCapacityConflictError ||
          error instanceof BookingAdjustmentError || error instanceof GuideConflictError) {
          throw new BookingLifecycleConflictError(error.message);
        }
        if (serializationConflict(error)) {
          throw new BookingLifecycleConflictError("This booking changed concurrently. Retry confirmation.");
        }
        throw error;
      }
    }
    throw new BookingLifecycleConflictError("Confirmation could not complete; retry.");
  }
}
