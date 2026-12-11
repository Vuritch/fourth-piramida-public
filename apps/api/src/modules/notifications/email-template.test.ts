import assert from "node:assert/strict";
import test from "node:test";
import { renderBrandedEmailHtml, escapeHtml } from "./email-template.js";
import { prepareLocalizedTransactionalEmail, type TransactionalEmailOptions } from "../localization/localized-email.js";
import { openData } from "../../sealed-data.js";

test("escapeHtml safely escapes special HTML entities", () => {
  assert.equal(
    escapeHtml('<script>alert("xss")</script>&foo'),
    "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;foo"
  );
});

test("renderBrandedEmailHtml renders branded header, badge, and footer", () => {
  const html = renderBrandedEmailHtml({
    subject: "Booking confirmed",
    body: "Your booking has been approved and confirmed by dispatch.",
    badge: "CONFIRMED",
  });

  assert.ok(html.includes("FOURTH PIRAMIDA"));
  assert.ok(html.includes("Cairo Operations Hub"));
  assert.ok(html.includes("CONFIRMED"));
  assert.ok(html.includes("Booking confirmed"));
  assert.ok(html.includes("operations@fourth-piramida.com"));
  assert.ok(html.includes("+20 2 3345 6789"));
  assert.ok(html.includes("dir=\"ltr\""));
});

test("renderBrandedEmailHtml renders styled tour time slot card with bold booking reference and details", () => {
  const html = renderBrandedEmailHtml({
    subject: "Tour Time Slot timing verified",
    body: "The tour time slot timing has been verified.",
    bookingReference: "FP-83921",
    details: [
      { label: "Tour Experience", value: "Giza Pyramids & Sphinx Expedition" },
      { label: "Tour Date", value: "25 Oct 2026" },
      { label: "Tour Time Slot", value: "09:00 AM (Africa/Cairo)" },
      { label: "Guide Language", value: "German (Deutsch)" },
    ],
    ctaUrl: "https://portal.fourth-piramida.local/partner/bookings?bookingId=123",
    ctaLabel: "View Booking",
  });

  assert.ok(html.includes("FP-83921"));
  assert.ok(html.includes("OFFICIAL BOOKING REFERENCE"));
  assert.ok(html.includes("Giza Pyramids &amp; Sphinx Expedition"));
  assert.ok(html.includes("German (Deutsch)"));
  assert.ok(html.includes("09:00 AM (Africa/Cairo)"));
  assert.ok(html.includes("View Booking"));
  assert.ok(html.includes("https://portal.fourth-piramida.local/partner/bookings?bookingId=123"));
});

test("renderBrandedEmailHtml auto-detects booking reference and action URL from plain text", () => {
  const html = renderBrandedEmailHtml({
    subject: "Tour Time Slot moved by Platform Admin",
    body: "Booking FP-99412 tour time slot moved. Review at https://portal.fourth-piramida.local/bookings?bookingId=456",
  });

  assert.ok(html.includes("FP-99412"));
  assert.ok(html.includes("OFFICIAL BOOKING REFERENCE"));
  assert.ok(html.includes("https://portal.fourth-piramida.local/bookings?bookingId=456"));
  assert.ok(html.includes("View Booking"));
});

test("renderBrandedEmailHtml supports Arabic RTL formatting", () => {
  const html = renderBrandedEmailHtml({
    subject: "تحديث تفاصيل الحجز",
    body: "تم تحديث تفاصيل الحجز الخاص بك.",
    locale: "ar",
    bookingReference: "FP-12345",
  });

  assert.ok(html.includes("dir=\"rtl\""));
  assert.ok(html.includes("lang=\"ar\""));
  assert.ok(html.includes("مركز عمليات القاهرة"));
  assert.ok(html.includes("FP-12345"));
});

test("renderBrandedEmailHtml renders official logo image and vector QR code ticket stub", () => {
  const html = renderBrandedEmailHtml({
    subject: "Pickup arranged by admin",
    body: "FP-2026-63: Admin arranged pickup at 07:30.",
    bookingReference: "FP-2026-63",
    hasAttachment: true,
  });

  // Asserts official brand logo image element
  assert.ok(html.includes("<img src="));
  assert.ok(html.includes("alt=\"Fourth Piramida\""));
  assert.ok(html.includes("/brand/fourth-piramida-logo-email.png"));

  // Asserts vector QR code ticket stub
  assert.ok(html.includes("<svg xmlns=\"http://www.w3.org/2000/svg\""));
  assert.ok(html.includes("SCAN TO VERIFY"));
  assert.ok(html.includes("Official Pass"));

  // Asserts voucher attachment notice
  assert.ok(html.includes("Official PDF Ticket &amp; Voucher Attached"));
});

test("prepareLocalizedTransactionalEmail renders built-in ar, de, and pl emails cleanly with zero custom DB rows", async () => {
  for (const [locale, dir] of [["ar", "rtl"], ["de", "ltr"], ["pl", "ltr"]] as const) {
    const fakeReader = {
      user: { findUnique: async () => ({ preferredLanguageCode: locale, role: "PARTNER_ADMIN", accessRole: { permissions: ["bookings.view", "bookings.documents"] } }) },
      platformLanguage: {
        findFirst: async () => ({ code: "en" }),
        findUnique: async () => ({ isEnabled: true, isSource: false, direction: dir.toUpperCase() as "LTR" | "RTL" }),
      },
      uiTranslation: { findMany: async () => [] },
    };

    const queued = await prepareLocalizedTransactionalEmail(
      "partner@example.invalid",
      "u-test",
      "Booking confirmed",
      "Booking {reference} has been confirmed and is ready for tour service.",
      { reference: "FP-2026-0099" },
      undefined,
      {
        reader: fakeReader as unknown as NonNullable<TransactionalEmailOptions["reader"]>,
        bookingReference: "FP-2026-0099",
        ctaUrl: "https://portal.example.invalid/partner/bookings?bookingId=123",
        ctaLabel: "View Booking",
        badge: "BOOKING NOTICE",
        details: [
          { label: "Tour Experience", value: "Private Giza Pyramids" },
          { label: "Tour Date", value: "25 Nov 2026" },
          { label: "Tour Time Slot", value: "09:00 (Africa/Cairo)" },
          { label: "Guests", value: "2 Travelers" },
        ],
      },
    );

    const payload = JSON.parse(openData(queued.envelope, "mail-outbox")) as { subject: string; body: string; html: string };
    const visibleHtml = payload.html.replace(/<!--[\s\S]*?-->/g, "");
    assert.notEqual(payload.subject, "Booking confirmed", `${locale} subject must use built-in dictionary`);
    assert.ok(!payload.body.includes("has been confirmed and is ready"), `${locale} body must use built-in dictionary`);
    assert.ok(payload.html.includes(`dir="${dir}"`), `${locale} HTML must set dir=${dir}`);
    assert.ok(payload.html.includes(`lang="${locale}"`), `${locale} HTML must set lang=${locale}`);
    for (const english of ["BOOKING NOTICE", "Tour Experience", "Tour Time Slot", "Guests", "View Booking", "Cairo Central Operations Hub", "All rights reserved.", "Official PDF Ticket"]) {
      assert.ok(!visibleHtml.includes(english), `${locale} HTML leaked English string "${english}"`);
    }
  }
});

