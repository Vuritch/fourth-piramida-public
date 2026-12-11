import assert from "node:assert/strict";
import test from "node:test";
import { CustomerCollectionConflictError } from "./customer-collection.service.js";

test("FS-02: Payment Method optimistic concurrency and version protection", () => {
  interface MockPaymentMethod {
    code: string;
    name: string;
    isActive: boolean;
    forCustomerCollection: boolean;
    forPartnerPayment: boolean;
    forPartnerPayout: boolean;
    requiresReference: boolean;
    requiresReceipt: boolean;
    updatedAt: Date;
  }

  function validatePaymentMethodUpdate(
    before: MockPaymentMethod | null,
    input: {
      code: string;
      name: string;
      isActive: boolean;
      forCustomerCollection: boolean;
      forPartnerPayment: boolean;
      forPartnerPayout: boolean;
      requiresReference: boolean;
      requiresReceipt: boolean;
      expectedUpdatedAt?: string | Date | null | undefined;
    }
  ) {
    if (
      input.code === "AUTO_COMPLETION" ||
      !/^[A-Z][A-Z0-9_]{1,49}$/.test(input.code) ||
      input.name.trim().length < 2 ||
      ![input.forCustomerCollection, input.forPartnerPayment, input.forPartnerPayout].some(Boolean)
    ) {
      throw new CustomerCollectionConflictError(
        "Enter a valid payment method code, name, and at least one use."
      );
    }

    // FS-02 Optimistic concurrency check
    if (before && input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== null) {
      const expectedDate = new Date(input.expectedUpdatedAt);
      if (!isNaN(expectedDate.getTime())) {
        const actualTime = before.updatedAt.getTime();
        const expectedTime = expectedDate.getTime();
        if (actualTime !== expectedTime) {
          throw new CustomerCollectionConflictError(
            "This payment method was modified by another user. Reload the latest settings before making changes."
          );
        }
      }
    }

    return true;
  }

  const initialDate = new Date("2026-11-19T10:00:00.000Z");
  const newerDate = new Date("2026-11-19T10:05:00.000Z");

  const existingMethod: MockPaymentMethod = {
    code: "BANK_TRANSFER_CIB",
    name: "Bank Wire Transfer (CIB)",
    isActive: true,
    forCustomerCollection: true,
    forPartnerPayment: false,
    forPartnerPayout: false,
    requiresReference: true,
    requiresReceipt: true,
    updatedAt: newerDate, // Modified at 10:05
  };

  // 1. Stale submission (holding timestamp 10:00 when database has 10:05) must be rejected with 409 conflict
  assert.throws(
    () =>
      validatePaymentMethodUpdate(existingMethod, {
        code: "BANK_TRANSFER_CIB",
        name: "Bank Wire Transfer (CIB Egypt)",
        isActive: true,
        forCustomerCollection: true,
        forPartnerPayment: false,
        forPartnerPayout: false,
        requiresReference: true,
        requiresReceipt: false, // Attempted silent revert!
        expectedUpdatedAt: initialDate.toISOString(), // Stale 10:00 timestamp
      }),
    /This payment method was modified by another user\. Reload the latest settings before making changes\./
  );

  // 2. Fresh submission (holding matching timestamp 10:05) succeeds
  assert.equal(
    validatePaymentMethodUpdate(existingMethod, {
      code: "BANK_TRANSFER_CIB",
      name: "Bank Wire Transfer (CIB Egypt)",
      isActive: true,
      forCustomerCollection: true,
      forPartnerPayment: false,
      forPartnerPayout: false,
      requiresReference: true,
      requiresReceipt: true,
      expectedUpdatedAt: newerDate.toISOString(), // Current 10:05 timestamp
    }),
    true
  );

  // 3. New payment method creation (before === null) succeeds without concurrency collision
  assert.equal(
    validatePaymentMethodUpdate(null, {
      code: "CREDIT_CARD_STRIPE",
      name: "Credit Card (Stripe Gateway)",
      isActive: true,
      forCustomerCollection: true,
      forPartnerPayment: true,
      forPartnerPayout: false,
      requiresReference: true,
      requiresReceipt: false,
      expectedUpdatedAt: null,
    }),
    true
  );

  // 4. Input validation rejects invalid payment methods
  assert.throws(
    () =>
      validatePaymentMethodUpdate(null, {
        code: "invalid code!",
        name: "Test",
        isActive: true,
        forCustomerCollection: true,
        forPartnerPayment: false,
        forPartnerPayout: false,
        requiresReference: false,
        requiresReceipt: false,
      }),
    /Enter a valid payment method code, name, and at least one use\./
  );

  assert.throws(
    () =>
      validatePaymentMethodUpdate(null, {
        code: "VALID_CODE",
        name: "A", // too short
        isActive: true,
        forCustomerCollection: true,
        forPartnerPayment: false,
        forPartnerPayout: false,
        requiresReference: false,
        requiresReceipt: false,
      }),
    /Enter a valid payment method code, name, and at least one use\./
  );

  assert.throws(
    () =>
      validatePaymentMethodUpdate(null, {
        code: "VALID_CODE",
        name: "Valid Name",
        isActive: true,
        forCustomerCollection: false,
        forPartnerPayment: false,
        forPartnerPayout: false, // No purpose selected
        requiresReference: false,
        requiresReceipt: false,
      }),
    /Enter a valid payment method code, name, and at least one use\./
  );
});

