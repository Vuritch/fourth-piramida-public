import { lockBookingFinance, adjustWalletBooking } from "../wallet/wallet-booking.js";
import { createHash } from "node:crypto";
import { database } from "../../database.js";
import { BookingAmendmentConflictError, bookingAmendmentFields, bookingFieldChanges, type AmendmentFields } from "./booking-amendment.service.js";
import { wasBookingConfirmed, isBookingSerializationConflict } from "./booking-amendment-state.js";
import { bookingDeparture } from "./booking-edit-window.js";
import { lockAmendmentInputs } from "./booking-amendment-locks.js";
import { BookingQuoteService, type BookingQuoteChanges } from "./booking-quote.service.js";
import { BookingCapacityService, slotLimit, unitsForBooking } from "./booking-capacity.service.js";
import { ProductAvailabilityService, localDateTimeToUtc } from "../catalog/product-availability.service.js";
import { PrismaProductAvailabilityRepository } from "../catalog/prisma-product-availability.repository.js";
import { validateBookingTags } from "./booking-tags.js";
import { normalizeBookingPassengers, validateChildAges, validatePassengers } from "./booking-passengers.js";
import { remapTravelerDocuments } from "./booking-traveler-documents.js";
import { recordAudit } from "../audit/audit-recording.js";
import { notifyBookingEvent } from "./booking-notifications.js";

type Tx = Omit<typeof database, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
const quotes = new BookingQuoteService(), capacity = new BookingCapacityService();
const allocationKeys = ["productId", "serviceDate", "departureLocalTime", "adultCount", "childCount", "infantCount", "guestLanguageCode", "requestedCapacityUnits"];
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as object;

