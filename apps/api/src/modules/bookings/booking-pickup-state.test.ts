import assert from "node:assert/strict";
import test from "node:test";
import { bookingPickupState } from "./booking-pickup-state.js";

const now = new Date("2026-10-24T06:00:00Z");
const booking = { approvalStatus: "CONFIRMED", exceptionStatus: "NONE", completionStatus: "NOT_COMPLETED",
  pickupLocalTime: null, serviceStartsAt: new Date("2026-10-24T07:00:00Z"),
  serviceDate: new Date("2026-10-24T00:00:00Z"), departureLocalTime: "10:00",
  product: { availabilityPolicy: { timeZone: "Africa/Cairo", localStartTime: "10:00" } } };
test("pickup eligibility excludes every closed lifecycle and the exact frozen tour time slot boundary", () => {
  assert.equal(bookingPickupState(booking, false, now).canArrangePickup, true);
  for (const approvalStatus of ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "RESUBMITTED", "CHANGES_REQUESTED", "REJECTED"])
    assert.equal(bookingPickupState({ ...booking, approvalStatus }, false, now).canArrangePickup, false);
  for (const exceptionStatus of ["CANCELLED", "NO_SHOW"])
    assert.equal(bookingPickupState({ ...booking, exceptionStatus }, false, now).canArrangePickup, false);
  assert.equal(bookingPickupState({ ...booking, completionStatus: "COMPLETED" }, false, now).canArrangePickup, false);
  assert.equal(bookingPickupState(booking, true, now).canArrangePickup, false);
  assert.equal(bookingPickupState(booking, false, booking.serviceStartsAt).canArrangePickup, false);
  assert.equal(bookingPickupState(booking, false, new Date("2026-10-24T06:59:59.999Z")).canArrangePickup, true);
});
test("legacy local tour time slots use the tour time zone, while frozen tour time slots ignore catalog changes", () => {
  assert.equal(bookingPickupState({ ...booking, serviceStartsAt: null }, false, now).pickupEditClosesAt, "2026-10-24T07:00:00.000Z");
  assert.equal(bookingPickupState({ ...booking, product: null }, false, now).canArrangePickup, true);
  assert.equal(bookingPickupState({ ...booking, product: null, serviceStartsAt: null }, false, now).canArrangePickup, false);
});
test("only valid saved times imply an arrangement, independently of assignment timestamp or hotel", () => {
  for (const time of ["00:00", "08:30", "23:59"]) assert.equal(bookingPickupState({ ...booking, pickupLocalTime: time }, false, now).pickupArranged, true);
  for (const time of ["", "24:00", "9:00", "08:60"]) assert.equal(bookingPickupState({ ...booking, pickupLocalTime: time }, false, now).pickupArranged, false);
});
test("pickup marked needs reconfirmation is not arranged and exposes needs reconfirmation flag", () => {
  const state = bookingPickupState({ ...booking, pickupLocalTime: "08:30", pickupNeedsReconfirmation: true }, false, now);
  assert.equal(state.pickupArranged, false);
  assert.equal(state.pickupNeedsReconfirmation, true);
  assert.equal(state.canArrangePickup, true);
});
