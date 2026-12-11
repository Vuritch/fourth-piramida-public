import type { WalletTx } from "../wallet/wallet-core.js";
import { lockBookingFinance, reserveWalletAmendment, closeWalletAmendment, reconcileWalletBooking } from "../wallet/wallet-booking.js";
import { frozenExtraLines } from "./booking-extra-service-cancellation.js";
import { selectedOptionQuantitiesSchema, selectedOptionPassengerQuantitiesSchema, type PassengerQuantities } from "./booking-extra-services.js";
import { z } from "zod";
import { database, databaseSchemaSql } from "../../database.js";
import { BookingQuoteService, type BookingQuoteChanges } from "./booking-quote.service.js";
import { BookingCapacityService, slotLimit, unitsForBooking } from "./booking-capacity.service.js";
import { bookingDeparture } from "./booking-edit-window.js";
import { notifyBookingEvent } from "./booking-notifications.js";
import { adminPickupChangeNotification } from "./booking-pickup-change-notification.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { freezeVoucherContent } from "./booking-voucher-content.js";
import { localDateTimeToUtc, ProductAvailabilityService } from "../catalog/product-availability.service.js";
import { PrismaProductAvailabilityRepository } from "../catalog/prisma-product-availability.repository.js";
import { partnerCanBookProduct } from "../catalog/product-partner-access.js";
import { scheduledLanguageAvailability } from "../catalog/unlimited-guide-schedule.js";
import { normalizeBookingPassengers, validateChildAges, validatePassengers } from "./booking-passengers.js";
import { validateBookingTags } from "./booking-tags.js";
import { remapTravelerDocuments, remappedTravelerOrdinal } from "./booking-traveler-documents.js";
import { mergeAmendmentPassengers } from "./booking-amendment-passengers.js";
import { travelerChangeValues } from "./booking-traveler-change-values.js";
import { createHash } from "node:crypto";
import { applyBookingAdjustment } from "./booking-adjustment.js";
import { BookingRequirementsService, evaluateBookingRequirements, frozenRequirements } from "./booking-requirements.service.js";
import { lockAmendmentInputs } from "./booking-amendment-locks.js";
import { isBookingSerializationConflict } from "./booking-amendment-state.js";

export class BookingAmendmentConflictError extends Error {}
export class BookingHistoryInputError extends Error {}
type AmendmentHistoryRow = Awaited<ReturnType<typeof database.bookingAmendment.findMany>>[number];
const historyCursor = z.object({ bookingId: z.uuid(), scope: z.uuid().nullable(), asOf: z.iso.datetime(),
  requestedAt: z.iso.datetime(), id: z.uuid() }).strict();
const nullableText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();
export const roomNumberSchema = z.string().trim().min(1).max(50).regex(/^(?=.*[\p{Nd}\d])[\p{L}\p{Nd}\d\s\-#./]+$/u, "Enter a valid room number containing numbers (e.g. 402, 12B, Suite 301).").nullable().optional();
export const bookingAmendmentFields = z.object({
  productId: z.uuid().optional(), serviceDate: z.iso.date().optional(),
  departureLocalTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  adultCount: z.number().int().min(0).max(10000).optional(), childCount: z.number().int().min(0).max(10000).optional(), infantCount: z.number().int().min(0).max(10000).optional(),
  guestLanguageCode: z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/).optional(),
  leadGuestName: z.string().trim().min(1).max(200).optional(), leadGuestPhone: z.string().trim().regex(/^\+[1-9]\d{6,14}$/).optional(),
  leadGuestEmail: z.email().max(320).nullable().optional(),
  requestedCapacityUnits: z.number().int().min(1).max(10000).nullable().optional(),
  promotionCode: nullableText(50),
  partnerReference: nullableText(100), notes: nullableText(10000), pickupHotelName: nullableText(200), roomNumber: roomNumberSchema,
  customerCollectionMode: z.enum(["PARTNER", "FOURTH_PIRAMIDA"]).optional(),
  customerCurrencyCode: z.enum(["USD", "EUR", "GBP", "EGP"]).nullable().optional(), expectedFpCollectionAmount: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/).nullable().optional(),
  selectedOptionChoiceIds: z.array(z.uuid()).max(100).optional(),
  selectedOptionQuantities: selectedOptionQuantitiesSchema.optional(),
  selectedOptionPassengerQuantities: selectedOptionPassengerQuantitiesSchema.optional(),
  tagIds: z.array(z.uuid()).max(50).optional(), customTags: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  priceAdjustment: z.object({ kind: z.enum(["PERCENT_DISCOUNT", "FIXED_DISCOUNT", "FIXED_SURCHARGE", "FULL_OVERRIDE"]), value: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/), reason: z.string().trim().min(10).max(1000) }).strict().nullable().optional(),
  passengers: z.array(z.object({ ordinal: z.number().int().min(0).max(9999), name: z.string().trim().max(200).nullable().optional(), ageYears: z.number().int().min(0).max(120).optional() }).strict()).max(100).optional(),
}).strict().refine((fields) => Object.keys(fields).length > 0);
export type AmendmentFields = z.infer<typeof bookingAmendmentFields>;
type Changes = Partial<{ [K in keyof Omit<AmendmentFields, "serviceDate" | "priceAdjustment">]: Exclude<AmendmentFields[K], undefined> }> & { serviceDate?: Date };
const quotes = new BookingQuoteService(), capacity = new BookingCapacityService();
const include = { product: { include: { availabilityPolicy: true } }, commercialSnapshot: true,
  commercialRevisions: latestCommercialRevision, capacityReservation: true } as const;
type Tx = WalletTx;
async function amendmentTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  try { return await database.$transaction((tx) => work(tx), { isolationLevel: "Serializable", timeout: 15000 }); }
  catch (error) {
    if (isBookingSerializationConflict(error)) throw new BookingAmendmentConflictError("The booking changed concurrently. Reload and try again.");
    throw error;
  }
}
function requireConfirmedCapacity(booking: { capacityReservation: { status: string } | null }) {
  if (booking.capacityReservation?.status !== "CONFIRMED") throw new BookingAmendmentConflictError(
    "The confirmed booking capacity is inconsistent. Contact Platform Admin before deciding changes.");
}
const json = (value: unknown): object => JSON.parse(JSON.stringify(value)) as object;
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => item && typeof item === "object" && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right))) : item);
const simpleOperationalKeys = new Set([
  "pickupHotelName",
  "roomNumber",
  "tagIds",
  "customTags",
  "leadGuestName",
  "leadGuestPhone",
  "leadGuestEmail",
  "partnerReference",
  "notes",
  "passengers",
]);

export function isSimpleOperationalChange(changes: Changes | AmendmentFields, priceAdjustment?: unknown): boolean {
  if (priceAdjustment !== undefined) return false;
  const keys = Object.keys(changes);
  if (!keys.length) return false;
  return keys.every((key) => simpleOperationalKeys.has(key));
}

function resolveAmendmentReason(reason: string | null | undefined, changes: Changes, priceAdjustment: unknown, isPartner: boolean): string {
  const simple = isSimpleOperationalChange(changes, priceAdjustment);
  const trimmed = reason?.trim();
  if (!trimmed) {
    if (!simple) {
      throw new BookingAmendmentConflictError("Explain the booking change or decision with a clear reason.");
    }
    const actor = isPartner ? "Partner" : "Admin";
    const keys = Object.keys(changes);
    if (keys.length === 1) {
      if ("roomNumber" in changes) return `${actor} updated room number`;
      if ("pickupHotelName" in changes) return `${actor} updated pickup hotel`;
      if ("leadGuestName" in changes || "leadGuestPhone" in changes) return `${actor} updated group leader contact`;
      if ("tagIds" in changes || "customTags" in changes) return `${actor} updated booking tags`;
      if ("partnerReference" in changes) return `${actor} updated partner reference`;
      if ("notes" in changes) return `${actor} updated booking notes`;
      if ("passengers" in changes) return `${actor} updated passenger details`;
    }
    return `${actor} updated operational details (${keys.join(", ")})`;
  }
  if (!simple && (trimmed.length < 10 || trimmed.length > 1000)) {
    throw new BookingAmendmentConflictError("Explain the booking change or decision with a clear reason.");
  }
  return trimmed;
}

