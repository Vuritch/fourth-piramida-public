import assert from "node:assert/strict";
import test from "node:test";
import { voucherHtml, statementHtml } from "../apps/api/dist/modules/documents/document-template.js";

const assets = { fontCss: "", logo: "data:image/png;base64," };

test("Voucher in Arabic produces RTL markup with localized passenger age groups and pickup copy", () => {
  const voucher = {
    reference: "FP-2026-000010",
    version: 3,
    generatedAt: new Date("2026-10-04"),
    title: "رحلة الأهرامات",
    status: "CONFIRMED",
    serviceDate: new Date("2026-10-15"),
    startTime: "09:00",
    timeZone: "Africa/Cairo",
    guestName: "أحمد علي",
    adults: 2,
    children: 1,
    infants: 0,
    hotel: "فندق ماريوت",
    pickupTime: "08:15",
    pickupArranged: true,
    location: "الجيزة",
    instructions: "يرجى ارتداء قبعة وإحضار ماء.",
    extras: ["غداء"],
    agency: "وكالة النيل",
    agencyPhone: "+201000000000",
    qrSvg: '<svg viewBox="0 0 100 100"></svg>',
    passengers: [{ name: "أحمد علي", ageGroup: "Adult" }, { name: "سارة علي", ageGroup: "Child" }]
  };

  const ar = { locale: "ar", direction: "RTL", messages: {} };
  const html = voucherHtml(voucher, ar, assets);

  assert.ok(html.includes('dir="rtl"'), "HTML should have dir=rtl");
  assert.ok(html.includes("قسيمة الحجز"), "Should contain Arabic voucher title");
  assert.ok(html.includes("مسار الرحلة"), "Should contain Arabic journey timeline");
  assert.ok(html.includes("الالتقاء والاستقبال"), "Should contain Arabic pickup title");
  assert.ok(html.includes("تم تأكيد وترتيب النقل"), "Should contain pickup arranged badge");
  assert.ok(html.includes("08:15"), "Should contain pickup time");
  assert.ok(html.includes("البالغون"), "Should contain adults count in Arabic");
  assert.ok(html.includes("الأطفال"), "Should contain children count in Arabic");
  assert.ok(html.includes("الرضع"), "Should contain infants count in Arabic");
  // Check translated passenger age groups
  assert.ok(html.includes("(بالغ)"), "Should translate passenger age group Adult to بالغ");
  assert.ok(html.includes("(طفل)"), "Should translate passenger age group Child to طفل");
});

test("Statement in Arabic produces RTL markup with fully translated status, data origin, and footnotes", () => {
  const statement = {
    reference: "ST-2026-0001",
    generatedAt: new Date("2026-10-04"),
    agency: "وكالة النيل",
    currency: "USD",
    status: "CLOSED",
    periodStart: new Date("2026-09-01"),
    periodEnd: new Date("2026-10-01"),
    opening: "100.00",
    closing: "150.00",
    contextMode: "FROZEN_AT_PREPARATION",
    lines: [
      {
        date: new Date("2026-09-10"),
        reference: "FP-123",
        tourTitle: "رحلة الأهرامات",
        description: "رحلة الأهرامات",
        amount: "50.00",
        tourCost: "50.00",
        paxCount: "2",
        category: "Booking Charge"
      }
    ],
    correction: null
  };

  const ar = { locale: "ar", direction: "RTL", messages: {} };
  const html = statementHtml(statement, ar, assets);

  assert.ok(html.includes('dir="rtl"'), "HTML should have dir=rtl");
  assert.ok(html.includes("كشف حساب الشريك"), "Should contain Arabic statement title");
  assert.ok(html.includes("الرصيد الافتتاحي"), "Should contain opening balance");
  assert.ok(html.includes("الرصيد الختامي"), "Should contain closing balance");
  assert.ok(html.includes("إجمالي المبالغ المدينة"), "Should contain total debits");
  assert.ok(html.includes("إجمالي المبالغ الدائنة"), "Should contain total credits");
  assert.ok(html.includes("مغلق (معترف به)"), "Should translate CLOSED status to مغلق (معترف به)");
  assert.ok(html.includes("أصل البيانات:"), "Should translate Data Origin: to أصل البيانات:");
  assert.ok(html.includes("لقطة مجمدة عند التحضير"), "Should translate Frozen Snapshot at Preparation");
  assert.ok(html.includes("تم إقرار المراجعة · تم تتبع الدفعة المستحقة في دفتر الأستاذ"), "Should translate closed review banner");
  assert.ok(html.includes("قيم كشف الحساب هي لقطات محفوظة مجمدة في تاريخ الإعداد"), "Should translate frozen footnote");
});

test("Statement in Polish & German translates CLOSED status, data origin and review banners", () => {
  const statement = {
    reference: "ST-2026-0001",
    generatedAt: new Date("2026-10-04"),
    agency: "Reisebüro",
    currency: "USD",
    status: "CLOSED",
    periodStart: new Date("2026-09-01"),
    periodEnd: new Date("2026-10-01"),
    opening: "100.00",
    closing: "150.00",
    contextMode: "FROZEN_AT_PREPARATION",
    lines: [],
    correction: null
  };

  const pl = { locale: "pl", direction: "LTR", messages: {} };
  const plHtml = statementHtml(statement, pl, assets);
  assert.ok(plHtml.includes("Zamknięte (potwierdzone)"), "PL status");
  assert.ok(plHtml.includes("Pochodzenie danych:"), "PL Data Origin");
  assert.ok(plHtml.includes("Zamrożone zdjęcie podczas przygotowań"), "PL Frozen Snapshot");

  const de = { locale: "de", direction: "LTR", messages: {} };
  const deHtml = statementHtml(statement, de, assets);
  assert.ok(deHtml.includes("Geschlossen (bestätigt)"), "DE status");
  assert.ok(deHtml.includes("Datenherkunft:"), "DE Data Origin");
  assert.ok(deHtml.includes("Eingefrorener Schnappschuss bei der Vorbereitung"), "DE Frozen Snapshot");
});
