import { database } from "../../database.js";
import { normalizeBookingPassengers, protectBookingPassengers } from "./booking-passengers.js";

// Explicit maintenance only. No retention or deletion is performed.
export async function encryptLegacyPassengerData(apply = false) {
  let cursor: string | undefined;
  let examined = 0, eligible = 0, encrypted = 0, conflicts = 0;
  for (;;) {
    const rows = await database.booking.findMany({ orderBy: { id: "asc" }, take: 100,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, passengers: true, version: true, updatedAt: true } });
    if (!rows.length) break;
    for (const row of rows) {
      examined++;
      if (!Array.isArray(row.passengers) || !row.passengers.some((item) => {
        if (!item || typeof item !== "object") return false;
        return ["birthDate", "identityNumber", "identityExpiry", "passportNumber"].some((field) => {
          const value = (item as Record<string, unknown>)[field];
          return typeof value === "string" && value.length > 0 && !value.startsWith("v1:");
        });
      })) continue;
      eligible++;
      if (!apply) continue;
      const result = await database.booking.updateMany({ where: { id: row.id, version: row.version, updatedAt: row.updatedAt },
        data: { passengers: protectBookingPassengers(normalizeBookingPassengers(row.passengers)), version: { increment: 1 } } });
      if (result.count) encrypted++; else conflicts++;
    }
    cursor = rows.at(-1)?.id;
  }
  return { examined, eligible, encrypted, conflicts, mode: apply ? "apply" : "dry-run" };
}
