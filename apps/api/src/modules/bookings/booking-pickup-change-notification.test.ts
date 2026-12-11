import assert from "node:assert/strict";
import test from "node:test";
import { adminPickupChangeNotification } from "./booking-pickup-change-notification.js";

test("admin pickup notices identify only changed fields and retain arbitrary hotel text safely", () => {
  const before = { pickupHotelName: 'Nile "Grand"\nHotel → East', roomNumber: "101" };
  const notice = adminPickupChangeNotification("FP-TEST", before, { pickupHotelName: "New Hotel", roomNumber: "101" });
  assert.equal(notice?.title, "Hotel updated by admin");
  assert.equal(notice?.body.text, 'FP-TEST: Admin updated pickup details.\nHotel: "Nile \\"Grand\\"\\nHotel → East" → "New Hotel"');
  assert.equal(notice?.body.source.includes("Room:"), false);
  assert.deepEqual(before, { pickupHotelName: 'Nile "Grand"\nHotel → East', roomNumber: "101" });
});

test("missing pickup details remain readable and unchanged or absent fields produce no notice", () => {
  assert.equal(adminPickupChangeNotification("FP-TEST", { roomNumber: "101" }, { roomNumber: "101" }), null);
  assert.equal(adminPickupChangeNotification("FP-TEST", { roomNumber: "101" }, {}), null);
  const notice = adminPickupChangeNotification("FP-TEST", { roomNumber: "101" }, { roomNumber: null });
  assert.equal(notice?.title, "Room updated by admin");
  assert.equal(notice?.body.text, 'FP-TEST: Admin updated pickup details.\nRoom: "101" → "Not provided"');
});