function requireReason(reason: string) {
  if (reason.trim().length < 10 || reason.length > 1000) throw new BookingAmendmentConflictError("Explain the booking change or decision with a clear reason.");
}
async function prepare(tx: Tx, bookingId: string, scope: string | null, version: number, fields: AmendmentFields, at = new Date()) {
  const booking = await tx.booking.findFirst({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) }, include });
  if (!booking) throw new BookingAmendmentConflictError("The booking was not found.");
  if (booking.version !== version) throw new BookingAmendmentConflictError("The booking changed. Reload before requesting or approving edits.");
  const departure = bookingDeparture(booking);
  if (booking.approvalStatus !== "CONFIRMED" || booking.completionStatus === "COMPLETED" || booking.exceptionStatus !== "NONE" || !departure || departure <= at) {
    throw new BookingAmendmentConflictError("Confirmed booking edits stop when the tour time slot starts.");
  }
  if (await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } })) throw new BookingAmendmentConflictError("Review the pending cancellation before editing this booking.");
  const parsed = bookingAmendmentFields.parse(fields);
  if (scope && parsed.productId && parsed.productId !== booking.productId)
    throw new BookingAmendmentConflictError("The tour cannot be changed. Select a date or time within the same tour.");
  if (scope && parsed.priceAdjustment !== undefined) throw new BookingAmendmentConflictError("Only Platform Admin can change the tour price.");
  const { changes, candidate, partyChanged } = bookingFieldChanges(booking, parsed);
  if (!candidate.pickupHotelName?.trim()) throw new BookingAmendmentConflictError("Hotel name is required.");
  if (parsed.customerCollectionMode && parsed.customerCollectionMode !== booking.customerCollectionMode &&
    await tx.bookingCustomerCollection.count({ where: { bookingId } })) throw new BookingAmendmentConflictError("The collector cannot change once actual collections exist.");
  if ((changes.customerCollectionMode ?? booking.customerCollectionMode) === "PARTNER") {
    if (parsed.expectedFpCollectionAmount != null) throw new BookingAmendmentConflictError("FP collection is available only when Fourth Piramida collects.");
  }
  if (!Object.keys(changes).length && parsed.priceAdjustment === undefined) throw new BookingAmendmentConflictError("No booking detail changed.");
  if (candidate.businessRulesVersion >= 2 && candidate.customerCollectionMode === "FOURTH_PIRAMIDA" &&
    (!candidate.customerCurrencyCode || !["USD", "EUR", "GBP", "EGP"].includes(candidate.customerCurrencyCode.trim()) ||
      !candidate.expectedFpCollectionAmount || Number(candidate.expectedFpCollectionAmount) <= 0)) {
    throw new BookingAmendmentConflictError("Enter a positive expected FP collection amount and a supported collection currency.");
  }
  if(parsed.tagIds) try { await validateBookingTags(tx,parsed.tagIds,booking.tagIds); } catch { throw new BookingAmendmentConflictError("Select active booking tags configured by admin."); }
  if (!candidate.productId || !candidate.serviceDate || candidate.adultCount + candidate.childCount + candidate.infantCount < 1 ||
    !candidate.leadGuestName || !candidate.leadGuestPhone) {
    throw new BookingAmendmentConflictError("Enter a tour, date, travelers and leader WhatsApp.");
  }
  if (candidate.businessRulesVersion >= 2 && !/^\+[1-9]\d{6,14}$/.test(candidate.leadGuestPhone)) throw new BookingAmendmentConflictError("Enter WhatsApp with its country calling code.");
  const structural = ["productId", "serviceDate", "departureLocalTime", "adultCount", "childCount", "infantCount", "selectedOptionChoiceIds", "selectedOptionQuantities", "selectedOptionPassengerQuantities", "requestedCapacityUnits", "promotionCode"].some((key) => key in changes);
  const timingChanged = ["productId", "serviceDate", "departureLocalTime"].some((key) => key in changes);
  const allocation = structural || "guestLanguageCode" in changes;
  if ((structural || parsed.priceAdjustment !== undefined) && booking.financialPostedAt) throw new BookingAmendmentConflictError("A financially posted booking needs an audited finance adjustment before changing its commercial terms.");
  if (parsed.customerCurrencyCode && parsed.customerCurrencyCode !== booking.customerCurrencyCode &&
    await tx.bookingCustomerCollection.count({ where: { bookingId } })) throw new BookingAmendmentConflictError("The collection currency is fixed once actual collections exist.");
  const product = allocation ? await tx.product.findUniqueOrThrow({ where: { id: candidate.productId }, include: { availabilityPolicy: true } }) : booking.product;
  if (!product?.availabilityPolicy) throw new BookingAmendmentConflictError("The tour schedule is missing.");
  const start = timingChanged ? localDateTimeToUtc(candidate.serviceDate.toISOString().slice(0, 10),
    candidate.departureLocalTime ?? product.availabilityPolicy.localStartTime, product.availabilityPolicy.timeZone) : departure;
  if (start <= at) throw new BookingAmendmentConflictError("The new tour time slot must be in the future.");
  if (timingChanged && (!product.durationMinutes || product.durationMinutes <= 0)) throw new BookingAmendmentConflictError("Set a positive tour duration first.");
  if (parsed.passengers || "childCount" in changes || "adultCount" in changes || "productId" in changes) {
    const bands = await tx.productAgeBand.findMany({ where: { productId: candidate.productId } });
    const passengers = normalizeBookingPassengers(Array.isArray(candidate.passengers) ? candidate.passengers.map((item) => {
      const passenger = item as Record<string, unknown>;
      return { ordinal: passenger["ordinal"], name: passenger["name"], ageYears: passenger["ageYears"] };
    }) : []);
    if (candidate.businessRulesVersion >= 2) validatePassengers(passengers, candidate.adultCount + candidate.childCount + candidate.infantCount,
      { passengerNameMode: "OPTIONAL", nationalityMode: "DISABLED", birthDateMode: "DISABLED", identityNumberMode: "DISABLED", identityExpiryMode: "DISABLED" }, false);
    validateChildAges(passengers, candidate.adultCount, candidate.childCount, bands);
  }
  const snapshot = effectiveCommercialSnapshot(booking);
  if (!snapshot) throw new BookingAmendmentConflictError("The confirmed commercial snapshot is missing.");
  const preservedAdjustment = snapshot.adjustmentKind && snapshot.adjustmentValue && snapshot.adjustmentReason ?
    { kind: z.enum(["PERCENT_DISCOUNT", "FIXED_DISCOUNT", "FIXED_SURCHARGE", "FULL_OVERRIDE"]).parse(snapshot.adjustmentKind), value: snapshot.adjustmentValue.toFixed(2), reason: snapshot.adjustmentReason } : null;
  const quote = structural || parsed.priceAdjustment !== undefined ? applyBookingAdjustment(await quotes.calculate(tx, bookingId, null, at, changes as BookingQuoteChanges), parsed.priceAdjustment === undefined ? preservedAdjustment : parsed.priceAdjustment) : null;
  const end = timingChanged ? new Date(start.getTime() + product.durationMinutes! * 60000) : booking.serviceEndsAt;
  return { booking, candidate, changes, structural, timingChanged, partyChanged, allocation, quote, snapshot, start, end, product };
}

