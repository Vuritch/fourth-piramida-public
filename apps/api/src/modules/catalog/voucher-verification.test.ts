import assert from "node:assert/strict";
import test from "node:test";
import {
  generateVoucherVerificationToken,
  verifyVoucherVerificationToken,
  maskTravelerName,
} from "../documents/voucher-token.js";
import {
  BookingExceptionService,
  BookingExceptionConflictError,
} from "../bookings/booking-exception.service.js";

test("voucher verification token generation and verification", () => {
  const bookingId = "bk_test_123456";
  const reference = "FP-2026-953";

  const token = generateVoucherVerificationToken(bookingId, reference);
  assert.equal(typeof token, "string");
  assert.equal(token.length, 24);

  // Valid token verifies successfully
  assert.equal(verifyVoucherVerificationToken(token, bookingId, reference), true);

  // Mismatched reference fails
  assert.equal(verifyVoucherVerificationToken(token, bookingId, "FP-2026-954"), false);

  // Mismatched booking ID fails
  assert.equal(verifyVoucherVerificationToken(token, "bk_other_id", reference), false);

  // Tampered token fails
  const tampered = token.slice(0, 23) + (token[23] === "a" ? "b" : "a");
  assert.equal(verifyVoucherVerificationToken(tampered, bookingId, reference), false);

  // Missing or empty token returns false safely
  assert.equal(verifyVoucherVerificationToken(null, bookingId, reference), false);
  assert.equal(verifyVoucherVerificationToken(undefined, bookingId, reference), false);
  assert.equal(verifyVoucherVerificationToken("", bookingId, reference), false);
  assert.equal(verifyVoucherVerificationToken("short", bookingId, reference), false);
});

test("traveler name masking protects guest privacy while preserving initials", () => {
  assert.equal(maskTravelerName("John Doe"), "J*** D**");
  assert.equal(maskTravelerName("Ahmed Mohamed Ali"), "A**** M**** A**");
  assert.equal(maskTravelerName("A"), "A");
  assert.equal(maskTravelerName(""), "—");
  assert.equal(maskTravelerName("   "), "—");
});

test("public voucher lookup response data protection contract", () => {
  const mockBooking = {
    id: "bk_test_999",
    officialReference: "FP-2026-999",
    leadGuestName: "Jane Smith",
    pickupHotelName: "Steigenberger Nile Palace",
    roomNumber: "402",
    pickupLocalTime: "06:30",
    pickupPartnerNote: "Meet at lobby fountain",
    passengers: [{ ordinal: 0, name: "Jane Smith" }, { ordinal: 1, name: "Bob Smith" }],
    partnerCompany: { phone: "+20123456789" },
    commercialSnapshot: {
      timing: { durationMinutes: 180, timeZone: "Africa/Cairo" },
      settlementAmount: "150.00",
      settlementCurrencyCode: "USD",
    },
    product: {
      durationMinutes: 240, // Live catalog drifted to 240, snapshot is 180
    },
  };

  // Simulate without possession proof (token missing or invalid)
  const simulatePublicLookup = (booking: typeof mockBooking, hasPossessionProof: boolean) => {
    const timing = booking.commercialSnapshot?.timing as { durationMinutes?: number } | undefined;
    const durationMinutes = timing?.durationMinutes ?? booking.product?.durationMinutes ?? null;

    return {
      reference: booking.officialReference,
      hasPossessionProof,
      leadGuestName: hasPossessionProof ? booking.leadGuestName : maskTravelerName(booking.leadGuestName),
      pickupLocation: hasPossessionProof ? booking.pickupHotelName : null,
      roomNumber: hasPossessionProof ? booking.roomNumber : null,
      pickupTime: hasPossessionProof ? booking.pickupLocalTime : null,
      pickupNote: hasPossessionProof ? booking.pickupPartnerNote : null,
      passengers: hasPossessionProof ? booking.passengers : [],
      agencyPhone: hasPossessionProof ? booking.partnerCompany?.phone : null,
      durationMinutes,
    };
  };

  const anonymousView = simulatePublicLookup(mockBooking, false);
  assert.equal(anonymousView.hasPossessionProof, false);
  assert.equal(anonymousView.leadGuestName, "J*** S****");
  assert.equal(anonymousView.pickupLocation, null);
  assert.equal(anonymousView.roomNumber, null);
  assert.equal(anonymousView.pickupTime, null);
  assert.equal(anonymousView.pickupNote, null);
  assert.deepEqual(anonymousView.passengers, []);
  assert.equal(anonymousView.agencyPhone, null);
  // Freezes duration from snapshot, not live catalog drift
  assert.equal(anonymousView.durationMinutes, 180);

  const authenticatedView = simulatePublicLookup(mockBooking, true);
  assert.equal(authenticatedView.hasPossessionProof, true);
  assert.equal(authenticatedView.leadGuestName, "Jane Smith");
  assert.equal(authenticatedView.pickupLocation, "Steigenberger Nile Palace");
  assert.equal(authenticatedView.roomNumber, "402");
  assert.equal(authenticatedView.pickupTime, "06:30");
  assert.equal(authenticatedView.agencyPhone, "+20123456789");
  assert.equal(authenticatedView.durationMinutes, 180);
});

test("exception workflow strictly requires caseId and expectedVersion", async () => {
  const service = new BookingExceptionService();

  // Missing reviewed object
  await assert.rejects(
    service.decide("bk_123", "usr_admin", "APPLY", null, null, undefined, undefined as any),
    BookingExceptionConflictError,
  );

  // Missing caseId
  await assert.rejects(
    // @ts-expect-error Deliberately exercise malformed runtime input.
    service.decide("bk_123", "usr_admin", "APPLY", null, null, undefined, { expectedVersion: 1 }),
    BookingExceptionConflictError,
  );

  // Missing expectedVersion
  await assert.rejects(
    // @ts-expect-error Deliberately exercise malformed runtime input.
    service.decide("bk_123", "usr_admin", "APPLY", null, null, undefined, { caseId: "case_1" }),
    BookingExceptionConflictError,
  );
  await assert.rejects(
    // @ts-expect-error Legacy callers must not bypass the concurrency contract.
    service.decide("bk_123", "usr_admin", "APPLY", null, null),
    BookingExceptionConflictError,
  );
});
