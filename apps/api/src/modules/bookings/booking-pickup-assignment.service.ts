import { database } from "../../database.js";
import { bookingDeparture } from "./booking-edit-window.js";
import { notifyBookingEvent } from "./booking-notifications.js";
import { pickupAssignmentNotification } from "./booking-pickup-assignment-notification.js";
import { bookingPickupState } from "./booking-pickup-state.js";

export class BookingPickupAssignmentConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BookingPickupAssignmentConflictError"; }
}
export class BookingPickupAssignmentNotFoundError extends Error {
  constructor() { super("The booking pickup assignment was not found."); this.name = "BookingPickupAssignmentNotFoundError"; }
}

export type PickupAssignmentInput = Readonly<{ pickupLocalTime: string;
  pickupPartnerNote: string | null;
  pickupInternalNote?: string | null | undefined; reason?: string | null; expectedVersion: number }>;
export type PickupDeskFilter = Readonly<{ assignment?: "ALL" | "UNASSIGNED" | "ASSIGNED" | undefined;
  date?: "ALL" | "TODAY" | "TOMORROW" | "WEEK" | undefined; search?: string | undefined }>;

function cairoToday() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo",
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function assignment(booking: Readonly<{ pickupLocalTime: string | null;
  pickupPartnerNote: string | null; pickupInternalNote: string | null;
  pickupAssignedById: string | null; pickupAssignedAt: Date | null;
  pickupNeedsReconfirmation?: boolean | null | undefined }>) {
  return { pickupLocalTime: booking.pickupLocalTime,
    pickupPartnerNote: booking.pickupPartnerNote, pickupInternalNote: booking.pickupInternalNote,
    pickupAssignedById: booking.pickupAssignedById, pickupAssignedAt: booking.pickupAssignedAt,
    pickupNeedsReconfirmation: Boolean(booking.pickupNeedsReconfirmation) };
}

function pickupDeskWhere(filter: PickupDeskFilter = {}) {
    const today = new Date(`${cairoToday()}T00:00:00.000Z`);
    const baseWhere = { approvalStatus: "CONFIRMED" as const, exceptionStatus: "NONE" as const,
      completionStatus: { not: "COMPLETED" as const }, serviceDate: { gte: today } };
    const tomorrow = new Date(today.getTime() + 86400000);
    const search = filter.search?.trim();
    const dateRange = filter.date === "TODAY" ? { gte: today, lt: tomorrow } :
      filter.date === "TOMORROW" ? { gte: tomorrow, lt: new Date(today.getTime() + 2 * 86400000) } :
        filter.date === "WEEK" ? { gte: today, lt: new Date(today.getTime() + 8 * 86400000) } :
          { gte: today };
    const andConditions: Record<string, unknown>[] = [{ serviceDate: dateRange }];
    if (filter.assignment === "UNASSIGNED") {
      andConditions.push({ OR: [{ pickupAssignedAt: null }, { pickupNeedsReconfirmation: true }] });
    } else if (filter.assignment === "ASSIGNED") {
      andConditions.push({ pickupAssignedAt: { not: null }, pickupNeedsReconfirmation: false });
    }
    if (search) {
      andConditions.push({
        OR: [
          { officialReference: { contains: search, mode: "insensitive" as const } },
          { leadGuestName: { contains: search, mode: "insensitive" as const } },
          { pickupHotelName: { contains: search, mode: "insensitive" as const } },
          { product: { name: { contains: search, mode: "insensitive" as const } } },
          { partnerCompany: { OR: [
            { legalName: { contains: search, mode: "insensitive" as const } },
            { displayName: { contains: search, mode: "insensitive" as const } },
          ] } },
        ],
      });
    }
    const where = { ...baseWhere, AND: andConditions };
    return { today, tomorrow, baseWhere, where };
}

