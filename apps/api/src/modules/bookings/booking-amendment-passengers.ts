import { openData, sealData } from "../../sealed-data.js";
import { BookingPassengerConflictError } from "./booking-passengers.js";

type Counts = Readonly<{ adultCount: number; childCount: number; infantCount: number }>;
type PassengerEdit = { ordinal: number; name?: string | null | undefined; ageYears?: number | undefined };
type SavedPassenger = Record<string, unknown> & { ordinal: number };

// Amendments replace editable labels/ages, never the saved identity fields.
// Count changes retain the first travelers in each age category, like documents.
export function mergeAmendmentPassengers(raw: unknown, edits: readonly PassengerEdit[] | undefined,
  previous: Counts, next: Counts): PassengerEdit[] {
  const total = next.adultCount + next.childCount + next.infantCount;
  const incoming = new Map<number, PassengerEdit>();
  for (const edit of edits ?? []) {
    if (!Number.isInteger(edit.ordinal) || edit.ordinal < 0 || edit.ordinal >= total || incoming.has(edit.ordinal)) {
      throw new BookingPassengerConflictError("Passenger positions must be unique and within the headcount.");
    }
    incoming.set(edit.ordinal, edit);
  }
  const retained = new Map<number, SavedPassenger>();
  for (const [index, item] of (Array.isArray(raw) ? raw : []).entries()) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new BookingPassengerConflictError("The saved passenger details are invalid. Review the booking before editing.");
    }
    const saved = item as Record<string, unknown>;
    const oldOrdinal = typeof saved["ordinal"] === "number" ? saved["ordinal"] : index;
    const oldTotal = previous.adultCount + previous.childCount + previous.infantCount;
    if (!Number.isInteger(oldOrdinal) || oldOrdinal < 0 || oldOrdinal >= oldTotal) {
      throw new BookingPassengerConflictError("The saved passenger details are invalid. Review the booking before editing.");
    }
    const kind = oldOrdinal < previous.adultCount ? "adult" :
      oldOrdinal < previous.adultCount + previous.childCount ? "child" : "infant";
    const offset = oldOrdinal - (kind === "adult" ? 0 : kind === "child" ? previous.adultCount : previous.adultCount + previous.childCount);
    if (offset >= next[`${kind}Count`]) continue;
    const ordinal = offset + (kind === "adult" ? 0 : kind === "child" ? next.adultCount : next.adultCount + next.childCount);
    if (retained.has(ordinal)) throw new BookingPassengerConflictError("The saved passenger positions repeat. Review the booking before editing.");
    const passenger: SavedPassenger = { ...saved, ordinal };
    if (ordinal !== oldOrdinal) {
      // Protected values are authenticated against their position. Rebind only
      // when that position changes; leave unchanged ciphertext byte-for-byte.
      for (const field of ["birthDate", "identityNumber", "identityExpiry"] as const) {
        const value = passenger[field];
        if (typeof value === "string" && value.startsWith("v1:")) {
          passenger[field] = sealData(openData(value, `passenger:${oldOrdinal}:${field}`), `passenger:${ordinal}:${field}`);
        }
      }
    }
    if (edits !== undefined) {
      delete passenger["name"];
      delete passenger["ageYears"];
    }
    retained.set(ordinal, passenger);
  }
  for (const edit of incoming.values()) {
    const passenger: SavedPassenger = retained.get(edit.ordinal) ?? { ordinal: edit.ordinal };
    if (edit.name !== undefined) passenger["name"] = edit.name;
    if (edit.ageYears !== undefined) passenger["ageYears"] = edit.ageYears;
    retained.set(edit.ordinal, passenger);
  }
  if (retained.size > 100) throw new BookingPassengerConflictError("At most 100 passenger records can be entered.");
  return [...retained.values()].sort((left, right) => left.ordinal - right.ordinal);
}
