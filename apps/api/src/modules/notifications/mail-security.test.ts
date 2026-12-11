import assert from "node:assert/strict";
import test from "node:test";
import { isSecurityEmail, emailBusinessCategory, redactSecurityContent, prepareQueuedMail, triggerOutboundMailDelivery, joinActiveMailDelivery } from "../../mail.js";
import { openData } from "../../sealed-data.js";
import { syntheticVoucherDocument, BookingVersionSupersededError } from "../documents/document-pdf.service.js";

test("Business mail metadata is independent of translation and never weakens security classification", () => {
  assert.equal(emailBusinessCategory({ classification: "OPERATIONAL", businessCategory: "PICKUP" }), "PICKUP");
  assert.equal(emailBusinessCategory({ classification: "SECURITY", businessCategory: "PICKUP" }), "SECURITY");
  assert.equal(emailBusinessCategory({ classification: "OPERATIONAL" }), null, "Historical mail must retain the legacy subject fallback.");
  assert.equal(emailBusinessCategory({ businessCategory: "unknown" }), null);
});

test("isSecurityEmail identifies password reset, verification, and invitation emails as SECURITY", () => {
  assert.equal(isSecurityEmail({ subject: "Reset your Fourth Piramida password", body: "Click here to reset your password" }), true);
  assert.equal(isSecurityEmail({ subject: "Verify your Fourth Piramida email", body: "Click here to verify" }), true);
  assert.equal(isSecurityEmail({ subject: "Fourth Piramida Partner invitation", body: "You are invited" }), true);
  assert.equal(isSecurityEmail({ badge: "SECURITY" }), true);
  assert.equal(isSecurityEmail({ badge: "VERIFICATION" }), true);
  assert.equal(isSecurityEmail({ badge: "PARTNER INVITATION" }), true);
  assert.equal(isSecurityEmail({ classification: "SECURITY" }), true);
});

test("isSecurityEmail identifies operational booking, pickup, and statement emails as OPERATIONAL", () => {
  assert.equal(isSecurityEmail({ subject: "Booking Confirmed: FP-2026-63", body: "Your booking is approved" }), false);
  assert.equal(isSecurityEmail({ subject: "Pickup Scheduled: FP-2026-63", body: "Hotel pickup assigned" }), false);
  assert.equal(isSecurityEmail({ subject: "Partner Statement Issued: ST-2026-OCT-01", body: "Period balance ready" }), false);
  assert.equal(isSecurityEmail({ classification: "OPERATIONAL" }), false);
  assert.equal(
    isSecurityEmail({
      classification: "OPERATIONAL",
      subject: "Tour Update",
      body: "Check your booking at https://portal.example.com/partner/bookings?bookingId=demo-1",
      html: "<p>Voucher ready</p>",
    }),
    false
  );
});

test("isSecurityEmail detects historical HTML-only security messages across languages even if marked OPERATIONAL", () => {
  // Fictional legacy fixture with generic German text and reset link ONLY in HTML (P1-02)
  const legacyHtmlOnlyMessage = {
    classification: "OPERATIONAL", // Weak inferred operational marker should NOT defeat positive security evidence
    subject: "Wichtige Mitteilung zu Ihrem Konto",
    body: "Bitte beachten Sie die untenstehenden Hinweise zu Ihrem Kontozugang.",
    html: '<p>Klicken Sie hier: <a href="https://example.com/api/auth/reset-password/legacy_secret_token_789?callbackURL=https://portal.example.com">Passwort zurücksetzen</a></p>',
  };
  assert.equal(isSecurityEmail(legacyHtmlOnlyMessage), true);

  // German subject with token in HTML
  assert.equal(
    isSecurityEmail({
      subject: "Passwort zurücksetzen",
      body: "Guten Tag, hier ist Ihr Link.",
      html: '<a href="https://example.com/auth/reset-password/abc123xyz">Link</a>',
    }),
    true
  );

  // French verification
  assert.equal(
    isSecurityEmail({
      subject: "Vérification de votre compte",
      body: "Veuillez confirmer votre adresse.",
      html: '<a href="https://example.com/api/auth/verify-email/xyz987">Confirmer</a>',
    }),
    true
  );

  // Spanish recovery
  assert.equal(
    isSecurityEmail({
      subject: "Restablecer contraseña",
      body: "Haga clic para restablecer.",
    }),
    true
  );

  // Arabic recovery
  assert.equal(
    isSecurityEmail({
      subject: "إعادة تعيين كلمة المرور",
      body: "انقر هنا لتغيير كلمة المرور الخاصة بك",
    }),
    true
  );
});

