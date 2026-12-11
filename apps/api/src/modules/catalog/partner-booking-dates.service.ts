import { evaluatePartnerDateAccess, type BookingDateDay, type PartnerDateRule } from "@fourth-piramida/access";
import { database } from "../../database.js";
import { partnerRuleContext } from "./product-partner-access.js";
import { PrismaProductAvailabilityRepository } from "./prisma-product-availability.repository.js";
import { evaluateScheduleWindow } from "./product-availability.service.js";

/** One bounded read per source, rather than a database request per calendar cell. */
export async function readPartnerBookingDates(productId: string, partnerCompanyId: string, serviceFrom: string, serviceTo: string, unsaved?: {
  mode: string;
  rules: PartnerDateRule[];
}, now = new Date(), client: any = database) {
  const range = {
    gte: new Date(serviceFrom + "T00:00:00Z"),
    lte: new Date(serviceTo + "T00:00:00Z")
  };
  const [context, config, stops, globalStops, reservations, partner] = await Promise.all([partnerRuleContext(productId, partnerCompanyId, client), new PrismaProductAvailabilityRepository(client).inspect(productId), client.productStopSellEvent.findMany({
    where: {
      productId,
      serviceDate: range
    },
    orderBy: [{
      createdAt: "desc"
    }, {
      id: "desc"
    }]
  }), client.platformDateStopSell.findMany({
    where: {
      serviceDate: range
    },
    select: {
      serviceDate: true
    }
  }), client.capacityReservation.findMany({
    where: {
      productId,
      serviceDate: range,
      status: {
        in: ["HELD", "CONFIRMED"]
      }
    },
    select: {
      serviceDate: true,
      departureLocalTime: true,
      units: true,
      booking: {
        select: {
          adultCount: true,
          childCount: true,
          infantCount: true
        }
      }
    }
  }), client.partnerCompany.findUnique({
    where: {
      id: partnerCompanyId
    },
    select: {
      status: true
    }
  })]);
  if (!context.product || !partner) return null;
  const typedStops = stops as Array<{ serviceDate: Date; localTime: string | null; isStopped: boolean }>;
  const effectiveStops = new Map<string, (typeof typedStops)[number]>();
  for (const stop of typedStops) {
    const key = stop.serviceDate.toISOString().slice(0, 10) + ":" + (stop.localTime ?? "");
    if (!effectiveStops.has(key)) effectiveStops.set(key, stop);
  }
  const globalDates = new Set((globalStops as Array<{ serviceDate: Date }>).map((stop) => stop.serviceDate.toISOString().slice(0, 10)));
  const usage = new Map<string, number>();
  for (const reservation of (reservations as Array<{ serviceDate: Date; departureLocalTime: string | null; units: number; booking: { adultCount: number; childCount: number; infantCount: number } }>)) {
    const date = reservation.serviceDate.toISOString().slice(0, 10);
    const units = !config || ["UNLIMITED", "GUESTS"].includes(config.policy.capacityMode) ? reservation.booking.adultCount + reservation.booking.childCount + reservation.booking.infantCount : reservation.units;
    usage.set(date, (usage.get(date) ?? 0) + units);
    const key = date + ":" + (reservation.departureLocalTime ?? "");
    usage.set(key, (usage.get(key) ?? 0) + units);
  }
  const days: BookingDateDay[] = [];
  for (let stamp = Date.parse(serviceFrom); stamp <= Date.parse(serviceTo); stamp += 86400000) {
    const date = new Date(stamp).toISOString().slice(0, 10);
    const effectiveMode = unsaved?.mode ?? context.product.partnerAccessMode;
    const effectiveRules = unsaved?.rules ?? context.rules;
    const access = evaluatePartnerDateAccess(effectiveMode, effectiveRules, partnerCompanyId, context.groupIds, date);
    let reason = !unsaved && context.product.status !== "PUBLISHED" ? "This tour is not published." : !context.product.category.isActive ? "This tour category is inactive." : partner.status !== "ACTIVE" ? "This partner account is not active." : !access.allowed ? access.reason : !config ? "This tour has no configured availability." : "";
    if (!reason && config) {
      const active = [...effectiveStops.values()].filter(stop => stop.isStopped && stop.serviceDate.toISOString().slice(0, 10) === date).map(stop => ({
        localTime: stop.localTime
      }));
      if (globalDates.has(date)) active.push({
        localTime: null
      });
      const window = evaluateScheduleWindow(config, date, now, active);
      if (window.state === "CLOSED") reason = window.reasons.includes("NONEXISTENT_LOCAL_TIME")
        ? "This Tour Time Slot does not exist on this date because the clocks change. Choose another time or date."
        : "This date is closed or outside the booking window.";
      else {
        const partnerAllowedSlots = window.departures.filter(slot =>
          evaluatePartnerDateAccess(effectiveMode, effectiveRules, partnerCompanyId, context.groupIds, date, slot.localTime).allowed
        );
        if (config.policy.serviceMode !== "DATE_ONLY" && window.departures.length > 0 && partnerAllowedSlots.length === 0) {
          reason = "This partner is not allowed to book any tour time slot on this date.";
        } else {
          const dailyFull = window.dailyCapacityLimit != null && (usage.get(date) ?? 0) >= window.dailyCapacityLimit;
          const slotsFull = config.policy.serviceMode === "DATE_ONLY"
            ? window.capacityLimit !== null && (usage.get(date) ?? 0) >= window.capacityLimit
            : !partnerAllowedSlots.some(slot => slot.capacityLimit === null || (usage.get(date + ":" + slot.localTime) ?? 0) < slot.capacityLimit);
          if (dailyFull || slotsFull) reason = "This date is fully booked.";
        }
      }
    }
    days.push({
      date,
      bookable: !reason,
      reason: reason || access.reason
    });
  }
  return {
    serviceFrom,
    serviceTo,
    timeZone: config?.policy.timeZone ?? "UTC",
    days
  };
}