async function prepare(tx: Tx, bookingId: string, scope: string, version: number, fields: AmendmentFields) {
  const booking = await tx.booking.findFirst({ where: { id: bookingId, partnerCompanyId: scope },
    include: { product: { include: { availabilityPolicy: true } }, capacityReservation: true } });
  if (!booking) throw new BookingAmendmentConflictError("The booking was not found.");
  if (booking.version !== version) throw new BookingAmendmentConflictError("The booking changed while you were editing. Your unsaved changes are retained; review the latest booking before saving again.");
  const at = new Date(), departure = bookingDeparture(booking);
  if (await wasBookingConfirmed(tx, booking) || !["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(booking.approvalStatus) ||
    booking.exceptionStatus !== "NONE" || booking.completionStatus === "COMPLETED" || !departure || departure <= at)
    throw new BookingAmendmentConflictError("Only a booking awaiting its first confirmation can use this editor, before the tour time slot.");
  if (await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } })) throw new BookingAmendmentConflictError("Resolve the pending cancellation before editing this booking.");
  const reservation = booking.capacityReservation;
  if (!reservation || reservation.status !== "HELD" || reservation.productId !== booking.productId ||
    reservation.serviceDate.getTime() !== booking.serviceDate?.getTime() || reservation.departureLocalTime !== booking.departureLocalTime)
    throw new BookingAmendmentConflictError("This booking has no consistent active capacity hold. Ask Admin to review it.");
  const parsed = bookingAmendmentFields.parse(fields);
  if (parsed.productId && parsed.productId !== booking.productId)
    throw new BookingAmendmentConflictError("The tour cannot be changed. Select a date or time within the same tour.");
  if (parsed.priceAdjustment !== undefined) throw new BookingAmendmentConflictError("Only Platform Admin can change the tour price.");
  const { changes, candidate, partyChanged } = bookingFieldChanges(booking, parsed);
  if (!candidate.pickupHotelName?.trim()) throw new BookingAmendmentConflictError("Hotel name is required.");
  if (!Object.keys(changes).length) throw new BookingAmendmentConflictError("No booking detail changed.");
  if (!candidate.productId || !candidate.serviceDate || !candidate.leadGuestName || !candidate.leadGuestPhone ||
    !/^\+[1-9]\d{6,14}$/.test(candidate.leadGuestPhone) || candidate.adultCount + candidate.childCount + candidate.infantCount < 1)
    throw new BookingAmendmentConflictError("Enter a tour, date, travelers and leader WhatsApp.");
  if (candidate.businessRulesVersion >= 2 && candidate.customerCollectionMode === "FOURTH_PIRAMIDA" &&
    (!candidate.customerCurrencyCode || !["USD", "EUR", "GBP", "EGP"].includes(candidate.customerCurrencyCode) ||
      !candidate.expectedFpCollectionAmount || Number(candidate.expectedFpCollectionAmount) <= 0))
    throw new BookingAmendmentConflictError("Enter a positive expected FP collection amount and a supported collection currency.");
  if ((changes.customerCollectionMode || changes.customerCurrencyCode) && await tx.bookingCustomerCollection.count({ where: { bookingId } }))
    throw new BookingAmendmentConflictError("The collector and collection currency cannot change once actual collections exist.");
  if (parsed.tagIds) await validateBookingTags(tx, parsed.tagIds, booking.tagIds);
  const product = await tx.product.findUniqueOrThrow({ where: { id: candidate.productId }, include: { availabilityPolicy: true } });
  if (!product.availabilityPolicy) throw new BookingAmendmentConflictError("The tour schedule is missing.");
  const policy = product.availabilityPolicy;
  const start = localDateTimeToUtc(candidate.serviceDate.toISOString().slice(0, 10), candidate.departureLocalTime ?? policy.localStartTime, policy.timeZone);
  if (start <= at) throw new BookingAmendmentConflictError("The new tour time slot must be in the future.");
  if ("productId" in changes && await tx.bookingDocument.count({ where: { bookingId, deletedAt: null } }))
    throw new BookingAmendmentConflictError("Remove uploaded documents before changing the tour.");
  const passengers = normalizeBookingPassengers(Array.isArray(candidate.passengers) ? candidate.passengers.map(item => {
    const saved = item as Record<string, unknown>; return { ordinal: saved["ordinal"], name: saved["name"], ageYears: saved["ageYears"] };
  }) : []);
  if (candidate.businessRulesVersion >= 2) validatePassengers(passengers, candidate.adultCount + candidate.childCount + candidate.infantCount,
    { passengerNameMode: "OPTIONAL", nationalityMode: "DISABLED", birthDateMode: "DISABLED", identityNumberMode: "DISABLED", identityExpiryMode: "DISABLED" }, false);
  validateChildAges(passengers, candidate.adultCount, candidate.childCount, await tx.productAgeBand.findMany({ where: { productId: candidate.productId } }));
  const allocate = allocationKeys.some(key => key in changes);
  if (allocate) {
    const date = candidate.serviceDate.toISOString().slice(0, 10);
    const window = await new ProductAvailabilityService(new PrismaProductAvailabilityRepository(tx)).preview(candidate.productId, date, at);
    const limit = slotLimit(window, candidate.departureLocalTime), units = unitsForBooking(window.capacityMode, candidate, candidate.requestedCapacityUnits);
    const usage = await capacity.usageInTransaction(tx, candidate.productId, date, candidate.departureLocalTime, limit, window.capacityMode, bookingId);
    if (usage.remaining !== null && units > usage.remaining) throw new BookingAmendmentConflictError("This tour time slot or date is full. Your existing booking and seats are unchanged.");
    if (candidate.departureLocalTime !== null && window.dailyCapacityLimit != null) {
      const daily = await capacity.usageInTransaction(tx, candidate.productId, date, undefined, window.dailyCapacityLimit, window.capacityMode, bookingId);
      if (daily.remaining !== null && units > daily.remaining) throw new BookingAmendmentConflictError("This service date is full. Your existing booking and seats are unchanged.");
    }
    if (!product.guestLanguageCodes.includes(candidate.guestLanguageCode))
      throw new BookingAmendmentConflictError("Select a supported guest language for this tour.");
  }
  const quote = await quotes.calculate(tx, bookingId, scope, at, changes as BookingQuoteChanges);
  const currentQuote = await quotes.calculate(tx, bookingId, scope, at);
  const previewToken = createHash("sha256").update(JSON.stringify({ version, fields: parsed, quote, start })).digest("hex");
  return { booking, changes, candidate, quote, currentQuote, allocate, partyChanged, previewToken, start };
}

