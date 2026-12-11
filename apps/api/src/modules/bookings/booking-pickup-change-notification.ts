import type { BookingEventBody } from "./booking-notifications.js";

type PickupDetails = Readonly<{ pickupHotelName?: string | null; roomNumber?: string | null }>;
const bodySources = {
  HOTEL_AND_ROOM: "{reference}: Admin updated pickup details.\nHotel: {beforeHotel} → {afterHotel}\nRoom: {beforeRoom} → {afterRoom}",
  HOTEL: "{reference}: Admin updated pickup details.\nHotel: {beforeHotel} → {afterHotel}",
  ROOM: "{reference}: Admin updated pickup details.\nRoom: {beforeRoom} → {afterRoom}",
} as const;

/** Only include pickup fields that actually changed in this committed event. */
export function adminPickupChangeNotification(reference: string, before: PickupDetails, after: PickupDetails):
  Readonly<{ title: string; body: BookingEventBody }> | null {
  const hotel = after.pickupHotelName !== undefined && before.pickupHotelName !== after.pickupHotelName;
  const room = after.roomNumber !== undefined && before.roomNumber !== after.roomNumber;
  if (!hotel && !room) return null;
  const display = (value: string | null | undefined) => JSON.stringify(value?.trim() || "Not provided");
  const values = { reference, beforeHotel: display(before.pickupHotelName), afterHotel: display(after.pickupHotelName),
    beforeRoom: display(before.roomNumber), afterRoom: display(after.roomNumber) };
  const source = hotel && room ? bodySources.HOTEL_AND_ROOM : hotel ? bodySources.HOTEL : bodySources.ROOM;
  return {
    title: hotel && room ? "Hotel and room updated by admin" : hotel ? "Hotel updated by admin" : "Room updated by admin",
    body: { text: source.replace(/\{(\w+)\}/g, (match, key: keyof typeof values) => values[key] ?? match), source, values },
  };
}