/** Build editable changes without exposing or replacing retained passenger identity data. */
export function bookingFieldChanges(booking: Awaited<ReturnType<typeof database.booking.findUniqueOrThrow>>, parsed: AmendmentFields) {
  const changes = Object.fromEntries(Object.entries(parsed).filter(([key, item]) => key !== "priceAdjustment" && item !== undefined)
    .map(([key, item]) => [key, key === "serviceDate" ? new Date(`${String(item)}T00:00:00Z`) : item])) as Changes;
  const nextParty = { adultCount: parsed.adultCount ?? booking.adultCount,
    childCount: parsed.childCount ?? booking.childCount, infantCount: parsed.infantCount ?? booking.infantCount };
  const partyChanged = nextParty.adultCount !== booking.adultCount || nextParty.childCount !== booking.childCount || nextParty.infantCount !== booking.infantCount;
  if (parsed.passengers !== undefined || partyChanged) {
    changes.passengers = mergeAmendmentPassengers(booking.passengers, parsed.passengers, booking, nextParty);
  }
  for (const key of Object.keys(changes) as (keyof Changes)[]) {
    if (canonical(changes[key]) === canonical(booking[key as keyof typeof booking])) delete changes[key];
  }
  if ((changes.customerCollectionMode ?? booking.customerCollectionMode) === "PARTNER") {
    if (parsed.expectedFpCollectionAmount != null) throw new BookingAmendmentConflictError("FP collection is available only when Fourth Piramida collects.");
    if (changes.customerCollectionMode) { changes.expectedFpCollectionAmount = null; changes.customerCurrencyCode = null; }
  }
  if (changes.selectedOptionChoiceIds && parsed.selectedOptionQuantities === undefined) changes.selectedOptionQuantities =
    Object.fromEntries(Object.entries(booking.selectedOptionQuantities as Record<string, number>).filter(([id]) => changes.selectedOptionChoiceIds!.includes(id)));
  if (changes.selectedOptionChoiceIds && parsed.selectedOptionPassengerQuantities === undefined && booking.selectedOptionPassengerQuantities != null) changes.selectedOptionPassengerQuantities =
    Object.fromEntries(Object.entries(booking.selectedOptionPassengerQuantities as PassengerQuantities).filter(([id]) => changes.selectedOptionChoiceIds!.includes(id)));
  return { changes, candidate: { ...booking, ...changes }, partyChanged };
}
function recordedAmendmentChanges(value: Awaited<ReturnType<typeof prepare>>, fields: AmendmentFields) {
  const before: Record<string, unknown> = {}, after: Record<string, unknown> = { ...value.changes };
  for (const key of Object.keys(value.changes)) before[key] = value.booking[key as keyof typeof value.booking];
  if (value.timingChanged) {
    before["serviceStartsAt"] = value.booking.serviceStartsAt; before["serviceEndsAt"] = value.booking.serviceEndsAt;
    after["serviceStartsAt"] = value.start; after["serviceEndsAt"] = value.end;
    const timing = (value.snapshot.details as Record<string, unknown>)["serviceTiming"] as { timeZone?: string } | undefined;
    before["serviceTimeZone"] = timing?.timeZone ?? value.booking.product!.availabilityPolicy!.timeZone;
    after["serviceTimeZone"] = value.product.availabilityPolicy!.timeZone;
  }
  if (fields.priceAdjustment !== undefined) {
    before["priceAdjustment"] = value.snapshot.adjustmentKind ? { kind: value.snapshot.adjustmentKind, value: value.snapshot.adjustmentValue?.toFixed(2) } : null;
    after["priceAdjustment"] = value.quote?.adjustment ?? null;
  }
  // Only the editable traveler surface belongs in amendment history. Identity
  // data preserved internally by passenger merging must never be copied here.
  for (const [record, counts] of [[before, value.booking], [after, value.candidate]] as const) if (Array.isArray(record["passengers"])) {
    record["passengers"] = record["passengers"].map((item: Record<string, unknown>) =>
      Object.fromEntries(["ordinal", "name", "ageYears"].filter(key => item[key] !== undefined).map(key => [key, item[key]])));
    for (const key of ["adultCount", "childCount", "infantCount"] as const) record[key] = counts[key];
  }
  return { before: json(before), after: json(after) };
}
function previewDigest(value: Awaited<ReturnType<typeof prepare>>, fields: AmendmentFields) {
  return createHash("sha256").update(canonical({ version: value.booking.version, fields, quote: value.quote, start: value.start, end: value.end })).digest("hex");
}