export class BookingWaitingEditService {
  async preview(bookingId: string, scope: string, version: number, fields: AmendmentFields) {
    return database.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const value = await prepare(tx, bookingId, scope, version, fields);
      return { quote: value.quote, currentAmount: value.currentQuote.settlementAmount, previewToken: value.previewToken, serviceStartsAt: value.start };
    }, { isolationLevel: "RepeatableRead", timeout: 15000 });
  }
  async save(bookingId: string, scope: string, version: number, fields: AmendmentFields, actorId: string, reason?: string | null, previewToken?: string) {
    try {
      return await database.$transaction(async tx => {
        await lockBookingFinance(tx, bookingId);
        const locked = await tx.booking.updateMany({ where: { id: bookingId, partnerCompanyId: scope }, data: { updatedAt: new Date() } });
        if (!locked.count) throw new BookingAmendmentConflictError("The booking was not found.");
        await lockAmendmentInputs(tx, bookingId, fields.productId);
        const value = await prepare(tx, bookingId, scope, version, fields);
        if (!previewToken || previewToken !== value.previewToken) throw new BookingAmendmentConflictError("The booking preview changed. Review the current price and changes again.");
        await adjustWalletBooking(tx, bookingId, value.quote.finalUsdAmount, actorId);
        if (value.allocate) await capacity.transitionInTransaction(tx, bookingId, "RELEASED", actorId, "Reallocate a Partner's updated request in one transaction");
        const changed = await tx.booking.updateMany({ where: { id: bookingId, partnerCompanyId: scope, version, approvalStatus: value.booking.approvalStatus, exceptionStatus: "NONE" },
          data: { ...value.changes, approvalStatus: "RESUBMITTED", submittedQuoteToken: value.quote.quoteToken!, updatedByUserId: actorId,
            ...(value.partyChanged ? { partyRevision: { increment: 1 } } : {}), version: { increment: 1 } } });
        if (!changed.count) throw new BookingAmendmentConflictError("The booking changed. Reload before saving.");
        if (value.partyChanged) await remapTravelerDocuments(tx, value.booking, value.candidate, actorId);
        if (value.allocate) await capacity.reserveInTransaction(tx, bookingId, actorId, value.candidate.requestedCapacityUnits, false, undefined, value.booking.productId === value.candidate.productId && value.booking.serviceDate?.getTime() === value.candidate.serviceDate?.getTime());
        const before: Record<string, unknown> = Object.fromEntries(Object.keys(value.changes).map(key => [key, value.booking[key as keyof typeof value.booking]])), after: Record<string, unknown> = { ...value.changes };
        for (const [record, counts] of [[before, value.booking], [after, value.candidate]] as const) if (Array.isArray(record["passengers"])) {
          record["passengers"] = record["passengers"].map(item => {
          const row = item as Record<string, unknown>; return Object.fromEntries(["ordinal", "name", "ageYears"].filter(key => row[key] !== undefined).map(key => [key, row[key]]));
        });
          for (const key of ["adultCount", "childCount", "infantCount"] as const) record[key] = counts[key];
        }
        const event = await recordAudit(tx, { actorId, partnerCompanyId: scope, category: "BOOKING", entityType: "BOOKING", entityId: bookingId,
          action: "BOOKING_REQUEST_UPDATED", before: json(before), after: json(after), reason: reason?.trim() || "Partner corrected the booking before its first confirmation.",
          context: { bookingReference: value.booking.officialReference, previousVersion: version, version: version + 1 } });
        await tx.bookingLifecycleEvent.create({ data: { bookingId, fromStatus: value.booking.approvalStatus, toStatus: "RESUBMITTED", actorId, reason: "Partner updated the booking; review the latest details." } });
        const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
        await notifyBookingEvent(tx, booking, event!.id, "Booking request updated", "ADMIN", { text: `${booking.officialReference ?? booking.id}: The Partner updated this booking. Review the latest details before confirming.`,
          source: "{reference}: The Partner updated this booking. Review the latest details before confirming.", values: { reference: booking.officialReference ?? booking.id } });
        return booking;
      }, { isolationLevel: "Serializable", timeout: 15000 });
    } catch (error) {
      if (isBookingSerializationConflict(error)) throw new BookingAmendmentConflictError("The booking changed concurrently. Your unsaved changes are retained; review and try again.");
      throw error;
    }
  }
}
