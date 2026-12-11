import assert from "node:assert/strict";
import test from "node:test";
import { escapeHtml, documentMoney, documentTranslator, voucherHtml, statementHtml, type VoucherDocument, type StatementDocument } from "./document-template.js";
import { uiMessageId } from "@fourth-piramida/localization";

const en = { locale: "en", direction: "LTR", messages: {} }, ar = { locale: "ar", direction: "RTL", messages: {} };
const assets = { fontCss: "", logo: "data:image/png;base64," };
const voucher: VoucherDocument = { reference: "FP-2026-000010", version: 3, generatedAt: new Date("2026-10-04"), title: 'Pyramids <script>alert("secret")</script>',
  status: "CONFIRMED", serviceDate: new Date("2026-10-15"), startTime: "09:00", timeZone: "Africa/Cairo", guestName: "Sample Guest",
  adults: 2, children: 1, infants: 0, hotel: "Sample Hotel", pickupTime: null, location: "Giza", instructions: "Bring water & a hat.",
  extras: ["Lunch"], agency: "Sample Agency", agencyPhone: "+201000000000" };
test("voucher escapes untrusted guest, tour and instruction text and separates pickup from tour time slot", () => {
  assert.equal(escapeHtml('<img src="x" onerror="alert(1)">'), "&lt;img src=&quot;x&quot; onerror=&quot;alert(1)&quot;&gt;");
  const html = voucherHtml(voucher, en, assets);
  assert.ok(!html.includes("<script>")); assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("The Tour Time Slot is not the pickup time")); assert.ok(html.includes("Tour Time Slot"));
  assert.ok(!html.includes("Pickup time · <b"));
  assert.ok(html.includes("not a payment receipt"));
});
test("confirmed voucher renders QR code stub and journey milestone timeline", () => {
  const qrSvg = '<svg viewBox="0 0 100 100"><rect width="100" height="100"/></svg>';
  const html = voucherHtml({ ...voucher, qrSvg, pickupTime: "08:15" }, en, assets);
  assert.ok(html.includes("hero-qr"));
  assert.ok(html.includes(qrSvg));
  assert.ok(html.includes("Scan to verify"));
  assert.ok(html.includes("Official Pass"));
  assert.ok(html.includes("Journey Timeline"));
  assert.ok(html.includes("Meeting &amp; Pickup") || html.includes("Meeting & Pickup"));
  assert.ok(html.includes("Check-in (15m prior)"));
  assert.ok(html.includes("08:15"));
});
test("cancelled, no show and completed vouchers clearly stop advertising admission", () => {
  for (const status of ["CANCELLED", "NO_SHOW", "COMPLETED"] as const) {
    const html = voucherHtml({ ...voucher, status }, en, assets);
    assert.ok(!html.includes("Show this voucher to your pickup or admission staff."));
    assert.ok(status === "CANCELLED" ? html.includes("not valid for admission") : status === "NO_SHOW" ? html.includes("Contact your agency before travelling") : html.includes("This trip is completed"));
  }
});
test("Arabic documents use RTL and Arabic stock labels while published translations take precedence", () => {
  assert.ok(voucherHtml(voucher, ar, assets).includes('dir="rtl"'));
  assert.ok(voucherHtml(voucher, ar, assets).includes("قسيمة الحجز"));
});
test("Polish vouchers translate instructions and labels even when the UI has English fallback copy", () => {
  const pl = { locale: "pl-PL", direction: "LTR", messages: { [uiMessageId("Booking voucher")]: "Booking voucher" }, labelMessages: {} };
  const html = voucherHtml({ ...voucher, title: "Wycieczka do Gizy", instructions: null, extras: [] }, pl, assets);
  for (const phrase of ["Voucher rezerwacji", "Numer rezerwacji", "Termin", "Miejsce", "Przedział czasowy wycieczki", "Przedział czasowy wycieczki nie jest godziną odbioru", "Zapisz ten PDF na telefonie", "Ten voucher nie jest potwierdzeniem płatności", "Wygenerowano", "Wersja"]) assert.ok(html.includes(phrase), phrase);
  for (const phrase of ["Booking voucher", "Booking reference", "Tour Time Slot", "Keep this PDF", "Booked through", "payment receipt"]) assert.ok(!html.includes(phrase), phrase);
  assert.ok(html.includes("Sample Guest")); assert.ok(html.includes("Sample Hotel"));
  assert.ok(voucherHtml({ ...voucher, status: "CANCELLED" }, pl, assets).includes("Voucher nie uprawnia do wstępu"));
  assert.equal(documentTranslator({ ...pl, labelMessages: { [uiMessageId("Booking voucher")]: "Indywidualny voucher" } })("Booking voucher"), "Indywidualny voucher");
});
test("German vouchers include translated guidance, readable local time and one missing-meeting-point instruction", () => {
  const de = { locale: "de-DE", direction: "LTR", messages: {}, labelMessages: {} };
  const html = voucherHtml({ ...voucher, title: "Pyramiden von Gizeh", hotel: null, location: null, instructions: null, extras: [] }, de, assets);
  for (const phrase of ["Buchungsbestätigung", "Buchungsnummer", "Tour-Zeitfenster", "Ortszeit in Ägypten", "Details zur Hotelabholung noch ausstehend", "Speichern Sie dieses PDF", "kein Zahlungsbeleg"]) assert.ok(html.includes(phrase), phrase);
  for (const phrase of ["Booking voucher", "Tour Time Slot", "Keep this PDF", "Africa/Cairo", "Booked through"]) assert.ok(!html.includes(phrase), phrase);
  assert.equal(html.split("Kontaktieren Sie Ihr Reisebüro, um die Details zur Hotelabholung zu bestätigen.").length - 1, 1);
  assert.ok(voucherHtml({ ...voucher, status: "CANCELLED" }, de, assets).includes("berechtigt nicht zum Einlass"));
});
test("money formatting keeps large decimal balances exact and localizes Arabic digits", () => {
  assert.equal(documentMoney("999999999999.99", "USD", "en"), "999,999,999,999.99 USD");
  assert.equal(documentMoney("-0.05", "USD", "en"), "−0.05 USD");
  assert.ok(documentMoney("1000.05", "USD", "ar-EG").includes("٠٥"));
  assert.throws(() => documentMoney("100.001", "USD", "en"));
});
test("statement shows the audited correction and originally issued balance without rewriting frozen lines", () => {
  const statement: StatementDocument = { reference: "ST-SAMPLE", generatedAt: new Date("2026-10-04"), agency: "Agency", currency: "USD", status: "CLOSED", periodStart: new Date("2026-09-01"), periodEnd: new Date("2026-10-01"), opening: "100.00", closing: "999.00",
    lines: [{ date: new Date("2026-09-10"), reference: "FP-123", description: "Booking <b>charge</b>", amount: "50.00" }], correction: { originalClosing: "999.00", closing: "150.00", reason: "Frozen lines corrected", date: new Date("2026-10-02") } };
  const html = statementHtml(statement, en, assets);
  assert.ok(html.includes("999.00 USD")); assert.ok(html.includes("150.00 USD")); assert.ok(html.includes("50.00 USD"));
  assert.ok(html.includes("30/09/2026"));
  assert.ok(!html.includes("<b>charge</b>")); assert.ok(html.includes("&lt;b&gt;charge&lt;/b&gt;"));
  assert.ok(statementHtml({ ...statement, status: "PREPARED" }, en, assets).includes("Draft — not issued"));
  const polish = statementHtml({ ...statement, status: "PREPARED" }, { locale: "pl", direction: "LTR", messages: {} }, assets);
  for (const phrase of ["Zestawienie rozliczeń partnera", "Saldo początkowe", "Saldo końcowe", "Udokumentowana korekta", "Wersja robocza - niewystawiona"]) assert.ok(polish.includes(phrase), phrase);
});