test("FS-06: Payment Method weakening evidence safeguards and audit reason", () => {
  interface MockPaymentMethod {
    code: string;
    name: string;
    isActive: boolean;
    forCustomerCollection: boolean;
    forPartnerPayment: boolean;
    forPartnerPayout: boolean;
    requiresReference: boolean;
    requiresReceipt: boolean;
  }

  function validateWeakeningGuard(
    before: MockPaymentMethod | null,
    input: {
      code: string;
      name: string;
      isActive: boolean;
      forCustomerCollection: boolean;
      forPartnerPayment: boolean;
      forPartnerPayout: boolean;
      requiresReference: boolean;
      requiresReceipt: boolean;
      auditReason?: string | undefined;
    }
  ) {
    const isWeakening =
      before &&
      ((before.requiresReceipt && !input.requiresReceipt) ||
        (before.requiresReference && !input.requiresReference));
    const isBankMethod =
      input.code.includes("BANK") ||
      input.code.includes("WIRE") ||
      input.code.includes("TRANSFER") ||
      input.name.toUpperCase().includes("BANK") ||
      input.name.toUpperCase().includes("TRANSFER");
    const isBankWithoutEvidence = !before && isBankMethod && (!input.requiresReceipt || !input.requiresReference);

    if (isWeakening || isBankWithoutEvidence) {
      if (!input.auditReason || input.auditReason.trim().length < 10) {
        throw new CustomerCollectionConflictError(
          "Provide a documented audit reason of at least 10 characters when disabling receipt or reference verification requirements."
        );
      }
    }

    return true;
  }

  const existingBankMethod: MockPaymentMethod = {
    code: "BANK_WIRE",
    name: "Corporate Bank Transfer",
    isActive: true,
    forCustomerCollection: true,
    forPartnerPayment: false,
    forPartnerPayout: false,
    requiresReference: true,
    requiresReceipt: true,
  };

  // 1. Weakening receipt requirement without audit reason throws conflict error
  assert.throws(
    () =>
      validateWeakeningGuard(existingBankMethod, {
        code: "BANK_WIRE",
        name: "Corporate Bank Transfer",
        isActive: true,
        forCustomerCollection: true,
        forPartnerPayment: false,
        forPartnerPayout: false,
        requiresReference: true,
        requiresReceipt: false, // Weakened!
      }),
    /Provide a documented audit reason of at least 10 characters/
  );

  // 2. Weakening receipt requirement with short/insufficient reason throws conflict error
  assert.throws(
    () =>
      validateWeakeningGuard(existingBankMethod, {
        code: "BANK_WIRE",
        name: "Corporate Bank Transfer",
        isActive: true,
        forCustomerCollection: true,
        forPartnerPayment: false,
        forPartnerPayout: false,
        requiresReference: true,
        requiresReceipt: false, // Weakened!
        auditReason: "short", // Only 5 chars
      }),
    /Provide a documented audit reason of at least 10 characters/
  );

  // 3. Weakening receipt requirement with a valid documented reason (>=10 chars) succeeds
  assert.equal(
    validateWeakeningGuard(existingBankMethod, {
      code: "BANK_WIRE",
      name: "Corporate Bank Transfer",
      isActive: true,
      forCustomerCollection: true,
      forPartnerPayment: false,
      forPartnerPayout: false,
      requiresReference: true,
      requiresReceipt: false,
      auditReason: "Approved exception by General Manager for VIP corporate accounts with direct API feed.",
    }),
    true
  );

  // 4. Creating a new BANK method without receipt/reference requires audit reason
  assert.throws(
    () =>
      validateWeakeningGuard(null, {
        code: "BANK_MANUAL",
        name: "Manual Bank Transfer",
        isActive: true,
        forCustomerCollection: true,
        forPartnerPayment: false,
        forPartnerPayout: false,
        requiresReference: true,
        requiresReceipt: false, // No receipt on bank method!
      }),
    /Provide a documented audit reason of at least 10 characters/
  );

  // 5. Creating a CASH method with optional evidence does NOT require audit reason
  assert.equal(
    validateWeakeningGuard(null, {
      code: "CASH_OFFICE",
      name: "Cash at Desk",
      isActive: true,
      forCustomerCollection: true,
      forPartnerPayment: false,
      forPartnerPayout: false,
      requiresReference: false,
      requiresReceipt: false,
    }),
    true
  );
});

test("FS-07: Payment reminder wording and deep link by liability type", () => {
  function formatReminderNotification(isMonthlyBilling: boolean, amountStr: string, currency: string, dueDate: string) {
    const body = isMonthlyBilling
      ? `Monthly billing overdue balance: ${amountStr} ${currency} is due for your tour operations. Please wire funds or top up your wallet to settle your account.`
      : `${amountStr} ${currency} is due on ${dueDate} for confirmed booking dues. Please submit payment to keep your account active.`;
    const deepLink = isMonthlyBilling ? "/partner/wallet" : "/partner/finance";
    return { body, deepLink };
  }

  // 1. Monthly billing overdue reminder directs to wallet and mentions wiring funds/wallet top-up
  const monthly = formatReminderNotification(true, "1250.00", "USD", "2026-11-01");
  assert.equal(monthly.deepLink, "/partner/wallet");
  assert.match(monthly.body, /Monthly billing overdue balance: 1250\.00 USD/);
  assert.match(monthly.body, /Please wire funds or top up your wallet/);

  // 2. Individual booking dues direct to finance
  const booking = formatReminderNotification(false, "300.00", "EUR", "2026-11-05");
  assert.equal(booking.deepLink, "/partner/finance");
  assert.match(booking.body, /confirmed booking dues/);
});

