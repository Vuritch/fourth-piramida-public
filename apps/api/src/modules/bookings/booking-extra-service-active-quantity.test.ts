import assert from "node:assert/strict";
import test from "node:test";
import { activeFrozenLineQuantity } from "./booking-extra-service-cancellation.js";

test("activeFrozenLineQuantity resolves partial, retained, consumed, and cancelled line quantities", () => {
  const booking = {
    adultCount: 1,
    childCount: 0,
    infantCount: 0,
    exceptionStatus: "NONE",
    selectedOptionChoiceIds: ["pickup-id", "lunch-id", "gear-id"],
    selectedOptionPassengerQuantities: {
      "lunch-id": { adultCount: 1, childCount: 0, infantCount: 0 },
    },
    consumedOptionChoiceIds: [] as string[],
  };

  assert.deepEqual(
    activeFrozenLineQuantity({ kind: "BASE", code: "ADULT", quantity: 2 }, booking),
    { activeQuantity: 1, consumed: false },
  );
  assert.deepEqual(
    activeFrozenLineQuantity({ kind: "ADDON", code: "EXTRA", choiceId: "pickup-id", pricingUnit: "PER_BOOKING", quantity: 1 }, booking),
    { activeQuantity: 1, consumed: false },
  );
  assert.deepEqual(
    activeFrozenLineQuantity({ kind: "ADDON", code: "EXTRA", choiceId: "lunch-id", pricingUnit: "PER_PASSENGER", quantity: 2 }, booking),
    { activeQuantity: 1, consumed: false },
  );
  assert.deepEqual(
    activeFrozenLineQuantity({ kind: "ADDON", code: "EXTRA", choiceId: "gear-id", pricingUnit: "PER_UNIT", quantity: 2 }, booking),
    { activeQuantity: 2, consumed: false },
  );

  // Consumed lunch remains active even when booking is cancelled
  assert.deepEqual(
    activeFrozenLineQuantity(
      { kind: "ADDON", code: "EXTRA", choiceId: "lunch-id", pricingUnit: "PER_PASSENGER", quantity: 2 },
      { ...booking, exceptionStatus: "CANCELLED", consumedOptionChoiceIds: ["lunch-id"] },
    ),
    { activeQuantity: 2, consumed: true },
  );

  // Unconsumed extras drop to 0 when booking is fully cancelled
  assert.deepEqual(
    activeFrozenLineQuantity(
      { kind: "ADDON", code: "EXTRA", choiceId: "gear-id", pricingUnit: "PER_UNIT", quantity: 2 },
      { ...booking, exceptionStatus: "CANCELLED" },
    ),
    { activeQuantity: 0, consumed: false },
  );
});
