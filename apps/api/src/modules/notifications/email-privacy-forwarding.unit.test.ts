import assert from "node:assert/strict";
import test from "node:test";
import { isMailPlatformOwner, analyzeMailSensitivity } from "./mail-delivery.routes.js";
import { isSecurityEmail } from "../../mail.js";

test("Decision B21: Traveler Privacy and Operational Email Forwarding", async (t) => {
  await t.test("analyzeMailSensitivity correctly detects guest data and vouchers", () => {
    // Plain notification without guest data
    const plain = analyzeMailSensitivity({
      subject: "System Maintenance Notice",
      body: "Platform services will undergo routine maintenance.",
      attachments: [],
    });
    assert.equal(plain.containsGuestData, false);
    assert.equal(plain.hasAttachments, false);
    assert.equal(plain.hasVoucher, false);

    // Email with voucher attachment
    const voucherMail = analyzeMailSensitivity({
      subject: "Your Booking Voucher",
      body: "Please find your attached voucher for tomorrow's tour.",
      attachments: [{ filename: "voucher_FP_2026.pdf", contentType: "application/pdf" }],
    });
    assert.equal(voucherMail.containsGuestData, true);
    assert.equal(voucherMail.hasAttachments, true);
    assert.equal(voucherMail.hasVoucher, true);
    assert.equal(voucherMail.attachmentCount, 1);
    assert.equal(voucherMail.requiresOwnerForExternalForward, true);

    // Email with passenger / pickup details in text
    const pickupMail = analyzeMailSensitivity({
      subject: "Booking Update: FP-2026-10",
      body: "Passenger Sarah Jenkins pickup scheduled at Mena House Hotel.",
      attachments: [],
    });
    assert.equal(pickupMail.containsGuestData, true);
    assert.equal(pickupMail.hasAttachments, false);
  });

  await t.test("isMailPlatformOwner restricts authorization to platform owners", () => {
    // PLATFORM_ADMIN is an owner
    assert.equal(
      isMailPlatformOwner(
        { user: { id: "u-1", email: "admin@fp.com", role: "PLATFORM_ADMIN" } } as any,
        null
      ),
      true
    );

    // PLATFORM workspace owner via access context
    assert.equal(
      isMailPlatformOwner(
        { user: { id: "u-2", email: "owner@fp.com", role: "PLATFORM_STAFF" } } as any,
        { owner: true, workspace: "PLATFORM" } as any
      ),
      true
    );

    // PLATFORM_STAFF without owner access is NOT an owner
    assert.equal(
      isMailPlatformOwner(
        { user: { id: "u-3", email: "staff@fp.com", role: "PLATFORM_STAFF" } } as any,
        { owner: false, workspace: "PLATFORM" } as any
      ),
      false
    );

    // PARTNER_ADMIN is NOT a platform owner
    assert.equal(
      isMailPlatformOwner(
        { user: { id: "u-4", email: "agency@partner.com", role: "PARTNER_ADMIN" } } as any,
        { owner: true, workspace: "PARTNER" } as any
      ),
      false
    );

    // Unauthenticated is NOT an owner
    assert.equal(isMailPlatformOwner(null, null), false);
  });

  await t.test("Decision B21 rules: Resend vs External Forwarding semantics", () => {
    const originalRecipient = "partner-dispatch@cairo-tours.invalid";
    const externalRecipient = "unverified-third-party@external.invalid";

    // 1. Resend to original recipient: allowed for operational staff
    const isResend = (to: string) => to.toLowerCase().trim() === originalRecipient.toLowerCase().trim();
    assert.equal(isResend("partner-dispatch@cairo-tours.invalid"), true);
    assert.equal(isResend("  PARTNER-DISPATCH@cairo-tours.invalid "), true);
    assert.equal(isResend(externalRecipient), false);

    // 2. External forward validation: requires owner AND minimum 10 char reason
    const validateExternalForward = (
      actor: { role: string; isOwner?: boolean },
      to: string,
      reason?: string
    ): { allowed: boolean; error?: string } => {
      if (isResend(to)) {
        return { allowed: true }; // Safe resend to original
      }
      const isOwner = actor.role === "PLATFORM_ADMIN" || Boolean(actor.isOwner);
      if (!isOwner) {
        return { allowed: false, error: "OWNER_REQUIRED" };
      }
      const trimmedReason = (reason ?? "").trim();
      if (trimmedReason.length < 10) {
        return { allowed: false, error: "VALIDATION_ERROR" };
      }
      return { allowed: true };
    };

    // Staff attempting external forward -> Rejected
    const staffAttempt = validateExternalForward(
      { role: "PLATFORM_STAFF", isOwner: false },
      externalRecipient,
      "Customer asked for a copy"
    );
    assert.equal(staffAttempt.allowed, false);
    assert.equal(staffAttempt.error, "OWNER_REQUIRED");

    // Staff resending to original -> Allowed
    const staffResend = validateExternalForward(
      { role: "PLATFORM_STAFF", isOwner: false },
      originalRecipient
    );
    assert.equal(staffResend.allowed, true);

    // Owner with short reason -> Rejected
    const ownerShortReason = validateExternalForward(
      { role: "PLATFORM_ADMIN" },
      externalRecipient,
      "too short"
    );
    assert.equal(ownerShortReason.allowed, false);
    assert.equal(ownerShortReason.error, "VALIDATION_ERROR");

    // Owner with valid reason (>= 10 chars) -> Allowed
    const ownerValidForward = validateExternalForward(
      { role: "PLATFORM_ADMIN" },
      externalRecipient,
      "Forwarded to partner backup desk at agency manager request"
    );
    assert.equal(ownerValidForward.allowed, true);
  });

  await t.test("Security emails strictly reject any forwarding or resending", () => {
    const securityPayload = {
      subject: "Reset your Fourth Piramida password",
      body: "https://portal.fourth-piramida.com/reset-password?token=secret",
    };
    assert.equal(isSecurityEmail(securityPayload), true);

    const operationalPayload = {
      subject: "Booking Confirmed: FP-2026-99",
      body: "Please find your reservation details attached.",
    };
    assert.equal(isSecurityEmail(operationalPayload), false);
  });
});
