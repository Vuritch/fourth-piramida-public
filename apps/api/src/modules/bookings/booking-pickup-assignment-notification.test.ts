import assert from "node:assert/strict";
import test from "node:test";
import { pickupAssignmentNotification } from "./booking-pickup-assignment-notification.js";

const date = new Date("2026-10-12T00:00:00Z");
test("pickup notices distinguish first arrangement, time changes and instruction removal", () => {
  const first = pickupAssignmentNotification("FP-TEST", date, { pickupLocalTime: null, pickupPartnerNote: null, pickupAssignedAt: null }, { pickupLocalTime: "08:30", pickupPartnerNote: "Meet in the lobby" })!;
  assert.equal(first.title, "Pickup arranged by admin");
  assert.equal(first.body.text, 'FP-TEST: Admin arranged pickup.\nPickup: 2026-10-12 · 08:30\nGuest instructions: "Meet in the lobby"');
  const updated = pickupAssignmentNotification("FP-TEST", date, { pickupLocalTime: "08:30", pickupPartnerNote: "Meet in the lobby", pickupAssignedAt: date }, { pickupLocalTime: "08:15", pickupPartnerNote: null })!;
  assert.equal(updated.title, "Pickup updated by admin"); assert.ok(updated.body.text.includes('"No guest instructions"'));
});
test("unchanged public details do not create a Partner notice; arbitrary instructions remain literal", () => {
  const note = 'Meet at "Lobby"\nBring {reference} → voucher <script>text</script>';
  const before = { pickupLocalTime: "08:30", pickupPartnerNote: note, pickupAssignedAt: date };
  assert.equal(pickupAssignmentNotification("FP-TEST", date, before, before), null);
  const notice = pickupAssignmentNotification("FP-TEST", date, { ...before, pickupAssignedAt: null }, before)!;
  assert.equal(notice.body.values["instructions"], JSON.stringify(note));
  assert.ok(notice.body.text.includes("{reference}")); assert.ok(!notice.body.text.includes("pickupInternalNote"));
});
