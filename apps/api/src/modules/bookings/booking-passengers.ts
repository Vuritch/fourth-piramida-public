import { openData, sealData } from "../../sealed-data.js";

export type PassengerFieldMode = "DISABLED" | "OPTIONAL" | "REQUIRED";
export type PassengerFieldPolicy = Readonly<{
  passengerNameMode: PassengerFieldMode;
  nationalityMode: PassengerFieldMode;
  birthDateMode: PassengerFieldMode;
  identityNumberMode: PassengerFieldMode;
  identityExpiryMode: PassengerFieldMode;
}>;
export type BookingPassenger = Readonly<{
  ordinal: number;
  name: string | null;
  nationality: string | null;
  birthDate: string | null;
  identityNumber: string | null;
  identityExpiry: string | null;
  ageYears?: number | undefined;
}>;
export type PassengerAgeBand = Readonly<{ code: "ADULT" | "CHILD" | "INFANT";
  minAgeYears: number; maxAgeYears: number | null }>;

const fields = [
  ["name", "passengerNameMode", "name"],
  ["nationality", "nationalityMode", "nationality"],
  ["birthDate", "birthDateMode", "date of birth"],
  ["identityNumber", "identityNumberMode", "passport or ID number"],
  ["identityExpiry", "identityExpiryMode", "passport or ID expiry"],
] as const;

export class BookingPassengerConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BookingPassengerConflictError"; }
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validatePassengers(passengers: readonly BookingPassenger[], total: number,
  policy: PassengerFieldPolicy, requireComplete: boolean, serviceDate: Date | null = null): void {
  const ordinals = new Set<number>();
  if (passengers.length > 30000) throw new BookingPassengerConflictError("At most 30000 passenger records can be entered.");
  for (const passenger of passengers) {
    if (passenger.identityNumber?.startsWith("••••") || passenger.identityNumber?.startsWith("v1:")) {
      throw new BookingPassengerConflictError("Reveal the saved identity before changing it, or enter a complete new identity number.");
    }
    if (!Number.isInteger(passenger.ordinal) || passenger.ordinal < 0 || passenger.ordinal >= total ||
      ordinals.has(passenger.ordinal)) {
      throw new BookingPassengerConflictError("Passenger positions must be unique and within the headcount.");
    }
    ordinals.add(passenger.ordinal);
    for (const [key, modeKey, label] of fields) {
      if (policy[modeKey] === "DISABLED" && passenger[key] !== null) {
        throw new BookingPassengerConflictError(`This product does not collect passenger ${label}.`);
      }
      if (requireComplete && policy[modeKey] === "REQUIRED" && !passenger[key]?.trim()) {
        throw new BookingPassengerConflictError(`Enter passenger ${passenger.ordinal + 1} ${label}.`);
      }
    }
    for (const key of ["birthDate", "identityExpiry"] as const) {
      if (passenger[key] !== null && !validDate(passenger[key])) {
        throw new BookingPassengerConflictError(`Passenger ${passenger.ordinal + 1} has an invalid date.`);
      }
    }
    if (passenger.birthDate && new Date(`${passenger.birthDate}T00:00:00Z`) > new Date()) {
      throw new BookingPassengerConflictError("A passenger date of birth cannot be in the future.");
    }
    if (passenger.birthDate && serviceDate && passenger.birthDate > serviceDate.toISOString().slice(0, 10)) {
      throw new BookingPassengerConflictError(`Passenger ${passenger.ordinal + 1} is born after the service date.`);
    }
    if (passenger.identityExpiry && serviceDate &&
      passenger.identityExpiry < serviceDate.toISOString().slice(0, 10)) {
      throw new BookingPassengerConflictError(`Passenger ${passenger.ordinal + 1} identity expires before the service date.`);
    }
  }
  if (requireComplete && fields.some(([, modeKey]) => policy[modeKey] === "REQUIRED") && ordinals.size !== total) {
    throw new BookingPassengerConflictError("Enter the required details for every passenger.");
  }
}

export function validatePassengerAgeBands(passengers: readonly BookingPassenger[], adultCount: number,
  childCount: number, serviceDate: Date, bands: readonly PassengerAgeBand[]): void {
  const byCode = new Map(bands.map((band) => [band.code, band]));
  for (const passenger of passengers) {
    if (!passenger.birthDate) continue;
    const category = passenger.ordinal < adultCount ? "ADULT" :
      passenger.ordinal < adultCount + childCount ? "CHILD" : "INFANT";
    const band = byCode.get(category);
    if (!band) continue;
    const birth = new Date(`${passenger.birthDate}T00:00:00Z`);
    let years = serviceDate.getUTCFullYear() - birth.getUTCFullYear();
    if (serviceDate.getUTCMonth() < birth.getUTCMonth() || serviceDate.getUTCMonth() === birth.getUTCMonth() &&
      serviceDate.getUTCDate() < birth.getUTCDate()) years -= 1;
    if (years < band.minAgeYears || band.maxAgeYears !== null && years > band.maxAgeYears) {
      throw new BookingPassengerConflictError(`Passenger ${passenger.ordinal + 1} date of birth does not match the ${category.toLowerCase()} age range.`);
    }
  }
}

