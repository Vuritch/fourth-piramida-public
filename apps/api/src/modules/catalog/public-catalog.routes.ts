import { catalogTourGallery } from "./tour-gallery.js";
import { formatPublicTrip, getPublicProductSelect, localizePublicTripLabels } from "./public-catalog-format.js";
import { browsePublicCatalog, publicBrowseSchema, publicLocaleSchema } from "./public-catalog-browse.js";
export { formatPublicTrip, getPublicProductSelect, publicProductSelect } from "./public-catalog-format.js";
import { Router } from "express";
import * as z from "zod";

import { database } from "../../database.js";
import { LocalizationService } from "../localization/localization.service.js";
import { effectiveCommercialSnapshot } from "../bookings/booking-commercial-snapshot.js";
import { verifyVoucherVerificationToken, maskTravelerName } from "../documents/voucher-token.js";
import { listReferencedTourPhotoCredits } from "./tour-photo-credits.js";

// Anonymous, read-only showcase of the public catalog for the marketing landing page.
// Only PUBLISHED products with PUBLIC partner access are listed, and only the global
// "from" price is exposed; partner-specific overrides never leave the partner catalog.
const querySchema = z.object({
  locale: publicLocaleSchema.optional(),
});
const listQuerySchema = querySchema.extend({
  paged: z.literal("1").optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  cursor: z.uuid().optional(),
});

export const publicCatalogRoutes = Router();
const localization = new LocalizationService();

publicCatalogRoutes.get("/photo-credits", async (_request, response, next) => {
  try {
    response.setHeader("cache-control", "public, no-cache");
    response.json({ data: await listReferencedTourPhotoCredits() });
  } catch (error) { next(error); }
});

publicCatalogRoutes.get("/browse", async (request, response, next) => {
  const parsed = publicBrowseSchema.safeParse(request.query);
  if (!parsed.success) { response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid catalog filters." }); return; }
  try {
    const { data, timing } = await browsePublicCatalog(parsed.data);
    response.setHeader("cache-control", "public, no-cache");
    response.setHeader("server-timing", `catalog_metadata;dur=${timing.metadataMs.toFixed(1)}, catalog_index;desc="${timing.cache}";dur=${timing.indexMs.toFixed(1)}`);
    response.json({ data });
  } catch (error) { next(error); }
});

// 1. List public trips
publicCatalogRoutes.get("/trips", async (request, response, next) => {
  const parsed = listQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid catalog filters." });
    return;
  }
  try {
    const { defaultLocale, locale } = await localization.metadata(parsed.data.locale ?? null, null);
    const { limit, cursor, paged } = parsed.data;

    const products = await database.product.findMany({
      where: { status: "PUBLISHED", partnerAccessMode: "PUBLIC", category: { isActive: true } },
      select: getPublicProductSelect(new Date()),
      orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
      take: limit + (paged ? 1 : 0),
      ...(paged && cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const items = products.slice(0, limit);
    const trips = await localizePublicTripLabels(items.map(product => formatPublicTrip(product, locale, defaultLocale)), locale);

    response.setHeader("cache-control", "public, max-age=60");
    response.json({ data: paged ? {
      items: trips,
      nextCursor: products.length > limit ? items.at(-1)?.id ?? null : null,
    } : trips });
  } catch (error) {
    next(error);
  }
});

// 2. Fetch specific trip by code (resolves PUBLIC-01)
publicCatalogRoutes.get("/trips/:code", async (request, response, next) => {
  const rawCode = request.params["code"];
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  if (!code) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "Trip code is required." });
    return;
  }
  const parsed = querySchema.safeParse(request.query);
  try {
    const { defaultLocale, locale } = await localization.metadata(parsed.success ? parsed.data.locale ?? null : null, null);

    const product = await database.product.findFirst({
      where: { code, status: "PUBLISHED", partnerAccessMode: "PUBLIC", category: { isActive: true } },
      select: getPublicProductSelect(new Date()),
    });

    if (!product) {
      response.status(404).json({ error: "TRIP_NOT_FOUND", message: "Trip not found." });
      return;
    }

    response.setHeader("cache-control", "public, max-age=60");
    const [[trip], gallery] = await Promise.all([
      localizePublicTripLabels([formatPublicTrip(product, locale, defaultLocale)], locale),
      catalogTourGallery({ id: product.id, status: "PUBLISHED", partnerAccessMode: "PUBLIC", category: { isActive: true } }, locale),
    ]);
    response.json({ data: { ...trip, gallery } });
  } catch (error) {
    next(error);
  }
});