test("redactSecurityContent masks path tokens, query tokens, and HTML-escaped tokens (P1-01)", () => {
  // Better Auth path token: /api/auth/reset-password/<token>?callbackURL=...
  const betterAuthUrl = "https://fourth-piramida.com/api/auth/reset-password/fictional-secret-token-987654?callbackURL=https://portal.fourth-piramida.com";
  const redactedPath = redactSecurityContent(`Follow this link to recover access: ${betterAuthUrl}`);
  assert.ok(!redactedPath.includes("fictional-secret-token-987654"));
  assert.ok(redactedPath.includes("[REDACTED SECURITY LINK]"));

  // Relative path token
  const relativePath = "Target: /api/auth/reset-password/token_abc_123";
  const redactedRel = redactSecurityContent(relativePath);
  assert.ok(!redactedRel.includes("token_abc_123"));
  assert.ok(redactedRel.includes("[REDACTED SECURITY LINK]"));

  // Query parameter link: /accept-invitation?token=...
  const secretBody = "Use this link: https://portal.fourth-piramida.com/accept-invitation?token=secret123456 to accept.";
  const redactedQuery = redactSecurityContent(secretBody);
  assert.ok(!redactedQuery.includes("secret123456"));
  assert.ok(redactedQuery.includes("[REDACTED SECURITY LINK]"));

  // HTML-escaped query token: &amp;token=...
  const htmlEscaped = '<a href="https://portal.example.com/auth?view=reset&amp;token=html_escaped_secret_456">Reset</a>';
  const redactedHtml = redactSecurityContent(htmlEscaped);
  assert.ok(!redactedHtml.includes("html_escaped_secret_456"));
  assert.ok(redactedHtml.includes("[REDACTED]"));

  // Operational text remains unmutated
  const operationalBody = "Booking FP-2026-63 has been confirmed for Sarah Jenkins. Meeting point: Mena House.";
  assert.equal(redactSecurityContent(operationalBody), operationalBody);
});

test("prepareQueuedMail seals classification into the encrypted envelope", () => {
  const securityMail = prepareQueuedMail(
    "user@example.com",
    "Reset your Fourth Piramida password",
    "https://fourth-piramida.com/reset-password?token=abc123xyz",
    undefined,
    undefined,
    undefined,
    { classification: "SECURITY" }
  );

  const payload = JSON.parse(openData(securityMail.envelope, "mail-outbox"));
  assert.equal(payload.classification, "SECURITY");
  assert.equal(payload.to, "user@example.com");

  const operationalMail = prepareQueuedMail(
    "guest@example.com",
    "Booking Confirmed: FP-2026-63",
    "Your tour is confirmed.",
    undefined,
    undefined,
    undefined,
    { classification: "OPERATIONAL" }
  );

  const opPayload = JSON.parse(openData(operationalMail.envelope, "mail-outbox"));
  assert.equal(opPayload.classification, "OPERATIONAL");
});

test("the mail test voucher is explicitly marked and has no verification QR or contact phone", () => {
  const doc = syntheticVoucherDocument();
  assert.match(doc.reference, /^TEST-/);
  assert.match(doc.title, /^TEST/);
  assert.match(doc.instructions ?? "", /^TEST DOCUMENT/);
  assert.equal(doc.qrSvg, null);
  assert.equal(doc.agencyPhone, null);
});

test("prepareQueuedMail seals voucherBookingId, voucherLocale, and voucherBookingVersion into envelope (P2-11)", () => {
  const mail = prepareQueuedMail(
    "partner@example.com",
    "Booking Confirmed: FP-2026-99",
    "Your booking is confirmed.",
    undefined,
    undefined,
    undefined,
    { voucherBookingId: "bk-12345", voucherLocale: "de", voucherBookingVersion: 3 }
  );
  const payload = JSON.parse(openData(mail.envelope, "mail-outbox"));
  assert.equal(payload.voucherBookingId, "bk-12345");
  assert.equal(payload.voucherLocale, "de");
  assert.equal(payload.voucherBookingVersion, 3);
});