export function normalizeBookingPassengers(raw: unknown): readonly BookingPassenger[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, idx) => {
    const p = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const ordinal = typeof p["ordinal"] === "number" ? p["ordinal"] : idx;
    const protectedField = (field: "birthDate" | "identityNumber" | "identityExpiry", value: unknown): string | null =>
      typeof value !== "string" ? null : value.startsWith("v1:") ? openData(value, `passenger:${ordinal}:${field}`) : value;
    return {
      ordinal,
      ...(typeof p["ageYears"] === "number" ? { ageYears: p["ageYears"] } : {}),
      name: typeof p["name"] === "string" ? p["name"] : null,
      nationality: typeof p["nationality"] === "string" ? p["nationality"] : null,
      birthDate: protectedField("birthDate", p["birthDate"]),
      identityNumber:
        typeof p["identityNumber"] === "string"
          ? protectedField("identityNumber", p["identityNumber"])
          : typeof p["passportNumber"] === "string"
          ? p["passportNumber"]
          : null,
      identityExpiry: protectedField("identityExpiry", p["identityExpiry"]),
    };
  });
}

export function protectBookingPassengers(passengers: readonly BookingPassenger[]) {
  return passengers.map((passenger) => ({ ...passenger,
    birthDate: passenger.birthDate ? sealData(passenger.birthDate, `passenger:${passenger.ordinal}:birthDate`) : null,
    identityNumber: passenger.identityNumber ? sealData(passenger.identityNumber, `passenger:${passenger.ordinal}:identityNumber`) : null,
    identityExpiry: passenger.identityExpiry ? sealData(passenger.identityExpiry, `passenger:${passenger.ordinal}:identityExpiry`) : null,
  }));
}

export function validateChildAges(passengers: readonly BookingPassenger[], adultCount: number,
  childCount: number, bands: readonly PassengerAgeBand[]) {
  const band = bands.find((item) => item.code === "CHILD");
  if (!band || !childCount) return;
  for (let index = 0; index < childCount; index++) {
    const age = passengers.find((item) => item.ordinal === adultCount + index)?.ageYears;
    if (age !== undefined && (!Number.isInteger(age) || age < band.minAgeYears ||
      band.maxAgeYears !== null && age > band.maxAgeYears)) {
      throw new BookingPassengerConflictError(`Enter a valid age for child ${index + 1}.`);
    }
  }
}
export function maskIdentity(value: string | null): string | null {
  if (!value || value.startsWith("••••")) return value;
  return `••••${value.length > 4 ? value.slice(-4) : ""}`;
}
export function preserveHiddenIdentities(input: readonly BookingPassenger[], existing: readonly BookingPassenger[]) {
  return input.map((passenger) => {
    if (!passenger.identityNumber?.startsWith("••••")) return passenger;
    const original = existing.find((item) => item.ordinal === passenger.ordinal)?.identityNumber ?? null;
    if (!original || maskIdentity(original) !== passenger.identityNumber) {
      throw new BookingPassengerConflictError("The saved identity changed. Reload the booking before editing.");
    }
    return { ...passenger, identityNumber: original };
  });
}

export function redactPassengerIdentities(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactPassengerIdentities);
  if (!value || typeof value !== "object" || value instanceof Date) return value;
  if ("toJSON" in value && typeof value.toJSON === "function") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
    (key === "identityNumber" || key === "passportNumber") && typeof item === "string" ? maskIdentity(item) : redactPassengerIdentities(item)]));
}

export type PassengerSlot = {
  ordinal: number;
  type: "ADULT" | "CHILD" | "INFANT";
  typeIndex: number;
  label: string;
  name?: string | null | undefined;
};

export function getPassengerSlot(
  ordinal: number,
  adultCount: number,
  childCount: number,
  _infantCount: number,
  name?: string | null
): PassengerSlot {
  if (ordinal < adultCount) {
    const typeIndex = ordinal + 1;
    const label = name?.trim() ? `Adult ${typeIndex} (${name.trim()})` : `Adult ${typeIndex}`;
    return { ordinal, type: "ADULT", typeIndex, label, name: name ?? null };
  }
  if (ordinal < adultCount + childCount) {
    const typeIndex = ordinal - adultCount + 1;
    const label = name?.trim() ? `Child ${typeIndex} (${name.trim()})` : `Child ${typeIndex}`;
    return { ordinal, type: "CHILD", typeIndex, label, name: name ?? null };
  }
  const typeIndex = ordinal - adultCount - childCount + 1;
  const label = name?.trim() ? `Infant ${typeIndex} (${name.trim()})` : `Infant ${typeIndex}`;
  return { ordinal, type: "INFANT", typeIndex, label, name: name ?? null };
}

export function getAllPassengerSlots(
  adultCount: number,
  childCount: number,
  infantCount: number,
  passengers?: readonly { ordinal: number; name?: string | null }[]
): PassengerSlot[] {
  const total = adultCount + childCount + infantCount;
  const nameMap = new Map((passengers ?? []).map((p) => [p.ordinal, p.name]));
  const slots: PassengerSlot[] = [];
  for (let i = 0; i < total; i++) {
    slots.push(getPassengerSlot(i, adultCount, childCount, infantCount, nameMap.get(i)));
  }
  return slots;
}