async function amendmentImpact(tx: Tx, value: Awaited<ReturnType<typeof prepare>>, request: {
  id: string; bookingId: string; bookingVersion: number; requestedAt: Date; proposedFields: unknown; proposedQuote: unknown;
}) {
  const { booking, candidate, snapshot } = value;
  requireConfirmedCapacity(booking);
  const blockers: string[] = [], warnings: string[] = [];
  const oldDetails = snapshot.details as Record<string, unknown>;
  const timing = oldDetails["serviceTiming"] as { timeZone?: string; durationMinutes?: number } | undefined;
  const originalDeparture = bookingDeparture(booking)!;
  const beforeTiming = { serviceStartsAt: booking.serviceStartsAt?.toISOString() ?? originalDeparture.toISOString(),
    serviceEndsAt: booking.serviceEndsAt?.toISOString() ?? null, timeZone: timing?.timeZone ?? booking.product!.availabilityPolicy!.timeZone,
    durationMinutes: timing?.durationMinutes ?? (booking.serviceEndsAt ? (booking.serviceEndsAt.getTime() - originalDeparture.getTime()) / 60000 : null),
    source: booking.serviceTimingSource };
  const afterTiming = value.timingChanged ? { serviceStartsAt: value.start.toISOString(), serviceEndsAt: value.end?.toISOString() ?? null,
    timeZone: value.product!.availabilityPolicy!.timeZone, durationMinutes: value.product!.durationMinutes, source: "APPROVED_AMENDMENT" } : beforeTiming;

  const slot = async (row: typeof candidate, projectedUnits: number | null) => {
    const date = row.serviceDate!.toISOString().slice(0, 10);
    const window = await new ProductAvailabilityService(new PrismaProductAvailabilityRepository(tx)).preview(row.productId!, date, new Date(), true);
    const validDeparture = window.state !== "CLOSED" && (window.departures.length === 0 ? row.departureLocalTime === null :
      window.departures.some((departure) => departure.localTime === row.departureLocalTime));
    const limit = validDeparture ? slotLimit(window, row.departureLocalTime) : null;
    const usage = await capacity.usageInTransaction(tx, row.productId!, date, row.departureLocalTime, limit, window.capacityMode);
    const others = await capacity.usageInTransaction(tx, row.productId!, date, row.departureLocalTime, limit, window.capacityMode, booking.id);
    const units = unitsForBooking(window.capacityMode, row, projectedUnits ?? row.requestedCapacityUnits);
    const dailyLimit = row.departureLocalTime !== null ? window.dailyCapacityLimit ?? null : null;
    const dayUsage = await capacity.usageInTransaction(tx, row.productId!, date, undefined, dailyLimit, window.capacityMode);
    const dayOthers = await capacity.usageInTransaction(tx, row.productId!, date, undefined, dailyLimit, window.capacityMode, booking.id);
    return { productId: row.productId!, serviceDate: date, departureLocalTime: row.departureLocalTime, mode: window.capacityMode,
      state: validDeparture ? window.state : "CLOSED", reasons: window.reasons, limit, units, held: usage.held, confirmed: usage.confirmed,
      remainingBefore: usage.remaining, remainingAfter: limit === null ? null : limit - others.held - others.confirmed - units,
      dailyLimit, dailyRemainingBefore: dayUsage.remaining,
      dailyRemainingAfter: dailyLimit === null ? null : dailyLimit - dayOthers.held - dayOthers.confirmed - units };
  };
  const currentCapacity = await slot(booking, booking.capacityReservation!.units);
  const targetCapacity = await slot(candidate, value.allocation ? null : booking.capacityReservation!.units);
  const sameSlot = booking.productId === candidate.productId && booking.serviceDate!.getTime() === candidate.serviceDate!.getTime() && booking.departureLocalTime === candidate.departureLocalTime;
  if (value.allocation) {
    if (targetCapacity.state === "CLOSED") blockers.push("The target date or tour time slot is closed or unavailable.");
    if ((targetCapacity.remainingAfter !== null && targetCapacity.remainingAfter < 0) ||
      (targetCapacity.dailyRemainingAfter !== null && targetCapacity.dailyRemainingAfter < 0)) blockers.push("The target tour time slot or service date has insufficient capacity.");
    if ((candidate.productId !== booking.productId || candidate.serviceDate?.getTime() !== booking.serviceDate?.getTime() || candidate.departureLocalTime !== booking.departureLocalTime) && !await partnerCanBookProduct(candidate.productId!, booking.partnerCompanyId, candidate.serviceDate!, candidate.departureLocalTime ?? undefined, tx)) blockers.push("This Partner no longer has access to the target tour and service date.");
  } else if (targetCapacity.state === "CLOSED") warnings.push("The existing tour time slot is closed to new reservations; this change retains its confirmed capacity.");

  const language = async (row: typeof candidate, fallback: string) => {
    const product = await tx.product.findUniqueOrThrow({ where: { id: row.productId! }, select: { guestLanguageCodes: true, guideLanguageMode: true } });
    const scheduled = await scheduledLanguageAvailability(tx, row.productId!, row.serviceDate!);
    const availableLanguages = scheduled.filter((item) => item.departureLocalTime === (row.departureLocalTime ?? fallback)).map((item) => item.languageCode);
    const selectedAvailable = product.guestLanguageCodes.includes(row.guestLanguageCode);
    return { required: false, selected: row.guestLanguageCode, selectedAvailable, availableLanguages };
  };
  const beforeLanguage = await language(booking, booking.product!.availabilityPolicy!.localStartTime);
  const afterLanguage = await language(candidate, value.product!.availabilityPolicy!.localStartTime);
  if (!afterLanguage.selectedAvailable) (value.allocation ? blockers : warnings).push("The selected language is not supported by the target tour.");

  const configuredRequirements = await tx.productDocumentRequirement.findMany({ where: { productId: candidate.productId!, isActive: true,
    visibility: "PARTNER_AND_PLATFORM" },
    select: { id: true, code: true, title: true, scope: true, isRequired: true, allowMultiple: true, allowedMimeTypes: true, maxSizeBytes: true, adultRequirement: true, childRequirement: true, infantRequirement: true } });
  const oldPolicy = frozenRequirements.safeParse(snapshot.details);
  const beforePolicy = oldPolicy.success ? oldPolicy.data.requirements : { documents: await tx.productDocumentRequirement.findMany({
    where: { productId: booking.productId!, isActive: true, visibility: "PARTNER_AND_PLATFORM" },
    select: { id: true, code: true, title: true, scope: true, isRequired: true, allowMultiple: true, allowedMimeTypes: true, maxSizeBytes: true, adultRequirement: true, childRequirement: true, infantRequirement: true } }) };
  const afterPolicy = booking.productId === candidate.productId && oldPolicy.success ? oldPolicy.data.requirements :
    { documents: configuredRequirements, roomNumber: booking.businessRulesVersion >= 2 };
  const documents = await tx.bookingDocument.findMany({ where: { bookingId: booking.id, deletedAt: null, purgeClaimedAt: null, purgedAt: null, reviewStatus: "APPROVED" },
    select: { requirementId: true, passengerOrdinal: true } });
  const waivers = await tx.bookingRequirementWaiver.findMany({ where: { bookingId: booking.id }, select: { requirementKey: true, partyRevision: true } });
  const retainedDocuments = documents.flatMap((file) => {
    if (file.passengerOrdinal === null || !value.partyChanged) return [file];
    const ordinal = remappedTravelerOrdinal(file.passengerOrdinal, booking, candidate);
    return ordinal === null ? [] : [{ ...file, passengerOrdinal: ordinal }];
  });
  const summarize = (state: ReturnType<typeof evaluateBookingRequirements>) => ({
    slots: state.documentSlots, required: state.documentSlots.length,
    uploaded: state.documentSlots.filter((item) => item.fulfilledBy === "UPLOADED").length,
    waived: state.documentSlots.filter((item) => item.fulfilledBy === "WAIVED").length,
    outstanding: state.documentSlots.filter((item) => item.fulfilledBy === "OUTSTANDING").length, missing: state.missing });
  const beforeRequirements = summarize(evaluateBookingRequirements(booking, beforePolicy, documents, waivers));
  const afterRequirements = summarize(evaluateBookingRequirements({ ...candidate, partyRevision: booking.partyRevision + (value.partyChanged ? 1 : 0) }, afterPolicy, retainedDocuments, waivers));
  if (afterRequirements.missing.length) warnings.push("Requirements remain outstanding. This does not cancel the booking or prevent completion at its frozen service end.");
  const collections = await tx.bookingCustomerCollection.count({ where: { bookingId: booking.id } });
  if (collections) warnings.push("Actual collections exist. Expected collection changes do not adjust, reverse or replace immutable financial entries.");
  if (request.proposedQuote && value.quote && canonical(request.proposedQuote) !== canonical(json(value.quote)))
    blockers.push("The tour price changed after this request. Review a new amendment before approving.");

  const prices = (quote: typeof value.quote) => quote ? { finalUsdAmount: quote.finalUsdAmount, settlementAmount: quote.settlementAmount,
    settlementCurrencyCode: quote.settlementCurrencyCode, lines: quote.lines, fx: quote.fx } :
    { finalUsdAmount: snapshot.finalUsdAmount.toFixed(2), settlementAmount: snapshot.settlementAmount.minus(booking.cancelledEntitlementAmount).toFixed(2),
      settlementCurrencyCode: snapshot.settlementCurrencyCode, lines: oldDetails["lines"] ?? [], fx: { rateVersionId: snapshot.fxRateVersionId, unitsPerUsd: snapshot.unitsPerUsd.toFixed(8) } };
  const beforePrice = prices(null), afterPrice = prices(value.quote);
  const exceptionRules = await tx.productExceptionRule.findMany({ where: { productId: candidate.productId! }, orderBy: { id: "asc" } });
  const proposedExceptionPolicy = !value.quote ? oldDetails["exceptionPolicy"] ?? null : !value.timingChanged && oldDetails["exceptionPolicy"] ? oldDetails["exceptionPolicy"] :
    { serviceStartsAt: value.start.toISOString(), rules: exceptionRules.map((rule) => ({ kind: rule.kind, minimumHoursBeforeService: rule.minimumHoursBeforeService,
      chargeKind: rule.chargeKind, chargeValue: rule.chargeValue.toFixed(2), adultFeeUsd: rule.adultFeeUsd?.toFixed(2) ?? null,
      childFeeUsd: rule.childFeeUsd?.toFixed(2) ?? null, infantFeeUsd: rule.infantFeeUsd?.toFixed(2) ?? null })) };
  const collect = (row: typeof candidate) => ({ mode: row.customerCollectionMode,
    amount: row.customerCollectionMode === "FOURTH_PIRAMIDA" && row.expectedFpCollectionAmount !== null ? snapshot.finalUsdAmount.minus(snapshot.finalUsdAmount).plus(row.expectedFpCollectionAmount).toFixed(2) : null,
    currency: row.customerCollectionMode === "FOURTH_PIRAMIDA" ? row.customerCurrencyCode : null });
  const optionIds = [...new Set([...booking.selectedOptionChoiceIds, ...candidate.selectedOptionChoiceIds])];
  const options = optionIds.length ? await tx.productOptionChoice.findMany({ where: { id: { in: optionIds } }, select: { id: true, label: true } }) : [];
  const optionLabels = (ids: string[]) => ids.map((id) => options.find((item) => item.id === id)?.label ?? id).join(", ") || "None";
  const before = { passengers: { adults: booking.adultCount, children: booking.childCount, infants: booking.infantCount },
    product: { id: booking.productId, name: booking.product!.name }, serviceDate: booking.serviceDate!.toISOString().slice(0, 10), departureLocalTime: booking.departureLocalTime,
    timing: beforeTiming, language: beforeLanguage, price: beforePrice, collection: collect(booking), requirements: beforeRequirements, options: booking.selectedOptionChoiceIds, consumedExtras: booking.consumedOptionChoiceIds,
    exceptionPolicy: oldDetails["exceptionPolicy"] ?? null };
  const after = { passengers: { adults: candidate.adultCount, children: candidate.childCount, infants: candidate.infantCount },
    product: { id: candidate.productId, name: value.product!.name }, serviceDate: candidate.serviceDate!.toISOString().slice(0, 10), departureLocalTime: candidate.departureLocalTime,
    timing: afterTiming, language: afterLanguage, price: afterPrice, collection: collect(candidate), requirements: afterRequirements, options: candidate.selectedOptionChoiceIds, consumedExtras: candidate.consumedOptionChoiceIds,
    exceptionPolicy: proposedExceptionPolicy };
  const rows: { key: string; before: string; after: string; difference: string }[] = [];
  const add = (key: string, old: string | number | null, next: string | number | null, delta?: number | string) => rows.push({ key,
    before: old === null ? "Not applicable" : String(old), after: next === null ? "Not applicable" : String(next),
    difference: canonical(old) === canonical(next) ? "Unchanged" : delta === undefined ? "Changed" : String(delta) });
  add("product", before.product.name, after.product.name);
  add("adults", booking.adultCount, candidate.adultCount, candidate.adultCount - booking.adultCount);
  add("children", booking.childCount, candidate.childCount, candidate.childCount - booking.childCount);
  add("infants", booking.infantCount, candidate.infantCount, candidate.infantCount - booking.infantCount);
  const localTime = (instant: string, zone: string) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(instant));
  add("date", before.serviceDate, after.serviceDate); add("departure", localTime(beforeTiming.serviceStartsAt, beforeTiming.timeZone), localTime(afterTiming.serviceStartsAt, afterTiming.timeZone));
  add("start", beforeTiming.serviceStartsAt, afterTiming.serviceStartsAt); add("end", beforeTiming.serviceEndsAt, afterTiming.serviceEndsAt);
  add("timezone", beforeTiming.timeZone, afterTiming.timeZone); add("duration", beforeTiming.durationMinutes, afterTiming.durationMinutes);
  add("capacityUnits", currentCapacity.units, targetCapacity.units, targetCapacity.units - currentCapacity.units);
  const remaining = (state: typeof targetCapacity, projected: boolean) => state.state === "CLOSED" ? "Unavailable" : (projected ? state.remainingAfter : state.remainingBefore) ?? "Unlimited";
  add("currentSlot", `${before.product.name} · ${before.serviceDate} · ${booking.departureLocalTime ?? "Date only"}`, `${after.product.name} · ${after.serviceDate} · ${candidate.departureLocalTime ?? "Date only"}`);
  add("capacityMode", currentCapacity.mode, targetCapacity.mode);
  add("scheduleState", currentCapacity.state, targetCapacity.state);
  add("currentSlotCapacity", remaining(currentCapacity, false), sameSlot ? remaining(targetCapacity, true) : currentCapacity.state === "CLOSED" ? "Unavailable" :
    currentCapacity.limit === null ? "Unlimited" : currentCapacity.remainingBefore! + currentCapacity.units);
  add("targetCapacity", remaining(targetCapacity, false), remaining(targetCapacity, true));
  add("dailyCapacity", targetCapacity.dailyLimit === null ? "Unlimited" : targetCapacity.dailyRemainingBefore,
    targetCapacity.dailyLimit === null ? "Unlimited" : targetCapacity.dailyRemainingAfter);
  add("language", `${beforeLanguage.selected}: ${beforeLanguage.selectedAvailable ? "Available" : "Unavailable"}`,
    `${afterLanguage.selected}: ${afterLanguage.selectedAvailable ? "Available" : "Unavailable"}`);
  add("scheduledLanguages", beforeLanguage.required ? beforeLanguage.availableLanguages.join(", ") || "None" : "Not applicable",
    afterLanguage.required ? afterLanguage.availableLanguages.join(", ") || "None" : "Not applicable");
  add("options", optionLabels(booking.selectedOptionChoiceIds), optionLabels(candidate.selectedOptionChoiceIds));
  const beforeExtras = frozenExtraLines({ lines: beforePrice.lines }).filter(line => line.kind === "ADDON"),
    afterExtras = frozenExtraLines({ lines: afterPrice.lines }).filter(line => line.kind === "ADDON");
  const sumExtras = (lines: typeof beforeExtras) => lines.reduce((sum, line) => sum.plus(line.totalUsd), snapshot.finalUsdAmount.minus(snapshot.finalUsdAmount));
  add("addonTotal", `${sumExtras(beforeExtras).toFixed(2)} USD`, `${sumExtras(afterExtras).toFixed(2)} USD`, sumExtras(afterExtras).minus(sumExtras(beforeExtras)).toFixed(2));
  for (const id of [...new Set([...beforeExtras, ...afterExtras].map(line => line.choiceId ?? line.code))].sort()) {
    const old = beforeExtras.filter(line => (line.choiceId ?? line.code) === id), next = afterExtras.filter(line => (line.choiceId ?? line.code) === id);
    const show = (lines: typeof old) => lines.length ? lines.map(line => `${line.chargeUnit ?? ""} ${line.quantity} × ${line.amountUsd} USD = ${line.totalUsd} USD`.trim()).join(" · ") : "Not selected";
    add(`addon:${id}`, show(old), show(next));
  }
  add("consumedExtras", booking.consumedOptionChoiceIds.length, candidate.consumedOptionChoiceIds.length);
  add("b2bUsd", `${beforePrice.finalUsdAmount} USD`, `${afterPrice.finalUsdAmount} USD`, snapshot.finalUsdAmount.minus(snapshot.finalUsdAmount).plus(afterPrice.finalUsdAmount).minus(beforePrice.finalUsdAmount).toFixed(2));
  add("settlement", `${beforePrice.settlementAmount} ${beforePrice.settlementCurrencyCode}`, `${afterPrice.settlementAmount} ${afterPrice.settlementCurrencyCode}`,
    snapshot.settlementAmount.minus(snapshot.settlementAmount).plus(afterPrice.settlementAmount).minus(beforePrice.settlementAmount).toFixed(2));
  add("fx", `${beforePrice.fx.unitsPerUsd} (${beforePrice.fx.rateVersionId ?? "USD"})`, `${afterPrice.fx.unitsPerUsd} (${afterPrice.fx.rateVersionId ?? "USD"})`);
  add("cancellationPolicy", canonical(before.exceptionPolicy), canonical(after.exceptionPolicy));
  add("collector", before.collection.mode, after.collection.mode);
  add("expectedCollection", before.collection.amount ? `${before.collection.amount} ${before.collection.currency}` : null,
    after.collection.amount ? `${after.collection.amount} ${after.collection.currency}` : null);
  for (const key of ["pickupHotelName", "roomNumber", "leadGuestName", "leadGuestPhone", "partnerReference", "notes"] as const)
    if (key in value.changes) add(key, booking[key], candidate[key]);
  if ("passengers" in value.changes) {
    const previous = travelerChangeValues(booking.passengers, booking), proposed = travelerChangeValues(candidate.passengers, candidate);
    for (const key of new Set([...Object.keys(previous), ...Object.keys(proposed)])) {
      const old = previous[key] ?? null, next = proposed[key] ?? null;
      if (canonical(old) !== canonical(next)) add(key, old, next);
    }
  }
  if ("tagIds" in value.changes) {
    const tags = await tx.bookingTag.findMany({ where: { id: { in: [...new Set([...booking.tagIds, ...candidate.tagIds])] } }, select: { id: true, label: true } });
    const labels = (ids: string[]) => ids.map(id => tags.find(tag => tag.id === id)?.label ?? "Booking tag").sort().join(", ") || "None";
    add("tagIds", labels(booking.tagIds), labels(candidate.tagIds));
  }
  if ("customTags" in value.changes) add("customTags", [...booking.customTags].sort().join(", ") || "None", [...candidate.customTags].sort().join(", ") || "None");
  add("requiredDocs", beforeRequirements.required, afterRequirements.required, afterRequirements.required - beforeRequirements.required);
  add("uploadedDocs", beforeRequirements.uploaded, afterRequirements.uploaded); add("waivedDocs", beforeRequirements.waived, afterRequirements.waived);
  add("outstandingDocs", beforeRequirements.outstanding, afterRequirements.outstanding, afterRequirements.outstanding - beforeRequirements.outstanding);
  const facts = { bookingId: booking.id, amendmentId: request.id, bookingVersion: booking.version, requestedAt: request.requestedAt,
    proposedFields: request.proposedFields, timingChanged: value.timingChanged, allocationChanged: value.allocation, before, after, rows,
    capacity: { current: currentCapacity, target: targetCapacity, releasesCurrentSlot: !sameSlot && value.allocation,
      currentRemainingAfter: sameSlot ? targetCapacity.remainingAfter : currentCapacity.limit === null ? null : currentCapacity.remainingBefore! + currentCapacity.units },
    extraServiceLabels: Object.fromEntries([...beforeExtras, ...afterExtras].map(line => [line.choiceId ?? line.code, String(line["label"] ?? line.code)])),
    actualCollectionCount: collections, blockers, warnings, canApprove: blockers.length === 0 };
  return { ...facts, checkedAt: new Date().toISOString(), previewToken: createHash("sha256").update(canonical(facts)).digest("hex") };
}

