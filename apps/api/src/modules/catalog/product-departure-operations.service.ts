import { lockAllPartnerFinance } from "../wallet/wallet-core.js";
import { releaseWalletBooking } from "../wallet/wallet-booking.js";
import { randomUUID, createHash } from "node:crypto";
import { database } from "../../database.js";
import { collectionFxInclude, settlementCollections } from "../finance/collection-fx.service.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";
import { BookingCapacityService } from "../bookings/booking-capacity.service.js";
import { notifyBookingEvent } from "../bookings/booking-notifications.js";
import { partnerCanBookProduct } from "./product-partner-access.js";
import { validateBookingGuide } from "./guide.service.js";
import { localDateTimeToUtc, ProductAvailabilityService } from "./product-availability.service.js";
import { PrismaProductAvailabilityRepository } from "./prisma-product-availability.repository.js";
import { minor, money } from "../bookings/booking-cancellation-policy.js";
import { BookingExceptionService } from "../bookings/booking-exception.service.js";
import { bookingDeparture } from "../bookings/booking-edit-window.js";
import { invalidatePendingAmendments } from "../bookings/booking-amendment-state.js";
const exceptions = new BookingExceptionService();

function asDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export class DepartureOperationsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DepartureOperationsError";
  }
}

const capacityService = new BookingCapacityService();
const token = (rows: { id: string; version: number }[]) => createHash("sha256").update(JSON.stringify(rows.map(({ id, version }) => [id, version]).sort())).digest("hex");