// 3. Verify Voucher (resolves DOC-01)
publicCatalogRoutes.get("/verify-voucher", async (request, response, next) => {
  try {
    const ref = typeof request.query["ref"] === "string" ? request.query["ref"].trim() : "";
    const token = typeof request.query["token"] === "string" ? request.query["token"].trim() : "";
    if (!ref) {
      response.status(400).json({ error: "MISSING_REF", message: "Booking reference is required." });
      return;
    }
    const booking = await database.booking.findFirst({
      where: { officialReference: ref },
      select: {
        id: true,
        officialReference: true,
        approvalStatus: true,
        completionStatus: true,
        exceptionStatus: true,
        serviceDate: true,
        departureLocalTime: true,
        serviceStartsAt: true,
        serviceEndsAt: true,
        adultCount: true,
        childCount: true,
        infantCount: true,
        leadGuestName: true,
        pickupHotelName: true,
        roomNumber: true,
        pickupLocalTime: true,
        pickupPartnerNote: true,
        pickupAssignedAt: true,
        pickupNeedsReconfirmation: true,
        passengers: true,
        createdAt: true,
        commercialSnapshot: { select: { details: true } },
        commercialRevisions: {
          orderBy: { bookingVersion: "desc" as const },
          take: 1,
          select: { details: true, bookingVersion: true },
        },
        product: {
          select: {
            id: true,
            name: true,
            code: true,
            serviceLocation: true,
            durationMinutes: true,
          },
        },
        partnerCompany: {
          select: {
            displayName: true,
            legalName: true,
            contactPhone: true,
          },
        },
      },
    });

    if (!booking) {
      response.status(404).json({ error: "VOUCHER_NOT_FOUND", message: "No official booking found with this reference." });
      return;
    }

    const isCancelled = booking.exceptionStatus === "CANCELLED" || booking.exceptionStatus === "NO_SHOW" || booking.approvalStatus === "REJECTED";
    const isCompleted = booking.completionStatus === "COMPLETED";
    const isConfirmed = booking.approvalStatus === "CONFIRMED";

    const status = isCancelled ? "CANCELLED" : isCompleted ? "COMPLETED" : isConfirmed ? "CONFIRMED" : "PENDING";
    // AG-02: Only active confirmed bookings grant permission to travel
    const valid = isConfirmed && !isCancelled && !isCompleted;

    // AG-01 / AGC-01 / AGC-02: Cryptographic possession token check
    const hasPossessionProof = Boolean(booking.officialReference && verifyVoucherVerificationToken(token, booking.id, booking.officialReference));

    // AG-09 / AGC-05: Use frozen confirmed tour information and timing from effective commercial snapshot
    const snapshot = effectiveCommercialSnapshot(booking);
    const details = snapshot?.details && typeof snapshot.details === "object" ? (snapshot.details as Record<string, unknown>) : null;
    const customerInfo = details?.["customerInformation"] && typeof details["customerInformation"] === "object" ? (details["customerInformation"] as Record<string, unknown>) : null;
    const timing = details?.["serviceTiming"] && typeof details["serviceTiming"] === "object" ? (details["serviceTiming"] as Record<string, unknown>) : null;
    const tourName = (typeof customerInfo?.["title"] === "string" && customerInfo["title"].trim()) || booking.product?.name || "Tour Experience";
    const serviceLocation = (typeof customerInfo?.["location"] === "string" && customerInfo["location"].trim()) || booking.product?.serviceLocation || "Egypt";

    // Duration: prefer frozen timing from commercial snapshot; fallback to live product duration
    const frozenDuration = typeof timing?.["durationMinutes"] === "number" ? timing["durationMinutes"] : null;
    const durationMinutes = frozenDuration ?? booking.product?.durationMinutes ?? null;

    // Departure time: use departureLocalTime, or format serviceStartsAt with snapshot timeZone (default Africa/Cairo)
    let departureTime = booking.departureLocalTime ?? null;
    if (!departureTime && booking.serviceStartsAt) {
      let timeZone = typeof timing?.["timeZone"] === "string" && timing["timeZone"].trim() ? timing["timeZone"].trim() : "Africa/Cairo";
      try { new Intl.DateTimeFormat("en-GB", { timeZone }).format(); } catch { timeZone = "Africa/Cairo"; }
      departureTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(booking.serviceStartsAt);
    }

    // AGC-01: Full passenger manifest and ages are only disclosed with cryptographic possession proof
    const rawPassengers = Array.isArray(booking.passengers) ? (booking.passengers as Record<string, unknown>[]) : [];
    const passengers: { name: string; ageGroup?: string }[] = [];
    if (hasPossessionProof) {
      for (const p of rawPassengers) {
        if (!p || typeof p !== "object") continue;
        const rawName = typeof p["name"] === "string" ? p["name"].trim() : "";
        if (!rawName) continue;
        const ageGroup = typeof p["ageGroup"] === "string" ? p["ageGroup"].trim() : typeof p["ageYears"] === "number" ? `${p["ageYears"]} yrs` : undefined;
        if (ageGroup) {
          passengers.push({ name: rawName, ageGroup });
        } else {
          passengers.push({ name: rawName });
        }
      }
    }

    const pickupArranged = Boolean(
      (booking.pickupAssignedAt || (booking.pickupLocalTime && booking.pickupHotelName)) &&
      !booking.pickupNeedsReconfirmation
    );
    const rawLeadName = booking.leadGuestName ? booking.leadGuestName : "Guest";
    const displayLeadName = hasPossessionProof ? rawLeadName : maskTravelerName(rawLeadName);

    response.setHeader("cache-control", "no-store");
    response.json({
      data: {
        valid,
        status,
        officialReference: booking.officialReference,
        tourName,
        tourCode: booking.product?.code ?? null,
        serviceLocation,
        serviceDate: booking.serviceDate ? booking.serviceDate.toISOString().slice(0, 10) : null,
        departureTime,
        durationMinutes,
        pickupArranged,
        pickupLocation: hasPossessionProof ? booking.pickupHotelName : null,
        roomNumber: hasPossessionProof ? booking.roomNumber : null,
        pickupTime: hasPossessionProof ? booking.pickupLocalTime : null,
        pickupNote: hasPossessionProof ? booking.pickupPartnerNote : null,
        pickupAssignedAt: booking.pickupAssignedAt ? booking.pickupAssignedAt.toISOString() : null,
        leadGuestName: displayLeadName,
        guestCount: (booking.adultCount || 0) + (booking.childCount || 0) + (booking.infantCount || 0),
        adultCount: booking.adultCount || 0,
        childCount: booking.childCount || 0,
        infantCount: booking.infantCount || 0,
        passengers,
        agency: booking.partnerCompany?.displayName || booking.partnerCompany?.legalName || "Authorized Partner",
        agencyPhone: hasPossessionProof ? (booking.partnerCompany?.contactPhone ?? null) : null,
        issuedAt: booking.createdAt,
        hasPossessionProof,
      },
    });
  } catch (error) {
    next(error);
  }
});
