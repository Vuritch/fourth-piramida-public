import assert from "node:assert/strict";
import test from "node:test";
import { BookingPassengerConflictError, normalizeBookingPassengers, protectBookingPassengers,
  redactPassengerIdentities, preserveHiddenIdentities, validatePassengerAgeBands, validatePassengers, type BookingPassenger,
  type PassengerFieldPolicy } from "./booking-passengers.js";

const policy: PassengerFieldPolicy = {
  passengerNameMode: "REQUIRED", nationalityMode: "OPTIONAL", birthDateMode: "DISABLED",
  identityNumberMode: "DISABLED", identityExpiryMode: "DISABLED",
};
const first: BookingPassenger = {
  ordinal: 0, name: "Omar Guest", nationality: "EG", birthDate: null,
  identityNumber: null, identityExpiry: null,
};

test("passenger identity encryption, masking, and masked edits preserve the saved identity", () => {
  const passenger = { ...first, birthDate: "1990-01-01", identityNumber: "AB12345678", identityExpiry: "2030-01-01" };
  const protectedRecords = protectBookingPassengers([passenger]);
  assert.equal(JSON.stringify(protectedRecords).includes(passenger.identityNumber), false);
  assert.equal(JSON.stringify(protectedRecords).includes(passenger.birthDate), false);
  assert.deepEqual(normalizeBookingPassengers(protectedRecords), [passenger]);
  assert.deepEqual(normalizeBookingPassengers([passenger]), [passenger], "legacy records remain readable");
  const masked = redactPassengerIdentities({ data: [passenger] }) as { data: BookingPassenger[] };
  assert.equal(masked.data[0]?.identityNumber, "••••5678");
  assert.deepEqual(preserveHiddenIdentities(masked.data, [passenger]), [passenger]);
  assert.throws(() => preserveHiddenIdentities([{ ...passenger, identityNumber: "••••0000" }], [passenger]), /Reload/);
  assert.throws(() => normalizeBookingPassengers([{ ...protectedRecords[0], ordinal: 1 }]), /authenticate/);
  const monetary = { toJSON: () => "100.00" };
  assert.equal(JSON.stringify(redactPassengerIdentities({ amount: monetary })), '{"amount":"100.00"}');
});

test("passenger rules permit incomplete drafts and require configured fields at submission", () => {
  assert.doesNotThrow(() => validatePassengers([], 1, policy, false));
  assert.throws(() => validatePassengers([], 1, policy, true), BookingPassengerConflictError);
  assert.doesNotThrow(() => validatePassengers([first], 1, policy, true));
  assert.throws(() => validatePassengers([{ ...first, name: null }], 1, policy, true),
    /passenger 1 name/i);
});

test("passenger rules reject disabled fields, duplicate positions, and invalid dates", () => {
  assert.throws(() => validatePassengers([{ ...first, identityNumber: "123" }], 1, policy, false),
    /does not collect/i);
  assert.throws(() => validatePassengers([first, first], 2, policy, false), /unique/i);
  assert.throws(() => validatePassengers([{ ...first, ordinal: 2 }], 2, policy, false), /within the headcount/i);
  const datedPolicy = { ...policy, birthDateMode: "OPTIONAL" as const,
    identityExpiryMode: "OPTIONAL" as const };
  assert.throws(() => validatePassengers([{ ...first, birthDate: "2026-02-31" }], 1, datedPolicy, false), /invalid date/i);
  assert.throws(() => validatePassengers([{ ...first, identityExpiry: "2026-01-01" }], 1, datedPolicy, false,
    new Date("2026-11-01T00:00:00Z")), /expires before/i);
});

test("a supplied birth date must match the product age band on the service date", () => {
  const bands = [
    { code: "INFANT" as const, minAgeYears: 0, maxAgeYears: 1 },
    { code: "CHILD" as const, minAgeYears: 2, maxAgeYears: 11 },
    { code: "ADULT" as const, minAgeYears: 12, maxAgeYears: null },
  ];
  const serviceDate = new Date("2026-11-01T00:00:00Z");
  assert.doesNotThrow(() => validatePassengerAgeBands([{ ...first, birthDate: "2014-11-01" }],
    1, 0, serviceDate, bands));
  assert.throws(() => validatePassengerAgeBands([{ ...first, birthDate: "2014-11-02" }],
    1, 0, serviceDate, bands), /adult age range/i);
  assert.throws(() => validatePassengers([{ ...first, birthDate: "2026-02-02" }], 1,
    { ...policy, birthDateMode: "OPTIONAL" }, false, new Date("2026-01-01T00:00:00Z")),
    /born after the service date/i);
});