test("statements never invent a bank account or classify unrelated credits as guest collections", () => {
  const document: StatementDocument = { reference:"ST-UNIQUE-REFERENCE",generatedAt:new Date("2026-10-04"),agency:"Agency",currency:"EUR",status:"CLOSED",
    periodStart:new Date("2026-09-01"),periodEnd:new Date("2026-10-01"),opening:"0.00",closing:"-20.00",correction:null,
    lines:[{date:new Date("2026-09-10"),reference:null,description:"Unrelated manual credit",amount:"-20.00"}] };
  const html=statementHtml(document,en,assets);
  assert.ok(!html.includes("AE070200000012345678001"));assert.ok(!html.includes("1098472910023"));
  assert.ok(html.includes("No verified receiving bank is configured"));
  assert.ok(html.includes("Total debits"));assert.ok(html.includes("Total credits"));
  const configured=statementHtml({...document,bankDetails:{methods:[{name:"Verified & published",details:{IBAN:"<example-only>",Bank:"Configured bank"}}]}},en,assets);
  assert.ok(configured.includes("Verified &amp; published"));assert.ok(configured.includes("&lt;example-only&gt;"));assert.ok(!configured.includes("No verified receiving bank is configured"));
});

test("statements format bank method details labels cleanly and suppress duplicate note strings", () => {
  const document: StatementDocument = {
    reference: "ST-CLEAN-FORMAT",
    generatedAt: new Date("2026-10-04"),
    agency: "Agency",
    currency: "USD",
    status: "CLOSED",
    periodStart: new Date("2026-09-01"),
    periodEnd: new Date("2026-10-01"),
    opening: "0.00",
    closing: "100.00",
    correction: null,
    lines: [
      {
        date: new Date("2026-09-10"),
        reference: "FP-101",
        description: "H Super Safari | Room 1320",
        tourTitle: "H Super Safari",
        hotel: "Desert Rose Resort",
        room: "1320",
        paxCount: "4 Pax",
        amount: "100.00",
        notes: "H Super Safari",
      },
      {
        date: new Date("2026-09-11"),
        reference: "FP-102",
        description: "Cairo Pyramids",
        tourTitle: "Cairo Pyramids",
        amount: "150.00",
        notes: "Guest requested vegetarian meal",
      },
    ],
    bankDetails: {
      methods: [
        {
          name: "National Bank of Egypt",
          details: {
            bankName: "National Bank of Egypt (NBE)",
            swiftBic: "NBEGEGCX",
            accountNumber: "1098472910023",
          },
        },
      ],
      transferMemo: "ST-CLEAN-FORMAT",
    },
  };
  const html = statementHtml(document, en, assets);
  assert.ok(html.includes("Bank Name"));
  assert.ok(html.includes("SWIFT / BIC"));
  assert.ok(html.includes("Account Number"));
  assert.ok(!html.includes("bankName"));
  assert.ok(!html.includes("swiftBic"));
  assert.ok(!html.includes("accountNumber"));

  assert.ok(html.includes("Guest requested vegetarian meal"));
  assert.ok(!html.includes('<div class="notes-text">H Super Safari</div>'));
});