export class BookingAmendmentService {
  async withdrawRequest(bookingId: string, requestId: string, scope: string, version: number, actorId: string) {
    return amendmentTransaction(async tx => {
      await lockBookingFinance(tx, bookingId);
      const locked = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM ${databaseSchemaSql}.bookings WHERE id=$1::uuid AND partner_company_id=$2::uuid FOR UPDATE`, bookingId, scope);
      if (!locked.length) throw new BookingAmendmentConflictError("The booking was not found.");
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include });
      const departure = bookingDeparture(booking);
      if (booking.version !== version) throw new BookingAmendmentConflictError("The confirmed booking changed. Review the latest booking before withdrawing this request.");
      if (booking.approvalStatus !== "CONFIRMED" || booking.exceptionStatus !== "NONE" || booking.completionStatus === "COMPLETED" || !departure || departure <= new Date())
        throw new BookingAmendmentConflictError("Confirmed booking edits stop when the tour time slot starts.");
      if (await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } })) throw new BookingAmendmentConflictError("Review the pending cancellation before editing this booking.");
      requireConfirmedCapacity(booking);
      const request = await tx.bookingAmendment.findFirst({ where: { id: requestId, bookingId, bookingVersion: version, status: "PENDING" } });
      if (!request) throw new BookingAmendmentConflictError("This request was updated or decided while you were editing. Review the latest request.");
      const result = await tx.bookingAmendment.update({ where: { id: requestId }, data: { status: "INVALIDATED", decidedById: actorId, decidedAt: new Date(),
        decisionReason: "Partner withdrew the requested changes; confirmed booking unchanged." } });
      const event = await tx.administrativeAuditEvent.create({ data: { actorId, partnerCompanyId: scope, category: "BOOKING", entityType: "BOOKING_AMENDMENT", entityId: requestId,
        action: "AMENDMENT_WITHDRAWN", detail: JSON.stringify({ before: { status: "PENDING" }, after: { status: "INVALIDATED" }, reason: result.decisionReason, bookingId, bookingVersion: version }) } });
      await notifyBookingEvent(tx, booking, event.id, "Booking amendment withdrawn", "ADMIN",
        `Partner withdrew requested changes for ${booking.officialReference ?? "booking"}. Confirmed booking remains unchanged.`);
      await closeWalletAmendment(tx, bookingId, requestId, actorId);
      return result;
    });
  }
  async revise(bookingId: string, requestId: string, scope: string, version: number, fields: AmendmentFields, actorId: string, reason?: string | null, previewToken?: string) {
    return amendmentTransaction(async tx => {
      await lockBookingFinance(tx, bookingId);
      const locked = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM ${databaseSchemaSql}.bookings WHERE id=$1::uuid AND partner_company_id=$2::uuid FOR UPDATE`, bookingId, scope);
      if (!locked.length) throw new BookingAmendmentConflictError("The booking was not found.");
      const previous = await tx.bookingAmendment.findFirst({ where: { id: requestId, bookingId, status: "PENDING" } });
      if (!previous) throw new BookingAmendmentConflictError("This request was updated or decided while you were editing. Your unsaved changes are retained; review the latest booking before saving again.");
      if (previous.bookingVersion !== version) throw new BookingAmendmentConflictError("The confirmed booking changed. Review the latest booking before revising this request.");
      await lockAmendmentInputs(tx, bookingId, fields.productId);
      const value = await prepare(tx, bookingId, scope, version, fields);
      requireConfirmedCapacity(value.booking);
      if (!previewToken || previewToken !== previewDigest(value, fields)) throw new BookingAmendmentConflictError("The booking preview changed. Review the current price and changes again.");
      const parsed = bookingAmendmentFields.parse(fields);
      const effectiveReason = resolveAmendmentReason(reason?.trim() || previous.requestReason, value.changes, fields.priceAdjustment, true);
      if (canonical(parsed) === canonical(previous.proposedFields) && canonical(value.quote ? json(value.quote) : null) === canonical(previous.proposedQuote) && effectiveReason === previous.requestReason) return previous;
      const superseded = await tx.bookingAmendment.updateMany({ where: { id: requestId, bookingId, status: "PENDING" },
        data: { status: "INVALIDATED", decidedById: actorId, decisionReason: "Replaced by the Partner's updated request; confirmed booking unchanged.", decidedAt: new Date() } });
      if (superseded.count !== 1) throw new BookingAmendmentConflictError("The amendment changed. Review the latest request.");
      const actor = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { name: true } });
      const replacement = await tx.bookingAmendment.create({ data: { bookingId, bookingVersion: version, proposedFields: json(parsed),
        ...(value.quote ? { proposedQuote: json(value.quote) } : {}), requestedById: actorId, requestedByName: actor.name, requestReason: effectiveReason } });
      await closeWalletAmendment(tx, bookingId, requestId, actorId);
      if (value.quote) await reserveWalletAmendment(tx, bookingId, replacement.id, value.quote.finalUsdAmount, actorId);
      await tx.booking.update({ where: { id: bookingId }, data: { updatedAt: new Date() } });
      await tx.administrativeAuditEvent.create({ data: { actorId, partnerCompanyId: scope, category: "BOOKING", entityType: "BOOKING_AMENDMENT", entityId: replacement.id,
        action: "AMENDMENT_REQUESTED", detail: JSON.stringify(recordedAmendmentChanges(value, fields)) } });
      const priorCandidate = bookingFieldChanges(value.booking, bookingAmendmentFields.parse(previous.proposedFields)).candidate;
      const revisionKeys = [...new Set([...Object.keys(previous.proposedFields as object), ...Object.keys(parsed)])];
      const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
      for (const key of revisionKeys) {
        before[key] = priorCandidate[key as keyof typeof priorCandidate]; after[key] = value.candidate[key as keyof typeof value.candidate];
      }
      for (const [record, counts] of [[before, priorCandidate], [after, value.candidate]] as const) if (Array.isArray(record["passengers"])) {
        record["passengers"] = record["passengers"].map((item: Record<string, unknown>) =>
          Object.fromEntries(["ordinal", "name", "ageYears"].filter(key => item[key] !== undefined).map(key => [key, item[key]])));
        for (const key of ["adultCount", "childCount", "infantCount"] as const) record[key] = counts[key];
      }
      await tx.administrativeAuditEvent.create({ data: { actorId, partnerCompanyId: scope, category: "BOOKING", entityType: "BOOKING_AMENDMENT", entityId: replacement.id,
        action: "AMENDMENT_REVISED", detail: JSON.stringify({ before, after, supersedesRequestId: previous.id, bookingId, bookingVersion: version }) } });
      await notifyBookingEvent(tx, value.booking, replacement.id, "Booking amendment updated", "ADMIN",
        { text: `${value.booking.officialReference ?? bookingId}: The Partner updated the pending amendment. Review the latest request before approving; the confirmed booking is unchanged.`,
          source: "{reference}: The Partner updated the pending amendment. Review the latest request before approving; the confirmed booking is unchanged.", values: { reference: value.booking.officialReference ?? bookingId } });
      return replacement;
    });
  }
  async impact(bookingId: string, requestId: string) {
    return database.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const request = await tx.bookingAmendment.findFirst({ where: { id: requestId, bookingId, status: "PENDING" } });
      if (!request) throw new BookingAmendmentConflictError("The booking change is no longer pending.");
      const value = await prepare(tx, bookingId, null, request.bookingVersion, bookingAmendmentFields.parse(request.proposedFields));
      return amendmentImpact(tx, value, request);
    }, { isolationLevel: "RepeatableRead", timeout: 15000 });
  }
  async preview(bookingId: string, scope: string | null, version: number, fields: AmendmentFields) {
    const value = await prepare(database, bookingId, scope, version, fields);
    return { quote: value.quote, currentAmount: value.snapshot.settlementAmount.minus(value.booking.cancelledEntitlementAmount).toFixed(2), serviceStartsAt: value.start, serviceEndsAt: value.end, previewToken: previewDigest(value, fields) };
  }
  async history(bookingId: string, scope: string | null): Promise<AmendmentHistoryRow[]>;
  async history(bookingId: string, scope: string | null, paging: { limit: number; cursor?: string }): Promise<{ items: AmendmentHistoryRow[]; pageSize: number; asOf: string; nextCursor: string | null }>;
  async history(bookingId: string, scope: string | null, paging?: { limit: number; cursor?: string }): Promise<AmendmentHistoryRow[] | { items: AmendmentHistoryRow[]; pageSize: number; asOf: string; nextCursor: string | null }> {
    if (paging && (!Number.isInteger(paging.limit) || paging.limit < 1 || paging.limit > 100)) throw new BookingHistoryInputError("Choose a valid history page size.");
    let boundary: z.infer<typeof historyCursor> | undefined;
    if (paging?.cursor) {
      try { boundary = historyCursor.parse(JSON.parse(Buffer.from(paging.cursor, "base64url").toString("utf8"))); }
      catch { throw new BookingHistoryInputError("The history cursor is invalid."); }
      if (boundary.bookingId !== bookingId || boundary.scope !== scope) throw new BookingHistoryInputError("The history cursor belongs to a different Booking or scope.");
    }
    const asOf = boundary?.asOf ?? new Date().toISOString(), limit = paging?.limit ?? 100;
    return database.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      if (!await tx.booking.findFirst({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) }, select: { id: true } })) throw new BookingAmendmentConflictError("The booking was not found.");
      const rows = await tx.bookingAmendment.findMany({ where: { bookingId, requestedAt: { lte: new Date(asOf) },
        ...(boundary ? { OR: [{ requestedAt: { lt: new Date(boundary.requestedAt) } }, { requestedAt: new Date(boundary.requestedAt), id: { lt: boundary.id } }] } : {}) },
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }], take: limit + (paging ? 1 : 0) });
      const page = rows.slice(0, limit), last = page.at(-1);
      const items = page;
      return paging ? { items, pageSize: limit, asOf, nextCursor: rows.length > limit && last ? Buffer.from(JSON.stringify({ bookingId, scope, asOf,
        requestedAt: last.requestedAt.toISOString(), id: last.id })).toString("base64url") : null } : items;
    }, { isolationLevel: "RepeatableRead", timeout: 15000 });
  }
  async request(bookingId: string, scope: string, version: number, fields: AmendmentFields, actorId: string, reason?: string | null, previewToken?: string) {
    return amendmentTransaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      const locked = await tx.booking.updateMany({ where: { id: bookingId, partnerCompanyId: scope }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new BookingAmendmentConflictError("The booking was not found.");
      const value = await prepare(tx, bookingId, scope, version, fields);
      requireConfirmedCapacity(value.booking);
      const effectiveReason = resolveAmendmentReason(reason, value.changes, fields.priceAdjustment, true);
      if (previewToken && previewToken !== previewDigest(value, fields)) throw new BookingAmendmentConflictError("The booking preview changed. Review the current price and changes again.");
      if (await tx.bookingAmendment.count({ where: { bookingId, status: "PENDING" } })) throw new BookingAmendmentConflictError("A booking change is already waiting for admin approval.");
      const actor = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { name: true } });

      const request = await tx.bookingAmendment.create({ data: {
        bookingId,
        bookingVersion: value.booking.version,
        proposedFields: json(fields),
        ...(value.quote ? { proposedQuote: json(value.quote) } : {}),
        requestedById: actorId,
        requestedByName: actor.name,
        requestReason: effectiveReason,
      } });
      if (value.quote) await reserveWalletAmendment(tx, bookingId, request.id, value.quote.finalUsdAmount, actorId);
      await tx.administrativeAuditEvent.create({ data: { actorId, partnerCompanyId: scope, category: "BOOKING",
        entityType: "BOOKING_AMENDMENT", entityId: request.id, action: "AMENDMENT_REQUESTED",
        detail: JSON.stringify(recordedAmendmentChanges(value, fields)) } });
      await notifyBookingEvent(tx, value.booking, request.id, "Booking change awaiting approval", "BOTH",
        `${value.booking.officialReference ?? value.booking.id}: Partner requested changes to booking details. Admin approval required.`);
      return request;
    });
  }
  async apply(bookingId: string, version: number, fields: AmendmentFields, actorId: string, reason?: string | null, requestId?: string, previewToken?: string, scope: string | null = null, impactToken?: string) {
    const res = await amendmentTransaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      const locked = await tx.booking.updateMany({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new BookingAmendmentConflictError("The booking was not found.");
      await lockAmendmentInputs(tx, bookingId, fields.productId);
      const value = await prepare(tx, bookingId, scope, version, fields);
      if (requestId || value.allocation) requireConfirmedCapacity(value.booking);
      if (!requestId && scope) {
        throw new BookingAmendmentConflictError("Partner booking changes require admin review.");
      }
      if (!requestId && await tx.bookingAmendment.count({ where: { bookingId, status: "PENDING" } })) {
        throw new BookingAmendmentConflictError("A booking change is currently waiting for admin approval. Please wait for the admin decision before making further edits.");
      }
      const effectiveReason = resolveAmendmentReason(reason, value.changes, fields.priceAdjustment, Boolean(scope));
      if (previewToken && previewToken !== previewDigest(value, fields)) throw new BookingAmendmentConflictError("The booking preview changed. Review the current price and changes again.");
      const request = requestId ? await tx.bookingAmendment.findFirst({ where: { id: requestId, bookingId, status: "PENDING" } }) : null;
      if (requestId && !request) throw new BookingAmendmentConflictError("The booking change is no longer pending.");
      if (request) {
        const impact = await amendmentImpact(tx, value, request);
        if (impactToken && impactToken !== impact.previewToken) throw new BookingAmendmentConflictError("The amendment impact changed. Refresh the impact preview and review it before approving.");
        if (!impact.canApprove) throw new BookingAmendmentConflictError(impact.blockers.join(" "));
      }
      if (request?.proposedQuote && value.quote && canonical(request.proposedQuote) !== canonical(json(value.quote)))
        throw new BookingAmendmentConflictError("The tour price changed after this request. Review a new amendment before approving.");
      if (value.allocation) {
        for (const id of [...new Set([value.booking.productId!, value.candidate.productId!])].sort()) await tx.product.update({ where: { id }, data: { updatedAt: new Date() } });
        if (value.booking.capacityReservation && ["HELD", "CONFIRMED"].includes(value.booking.capacityReservation.status)) {
          await capacity.transitionInTransaction(tx, bookingId, "RELEASED", actorId, "Reallocate capacity for an approved booking change");
        }
      }
      const affectsReadiness = Boolean(value.structural || ["pickupHotelName", "roomNumber", "adultCount", "childCount", "infantCount", "passengers"].some((key) => key in value.changes));
      const changed = await tx.booking.updateMany({ where: { id: bookingId, version, approvalStatus: "CONFIRMED", exceptionStatus: "NONE", completionStatus: { not: "COMPLETED" } },
        data: { ...value.changes,
          ...(["adultCount", "childCount", "infantCount"].some((key) => key in value.changes) ? { partyRevision: { increment: 1 } } : {}),
          ...(value.timingChanged ? { serviceStartsAt: value.start, serviceEndsAt: value.end, serviceTimingSource: "APPROVED_AMENDMENT" } : {}),
          approvalStatus: "CONFIRMED",
          updatedByUserId: actorId, version: { increment: 1 } } });
      if (!changed.count) throw new BookingAmendmentConflictError("The booking changed. Reload it.");
      if (["adultCount", "childCount", "infantCount"].some((key) => key in value.changes)) await remapTravelerDocuments(tx, value.booking, value.candidate, actorId);
      if (value.allocation) {
        await capacity.reserveInTransaction(tx, bookingId, actorId, value.candidate.requestedCapacityUnits, true, undefined, value.booking.productId === value.candidate.productId && value.booking.serviceDate?.getTime() === value.candidate.serviceDate?.getTime());
        await capacity.transitionInTransaction(tx, bookingId, "CONFIRMED", actorId);
      } else {
        const reservation = await tx.capacityReservation.findUnique({ where: { bookingId } });
        if (reservation && reservation.status === "HELD") {
          await capacity.transitionInTransaction(tx, bookingId, "CONFIRMED", actorId, "Amendment approved; confirmed capacity");
        }
      }
      if (value.quote) {
        const quote = value.quote;
        const oldDetails = value.snapshot.details as Record<string, unknown>;
        const updatedVoucher = await freezeVoucherContent(tx, value.candidate.productId!, value.candidate.selectedOptionChoiceIds, quote.lines);
        const customerInformation = value.booking.productId !== value.candidate.productId ?
          updatedVoucher :
          ("selectedOptionChoiceIds" in value.changes || "selectedOptionPassengerQuantities" in value.changes || value.partyChanged) && oldDetails["customerInformation"] ?
            { ...(oldDetails["customerInformation"] as object), extras: updatedVoucher.extras, extraServices: updatedVoucher.extraServices } :
            oldDetails["customerInformation"];
        const rules = await tx.productExceptionRule.findMany({ where: { productId: value.candidate.productId! } });
        const documentRequirements = await tx.productDocumentRequirement.findMany({ where: { productId: value.candidate.productId!, isActive: true, visibility: "PARTNER_AND_PLATFORM" }, select: { id: true, code: true, title: true, scope: true, isRequired: true, allowMultiple: true, allowedMimeTypes: true, maxSizeBytes: true, adultRequirement: true, childRequirement: true, infantRequirement: true } });
        await tx.booking.update({ where: { id: bookingId }, data: { cancelledEntitlementAmount: "0.00" } });
        await tx.bookingCommercialRevision.create({ data: { bookingId, bookingVersion: version + 1,
          baseUsdAmount: quote.baseUsdAmount, addonUsdAmount: quote.addonUsdAmount, discountUsdAmount: quote.discountUsdAmount, finalUsdAmount: quote.finalUsdAmount,
          settlementAmount: quote.settlementAmount, settlementCurrencyCode: quote.settlementCurrencyCode, unitsPerUsd: quote.fx.unitsPerUsd, fxRateVersionId: quote.fx.rateVersionId,
          adjustmentKind: quote.adjustment?.kind ?? null, adjustmentValue: quote.adjustment?.value ?? null, adjustmentUsdAmount: quote.adjustment?.adjustmentUsdAmount ?? "0.00", adjustmentReason: quote.adjustment?.reason ?? null,
          confirmedByUserId: actorId, details: json({ ...quote, customerInformation, requirements: value.booking.productId === value.candidate.productId && oldDetails["requirements"] ? oldDetails["requirements"] : { documents: documentRequirements, roomNumber: value.booking.businessRulesVersion >= 2 }, guestLanguageCode: value.candidate.guestLanguageCode,
            serviceTiming: !value.timingChanged ? oldDetails["serviceTiming"] ?? { serviceStartsAt: value.start.toISOString(), serviceEndsAt: value.end?.toISOString(), durationMinutes: value.end ? (value.end.getTime() - value.start.getTime()) / 60000 : null, timeZone: value.product.availabilityPolicy!.timeZone } : { serviceStartsAt: value.start.toISOString(), serviceEndsAt: value.end?.toISOString(), durationMinutes: value.product.durationMinutes, timeZone: value.product.availabilityPolicy!.timeZone },
            exceptionPolicy: !value.timingChanged && oldDetails["exceptionPolicy"] ? oldDetails["exceptionPolicy"] : { serviceStartsAt: value.start.toISOString(), rules: rules.map((rule) => ({ kind: rule.kind, minimumHoursBeforeService: rule.minimumHoursBeforeService, chargeKind: rule.chargeKind, chargeValue: rule.chargeValue.toFixed(2),
              adultFeeUsd: rule.adultFeeUsd?.toFixed(2) ?? null, childFeeUsd: rule.childFeeUsd?.toFixed(2) ?? null, infantFeeUsd: rule.infantFeeUsd?.toFixed(2) ?? null })) } }) } });
      }
      const recorded = recordedAmendmentChanges(value, fields);
      const event = await tx.bookingAdminCorrectionEvent.create({ data: { bookingId, actorId, reason: effectiveReason,
        before: recorded.before, after: { ...recorded.after, ...(request ? { appliedAmendmentId: request.id } : {}) } } });
      const result = request ? await tx.bookingAmendment.update({ where: { id: request.id }, data: { status: "APPLIED", decidedById: actorId, decisionReason: effectiveReason, decidedAt: new Date() } }) : event;
      if (request) await closeWalletAmendment(tx, bookingId, request.id, actorId, true);
      else { if (value.quote) { await reserveWalletAmendment(tx, bookingId, event.id, value.quote.finalUsdAmount, actorId); await closeWalletAmendment(tx, bookingId, event.id, actorId, true); } else await reconcileWalletBooking(tx, bookingId, actorId); }
      const pickupNotice = !scope ? adminPickupChangeNotification(value.booking.officialReference ?? value.booking.id,
        value.booking, value.changes) : null;
      const notification = await notifyBookingEvent(tx, value.booking, event.id, pickupNotice?.title ?? "Booking details updated", "BOTH", pickupNotice?.body);
      return { result: { ...result, partnerNotified: notification.partnerNotified }, affectsReadiness };
    });
    if (res.affectsReadiness) {
      await new BookingRequirementsService().processSafely(bookingId);
    }
    return res.result;
  }
  async decide(bookingId: string, requestId: string, actorId: string, approve: boolean, reason: string, impactToken?: string) {
    requireReason(reason);
    const request = await database.bookingAmendment.findFirst({ where: { id: requestId, bookingId, status: "PENDING" } });
    if (!request) throw new BookingAmendmentConflictError("The booking change is no longer pending.");
    if (approve) return this.apply(bookingId, request.bookingVersion, bookingAmendmentFields.parse(request.proposedFields), actorId, reason, requestId, undefined, null, impactToken);
    return amendmentTransaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      await tx.booking.updateMany({ where: { id: bookingId }, data: { updatedAt: new Date() } });
      const booking = await tx.booking.findUnique({ where: { id: bookingId }, include });
      if (!booking || booking.approvalStatus !== "CONFIRMED" || booking.exceptionStatus !== "NONE" || booking.completionStatus === "COMPLETED") {
        throw new BookingAmendmentConflictError("Only an active confirmed booking can receive an amendment decision.");
      }
      requireConfirmedCapacity(booking);
      const changed = await tx.bookingAmendment.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: "REJECTED", decidedById: actorId, decisionReason: reason.trim(), decidedAt: new Date() } });
      if (!changed.count) throw new BookingAmendmentConflictError("The booking change is no longer pending.");
      await closeWalletAmendment(tx, bookingId, requestId, actorId);

      const event = await tx.bookingAdminCorrectionEvent.create({ data: { bookingId, actorId, reason: reason.trim(),
        before: { amendmentId: requestId, status: "PENDING" }, after: { amendmentId: requestId, status: "REJECTED" } } });
      await notifyBookingEvent(tx, booking, event.id, "Booking change rejected", "BOTH",
        `Requested changes for ${booking.officialReference ?? "booking"} were rejected. Reason: ${reason.trim()}`);
      return tx.bookingAmendment.findUniqueOrThrow({ where: { id: requestId } });
    });
  }
}
