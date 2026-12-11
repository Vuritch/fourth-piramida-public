import { localDateTimeToUtc } from "../catalog/product-availability.service.js";

export function bookingDeparture(booking: Readonly<{
  serviceStartsAt: Date | null; serviceDate: Date | null; departureLocalTime: string | null;
  product: { availabilityPolicy: { localStartTime: string; timeZone: string } | null } | null;
}>): Date | null {
  if (booking.serviceStartsAt) return booking.serviceStartsAt;
  const policy = booking.product?.availabilityPolicy;
  if (!booking.serviceDate || !policy) return null;
  return localDateTimeToUtc(booking.serviceDate.toISOString().slice(0, 10),
    booking.departureLocalTime ?? policy.localStartTime, policy.timeZone);
}

export const bookingEditWindowSelect = { serviceStartsAt: true, serviceDate: true, departureLocalTime: true,
  product: { select: { availabilityPolicy: { select: { localStartTime: true, timeZone: true } } } } } as const;
