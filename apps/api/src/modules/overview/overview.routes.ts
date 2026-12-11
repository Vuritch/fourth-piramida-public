import { requestAccess } from "../../access-context.js";
import { hasPermission } from "@fourth-piramida/access";
import { Router } from "express";

import { requireRole } from "../../authorization.js";
import { database } from "../../database.js";
import { requirePartnerOperationalAccess } from "../partner-workspace/partner-company-access.middleware.js";
import { PartnerCompanyAccessService, type PartnerCompanyAccessView } from "../partner-workspace/partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "../partner-workspace/prisma-partner-company-context.repository.js";
import { partnerProductAccessWhere } from "../catalog/product-partner-access.js";

function cairoDay(): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo",
    calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit",
    day: "2-digit" }).formatToParts(new Date());
  const value = (key: string) => parts.find((part) => part.type === key)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

const submitted = { notIn: ["DRAFT", "CHANGES_REQUESTED"] as ["DRAFT", "CHANGES_REQUESTED"] };
export const activeUpcomingBookingWhere = {
  approvalStatus: { in: ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED", "CONFIRMED"] as ("SUBMITTED" | "UNDER_REVIEW" | "RESUBMITTED" | "CONFIRMED")[] },
  exceptionStatus: "NONE" as const, completionStatus: { not: "COMPLETED" as const },
};
const queueWhere = {
  OR: [
    { approvalStatus: { in: ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"] as ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"] } },
    { amendments: { some: { status: "PENDING" as const } } },
    { exceptionCases: { some: { status: "PENDING" as const, kind: "CANCELLATION" as const } } },
  ],
};

export const platformOverviewRoutes = Router();
platformOverviewRoutes.use(requireRole("PLATFORM_ADMIN"));
platformOverviewRoutes.get("/", async (_request, response, next) => {
  try {
    const today = cairoDay();
    const todayDate = new Date(`${today}T00:00:00Z`);
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const tomorrowDate = new Date(`${tomorrow}T00:00:00Z`);
    const pickupWhere = { approvalStatus: "CONFIRMED" as const, exceptionStatus: "NONE" as const,
      completionStatus: { not: "COMPLETED" as const },
      serviceDate: { gte: todayDate } };
    const [partners, activePartners, pendingPartners, products, pendingApprovals,
      urgentApprovals, revisedApprovals, reviewingApprovals, newApprovals,
      cancellationApprovals, restorationApprovals, upcomingPickups, unassignedPickups, assignedPickups, todayPickups,
      completedUnposted, pendingReviews] = await Promise.all([
      database.partnerCompany.count({ where: { archivedAt: null } }),
      database.partnerCompany.count({ where: { status: "ACTIVE", archivedAt: null } }),
      database.partnerCompany.count({ where: { status: "PENDING_REVIEW", archivedAt: null } }),
      database.product.count(),
      database.booking.count({ where: queueWhere }),
      database.booking.count({ where: { ...queueWhere,
        serviceDate: { lte: tomorrowDate } } }),
      database.booking.count({ where: { OR: [{ approvalStatus: "RESUBMITTED" }, { amendments: { some: { status: "PENDING" } } }] } }),
      database.booking.count({ where: { approvalStatus: "UNDER_REVIEW" } }),
      database.booking.count({ where: { approvalStatus: "SUBMITTED" } }),
      database.booking.count({ where: { exceptionCases: { some: { status: "PENDING", kind: "CANCELLATION" } } } }),
      database.bookingRestorationRequest.count({ where: { status: "PENDING", expiresAt: { gt: new Date() } } }),
      database.booking.count({ where: pickupWhere }),
      database.booking.count({ where: { ...pickupWhere, OR: [{ pickupAssignedAt: null }, { pickupLocalTime: null }, { pickupNeedsReconfirmation: true }] } }),
      database.booking.count({ where: { ...pickupWhere, pickupAssignedAt: { not: null }, pickupLocalTime: { not: null }, pickupNeedsReconfirmation: false } }),
      database.booking.count({ where: { ...pickupWhere, serviceDate: { gte: todayDate, lt: tomorrowDate } } }),
      database.booking.count({ where: { approvalStatus: "CONFIRMED", completionStatus: "COMPLETED", financialPostedAt: null, exceptionCases: { none: { status: "PENDING" as const } } } }),
      database.bookingFinancialReview.count({ where: { status: "PENDING" } }),
    ]);
    const current = requestAccess.getStore(), allowed = (p: string) => !current || hasPermission(current, p);
    response.json({ data: { partners: allowed("partners.view") ? partners : 0, activePartners: allowed("partners.view") ? activePartners : 0,
      pendingPartners: allowed("partners.view") ? pendingPartners : 0, products: allowed("tours.view") ? products : 0,
      pendingApprovals: allowed("bookings.view") ? pendingApprovals : 0, urgentApprovals: allowed("bookings.view") ? urgentApprovals : 0,
      revisedApprovals: allowed("bookings.view") ? revisedApprovals : 0, reviewingApprovals: allowed("bookings.view") ? reviewingApprovals : 0,
      newApprovals: allowed("bookings.view") ? newApprovals : 0, cancellationApprovals: allowed("bookings.view") ? cancellationApprovals : 0,
      restorationApprovals: allowed("bookings.view") ? restorationApprovals : 0,
      upcomingPickups: allowed("pickups.view") ? upcomingPickups : 0,
      unassignedPickups: allowed("pickups.view") ? unassignedPickups : 0,
      assignedPickups: allowed("pickups.view") ? assignedPickups : 0,
      todayPickups: allowed("pickups.view") ? todayPickups : 0,
      completedUnposted: allowed("bookings.view") ? completedUnposted : 0,
      pendingReviews: allowed("finance.view") ? pendingReviews : 0 } });
  } catch (error) { next(error); }
});

