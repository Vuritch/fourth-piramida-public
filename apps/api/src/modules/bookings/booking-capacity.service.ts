import { database } from "../../database.js";
import { ProductAvailabilityService, type CapacityMode, type ScheduleWindow } from "../catalog/product-availability.service.js";
import { PrismaProductAvailabilityRepository } from "../catalog/prisma-product-availability.repository.js";
import { partnerCanBookProduct } from "../catalog/product-partner-access.js";
import { validateBookingGuide } from "../catalog/guide.service.js";

export class BookingCapacityConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BookingCapacityConflictError"; }
}

const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
type SlotUsage = Readonly<{ held: number; confirmed: number; remaining: number | null }>;
export type BookingCapacityState = "AVAILABLE" | "FEW_LEFT" | "FULL" | "ON_REQUEST" | "CLOSED";

export function capacityState(scheduleState: "OPEN" | "ON_REQUEST" | "CLOSED",
  remaining: number | null, fewLeftThreshold: number): BookingCapacityState {
  if (scheduleState === "CLOSED") return "CLOSED";
  if (remaining === 0) return "FULL";
  if (scheduleState === "ON_REQUEST") return "ON_REQUEST";
  if (remaining !== null && remaining <= fewLeftThreshold) return "FEW_LEFT";
  return "AVAILABLE";
}

export function unitsForBooking(mode: CapacityMode, booking: Readonly<{
  adultCount: number; childCount: number; infantCount: number;
}>, requestedUnits: number | null): number {
  if (mode === "GUESTS" || mode === "UNLIMITED") return booking.adultCount + booking.childCount + booking.infantCount;
  if (mode === "GROUPS") return 1;
  if (requestedUnits === null) {
    throw new BookingCapacityConflictError("Vehicle and resource capacity need an explicit unit count.");
  }
  return requestedUnits;
}

export function slotLimit(window: ScheduleWindow, departureLocalTime: string | null): number | null {
  if (window.state === "CLOSED") throw new BookingCapacityConflictError("The service date is not open for booking.");
  if (window.departures.length === 0) {
    if (departureLocalTime !== null) throw new BookingCapacityConflictError("This product is date-only.");
    return window.capacityLimit;
  }
  const departure = window.departures.find((item) => item.localTime === departureLocalTime);
  if (!departure) throw new BookingCapacityConflictError("Choose an available tour time slot.");
  return departure.capacityLimit;
}

export class BookingCapacityService {
  async usage(productId: string, serviceDate: string, departureLocalTime: string | null | undefined,
    capacityLimit: number | null, mode?: CapacityMode): Promise<SlotUsage> {
    return this.usageInTransaction(database, productId, serviceDate, departureLocalTime, capacityLimit, mode);
  }

  async usageInTransaction(reads: Pick<typeof database, "capacityReservation">,
    productId: string, serviceDate: string, departureLocalTime: string | null | undefined,
    capacityLimit: number | null, mode?: CapacityMode, excludeBookingId?: string): Promise<SlotUsage> {
    const rows = await reads.capacityReservation.findMany({
      where: { productId, serviceDate: asDate(serviceDate), ...(excludeBookingId ? { bookingId: { not: excludeBookingId } } : {}),
        ...(departureLocalTime === undefined ? {} : { departureLocalTime }),
        status: { in: ["HELD", "CONFIRMED"] } },
      select: { status: true, units: true, booking: { select: { adultCount: true, childCount: true, infantCount: true } } },
    });
    // Older unlimited reservations stored one unit per booking. Count their guests
    // too, so adding a dated seat limit cannot undercount existing bookings.
    const units = (row: typeof rows[number]) => mode === "UNLIMITED" || mode === "GUESTS"
      ? row.booking.adultCount + row.booking.childCount + row.booking.infantCount : row.units;
    const held = rows.filter((row) => row.status === "HELD").reduce((total, row) => total + units(row), 0);
    const confirmed = rows.filter((row) => row.status === "CONFIRMED").reduce((total, row) => total + units(row), 0);
    return { held, confirmed, remaining: capacityLimit === null ? null : Math.max(0, capacityLimit - held - confirmed) };
  }

  async reserve(bookingId: string, actorId: string, requestedUnits: number | null = null) {
    return database.$transaction((transaction) =>
      this.reserveInTransaction(transaction, bookingId, actorId, requestedUnits));
  }