test("ST-04 & ST-05: statementHtml reflects frozen vs live context and truthful balance on closed statements", () => {
  const baseStatement: StatementDocument = {
    reference: "ST-ST04-ST05",
    generatedAt: new Date("2026-10-04"),
    agency: "Nile Valley Tours",
    currency: "USD",
    status: "CLOSED",
    periodStart: new Date("2026-09-01"),
    periodEnd: new Date("2026-10-01"),
    opening: "0.00",
    closing: "1250.00",
    correction: null,
    lines: [
      { date: new Date("2026-09-15"), reference: "FP-101", description: "Cairo Day Tour", amount: "1250.00" },
    ],
    contextMode: "FROZEN_AT_PREPARATION",
  };

  const frozenHtml = statementHtml(baseStatement, en, assets);
  assert.ok(frozenHtml.includes("Data Origin:"));
  assert.ok(frozenHtml.includes("Frozen Snapshot at Preparation"));
  assert.ok(frozenHtml.includes("Amount Due to Fourth Piramida:"));
  assert.ok(frozenHtml.includes("Review Acknowledged · Outstanding payment tracked in Ledger"));
  assert.ok(!frozenHtml.includes("Account Fully Settled · No outstanding payment required"), "Closed statement with positive closing balance must not claim account is fully settled!");

  const liveHtml = statementHtml({ ...baseStatement, contextMode: "LIVE_HISTORICAL_CONTEXT" }, en, assets);
  assert.ok(liveHtml.includes("Live Historical Context"));

  const settledHtml = statementHtml({ ...baseStatement, closing: "0.00" }, en, assets);
  assert.ok(settledHtml.includes("Account Fully Settled · No outstanding payment required"));
});