const access = new PartnerCompanyAccessService(new PrismaPartnerCompanyContextRepository());
export const partnerOverviewRoutes = Router();
partnerOverviewRoutes.use(requireRole("PARTNER_ADMIN"));
partnerOverviewRoutes.use(requirePartnerOperationalAccess(access));
partnerOverviewRoutes.get("/", async (_request, response, next) => {
  const partner = response.locals["partnerAccess"] as PartnerCompanyAccessView;
  try {
    const scope = { partnerCompanyId: partner.partnerCompanyId };
    const today = new Date(`${cairoDay()}T00:00:00Z`);
    const bookingSelect = { id: true, officialReference: true, productId: true,
      approvalStatus: true, serviceDate: true, departureLocalTime: true,
      leadGuestName: true, adultCount: true, childCount: true, infantCount: true,
      submittedAt: true, product: { select: { name: true } } } as const;
    const formatItem = <T extends { product?: { name: string } | null }>(item: T) => ({ ...item, productName: item.product?.name ?? null });
    const [bookings, upcomingBookings, attentionBookings, products,
      recentItems, upcomingItems, attentionItems] = await Promise.all([
      database.booking.count({ where: { ...scope, approvalStatus: submitted } }),
      database.booking.count({ where: { ...scope, ...activeUpcomingBookingWhere,
        serviceDate: { gte: today } } }),
      database.booking.count({ where: { ...scope,
        approvalStatus: { in: ["CHANGES_REQUESTED", "UNDER_REVIEW"] } } }),
      database.product.count({ where: { ...partnerProductAccessWhere(partner.partnerCompanyId), status: "PUBLISHED", category: { isActive: true } } }),
      database.booking.findMany({ where: { ...scope, approvalStatus: submitted },
        select: bookingSelect, orderBy: [{ submittedAt: "desc" }, { id: "desc" }], take: 9 }),
      database.booking.findMany({ where: { ...scope, ...activeUpcomingBookingWhere,
        serviceDate: { gte: today } }, select: bookingSelect,
        orderBy: [{ serviceDate: "asc" }, { id: "asc" }], take: 9 }),
      database.booking.findMany({ where: { ...scope,
        approvalStatus: { in: ["CHANGES_REQUESTED", "UNDER_REVIEW"] } },
        select: bookingSelect, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 9 }),
    ]);
    const current = requestAccess.getStore(), canBook = !current || hasPermission(current, "bookings.view"), canTour = !current || hasPermission(current, "tours.view");
    response.json({ data: { bookings: canBook ? bookings : 0, upcomingBookings: canBook ? upcomingBookings : 0,
      attentionBookings: canBook ? attentionBookings : 0, products: canTour ? products : 0,
      recentItems: canBook ? recentItems.map(formatItem) : [], upcomingItems: canBook ? upcomingItems.map(formatItem) : [], attentionItems: canBook ? attentionItems.map(formatItem) : [] } });
  } catch (error) { next(error); }
});