export class ProductDepartureOperationsService {
  async cancelPreflight(productId: string, serviceDate: string, localTime: string | null) {
    const product = await database.product.findUnique({
      where: { id: productId },
      include: { availabilityPolicy: true },
    });
    if (!product) throw new DepartureOperationsError("The product was not found.");

    const bookings = await database.booking.findMany({
      where: {
        productId,
        serviceDate: asDate(serviceDate),
        ...(localTime !== null ? { OR: [{ departureLocalTime: localTime }, ...(localTime === product.availabilityPolicy?.localStartTime ? [{ departureLocalTime: null }] : [])] } : {}),
        approvalStatus: { in: ["CONFIRMED", "SUBMITTED", "UNDER_REVIEW", "RESUBMITTED", "CHANGES_REQUESTED"] },
        completionStatus: { not: "COMPLETED" },
        exceptionStatus: "NONE",
      },
      include: {
        partnerCompany: { select: { id: true, legalName: true } },
        commercialSnapshot: true,
        commercialRevisions: latestCommercialRevision,
        customerCollections: { include: collectionFxInclude },
        guideAssignment: { include: { guide: { select: { name: true } } } },
      },
      orderBy: { createdAt: "asc" },
    });

    const confirmed = bookings.filter((b) => b.approvalStatus === "CONFIRMED");
    const pending = bookings.filter((b) => b.approvalStatus !== "CONFIRMED");
    const financeBlockers = bookings.filter((b) => b.financialPostedAt !== null).map((b) => ({
      bookingId: b.id, reference: b.officialReference ?? b.id,
      reason: "Posted finance requires an audited correction before the tour time slot cancellation.",
    }));

    let totalPassengers = 0;
    let adultCount = 0;
    let childCount = 0;
    let infantCount = 0;
    const languages = new Map<string, number>();
    const guides = new Map<string, string>();

    const exposure = new Map<string, { entitlementMinor: bigint; fpCollectedMinor: bigint }>();
    const missingConversionIds: string[] = [];

    for (const b of confirmed) {
      adultCount += b.adultCount;
      childCount += b.childCount;
      infantCount += b.infantCount;
      totalPassengers += b.adultCount + b.childCount + b.infantCount;

      const lang = b.guestLanguageCode ?? "und";
      languages.set(lang, (languages.get(lang) ?? 0) + 1);

      if (b.guideAssignment) {
        guides.set(b.guideAssignment.guide.name, b.guideAssignment.languageCode);
      }

      const snapshot = effectiveCommercialSnapshot(b);
      if (snapshot) {
        const currency = snapshot.settlementCurrencyCode.trim();
        const amounts = exposure.get(currency) ?? { entitlementMinor: 0n, fpCollectedMinor: 0n };
        amounts.entitlementMinor += minor(snapshot.settlementAmount) - minor(b.cancelledEntitlementAmount);
        const customerCurrency = b.customerCurrencyCode?.trim() ?? currency;
        const converted = settlementCollections(b.customerCollections, customerCurrency, currency);
        amounts.fpCollectedMinor += converted.fpSettlementMinor;
        missingConversionIds.push(...converted.missingConversionIds);
        exposure.set(currency, amounts);
      }
    }
    const byCurrency = [...exposure.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currencyCode, amounts]) => ({
      currencyCode, totalConfirmedEntitlement: money(amounts.entitlementMinor),
      fpCollectionsToRefundOrCredit: money(amounts.fpCollectedMinor),
    }));
    const singleCurrency = byCurrency.length <= 1 ? byCurrency[0] ?? {
      currencyCode: "USD", totalConfirmedEntitlement: "0.00", fpCollectionsToRefundOrCredit: "0.00",
    } : null;

    return {
      productId,
      serviceDate,
      localTime,
      previewToken: token(bookings),
      canCancel: financeBlockers.length === 0,
      financeBlockers,
      totalBookingsCount: bookings.length,
      confirmedBookingsCount: confirmed.length,
      pendingBookingsCount: pending.length,
      affectedPassengersCount: totalPassengers,
      adultCount,
      childCount,
      infantCount,
      languages: Object.fromEntries(languages.entries()),
      guides: Object.fromEntries(guides.entries()),
      financialExposure: {
        partnerCancellationFee: "0.00",
        currencyCode: singleCurrency?.currencyCode ?? null,
        totalConfirmedEntitlement: singleCurrency?.totalConfirmedEntitlement ?? null,
        fpCollectionsToRefundOrCredit: singleCurrency?.fpCollectionsToRefundOrCredit ?? null,
        byCurrency,
        missingConversionCount: missingConversionIds.length,
      },
      bookings: bookings.map((b) => ({
        id: b.id,
        reference: b.officialReference ?? b.id,
        partnerCompanyName: b.partnerCompany.legalName,
        approvalStatus: b.approvalStatus,
        adultCount: b.adultCount,
        childCount: b.childCount,
        infantCount: b.infantCount,
        guestLanguageCode: b.guestLanguageCode,
        guideName: b.guideAssignment?.guide.name ?? null,
      })),
    };
  }

  async cancelDeparture(productId: string, serviceDate: string, localTime: string | null, reason: string, actorId: string, previewToken?: string) {
    if (reason.trim().length < 5 || reason.trim().length > 500) {
      throw new DepartureOperationsError("A cancellation reason between 5 and 500 characters is required.");
    }

    const result = await database.$transaction(async (tx) => {
      await lockAllPartnerFinance(tx);
      const product = await tx.product.findUnique({
        where: { id: productId },
        include: { availabilityPolicy: true },
      });
      if (!product || !product.availabilityPolicy) {
        throw new DepartureOperationsError("The product or availability policy was not found.");
      }

      await tx.product.update({ where: { id: productId }, data: { updatedAt: new Date() } });

      // Mark departure exception or date override
      if (localTime !== null && product.availabilityPolicy.serviceMode === "SCHEDULED") {
        await tx.productDepartureException.upsert({
          where: {
            productId_serviceDate_localTime: {
              productId,
              serviceDate: asDate(serviceDate),
              localTime,
            },
          },
          create: {
            productId,
            serviceDate: asDate(serviceDate),
            localTime,
            state: "CANCELLED",
            reason: reason.trim(),
          },
          update: {
            state: "CANCELLED",
            reason: reason.trim(),
          },
        });
      } else {
        await tx.productDateOverride.upsert({
          where: {
            productId_serviceDate: {
              productId,
              serviceDate: asDate(serviceDate),
            },
          },
          create: {
            productId,
            serviceDate: asDate(serviceDate),
            state: "CANCELLED",
            reason: reason.trim(),
          },
          update: {
            state: "CANCELLED",
            reason: reason.trim(),
          },
        });
      }

      // Lock product row to serialize with bookings
      await tx.product.update({
        where: { id: productId },
        data: { updatedAt: new Date() },
      });

      const bookings = await tx.booking.findMany({
        where: {
          productId,
          serviceDate: asDate(serviceDate),
          ...(localTime !== null ? { OR: [{ departureLocalTime: localTime }, ...(localTime === product.availabilityPolicy.localStartTime ? [{ departureLocalTime: null }] : [])] } : {}),
          approvalStatus: { in: ["CONFIRMED", "SUBMITTED", "UNDER_REVIEW", "RESUBMITTED", "CHANGES_REQUESTED"] },
          completionStatus: { not: "COMPLETED" },
          exceptionStatus: "NONE",
        },
        include: {
          partnerCompany: { select: { id: true, legalName: true } },
          commercialSnapshot: true,
          commercialRevisions: latestCommercialRevision,
          customerCollections: { include: collectionFxInclude },
          capacityReservation: true,
        },
      });

      const now = new Date();
      if (previewToken && previewToken !== token(bookings)) throw new DepartureOperationsError("Affected bookings changed. Review the cancellation preview again.");
      let affectedPassengers = 0;

      for (const booking of bookings) {
        await tx.booking.update({ where: { id: booking.id }, data: { updatedAt: now } });
        if (booking.financialPostedAt) throw new DepartureOperationsError("A posted booking needs an audited finance correction before cancelling its tour time slot.");
        await invalidatePendingAmendments(tx, booking.id, actorId,
          "Pending amendment closed because Platform Admin cancelled the tour time slot.", now);
        await tx.bookingExceptionCase.updateMany({ where: { bookingId: booking.id, status: "PENDING" }, data: {
          status: "REJECTED", decidedAt: now, decidedById: actorId, decisionReason: "Superseded by admin tour time slot cancellation with zero partner fee." } });
        affectedPassengers += booking.adultCount + booking.childCount + booking.infantCount;

        if (booking.approvalStatus === "CONFIRMED") {
          // Release capacity
          if (booking.capacityReservation && ["HELD", "CONFIRMED"].includes(booking.capacityReservation.status)) {
            await capacityService.transitionInTransaction(
              tx,
              booking.id,
              "RELEASED",
              actorId,
              `Tour Time Slot cancelled by Platform Admin: ${reason.trim()}`
            );
          }

          const snapshot = effectiveCommercialSnapshot(booking);
          const currency = snapshot?.settlementCurrencyCode.trim() ?? "USD";
          const customerCurrency = booking.customerCurrencyCode?.trim() ?? currency;

          // Create exception case with 0 fee (FREE / Admin Departure Cancellation)
          const exceptionCase = await tx.bookingExceptionCase.create({
            data: {
              bookingId: booking.id,
              kind: "CANCELLATION",
              status: "WAIVED",
              requestNote: `Tour Time Slot cancelled by Platform Admin: ${reason.trim()}`,
              proposedAmount: "0.00",
              finalAmount: "0.00",
              currencyCode: currency,
              policySnapshot: {
                reason: reason.trim(),
                serviceDate,
                localTime,
                adminCancelledDeparture: true,
              },
              automatic: true,
              decidedById: actorId,
              decidedAt: now,
              decisionReason: `Tour Time Slot cancelled by Platform Admin: ${reason.trim()}`,
              decisionDetails: {
                mode: "FREE",
                adminCancelledDeparture: true,
                reason: reason.trim(),
              },
              affectedAdultCount: booking.adultCount,
              affectedChildCount: booking.childCount,
              affectedInfantCount: booking.infantCount,
              affectedEntitlementAmount: "0.00",
              requestedById: actorId,
              requestedAt: now,
            },
          });

          // Finance uses the existing immutable cancellation posting flow after the operational transaction commits.
          const converted = settlementCollections(booking.customerCollections, customerCurrency, currency);

          await tx.booking.update({
            where: { id: booking.id },
            data: {
              exceptionStatus: "CANCELLED",
              completionStatus: "NOT_READY",
              financialPostedAt: null,
              updatedByUserId: actorId,
              version: { increment: 1 },
            },
          });

          const audit = await tx.administrativeAuditEvent.create({
            data: {
              id: randomUUID(),
              actorId,
              category: "BOOKING",
              entityType: "BOOKING",
              entityId: booking.id,
              action: "DEPARTURE_CANCELLED_BOOKING_CANCELLED",
              detail: JSON.stringify({
                serviceDate,
                localTime,
                reason: reason.trim(),
                caseId: exceptionCase.id,
                fpCreditMinor: converted.fpSettlementMinor.toString(),
              }),
            },
          });

          await notifyBookingEvent(
            tx,
            booking,
            audit.id,
            "Tour Time Slot cancelled by Platform Admin",
            "BOTH"
          );
        } else {
          await releaseWalletBooking(tx, booking.id, actorId, "Tour Time Slot cancelled before booking confirmation");
          // Pending bookings: release capacity and withdraw
          if (booking.capacityReservation && ["HELD", "CONFIRMED"].includes(booking.capacityReservation.status)) {
            await capacityService.transitionInTransaction(
              tx,
              booking.id,
              "RELEASED",
              actorId,
              `Tour Time Slot cancelled by Platform Admin: ${reason.trim()}`
            );
          }

          await tx.booking.update({
            where: { id: booking.id },
            data: {
              approvalStatus: "WITHDRAWN",
              completionStatus: "NOT_READY",
              updatedByUserId: actorId,
              version: { increment: 1 },
            },
          });

          const audit = await tx.administrativeAuditEvent.create({
            data: {
              id: randomUUID(),
              actorId,
              category: "BOOKING",
              entityType: "BOOKING",
              entityId: booking.id,
              action: "DEPARTURE_CANCELLED_BOOKING_WITHDRAWN",
              detail: JSON.stringify({
                serviceDate,
                localTime,
                reason: reason.trim(),
              }),
            },
          });

          await notifyBookingEvent(
            tx,
            booking,
            audit.id,
            "Booking withdrawn due to tour time slot cancellation",
            "BOTH"
          );
        }
      }

      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          category: "CATALOG",
          entityType: "PRODUCT",
          entityId: productId,
          action: "DEPARTURE_CANCELLED",
          detail: JSON.stringify({
            serviceDate,
            localTime,
            reason: reason.trim(),
            affectedBookingsCount: bookings.length,
            affectedPassengersCount: affectedPassengers,
          }),
        },
      });

      return {
        productId,
        serviceDate,
        localTime,
        affectedBookingsCount: bookings.length,
        affectedPassengersCount: affectedPassengers,
        cancelledBookingIds: bookings.filter((booking) => booking.approvalStatus === "CONFIRMED").map((booking) => booking.id),
      };
    }, { isolationLevel: "Serializable", timeout: 20000 });
    let financePendingCount = 0;
    for (const id of result.cancelledBookingIds) {
      try { await exceptions.postAutomaticCancellation(id); } catch { financePendingCount++; }
    }
    return { ...result, financePendingCount };
  }

  async movePreflight(productId: string, fromDate: string, fromTime: string | null, toDate: string, toTime: string | null) {
    const product = await database.product.findUnique({
      where: { id: productId },
      include: { availabilityPolicy: true },
    });
    if (!product || !product.availabilityPolicy) {
      throw new DepartureOperationsError("The product or availability policy was not found.");
    }

    const bookings = await database.booking.findMany({
      where: {
        productId,
        serviceDate: asDate(fromDate),
        ...(fromTime !== null ? { OR: [{ departureLocalTime: fromTime }, ...(fromTime === product.availabilityPolicy.localStartTime ? [{ departureLocalTime: null }] : [])] } : {}),
        approvalStatus: "CONFIRMED",
        completionStatus: { not: "COMPLETED" },
        exceptionStatus: "NONE",
      },
      include: {
        partnerCompany: { select: { id: true, legalName: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    const issues: string[] = [];
    let totalPassengers = 0;
    for (const b of bookings) {
      if (b.financialPostedAt || !bookingDeparture({ ...b, product }) || bookingDeparture({ ...b, product })! <= new Date()) issues.push(`Booking ${b.officialReference ?? b.id} has started or has posted finances.`);
      totalPassengers += b.adultCount + b.childCount + b.infantCount;
    }

    // Check target availability window
    const availabilityRepo = new PrismaProductAvailabilityRepository();
    const availabilityService = new ProductAvailabilityService(availabilityRepo);
    let targetWindow;
    try {
      targetWindow = await availabilityService.preview(productId, toDate, new Date(), true);
    } catch (err) {
      issues.push(`Target date availability check failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    if (targetWindow) {
      const mode = product.availabilityPolicy.capacityMode;
      const units = (booking: typeof bookings[number]) => mode === "UNLIMITED" || mode === "GUESTS" ? booking.adultCount + booking.childCount + booking.infantCount : mode === "GROUPS" ? 1 : booking.requestedCapacityUnits ?? 1;
      const required = bookings.reduce((sum, booking) => sum + units(booking), 0);
      const dayLimit = targetWindow.capacityLimit;
      if (dayLimit !== null) {
        const day = await capacityService.usage(productId, toDate, undefined, dayLimit, mode);
        const released = fromDate === toDate ? required : 0;
        if (required > (day.remaining ?? 0) + released) issues.push(`Insufficient capacity on target day: requires ${required} places, only ${(day.remaining ?? 0) + released} remaining.`);
      }
      if (targetWindow.state === "CLOSED") {
        issues.push(`Target service date ${toDate} is closed for bookings (${targetWindow.reasons.join(", ")})`);
      } else if (product.availabilityPolicy.serviceMode === "SCHEDULED" && toTime === null) {
        issues.push("Choose an available target tour time slot.");
      } else if (product.availabilityPolicy.serviceMode === "SCHEDULED" && toTime !== null) {
        const dep = targetWindow.departures.find((d) => d.localTime === toTime);
        if (!dep) {
          issues.push(`Tour Time Slot ${toTime} does not exist or is not available on target date ${toDate}`);
        } else if (dep.capacityLimit !== null) {
          const usage = await capacityService.usage(productId, toDate, toTime, dep.capacityLimit, mode);
          const released = fromDate === toDate ? bookings.filter((booking) => booking.departureLocalTime === toTime).reduce((sum, booking) => sum + units(booking), 0) : 0;
          if (usage.remaining !== null && required > usage.remaining + released) {
            issues.push(`Insufficient capacity on target tour time slot: requires ${required} places, only ${usage.remaining + released} remaining.`);
          }
        }
      }
    }

    // Check partner access and guide language for each booking
    for (const b of bookings) {
      const access = await partnerCanBookProduct(productId, b.partnerCompanyId, asDate(toDate));
      if (!access) {
        issues.push(`Partner ${b.partnerCompany.legalName} (booking ${b.officialReference ?? b.id}) does not have access on ${toDate}`);
      }
      try {
        await validateBookingGuide(
          database,
          {
            id: b.id,
            productId,
            serviceDate: asDate(toDate),
            departureLocalTime: toTime,
            guestLanguageCode: b.guestLanguageCode,
            adultCount: b.adultCount,
            childCount: b.childCount,
            infantCount: b.infantCount,
          },
          product.availabilityPolicy.localStartTime
        );
      } catch (err) {
        issues.push(`Guide language check for booking ${b.officialReference ?? b.id} (${b.guestLanguageCode}): ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return {
      productId,
      fromDate,
      fromTime,
      toDate,
      toTime,
      previewToken: token(bookings),
      affectedBookingsCount: bookings.length,
      affectedPassengersCount: totalPassengers,
      canMove: issues.length === 0,
      issues,
      bookings: bookings.map((b) => ({
        id: b.id,
        reference: b.officialReference ?? b.id,
        partnerCompanyName: b.partnerCompany.legalName,
        adultCount: b.adultCount,
        childCount: b.childCount,
        infantCount: b.infantCount,
        guestLanguageCode: b.guestLanguageCode,
      })),
    };
  }

  async moveDeparture(productId: string, fromDate: string, fromTime: string | null, toDate: string, toTime: string | null, reason: string, actorId: string, previewToken?: string) {
    if (reason.trim().length < 5 || reason.trim().length > 500) {
      throw new DepartureOperationsError("A move reason between 5 and 500 characters is required.");
    }

    const preflight = await this.movePreflight(productId, fromDate, fromTime, toDate, toTime);
    if (!preflight.canMove) {
      throw new DepartureOperationsError(`Cannot move bookings: ${preflight.issues.join("; ")}`);
    }

    return database.$transaction(async (tx) => {
      await lockAllPartnerFinance(tx);
      const product = await tx.product.findUniqueOrThrow({
        where: { id: productId },
        include: { availabilityPolicy: true },
      });
      const policy = product.availabilityPolicy!;

      // Lock product
      await tx.product.update({ where: { id: productId }, data: { updatedAt: new Date() } });

      const bookings = await tx.booking.findMany({
        where: {
          productId,
          serviceDate: asDate(fromDate),
          ...(fromTime !== null ? { OR: [{ departureLocalTime: fromTime }, ...(fromTime === policy.localStartTime ? [{ departureLocalTime: null }] : [])] } : {}),
          approvalStatus: "CONFIRMED",
          completionStatus: { not: "COMPLETED" },
          exceptionStatus: "NONE",
        },
        include: {
          commercialSnapshot: true,
          commercialRevisions: latestCommercialRevision,
          capacityReservation: true,
        },
      });

      const startUtc = localDateTimeToUtc(
        toDate,
        toTime ?? policy.localStartTime,
        policy.timeZone
      );
      if (previewToken && previewToken !== token(bookings)) throw new DepartureOperationsError("Affected bookings changed. Review the move preview again.");
      if (startUtc <= new Date()) throw new DepartureOperationsError("The target tour time slot must be in the future.");

      for (const booking of bookings) {
        await tx.booking.update({ where: { id: booking.id }, data: { updatedAt: new Date() } });
        if (booking.financialPostedAt || !bookingDeparture({ ...booking, product }) || bookingDeparture({ ...booking, product })! <= new Date()) throw new DepartureOperationsError("A booking has started or has posted finances. Refresh the move preview.");
        if (!await partnerCanBookProduct(productId, booking.partnerCompanyId, asDate(toDate), tx)) throw new DepartureOperationsError("Partner tour access changed. Refresh the move preview.");
        const snapshot = effectiveCommercialSnapshot(booking);
        const duration = booking.serviceStartsAt && booking.serviceEndsAt ? (booking.serviceEndsAt.getTime() - booking.serviceStartsAt.getTime()) / 60000 : product.durationMinutes;
        if (!snapshot || !duration || duration <= 0) throw new DepartureOperationsError("A confirmed duration and commercial snapshot are required to move a booking.");
        const endUtc = new Date(startUtc.getTime() + duration * 60000);
        // Release old capacity
        if (booking.capacityReservation && ["HELD", "CONFIRMED"].includes(booking.capacityReservation.status)) {
          await capacityService.transitionInTransaction(
            tx,
            booking.id,
            "RELEASED",
            actorId,
            `Move tour time slot from ${fromDate} to ${toDate}`
          );
        }

        // Validate guide on target
        const assignment = await validateBookingGuide(
          tx,
          {
            id: booking.id,
            productId,
            serviceDate: asDate(toDate),
            departureLocalTime: toTime,
            guestLanguageCode: booking.guestLanguageCode,
            adultCount: booking.adultCount,
            childCount: booking.childCount,
            infantCount: booking.infantCount,
          },
          policy.localStartTime
        );

        // Update booking departure details
        const hadPickup = Boolean(booking.pickupLocalTime || booking.pickupAssignedAt);
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            serviceDate: asDate(toDate),
            departureLocalTime: toTime,
            serviceStartsAt: startUtc,
            serviceEndsAt: endUtc,
            serviceTimingSource: "ADMIN_DEPARTURE_MOVE",
            guideAssignmentId: assignment?.id ?? null,
            ...(hadPickup ? { pickupNeedsReconfirmation: true } : {}),
            updatedByUserId: actorId,
            version: { increment: 1 },
          },
        });
        if (hadPickup) {
          await tx.bookingPickupAssignmentEvent.create({
            data: {
              bookingId: booking.id,
              actorId,
              reason: `Tour departure moved from ${fromDate}${fromTime ? ` ${fromTime}` : ""} to ${toDate}${toTime ? ` ${toTime}` : ""}; pickup needs reconfirmation`,
              before: {
                pickupLocalTime: booking.pickupLocalTime,
                pickupPartnerNote: booking.pickupPartnerNote,
                pickupInternalNote: booking.pickupInternalNote,
                pickupAssignedById: booking.pickupAssignedById,
                pickupAssignedAt: booking.pickupAssignedAt ? booking.pickupAssignedAt.toISOString() : null,
                pickupNeedsReconfirmation: booking.pickupNeedsReconfirmation,
              },
              after: {
                pickupLocalTime: booking.pickupLocalTime,
                pickupPartnerNote: booking.pickupPartnerNote,
                pickupInternalNote: booking.pickupInternalNote,
                pickupAssignedById: booking.pickupAssignedById,
                pickupAssignedAt: booking.pickupAssignedAt ? booking.pickupAssignedAt.toISOString() : null,
                pickupNeedsReconfirmation: true,
              },
            },
          });
        }
        const details = snapshot.details as Record<string, any>;
        await tx.bookingCommercialRevision.create({ data: {
          bookingId: booking.id, bookingVersion: booking.version + 1,
          baseUsdAmount: snapshot.baseUsdAmount, addonUsdAmount: snapshot.addonUsdAmount, discountUsdAmount: snapshot.discountUsdAmount,
          finalUsdAmount: snapshot.finalUsdAmount, settlementAmount: snapshot.settlementAmount, settlementCurrencyCode: snapshot.settlementCurrencyCode,
          unitsPerUsd: snapshot.unitsPerUsd, fxRateVersionId: snapshot.fxRateVersionId, adjustmentKind: snapshot.adjustmentKind,
          adjustmentValue: snapshot.adjustmentValue, adjustmentUsdAmount: snapshot.adjustmentUsdAmount, adjustmentReason: snapshot.adjustmentReason,
          confirmedByUserId: actorId, details: { ...details, serviceTiming: { ...details["serviceTiming"], serviceStartsAt: startUtc.toISOString(), serviceEndsAt: endUtc.toISOString(), durationMinutes: duration, timeZone: policy.timeZone },
            exceptionPolicy: { ...details["exceptionPolicy"], serviceStartsAt: startUtc.toISOString() } },
        } });

        // Reserve new capacity and confirm
        await capacityService.reserveInTransaction(
          tx,
          booking.id,
          actorId,
          booking.requestedCapacityUnits,
          true
        );
        await capacityService.transitionInTransaction(tx, booking.id, "CONFIRMED", actorId);

        // Audit correction
        const correctionEvent = await tx.bookingAdminCorrectionEvent.create({
          data: {
            bookingId: booking.id,
            actorId,
            reason: reason.trim(),
            before: { serviceDate: fromDate, departureLocalTime: fromTime },
            after: { serviceDate: toDate, departureLocalTime: toTime },
          },
        });

        await notifyBookingEvent(
          tx,
          booking,
          correctionEvent.id,
          hadPickup
            ? "Tour Time Slot moved by Platform Admin · Pickup needs reconfirmation"
            : "Tour Time Slot moved by Platform Admin",
          "BOTH"
        );
      }

      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          category: "CATALOG",
          entityType: "PRODUCT",
          entityId: productId,
          action: "DEPARTURE_BOOKINGS_MOVED",
          detail: JSON.stringify({
            fromDate,
            fromTime,
            toDate,
            toTime,
            reason: reason.trim(),
            affectedBookingsCount: bookings.length,
          }),
        },
      });

      return {
        productId,
        fromDate,
        fromTime,
        toDate,
        toTime,
        movedBookingsCount: bookings.length,
      };
    }, { isolationLevel: "Serializable", timeout: 25000 });
  }
}
