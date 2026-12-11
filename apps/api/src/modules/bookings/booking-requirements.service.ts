import { z } from "zod";
import { database } from "../../database.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { bookingDeparture } from "./booking-edit-window.js";
import { queueOperationalNotification, deliverOperationalNotification } from "./booking-operational-notifications.js";
import { processReadiness, persistReadiness, runReadiness, runReadinessDeadlines } from "./booking-readiness-processing.js";
import { ReadinessInvalidInputError, reportReadinessFailure, readinessFreshness } from "./booking-readiness-work.js";
import { getAllPassengerSlots } from "./booking-passengers.js";
import { frozenRequirements } from "./booking-requirements-policy.js";
export { frozenRequirements } from "./booking-requirements-policy.js";
export class BookingRequirementsConflictError extends Error {}
export type MissingRequirement = {
  key: string;
  kind: "DOCUMENT" | "ROOM_NUMBER" | "HOTEL_NAME";
  title: string;
  code: string | null;
  passengerOrdinal: number | null;
  passengerSlotLabel?: string | null | undefined;
};
export function evaluateBookingRequirements(booking: {
  adultCount: number; childCount: number; infantCount: number; passengers: unknown;
  pickupHotelName: string | null; roomNumber: string | null; partyRevision: number;
}, policy: z.infer<typeof frozenRequirements>["requirements"],
uploaded: readonly { requirementId: string | null; passengerOrdinal: number | null }[],
waivers: readonly { requirementKey: string; partyRevision: number }[]) {
  const slots = getAllPassengerSlots(booking.adultCount, booking.childCount, booking.infantCount,
    Array.isArray(booking.passengers) ? booking.passengers as readonly { ordinal: number; name?: string | null }[] : []);
  const requiredForSlot = (requirement: z.infer<typeof frozenRequirements>["requirements"]["documents"][number], type: string) =>
    !["OPTIONAL", "NOT_REQUIRED"].includes((type === "ADULT" ? requirement.adultRequirement : type === "CHILD" ? requirement.childRequirement : requirement.infantRequirement) ?? "REQUIRED");
  const applicableKeys = new Set([
    ...((policy.hotelName ?? true) ? ["hotel-name"] : []), ...((policy.roomNumber ?? true) ? ["room-number"] : []),
    ...policy.documents.flatMap(requirement => requirement.scope === "BOOKING" ? requirement.isRequired === false ? [] : [`document:${requirement.id}:booking`]
      : slots.filter(slot => requiredForSlot(requirement, slot.type)).map(slot => `document:${requirement.id}:${slot.ordinal}`)),
  ]);
  const activeWaivers = waivers.filter((waiver) => applicableKeys.has(waiver.requirementKey) && (waiver.requirementKey === "room-number" || waiver.requirementKey === "hotel-name" || waiver.partyRevision === booking.partyRevision));
  const waived = new Set(activeWaivers.map((waiver) => waiver.requirementKey));
  const missing: MissingRequirement[] = [];
  const documentSlots: { key: string; title: string; code: string; passengerOrdinal: number | null; passengerType: string;
    fulfilledBy: "UPLOADED" | "WAIVED" | "OUTSTANDING" }[] = [];
  for (const requirement of policy.documents) {
    const requiredSlots = requirement.scope === "BOOKING" ? (requirement.isRequired === false ? [] : [null]) : slots.filter((slot) =>
      (slot.type === "ADULT" ? requirement.adultRequirement : slot.type === "CHILD" ? requirement.childRequirement : requirement.infantRequirement) !== "OPTIONAL" &&
      (slot.type === "ADULT" ? requirement.adultRequirement : slot.type === "CHILD" ? requirement.childRequirement : requirement.infantRequirement) !== "NOT_REQUIRED");
    for (const slot of requiredSlots) {
      const key = `document:${requirement.id}:${slot?.ordinal ?? "booking"}`;
      const fulfilledBy = waived.has(key) ? "WAIVED" : uploaded.some((file) => file.requirementId === requirement.id && (!slot || file.passengerOrdinal === slot.ordinal)) ? "UPLOADED" : "OUTSTANDING";
      documentSlots.push({ key, title: requirement.title, code: requirement.code, passengerOrdinal: slot?.ordinal ?? null,
        passengerType: slot?.type ?? "BOOKING", fulfilledBy });
      if (fulfilledBy === "OUTSTANDING") missing.push({ key, kind: "DOCUMENT", title: requirement.title, code: requirement.code,
        passengerOrdinal: slot?.ordinal ?? null, passengerSlotLabel: slot?.label ?? null });
    }
  }
  if ((policy.hotelName ?? true) && !booking.pickupHotelName?.trim() && !waived.has("hotel-name"))
    missing.push({ key: "hotel-name", kind: "HOTEL_NAME", title: "Hotel name", code: null, passengerOrdinal: null, passengerSlotLabel: null });
  if ((policy.roomNumber ?? true) && !booking.roomNumber?.trim() && !waived.has("room-number"))
    missing.push({ key: "room-number", kind: "ROOM_NUMBER", title: "Room number", code: null, passengerOrdinal: null, passengerSlotLabel: null });
  return { missing, activeWaivers, documentSlots };
}
export type ReadinessBooking = Parameters<typeof evaluateBookingRequirements>[0] & Parameters<typeof bookingDeparture>[0] &
  Parameters<typeof readinessFreshness>[0] & {
    approvalStatus: string; exceptionStatus: string; completionStatus: string; readinessStatus: string;
    requirementWaivers: readonly { requirementKey: string; partyRevision: number }[];
    commercialSnapshot: { details: unknown } | null; commercialRevisions: readonly { details: unknown }[];
    exceptionCases?: readonly { id: string }[];
  };
