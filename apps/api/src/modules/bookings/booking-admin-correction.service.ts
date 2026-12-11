import { database } from "../../database.js";
import { bookingDeparture, bookingEditWindowSelect } from "./booking-edit-window.js";
import { notifyBookingEvent } from "./booking-notifications.js";
import { adminPickupChangeNotification } from "./booking-pickup-change-notification.js";
import { BookingRequirementsService } from "./booking-requirements.service.js";

export class BookingAdminCorrectionNotFoundError extends Error {
  constructor() { super("The booking was not found."); this.name = "BookingAdminCorrectionNotFoundError"; }
}
export class BookingAdminCorrectionConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BookingAdminCorrectionConflictError"; }
}

export type CorrectableBookingFields = Readonly<Partial<{
  leadGuestName: string;
  leadGuestPhone: string | null;
  leadGuestEmail: string | null;
  partnerReference: string | null;
  notes: string | null;
  roomNumber: string | null;
  pickupHotelName: string | null;
}>>;

const selectFields = { leadGuestName: true, leadGuestPhone: true, leadGuestEmail: true,
  partnerReference: true, notes: true, roomNumber: true, pickupHotelName: true } as const;

export class BookingAdminCorrectionService {
  async history(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await database.booking.findFirst({ where: { id: bookingId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) }, select: { id: true } });
    if (!booking) throw new BookingAdminCorrectionNotFoundError();
    return database.bookingAdminCorrectionEvent.findMany({ where: { bookingId },
      select: { id: true, reason: true, before: true, after: true, createdAt: true,
        actor: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 100 });
  }

  async historyPage(bookingId: string, scopePartnerCompanyId: string | null, cursor: string | null) {
    const booking = await database.booking.findFirst({ where: { id: bookingId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) }, select: { id: true } });
    if (!booking) throw new BookingAdminCorrectionNotFoundError();
    const rows = await database.bookingAdminCorrectionEvent.findMany({ where: { bookingId },
      select: { id: true, reason: true, before: true, after: true, createdAt: true, actor: { select: { name: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    const items = rows.slice(0, 50);
    return { items, nextCursor: rows.length > 50 ? items.at(-1)?.id ?? null : null };
  }

  async correct(bookingId: string, expectedVersion: number, fields: CorrectableBookingFields,
    actorId: string, reason: string) {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0 ||
      reason.trim().length < 10 || reason.length > 1000 || Object.keys(fields).length === 0) {
      throw new BookingAdminCorrectionConflictError("Provide at least one changed field and a clear reason.");
    }
    const result = await database.$transaction(async (tx) => {
      // Cancellation writers lock this same row before creating/deciding a case.
      // Check the pending case after acquiring the lock, including its latest commit.
      const locked = await tx.booking.updateMany({ where: { id: bookingId, version: expectedVersion,
        approvalStatus: "CONFIRMED", completionStatus: { not: "COMPLETED" }, exceptionStatus: "NONE" }, data: { updatedAt: new Date() } });
      if (!locked.count) {
        if (!await tx.booking.findUnique({ where: { id: bookingId }, select: { id: true } })) throw new BookingAdminCorrectionNotFoundError();
        throw new BookingAdminCorrectionConflictError("The booking changed or is closed. Reload before correcting it.");
      }
      if (await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } }))
        throw new BookingAdminCorrectionConflictError("Booking details are read-only while cancellation is pending. Withdraw or resolve the cancellation request first.");
      const booking = await tx.booking.findUnique({ where: { id: bookingId },
        select: { id: true, approvalStatus: true, completionStatus: true,
          exceptionStatus: true, version: true, businessRulesVersion: true, partnerCompanyId: true, officialReference: true,
          ...bookingEditWindowSelect, ...selectFields } });
      if (!booking) throw new BookingAdminCorrectionNotFoundError();
      if (booking.approvalStatus !== "CONFIRMED" || booking.completionStatus === "COMPLETED" ||
        booking.exceptionStatus !== "NONE") {
        throw new BookingAdminCorrectionConflictError("Only an active confirmed booking can receive a direct operational correction.");
      }
      if (booking.version !== expectedVersion) {
        throw new BookingAdminCorrectionConflictError("The booking changed; reload and review it before correcting.");
      }
      const departure = bookingDeparture(booking);
      if (!departure || departure <= new Date()) throw new BookingAdminCorrectionConflictError("Confirmed booking edits stop when the tour time slot starts.");
      if (booking.businessRulesVersion >= 2 && "leadGuestEmail" in fields)
        throw new BookingAdminCorrectionConflictError("This booking uses leader WhatsApp and a manually entered hotel name.");
      const before = Object.fromEntries(Object.keys(selectFields).map((key) =>
        [key, booking[key as keyof typeof selectFields]]));
      const after = { ...before, ...fields };
      if (!after.pickupHotelName?.trim()) throw new BookingAdminCorrectionConflictError("Hotel name is required.");
      if (!after.leadGuestName?.trim() || !after.leadGuestPhone?.trim() && !after.leadGuestEmail?.trim()) {
        throw new BookingAdminCorrectionConflictError("A lead guest name and phone or email are required.");
      }
      if (JSON.stringify(before) === JSON.stringify(after)) {
        throw new BookingAdminCorrectionConflictError("No operational detail changed.");
      }
      const changed = await tx.booking.updateMany({ where: { id: bookingId, version: expectedVersion,
        approvalStatus: "CONFIRMED", completionStatus: { not: "COMPLETED" }, exceptionStatus: "NONE" },
        data: { ...fields, updatedByUserId: actorId, version: { increment: 1 } } });
      if (changed.count !== 1) throw new BookingAdminCorrectionConflictError("The booking changed; reload it.");
      const event = await tx.bookingAdminCorrectionEvent.create({ data: { bookingId, actorId,
        reason: reason.trim(), before, after }, select: { id: true, reason: true, before: true,
        after: true, createdAt: true, actor: { select: { name: true } } } });
      const pickupNotice = adminPickupChangeNotification(booking.officialReference ?? booking.id, booking, fields);
      await notifyBookingEvent(tx, booking, event.id, pickupNotice?.title ?? "Booking details updated by admin", "PARTNER", pickupNotice?.body);
      return { event, booking: await tx.booking.findUniqueOrThrow({ where: { id: bookingId },
        select: { id: true, version: true, ...selectFields } }) };
    });
    await new BookingRequirementsService().processSafely(bookingId);
    return result;
  }
}
