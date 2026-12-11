import { mkdir, writeFile } from "node:fs/promises";
import { documentAssets, renderDocumentPdf, closePdfRenderer } from "../modules/documents/pdf-renderer.js";
import { voucherHtml, statementHtml, type VoucherDocument, type StatementDocument } from "../modules/documents/document-template.js";

// Synthetic examples only. Run from the repository with: pnpm --filter @fourth-piramida/api exec tsx src/scripts/preview-documents.ts
const output = new URL("../../../../output/pdf/", import.meta.url), scratch = new URL("../../../../tmp/pdfs/", import.meta.url);
await mkdir(output, { recursive: true }); await mkdir(scratch, { recursive: true });
const en = { locale: "en", direction: "LTR", messages: {} }, ar = { locale: "ar", direction: "RTL", messages: {} };
const voucher: VoucherDocument = { reference: "SAMPLE-FP-2026-001248", version: 2, generatedAt: new Date("2026-10-04"), title: "Giza Pyramids & the Great Sphinx",
  status: "CONFIRMED", serviceDate: new Date("2026-10-15"), startTime: "09:00", timeZone: "Africa/Cairo", guestName: "Alex Morgan (sample guest)", adults: 2, children: 1, infants: 0,
  hotel: "Sample Cairo Hotel · Main lobby", pickupTime: "08:15", location: "Giza, Egypt", instructions: "Meet your pickup representative in the main lobby at 08:15.\nBring comfortable shoes, a hat and drinking water.", extras: ["Lunch at a local restaurant", "Private transfer"], agency: "Sample Travel Agency", agencyPhone: "+20 100 000 0000" };
const statement: StatementDocument = { reference: "ST-SAMPLE-2026-09", generatedAt: new Date("2026-10-04"), agency: "Sample Travel Agency", currency: "USD", status: "CLOSED", periodStart: new Date("2026-09-01"), periodEnd: new Date("2026-10-01"), opening: "250.00", closing: "999.00",
  companyDetails: {
    legalName: "Sample Travel Agency Ltd.",
    displayName: "Sample Travel Agency",
    contactName: "Tarek Mansour",
    contactEmail: "accounting@sampleagency.com",
    contactPhone: "+20 100 123 4567",
    city: "Cairo",
    country: "Egypt",
    partnerId: "FP-PARTNER-0012",
  },
  bankDetails: {
    beneficiary: "Sample company - demonstration only",
    bankName: "Sample receiving bank",
    accountNumber: "SAMPLE-NOT-A-REAL-ACCOUNT",
    iban: "SAMPLE-NOT-A-REAL-IBAN",
    swiftBic: "SAMPLE",
    transferMemo: "ST-SAMPLE-2026-09",
  },
  lines: [
    { date: new Date("2026-09-05"), reference: "SAMPLE-FP-1241", description: "Giza Pyramids & Sphinx Day Tour", tourTitle: "Giza Pyramids & Sphinx Private Tour", serviceDate: "2026-09-10", leadGuestName: "John Smith", partySize: "2 Adults, 1 Child", category: "Booking Charge", hotel: "Mena House Hotel", room: "204", paxCount: "3 Pax", paxBreakdown: "2 AD · 1 CH", tourCost: "160.00", extraCost: "20.00", extraLabel: "Camel Ride (1×)", collections: "50.00", netMovement: "130.00", notes: "VIP guest pickup at lobby", amount: "130.00" },
    { date: new Date("2026-09-08"), reference: "SAMPLE-FP-1243", description: "Nile Dinner Cruise & Show", tourTitle: "Luxury Nile Dinner Cruise", serviceDate: "2026-09-12", leadGuestName: "Elena Rostova", partySize: "2 Adults", category: "Booking Charge", hotel: "Four Seasons Cairo", room: "1102", paxCount: "2 Pax", paxBreakdown: "2 AD", tourCost: "120.00", extraCost: null, extraLabel: null, collections: null, netMovement: "120.00", notes: "Window table requested", amount: "120.00" },
    { date: new Date("2026-09-12"), reference: "SWIFT-849204", description: "Partner bank payment received via HSBC wire transfer", category: "Direct Wire Payment", amount: "-400.00", notes: "HSBC Wire Ref: 849204" },
    { date: new Date("2026-09-23"), reference: "SAMPLE-FP-1248", description: "Private Cairo Old City Tour", tourTitle: "Historic Cairo & Citadel Exploration", serviceDate: "2026-09-25", leadGuestName: "Markus Webber", partySize: "4 Adults", category: "Booking Charge", hotel: "Steigenberger El Tahrir", room: "405", paxCount: "4 Pax", paxBreakdown: "4 AD", tourCost: "150.00", extraCost: null, extraLabel: null, collections: null, netMovement: "150.00", notes: null, amount: "150.00" },
  ], correction: { originalClosing: "999.00", closing: "250.00", reason: "Sample audited correction: opening balance plus the four saved statement lines gives a corrected closing balance of USD 250.00.", date: new Date("2026-10-02") } };
try {
  const assets = documentAssets();
  await writeFile(new URL("booking-voucher-example.pdf", output), await renderDocumentPdf(voucherHtml(voucher, en, assets), voucher.reference));
  await writeFile(new URL("statement-example.pdf", output), await renderDocumentPdf(statementHtml(statement, en, assets), statement.reference));
  await writeFile(new URL("voucher-arabic.pdf", scratch), await renderDocumentPdf(voucherHtml({ ...voucher, title: "أهرامات الجيزة وأبو الهول", guestName: "أحمد علي — ضيف تجريبي", hotel: "فندق القاهرة التجريبي — بهو الاستقبال", agency: "وكالة السفر التجريبية", extras: ["غداء في مطعم محلي", "نقل خاص"], instructions: "قابل ممثل النقل في بهو الفندق الساعة 08:15.\nيرجى إحضار حذاء مريح وقبعة ومياه للشرب." }, ar, assets), voucher.reference));
  await writeFile(new URL("statement-long-arabic.pdf", scratch), await renderDocumentPdf(statementHtml({ ...statement, agency: "وكالة السفر التجريبية", lines: Array.from({ length: 100 }, (_, index) => ({ date: new Date("2026-09-05"), reference: `SAMPLE-FP-${index + 1}`, description: "رحلة مؤكدة — أهرامات الجيزة وأبو الهول مع النقل والغداء", amount: "10.00" })), closing: "1250.00", correction: null }, ar, assets), statement.reference));
  console.log("Prepared two sample PDFs and Arabic layout checks using synthetic data.");
} finally { await closePdfRenderer(); }