test("statementHtml separates posted fee from active tour cost and labels cancelled entitlement", () => {
  const statement: StatementDocument = {
    reference: "ST-PARTIAL-CANCEL",
    generatedAt: new Date("2026-10-04"),
    agency: "Amber Travel",
    currency: "PLN",
    status: "CLOSED",
    periodStart: new Date("2026-09-01"),
    periodEnd: new Date("2026-10-01"),
    opening: "0.00",
    closing: "0.00",
    correction: null,
    lines: [
      {
        date: new Date("2026-09-10"),
        reference: "DM-202610-03-0276",
        description: "Private Aswan Highlights",
        tourTitle: "Private Aswan Highlights",
        paxCount: "1 Pax",
        paxBreakdown: "1 AD",
        cancelledPaxBreakdown: "1 AD",
        cancelledEntitlementAmount: "104.52",
        badgeLabel: "Partial Cancel",
        tourCost: "476.00",
        cancellationFee: null,
        extraCost: "300.00",
        collectionMovement: "-1252.00",
        amount: "0.00",
      },
      {
        date: new Date("2026-09-11"),
        reference: "DM-PAID-FEE",
        description: "Luxor Highlights",
        tourTitle: "Luxor Highlights",
        paxCount: "1 Pax",
        paxBreakdown: "1 AD",
        cancelledPaxBreakdown: "1 AD",
        badgeLabel: "Partial Cancel",
        tourCost: "500.00",
        cancellationFee: "50.00",
        amount: "550.00",
      },
      {
        date: new Date("2026-09-12"),
        reference: "DM-FULL-WAIVED",
        description: "Cairo Day Tour",
        tourTitle: "Cairo Day Tour",
        paxCount: "Cancelled",
        isCancellation: true,
        tourCost: "0.00",
        cancellationFee: "0.00",
        cancellationFeeStatus: "WAIVED",
        hasZeroFee: true,
        amount: "0.00",
      },
    ],
  };

  const html = statementHtml(statement, en, assets);
  // Free partial cancel row:
  assert.ok(html.includes("+476.00 PLN"));
  assert.ok(!html.includes("580.52"), "Must not blend cancelled entitlement into tour cost sum!");
  assert.ok(html.includes("104.52 PLN Price Reduction") || html.includes("Price Reduction"));

  // Paid partial cancel row:
  assert.ok(html.includes("+500.00 PLN"));
  assert.ok(html.includes("+50.00 fee"));

  // Waived full cancel row:
  assert.ok(html.includes("Waived Fee"));

  // Subtotal sits inside <tbody> (not <tfoot> so PDF does not repeat subtotal on every page)
  assert.ok(!html.includes("<tfoot>"), "Subtotal must not live in <tfoot> where Chromium repeats it per page");
  assert.ok(html.includes("table-subtotal-row"), "Subtotal row must still render at the end of tbody");
});

test("statementHtml renders period reconciliation bar when wallet transfers exist and never truncates pax reduction", () => {
  const html = statementHtml({
    reference: "ST-01A1C1CE",
    generatedAt: new Date("2026-11-09"),
    agency: "test 1",
    currency: "PLN",
    status: "CLOSED",
    periodStart: new Date("2026-10-01"),
    periodEnd: new Date("2026-11-01"),
    opening: "70908.00",
    closing: "67980.00",
    totalDebits: "94620.00",
    totalCredits: "97548.00",
    walletTransfers: {
      totalAmount: "-70908.00",
      itemCount: 80,
      items: [],
    },
    correction: null,
    lines: [
      {
        date: new Date("2026-10-03"),
        reference: "DM-202610-03-0516",
        description: "Private Aswan Highlights",
        tourTitle: "Private Aswan Highlights",
        paxCount: "1 Pax",
        paxBreakdown: "1 AD",
        cancelledPaxBreakdown: "1 AD",
        cancelledEntitlementAmount: "104.52",
        badgeLabel: "Partial Cancel",
        tourCost: "476.00",
        extraCost: "240.00",
        collectionMovement: "-1252.00",
        cancellationFee: "0.00",
        hasZeroFee: true,
        notes: "FICTIONAL TEN-MONTH DEMONSTRATION. No real guests, payments or services.",
        amount: "0.00",
      },
    ],
  }, en, assets);

  assert.ok(!html.includes("FICTIONAL TEN-MONTH DEMONSTRATION"), "Repeated demo boilerplate is stripped from row notes");
  assert.ok(html.includes("pax-reduction"), "Uses dedicated non-truncating .pax-reduction class");
  assert.ok(html.includes("pdf-reconciliation-bar"), "Renders wallet transfer reconciliation strip");
  assert.ok(html.includes("80 transfers"), "Shows wallet transfer count in reconciliation strip");
  assert.ok(html.includes("536.00 ledger adj.") || html.includes("ledger adj."), "Highlights frozen ledger delta when pre-cancel ledger differs from active total");
});