  async reserveInTransaction(transaction: Pick<typeof database,
    "booking" | "product" | "productStopSellEvent" | "platformDateStopSell" | "capacityReservation" | "capacityReservationEvent" | "guideAssignment" | "guide" | "$queryRawUnsafe" | "productAvailabilityPolicy">,
    bookingId: string, actorId: string, requestedUnits: number | null = null, confirmedAmendment = false, restorationAt?: Date, preservePartnerAccess = false) {
    if (requestedUnits !== null && (!Number.isInteger(requestedUnits) || requestedUnits < 1 || requestedUnits > 10000)) {
      throw new BookingCapacityConflictError("Capacity units must be a positive whole number.");
    }
      const booking = await transaction.booking.findUnique({ where: { id: bookingId },
        select: { id: true, productId: true, serviceDate: true, departureLocalTime: true, approvalStatus: true, guestLanguageCode: true,
          adultCount: true, childCount: true, infantCount: true, partnerCompanyId: true } });
      if (!booking?.productId || !booking.serviceDate ||
        !["SUBMITTED", "RESUBMITTED", "UNDER_REVIEW", ...(confirmedAmendment ? ["CONFIRMED"] : [])].includes(booking.approvalStatus)) {
        throw new BookingCapacityConflictError("Only a submitted booking with product and service date can hold capacity.");
      }
      const lockStarted = performance.now();
      const locked = await transaction.product.updateMany({
        where: { id: booking.productId, status: "PUBLISHED" }, data: { updatedAt: new Date() },
      });
      const lockDurationMs = Math.round(performance.now() - lockStarted);
      if (lockDurationMs >= 50) console.info(JSON.stringify({ event: "capacity_lock_wait",
        productId: booking.productId, durationMs: lockDurationMs, scope: "product" }));
      if (locked.count !== 1) throw new BookingCapacityConflictError("The product is no longer published.");
      if (!preservePartnerAccess && !await partnerCanBookProduct(booking.productId, booking.partnerCompanyId, booking.serviceDate, booking.departureLocalTime ?? undefined, transaction)) {
        throw new BookingCapacityConflictError("This partner does not have tour access on the selected service date.");
      }
      const previous = await transaction.capacityReservation.findUnique({ where: { bookingId } });
      if (previous && previous.status !== "RELEASED" && booking.approvalStatus !== "RESUBMITTED") {
        throw new BookingCapacityConflictError("This booking already has an active capacity reservation.");
      }
      const serviceDate = booking.serviceDate.toISOString().slice(0, 10);
      // Reuse the held transaction connection; a second pool checkout can deadlock
      // when other booking transactions occupy the remaining pool slots.
      const window = await new ProductAvailabilityService(new PrismaProductAvailabilityRepository(transaction))
        .preview(booking.productId, serviceDate, restorationAt ?? new Date(), confirmedAmendment);
      const capacityLimit = slotLimit(window, booking.departureLocalTime);
      const policy = await transaction.productAvailabilityPolicy.findUniqueOrThrow({ where: { productId: booking.productId } });
      const assignment = await validateBookingGuide(transaction, { ...booking, productId: booking.productId, serviceDate: booking.serviceDate }, policy.localStartTime);
      await transaction.booking.update({ where: { id: booking.id }, data: { guideAssignmentId: assignment?.id ?? null } });
      const units = unitsForBooking(window.capacityMode, booking, requestedUnits);
      if (!Number.isInteger(units) || units < 1 || units > 10000) {
        throw new BookingCapacityConflictError("The booking needs a positive capacity unit count.");
      }
      const usage = await this.usageInTransaction(transaction, booking.productId, serviceDate,
        booking.departureLocalTime, capacityLimit, window.capacityMode);
      if (usage.remaining !== null && units > usage.remaining) {
        throw new BookingCapacityConflictError("This tour time slot or date is full.");
      }
      if (booking.departureLocalTime !== null && window.dailyCapacityLimit != null) {
        const dayUsage = await this.usageInTransaction(transaction, booking.productId, serviceDate,
          undefined, window.dailyCapacityLimit, window.capacityMode);
        if (dayUsage.remaining !== null && units > dayUsage.remaining) {
          throw new BookingCapacityConflictError("This service date is full across its tour time slots.");
        }
      }
      const reservation = previous ? await transaction.capacityReservation.update({ where: { bookingId },
        data: { productId: booking.productId, serviceDate: booking.serviceDate,
          departureLocalTime: booking.departureLocalTime, capacityMode: window.capacityMode,
          units, status: "HELD", events: { create: { status: "HELD", actorId } } } }) :
        await transaction.capacityReservation.create({ data: { bookingId, productId: booking.productId,
          serviceDate: booking.serviceDate, departureLocalTime: booking.departureLocalTime,
          capacityMode: window.capacityMode, units,
          events: { create: { status: "HELD", actorId } } } });
      return reservation;
  }

  async transition(bookingId: string, status: "CONFIRMED" | "RELEASED" | "HELD", actorId: string, reason: string | null = null) {
    return database.$transaction((transaction) =>
      this.transitionInTransaction(transaction, bookingId, status, actorId, reason));
  }

  async transitionInTransaction(transaction: Pick<typeof database,
    "product" | "capacityReservation" | "capacityReservationEvent">,
    bookingId: string, status: "CONFIRMED" | "RELEASED" | "HELD", actorId: string | null, reason: string | null = null) {
    if (status === "RELEASED" && (!reason || reason.trim().length < 2 || reason.length > 500)) {
      throw new BookingCapacityConflictError("Releasing capacity requires a reason.");
    }
      const current = await transaction.capacityReservation.findUnique({ where: { bookingId } });
      if (!current ||
        (status === "CONFIRMED" && current.status !== "HELD") ||
        (status === "RELEASED" && !["HELD", "CONFIRMED"].includes(current.status)) ||
        (status === "HELD" && current.status !== "CONFIRMED")) {
        throw new BookingCapacityConflictError("Capacity cannot make this transition.");
      }
      // Confirmation keeps the same capacity consumed by the hold. Release changes
      // availability and must serialize with new holds on the product row.
      if (status === "RELEASED") {
        await transaction.product.update({ where: { id: current.productId }, data: { updatedAt: new Date() } });
      }
      const changed = await transaction.capacityReservation.updateMany({
        where: { bookingId, status: current.status }, data: { status },
      });
      if (changed.count !== 1) throw new BookingCapacityConflictError("Capacity changed; retry the operation.");
      await transaction.capacityReservationEvent.create({
        data: { bookingId, status, actorId, reason: reason?.trim() ?? null },
      });
      return transaction.capacityReservation.findUniqueOrThrow({ where: { bookingId } });
  }
}