export class BookingPickupAssignmentService {
  async *manifest(filter: PickupDeskFilter = {}): AsyncGenerator<string, void, void> {
    const { where } = pickupDeskWhere(filter);
    const line = (values: readonly string[]) => values.map((value) => {
      const safe = /^[=+@\t\r\n]/.test(value) || value.startsWith("-") && !/^-\d+(\.\d+)?$/.test(value)
        ? `'${value}` : value;
      return `"${safe.replaceAll('"', '""')}"`;
    }).join(",") + "\r\n";
    yield "\uFEFF" + line(["Service Date", "Pickup Time", "Official Ref", "Lead Guest",
      "Hotel Name", "Room number", "Tour Product", "Partner Agency", "Partner Note", "Internal Note", "Assignment Status"]);
    let cursor: string | null = null;
    while (true) {
      const rows: { id: string; serviceDate: Date | null; pickupLocalTime: string | null;
        officialReference: string | null; leadGuestName: string | null;
        pickupHotelName: string | null; roomNumber: string | null;
        pickupPartnerNote: string | null; pickupInternalNote: string | null; pickupAssignedAt: Date | null;
        pickupNeedsReconfirmation: boolean;
        product: { name: string } | null; partnerCompany: { legalName: string; displayName: string | null } }[] =
        await database.booking.findMany({ where,
        select: { id: true, serviceDate: true, pickupLocalTime: true, officialReference: true,
          leadGuestName: true,
          pickupHotelName: true, roomNumber: true,
          pickupPartnerNote: true, pickupInternalNote: true, pickupAssignedAt: true,
          pickupNeedsReconfirmation: true,
          product: { select: { name: true } }, partnerCompany: { select: { legalName: true, displayName: true } } },
        orderBy: [{ serviceDate: "asc" }, { id: "asc" }], take: 500,
        ...(cursor ? { cursor: { id: String(cursor) }, skip: 1 } : {}) });
      if (!rows.length) break;
      for (const row of rows) yield line([row.serviceDate?.toISOString().slice(0, 10) ?? "",
        row.pickupNeedsReconfirmation ? "" : (row.pickupLocalTime ?? ""), row.officialReference ?? "", row.leadGuestName ?? "",
        row.pickupHotelName ?? "", row.roomNumber ?? "", row.product?.name ?? "",
        row.partnerCompany.displayName ?? row.partnerCompany.legalName,
        row.pickupNeedsReconfirmation ? "" : (row.pickupPartnerNote ?? ""),
        row.pickupNeedsReconfirmation ? "" : (row.pickupInternalNote ?? ""),
        row.pickupNeedsReconfirmation ? "NEEDS_RECONFIRMATION" : (row.pickupAssignedAt ? "ASSIGNED" : "UNASSIGNED")]);
      cursor = rows[rows.length - 1]!.id;
      if (rows.length < 500) break;
    }
  }
  async deskPage(cursor: string | null, limit = 50, filter: PickupDeskFilter = {}) {
    const { today, tomorrow, baseWhere, where } = pickupDeskWhere(filter);
    const [found, total, unassigned, assigned, todayCount] = await Promise.all([
      database.booking.findMany({ where,
        select: { id: true, officialReference: true, partnerCompanyId: true, productId: true,
          product: { select: { id: true, name: true } }, partnerCompany: { select: { id: true, legalName: true, displayName: true } },
          serviceDate: true, departureLocalTime: true, leadGuestName: true,
          pickupHotelName: true, roomNumber: true, businessRulesVersion: true,
          pickupLocalTime: true, pickupPartnerNote: true,
          pickupInternalNote: true, pickupAssignedAt: true, pickupAssignedById: true,
          pickupNeedsReconfirmation: true,
          version: true }, orderBy: [{ serviceDate: "asc" }, { id: "asc" }], take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
      database.booking.count({ where }),
      database.booking.count({ where: { ...baseWhere, OR: [{ pickupAssignedAt: null }, { pickupNeedsReconfirmation: true }] } }),
      database.booking.count({ where: { ...baseWhere, pickupAssignedAt: { not: null }, pickupNeedsReconfirmation: false } }),
      database.booking.count({ where: { ...baseWhere,
        serviceDate: { gte: today, lt: tomorrow } } }),
    ]);
    const items = found.slice(0, limit);
    return { items, total, unassigned, assigned, todayCount,
      nextCursor: found.length > limit ? items[items.length - 1]?.id ?? null : null };
  }
  async desk() {
    const today = new Date(`${cairoToday()}T00:00:00.000Z`);
    return database.booking.findMany({ where: { approvalStatus: "CONFIRMED", exceptionStatus: "NONE",
      completionStatus: { not: "COMPLETED" }, serviceDate: { gte: today } },
    select: { id: true, officialReference: true, partnerCompanyId: true, productId: true,
      serviceDate: true, departureLocalTime: true, leadGuestName: true,
      pickupHotelName: true, roomNumber: true, businessRulesVersion: true,
      pickupLocalTime: true, pickupPartnerNote: true,
      pickupInternalNote: true, pickupAssignedAt: true, pickupAssignedById: true,
      pickupNeedsReconfirmation: true,
      version: true }, orderBy: { serviceDate: "asc" }, take: 200 });
  }

  async detail(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await database.booking.findFirst({ where: { id: bookingId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      select: { id: true, officialReference: true, approvalStatus: true, exceptionStatus: true, completionStatus: true,
        partnerCompanyId: true, productId: true, serviceDate: true, departureLocalTime: true,
        serviceStartsAt: true,
        product: { select: { id: true, name: true, availabilityPolicy: { select: { localStartTime: true, timeZone: true } } } },
        _count: { select: { exceptionCases: { where: { status: "PENDING" } } } },
        partnerCompany: { select: { id: true, legalName: true, displayName: true } },
        leadGuestName: true, adultCount: true, childCount: true, infantCount: true,
        pickupHotelName: true, roomNumber: true, businessRulesVersion: true,
        version: true, pickupLocalTime: true,
        pickupPartnerNote: true, pickupInternalNote: true,
        pickupAssignedById: true, pickupAssignedAt: true,
        pickupNeedsReconfirmation: true,
        pickupAssignmentEvents: scopePartnerCompanyId ? false : { orderBy: { createdAt: "desc" }, take: 50 } } });
    if (!booking) throw new BookingPickupAssignmentNotFoundError();
    const result = { ...booking, ...bookingPickupState(booking, booking._count.exceptionCases > 0) };
    return scopePartnerCompanyId ? { ...result, pickupInternalNote: undefined,
      pickupAssignedById: undefined, pickupAssignmentEvents: undefined } : result;
  }

  async historyPage(bookingId: string, cursor: string | null) {
    if (!await database.booking.findUnique({ where: { id: bookingId }, select: { id: true } })) throw new BookingPickupAssignmentNotFoundError();
    const rows = await database.bookingPickupAssignmentEvent.findMany({ where: { bookingId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    const items = rows.slice(0, 50);
    return { items, nextCursor: rows.length > 50 ? items.at(-1)?.id ?? null : null };
  }

  async assign(bookingId: string, actorId: string, input: PickupAssignmentInput) {
    const reason = input.reason?.trim() ? input.reason.trim() : "Pickup schedule updated";
    if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(input.pickupLocalTime) || reason.length > 500 ||
      (input.pickupPartnerNote?.length ?? 0) > 1000 || (input.pickupInternalNote?.length ?? 0) > 1000) {

      throw new BookingPickupAssignmentConflictError("Enter a valid pickup time.");
    }
    return database.$transaction(async (tx) => {
      const locked = await tx.booking.updateMany({ where: { id: bookingId, version: input.expectedVersion,
        approvalStatus: "CONFIRMED", exceptionStatus: "NONE", completionStatus: { not: "COMPLETED" } },
      data: { updatedAt: new Date() } });
      if (locked.count !== 1) throw new BookingPickupAssignmentConflictError("The booking changed or cannot receive a pickup assignment. Reload it.");
      if (await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } }))
        throw new BookingPickupAssignmentConflictError("Pickup details are read-only while cancellation is pending. Withdraw or resolve the cancellation request first.");
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { product: { include: { availabilityPolicy: true } } } });
      const departure = bookingDeparture(booking);
      if (!departure || departure <= new Date()) throw new BookingPickupAssignmentConflictError("Confirmed booking edits stop when the tour time slot starts.");
      if (!bookingPickupState(booking, false).canArrangePickup)
        throw new BookingPickupAssignmentConflictError("The booking cannot receive a pickup assignment. Reload it.");
      const before = assignment(booking);
      const now = new Date();
      const after = { pickupLocalTime: input.pickupLocalTime,
        pickupPartnerNote: input.pickupPartnerNote?.trim() || null,
        pickupInternalNote: input.pickupInternalNote === undefined ? booking.pickupInternalNote : input.pickupInternalNote?.trim() || null,
        pickupAssignedById: actorId, pickupAssignedAt: now };
      if (before.pickupAssignedAt && !before.pickupNeedsReconfirmation && before.pickupLocalTime === after.pickupLocalTime &&
        before.pickupPartnerNote === after.pickupPartnerNote && before.pickupInternalNote === after.pickupInternalNote)
        throw new BookingPickupAssignmentConflictError("No pickup detail changed.");
      const notice = pickupAssignmentNotification(booking.officialReference ?? booking.id, booking.serviceDate!, before, after);
      const updated = await tx.booking.update({ where: { id: bookingId }, data: {
        ...after, pickupNeedsReconfirmation: false, updatedByUserId: actorId, version: { increment: 1 } } });
      const event = await tx.bookingPickupAssignmentEvent.create({ data: { bookingId, actorId,
        reason, before: JSON.parse(JSON.stringify(before)) as object,
        after: JSON.parse(JSON.stringify(after)) as object } });
      const notification = notice ? await notifyBookingEvent(tx, booking, event.id, notice.title, "PARTNER", notice.body, false, "PICKUP") : { partnerNotified: false };
      return { ...updated, ...bookingPickupState({ ...updated, product: booking.product }, false),
        partnerNotified: notification.partnerNotified, publicDetailsChanged: Boolean(notice) };
    });
  }
}