// The detail view, durable processor and batched dashboard share this projection.
export function projectBookingReadiness(booking: ReadinessBooking,
  fallbackDocuments: z.infer<typeof frozenRequirements>["requirements"]["documents"],
  uploaded: Parameters<typeof evaluateBookingRequirements>[2], at = new Date()) {
  const start = bookingDeparture(booking), snapshot = effectiveCommercialSnapshot(booking);
  const parsed = frozenRequirements.safeParse(snapshot?.details);
  if (snapshot?.details && typeof snapshot.details === "object" && "requirements" in snapshot.details && !parsed.success)
    throw new ReadinessInvalidInputError("FROZEN_REQUIREMENTS_INVALID", "The frozen requirement policy needs Admin review.");
  const { missing, activeWaivers } = evaluateBookingRequirements(booking,
    parsed.success ? parsed.data.requirements : { documents: fallbackDocuments }, uploaded, booking.requirementWaivers);
  const deadline = start ? new Date(start.getTime() - 12 * 3600000) : null;
  const status = missing.length ? (booking.completionStatus === "COMPLETED" || deadline && at >= deadline ? "NOT_READY" : "PENDING") : (activeWaivers.length ? "READY_WITH_WAIVER" : "READY");
  return { status, missing, waivers: activeWaivers, deadline, warningAt: deadline, uploadDeadline: start, departure: start,
    policySource: parsed.success ? "FROZEN" : booking.approvalStatus === "CONFIRMED" ? "LEGACY_FALLBACK" : "LIVE_DRAFT",
    completed: booking.completionStatus === "COMPLETED", persistedStatus: booking.readinessStatus,
    freshness: readinessFreshness(booking, at),
    canEdit: booking.approvalStatus === "CONFIRMED" && booking.exceptionStatus === "NONE" && !booking.exceptionCases?.length && booking.completionStatus !== "COMPLETED" && Boolean(start && at < start) };
}
export type RequirementsTx = Omit<typeof database, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
export class BookingRequirementsService {
  runDeadlines(at = new Date(), limit = 50) {
    return runReadinessDeadlines((tx, id, evaluatedAt) => this.contextInTransaction(tx, id, null, evaluatedAt), at, limit);
  }
  async contextInTransaction(tx: RequirementsTx, bookingId: string, scope: string | null, at = new Date()) {
    const booking = await tx.booking.findFirst({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) },
      include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision, requirementWaivers: true, readinessWork: true,
        exceptionCases: { where: { status: "PENDING" }, select: { id: true }, take: 1 },
        product: { include: { availabilityPolicy: true } } } });
    if (!booking) throw new BookingRequirementsConflictError("The booking was not found.");
    const snapshot = effectiveCommercialSnapshot(booking);
    const parsed = frozenRequirements.safeParse(snapshot?.details);
    if (snapshot?.details && typeof snapshot.details === "object" && "requirements" in snapshot.details && !parsed.success)
      throw new ReadinessInvalidInputError("FROZEN_REQUIREMENTS_INVALID", "The frozen requirement policy needs Admin review.");
    const requirements = parsed.success ? parsed.data.requirements.documents : booking.productId ?
      await tx.productDocumentRequirement.findMany({
        where: { productId: booking.productId, isActive: true, visibility: "PARTNER_AND_PLATFORM", OR: [{ scope: "BOOKING", isRequired: true }, { scope: "PASSENGER" }] },
        select: { id: true, code: true, title: true, scope: true, adultRequirement: true, childRequirement: true, infantRequirement: true },
      }) : [];
    const uploaded = await tx.bookingDocument.findMany({ where: { bookingId, deletedAt: null, reviewStatus: "APPROVED",
      ...(booking.completionStatus === "COMPLETED" || booking.exceptionStatus === "CANCELLED" ? {} : { purgeClaimedAt: null, purgedAt: null }) }, select: { requirementId: true, passengerOrdinal: true } });
    return { booking, ...projectBookingReadiness(booking, requirements, uploaded, at) };
  }
  async context(bookingId: string, scope: string | null) {
    return database.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const { booking: _booking, ...value } = await this.contextInTransaction(tx, bookingId, scope); return value;
    }, { isolationLevel: "RepeatableRead" });
  }
  async waive(bookingId: string, key: string, actorId: string, reason: string) {
    if (reason.trim().length < 10 || reason.length > 1000) throw new BookingRequirementsConflictError("A waiver needs a clear reason.");
    const waiver = await database.$transaction(async (tx) => {
      if (!await tx.user.findFirst({ where: { id: actorId, role: "PLATFORM_ADMIN" } })) throw new BookingRequirementsConflictError("Only Platform Admin can waive requirements.");
      await tx.booking.updateMany({ where: { id: bookingId }, data: { updatedAt: new Date() } });
      const context = await this.contextInTransaction(tx, bookingId, null);
      if (context.booking.exceptionCases.length) throw new BookingRequirementsConflictError("Requirement waivers are unavailable during pending cancellation.");
      if (!context.canEdit) throw new BookingRequirementsConflictError("Requirement waivers stop when the tour time slot starts and are unavailable on a closed booking.");
      if (!context.missing.some((item) => item.key === key)) throw new BookingRequirementsConflictError("This requirement is already complete or waived.");
      const waiver = await tx.bookingRequirementWaiver.create({ data: { bookingId, requirementKey: key, partyRevision: context.booking.partyRevision, actorId, reason: reason.trim() } });
      const event = await tx.administrativeAuditEvent.create({ data: { actorId, category: "BOOKING", entityType: "BOOKING", entityId: bookingId,
        action: "BOOKING_REQUIREMENT_WAIVED", detail: JSON.stringify({ waiver, requirement: context.missing.find((item) => item.key === key) }) } });
      await queueOperationalNotification(tx, bookingId, event.id, "Booking requirement waived by admin", "BOTH"); return { waiver, eventId: event.id };
    });
    await deliverOperationalNotification(waiver.eventId);
    await this.processSafely(bookingId);
    return waiver.waiver;
  }
  async process(bookingId: string, at = new Date()) {
    return processReadiness((tx, id, when) => this.contextInTransaction(tx, id, null, when), bookingId, at);
  }
  async processSafely(bookingId: string, at = new Date()) {
    try { return await this.process(bookingId, at); }
    catch (error) { reportReadinessFailure("booking_readiness_mutation_queued", bookingId, error); return "QUEUED"; }
  }
  async persistInTransaction(tx: RequirementsTx, bookingId: string, at = new Date(), notify = true) {
    return persistReadiness(tx, (client, id, when) => this.contextInTransaction(client, id, null, when), bookingId, at, notify);
  }
  async retry(bookingId: string, scope: string | null) {
    await database.$transaction(async tx => {
      const locked = await tx.booking.updateMany({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new BookingRequirementsConflictError("The booking was not found.");
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { readinessInputRevision: true } });
      await tx.bookingReadinessWork.upsert({ where: { bookingId }, create: { bookingId, requestedRevision: booking.readinessInputRevision },
        update: { requestedRevision: booking.readinessInputRevision, status: "PENDING", attempts: 0, nextAttemptAt: new Date(), lastErrorCode: null, lastErrorAt: null } });
    });
    await this.processSafely(bookingId);
    return this.context(bookingId, scope);
  }
  async run(at?: Date, limit = 100) {
    // Queue triggers timestamp work in PostgreSQL. Use that same clock for a
    // default scan so newly committed work cannot look future-dated because of
    // host clock skew or timestamp rounding. Explicit scenario clocks stay exact.
    const when = at ?? (await database.$queryRawUnsafe<{ at: Date }[]>("SELECT clock_timestamp()::timestamptz(3) AS at"))[0]!.at;
    return runReadiness((tx, id, evaluatedAt) => this.contextInTransaction(tx, id, null, evaluatedAt), when, limit);
  }
}