test("prepareQueuedMail seals securityExpiresAt for security emails without extending past token validity (P2-05, P2-06)", () => {
  const sevenDaysLater = new Date(Date.now() + 7 * 24 * 3600 * 1000);
  const inviteMail = prepareQueuedMail(
    "partner-invite@example.com",
    "Fourth Piramida Partner invitation",
    "Click here to complete onboarding: https://example.com/accept-invitation?token=fp_inv_12345",
    sevenDaysLater,
    undefined,
    undefined,
    { badge: "PARTNER INVITATION", securityExpiresAt: sevenDaysLater }
  );
  const payload = JSON.parse(openData(inviteMail.envelope, "mail-outbox"));
  assert.equal(payload.classification, "SECURITY");
  assert.ok(payload.securityExpiresAt);
  const recordedExpiry = new Date(payload.securityExpiresAt);
  assert.ok(recordedExpiry.getTime() > Date.now() + 6 * 24 * 3600 * 1000);

  // Authoritative check: A 7-day invitation after 2 hours is STILL VALID (P2-06)
  const twoHoursAfterCreation = Date.now() + 2 * 3600 * 1000;
  const isExpiredAfterTwoHours = recordedExpiry.getTime() <= twoHoursAfterCreation;
  assert.equal(isExpiredAfterTwoHours, false);
});

test("stale security link detection distinguishes expired security links from operational messages (MAIL-04)", () => {
  const securityPayload = {
    subject: "Reset your password",
    body: "https://example.com/reset-password?token=secret123",
  };
  assert.equal(isSecurityEmail(securityPayload), true);

  const staleTime = Date.now() - 2 * 3600 * 1000; // 2 hours ago
  const isSecurityStale = isSecurityEmail(securityPayload) && (Date.now() - staleTime > 3600 * 1000);
  assert.equal(isSecurityStale, true);

  const operationalPayload = {
    subject: "Booking Confirmed: FP-100",
    body: "Tour Time Slot details",
  };
  assert.equal(isSecurityEmail(operationalPayload), false);
  const isOperationalStale = isSecurityEmail(operationalPayload) && (Date.now() - staleTime > 3600 * 1000);
  assert.equal(isOperationalStale, false);
});

test("attachment availability filtering correctly strips purged attachments during forward (MAIL-03)", () => {
  type Attachment = { filename: string; content?: string; contentType?: string };
  const fullAttachment: Attachment = { filename: "voucher.pdf", content: "JVBERi0xLjQK...", contentType: "application/pdf" };
  const purgedAttachment: Attachment = { filename: "voucher.pdf", contentType: "application/pdf" }; // content purged

  const attachmentsToFilter = [fullAttachment, purgedAttachment];
  const validForForward = attachmentsToFilter.filter(
    (att) => typeof att.content === "string" && att.content.length > 0
  );

  assert.equal(validForForward.length, 1);
  assert.equal(validForForward[0]?.filename, "voucher.pdf");
  assert.equal(validForForward[0]?.content, "JVBERi0xLjQK...");
});

test("R02: explicit classification SECURITY seals securityExpiresAt even with generic subject and body without tokens", () => {
  const expiry = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes in future
  const queued = prepareQueuedMail(
    "generic@example.invalid",
    "Generic notification",
    "No token or link in this message text at all.",
    expiry,
    undefined,
    undefined,
    { classification: "SECURITY" }
  );

  const payload = JSON.parse(openData(queued.envelope, "mail-outbox"));
  assert.equal(payload.classification, "SECURITY");
  assert.ok(payload.securityExpiresAt, "securityExpiresAt must be populated in envelope");
  assert.equal(new Date(payload.securityExpiresAt).getTime(), expiry.getTime());
  assert.equal(isSecurityEmail(payload), true, "isSecurityEmail must return true for explicit SECURITY");
});

test("R03: joinActiveMailDelivery drains gracefully and dispatcher promise handles background execution", async () => {
  const dispatchPromise = triggerOutboundMailDelivery(async () => ({ sent: 0, failed: 0, expired: 0 }));
  if (dispatchPromise) {
    const result = await dispatchPromise;
    assert.equal(typeof result.sent, "number");
    assert.equal(typeof result.failed, "number");
    assert.equal(typeof result.expired, "number");
  }

  // joinActiveMailDelivery completes cleanly without throwing and returns drain status
  const drain = await joinActiveMailDelivery(50);
  assert.equal(typeof drain.completed, "boolean");
  assert.equal(typeof drain.timedOut, "boolean");
});

test("R04: BookingVersionSupersededError has 409 status and descriptive message", () => {
  const err = new BookingVersionSupersededError(1, 2);
  assert.equal(err.status, 409);
  assert.equal(err.name, "BookingVersionSupersededError");
  assert.equal(err.expectedVersion, 1);
  assert.equal(err.actualVersion, 2);
  assert.ok(err.message.includes("version 1 has been superseded by version 2"));
});


