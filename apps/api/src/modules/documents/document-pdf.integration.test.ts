import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { uiMessageId } from "@fourth-piramida/localization";
import { documentTranslator } from "./document-template.js";

test("customer voucher and statement downloads enforce scope, freeze commercial content and honor status", async () => {
  const url = process.env["TEST_DATABASE_URL"];
  assert.match(new URL(url!).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("../../database.js");
  const { auth } = await import("../../auth.js");
  const { createApp } = await import("../../app.js");
  const { closePdfRenderer } = await import("./pdf-renderer.js");
  const { bookingVoucherDocument, statementDocument, pdfLocale, closePreparedDocumentDownloads } = await import("./document-pdf.service.js");
  const { BookingLifecycleService } = await import("../bookings/booking-lifecycle.service.js");
  const { BookingAmendmentService } = await import("../bookings/booking-amendment.service.js");
  const { PartnerStatementService } = await import("../finance/partner-statement.service.js");
  await database.authRateLimit.deleteMany();
  const tag = randomUUID().replaceAll("-", "").toUpperCase(), password = "document-download-test-password";
  const hash = await (await auth.$context).password.hash(password);
  const company = await database.partnerCompany.create({ data: { legalName: `Document agency ${tag}`, contactPhone: "+201000000000", status: "ACTIVE" } });
  const otherCompany = await database.partnerCompany.create({ data: { legalName: `Other document agency ${tag}`, status: "ACTIVE" } });
  async function user(label: string, role: "PLATFORM_ADMIN" | "PARTNER_ADMIN", partnerCompanyId: string | null) {
    const saved = await database.user.create({ data: { name: label, email: `${label}-${tag.toLowerCase()}@example.invalid`, emailVerified: true, role, partnerCompanyId } });
    await database.account.create({ data: { accountId: saved.id, userId: saved.id, providerId: "credential", password: hash } }); return saved;
  }
  const admin = await user("admin", "PLATFORM_ADMIN", null), partner = await user("partner", "PARTNER_ADMIN", company.id), other = await user("other", "PARTNER_ADMIN", otherCompany.id);
  await database.platformLanguage.upsert({ where: { code: "pl" }, create: { code: "pl", name: "Polish", nativeName: "Polski", direction: "LTR", isEnabled: true }, update: { isEnabled: true } });
  await database.platformLanguage.upsert({ where: { code: "es-419" }, create: { code: "es-419", name: "Spanish (Latin America)", nativeName: "Español (Latinoamérica)", direction: "LTR", isEnabled: true }, update: { isEnabled: true } });
  const whenKey = uiMessageId("When");
  await database.uiTranslation.upsert({ where: { languageCode_key: { languageCode: "en", key: whenKey } }, create: { languageCode: "en", key: whenKey, value: "When", updatedByUserId: admin.id }, update: { value: "When", updatedByUserId: admin.id } });
  const category = await database.productCategory.create({ data: { code: `PDF_${tag}`, name: tag } });
  const product = await database.product.create({ data: { code: `PDF_${tag}`, name: "Frozen pyramids tour", categoryId: category.id, serviceLocation: "Frozen Giza location", bookingUnit: "PER_PERSON", durationMinutes: 120, status: "PUBLISHED",
    translations: { create: [{ locale: "en", name: "Frozen pyramids tour", pickupInformation: "Frozen public instructions" }, { locale: "ar", name: "رحلة الأهرامات المحفوظة", pickupInformation: "تعليمات اللقاء المحفوظة" }, { locale: "pl", name: "Wycieczka do piramid", pickupInformation: "Spotkaj się przy recepcji" }] },
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: null, weekdays: [0, 1, 2, 3, 4, 5, 6] } },
    basePrices: { create: [{ chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id }] },
  } });
  const serviceDate = new Date(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const pending = await database.booking.create({ data: { officialReference: `PDF-${tag.slice(0, 15)}`, partnerCompanyId: company.id, productId: product.id, approvalStatus: "SUBMITTED", serviceDate,
    adultCount: 2, leadGuestName: "Public guest", leadGuestPhone: "+201000000001", pickupHotelName: "Public hotel", roomNumber: "PRIVATE-ROOM", notes: "PRIVATE-INTERNAL-NOTE",
    passengers: [{ ordinal: 0, identityNumber: "PRIVATE-PASSPORT" }], settlementCurrencyCode: "USD", createdByUserId: partner.id, updatedByUserId: partner.id,
    capacityReservation: { create: { productId: product.id, serviceDate, capacityMode: "UNLIMITED", units: 2, status: "HELD" } } } });
  const server = createApp().listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Missing address");
  const base = `http://127.0.0.1:${address.port}`;
  async function login(email: string) {
    const reply = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    assert.equal(reply.status, 200); return reply.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  }
  try {
    const ownCookie = await login(partner.email), otherCookie = await login(other.email), adminCookie = await login(admin.email);
    const voucherPath = `/api/partner/bookings/submitted/${pending.id}/voucher.pdf?locale=en`;
    const get = (path: string, cookie = ownCookie) => fetch(`${base}${path}`, { headers: { cookie } });
    const prepare = (path: string, cookie = ownCookie) => fetch(`${base}${path}`, { method: "POST", headers: { cookie, "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ locale: "pl" }) });
    const preparePath = voucherPath.replace("voucher.pdf?locale=en", "voucher-download");
    assert.equal((await fetch(`${base}${voucherPath}`)).status, 401);
    assert.equal((await get(voucherPath)).status, 409);
    assert.equal((await prepare(preparePath)).status, 409);
    await new BookingLifecycleService().confirm(pending.id, admin.id);
    const locale = { locale: "en", direction: "LTR", messages: {} };
    const original = await bookingVoucherDocument(pending.id, company.id, locale);
    assert.equal(original.startTime, "09:00"); assert.equal(original.pickupTime, null);
    assert.equal(original.title, "Frozen pyramids tour"); assert.equal(original.instructions, "Frozen public instructions");
    const serializedOriginal = JSON.stringify(original);
    for (const privateText of ["PRIVATE-INTERNAL-NOTE", "PRIVATE-PASSPORT", "settlementAmount", "leadGuestPhone"]) {
      assert.ok(!serializedOriginal.includes(privateText), `Voucher leaked ${privateText}: ${serializedOriginal}`);
    }
    assert.equal(original.roomNumber, "PRIVATE-ROOM");
    await database.product.update({ where: { id: product.id }, data: { name: "Changed live title", serviceLocation: "Changed live location" } });
    await database.productTranslation.updateMany({ where: { productId: product.id }, data: { name: "Changed live translation", pickupInformation: "Changed live instructions" } });
    const after = await bookingVoucherDocument(pending.id, company.id, locale);
    assert.equal(after.title, original.title); assert.equal(after.location, original.location); assert.equal(after.instructions, original.instructions);
    assert.equal((await bookingVoucherDocument(pending.id, company.id, { ...locale, locale: "ar", direction: "RTL" })).title, "رحلة الأهرامات المحفوظة");
    const polish = await pdfLocale("pl", partner.id);
    assert.equal(polish.messages[whenKey], "Kiedy");
    assert.equal(documentTranslator(polish)("When"), "Termin");
    const polishVoucher = await bookingVoucherDocument(pending.id, company.id, polish);
    assert.equal(polishVoucher.title, "Wycieczka do piramid"); assert.equal(polishVoucher.instructions, "Spotkaj się przy recepcji");
    await database.uiTranslation.upsert({ where: { languageCode_key: { languageCode: "pl", key: whenKey } }, create: { languageCode: "pl", key: whenKey, value: "Data wycieczki", updatedByUserId: admin.id }, update: { value: "Data wycieczki", updatedByUserId: admin.id } });
    assert.equal(documentTranslator(await pdfLocale("pl", partner.id))("When"), "Data wycieczki");
    assert.equal((await get(voucherPath, otherCookie)).status, 404);
    assert.equal((await get(voucherPath.replace("locale=en", "locale=zz"))).status, 400);
    const download = await get(voucherPath); assert.equal(download.status, 200); assert.match(download.headers.get("content-type")!, /application\/pdf/);
    assert.match(download.headers.get("cache-control")!, /private, no-store/); assert.match(download.headers.get("content-disposition")!, /attachment; filename="voucher-/);
    assert.equal(Buffer.from(await download.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
    const polishDownload = await get(voucherPath.replace("locale=en", "locale=pl"));
    assert.equal(polishDownload.status, 200); assert.equal(polishDownload.headers.get("content-language"), "pl");
    assert.match(polishDownload.headers.get("content-disposition")!, /-pl\.pdf"/);
    assert.equal(Buffer.from(await polishDownload.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");

    // Test genuine numeric-region locale (es-419) direct and prepared downloads
    const regionalDownload = await get(voucherPath.replace("locale=en", "locale=es-419"));
    assert.equal(regionalDownload.status, 200);
    assert.equal(regionalDownload.headers.get("content-language"), "es-419");
    assert.match(regionalDownload.headers.get("content-disposition")!, /-es-419\.pdf"/);
    assert.equal(Buffer.from(await regionalDownload.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");

    const preparedRegional = await fetch(`${base}${preparePath}`, { method: "POST", headers: { cookie: ownCookie, "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ locale: "es-419" }) });
    assert.equal(preparedRegional.status, 201);
    const readyRegional = (await preparedRegional.json() as { data: { downloadUrl: string; filename: string; locale: string } }).data;
    assert.equal(readyRegional.locale, "es-419");
    assert.match(readyRegional.filename, /-es-419\.pdf$/);
    const nativeRegional = await get(readyRegional.downloadUrl);
    assert.equal(nativeRegional.status, 200);
    assert.equal(nativeRegional.headers.get("content-language"), "es-419");
    assert.equal(Buffer.from(await nativeRegional.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");

    const preparedEnglish = await fetch(`${base}${preparePath}`, { method: "POST", headers: { cookie: ownCookie, "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ locale: "en" }) });
    assert.equal(preparedEnglish.status, 201);
    const readyEnglish = (await preparedEnglish.json() as { data: { downloadUrl: string } }).data;
    const nativeEnglish = await get(readyEnglish.downloadUrl);
    assert.equal(nativeEnglish.status, 200);
    assert.equal(nativeEnglish.headers.get("content-language"), "en");

    // Legacy prepared document with missing bookingVersion forces re-prepare (404)
    const tokenMatch = readyEnglish.downloadUrl.match(/download=([a-f0-9]+)/);
    if (tokenMatch) {
      const { createHash } = await import("node:crypto");
      const hash = createHash("sha256").update(tokenMatch[1]!).digest("hex");
      await database.preparedDocumentDownload.updateMany({ where: { tokenHash: hash }, data: { bookingVersion: null } });
      assert.equal((await get(readyEnglish.downloadUrl)).status, 404);
    }

    const preparedVoucher = await prepare(preparePath); assert.equal(preparedVoucher.status, 201);
    const ready = (await preparedVoucher.json() as { data: { downloadUrl: string; filename: string; locale: string } }).data;
    assert.equal(ready.locale, "pl"); assert.match(ready.filename, /-pl\.pdf$/);
    assert.equal((await fetch(`${base}${ready.downloadUrl}`)).status, 401);
    assert.equal((await get(ready.downloadUrl, otherCookie)).status, 404);
    assert.equal((await get(ready.downloadUrl, adminCookie)).status, 403);
    for (let retry = 0; retry < 2; retry++) {
      const native = await get(ready.downloadUrl); assert.equal(native.status, 200);
      assert.equal(Buffer.from(await native.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
    }
    assert.equal((await get(ready.downloadUrl.replace(/download=[a-f0-9]+/, `download=${"a".repeat(64)}`))).status, 404);
    assert.equal((await get(voucherPath.replace("/partner/", "/platform/"), adminCookie)).status, 200);
    const current = await database.booking.findUniqueOrThrow({ where: { id: pending.id } });
    await new BookingAmendmentService().apply(pending.id, current.version, { serviceDate: new Date(serviceDate.getTime() + 86400000).toISOString().slice(0, 10) }, admin.id, "Change travel date while retaining the frozen customer content");
    assert.equal((await get(ready.downloadUrl)).status, 404);
    assert.equal((await get(readyRegional.downloadUrl)).status, 404);
    assert.equal((await bookingVoucherDocument(pending.id, company.id, locale)).title, original.title);
    await database.booking.update({ where: { id: pending.id }, data: { pickupLocalTime: "08:10", pickupPartnerNote: "Meet at reception", pickupInternalNote: "PRIVATE-DISPATCH" } });
    const pickup = await bookingVoucherDocument(pending.id, company.id, locale);
    assert.equal(pickup.pickupTime, "08:10"); assert.match(pickup.instructions!, /Meet at reception/); assert.ok(!JSON.stringify(pickup).includes("PRIVATE-DISPATCH"));
    await database.booking.update({ where: { id: pending.id }, data: { exceptionStatus: "CANCELLED" } });
    assert.equal((await bookingVoucherDocument(pending.id, company.id, locale)).status, "CANCELLED");

    const statements = new PartnerStatementService();
    const now = new Date(), start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)), end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const prepared = await statements.prepare({ partnerCompanyId: company.id, currencyCode: "USD", periodStart: start, periodEnd: end, actorId: admin.id });
    const statementPath = `/api/partner/statements/${prepared.id}/pdf?locale=en`;
    assert.equal((await get(statementPath)).status, 404);
    assert.equal((await get(statementPath.replace("/partner/", "/platform/"), adminCookie)).status, 200);
    await statements.transition(prepared.id, null, "ISSUE", admin.id, null);
    const frozen = await statementDocument(prepared.id, company.id);
    assert.equal(frozen.opening, prepared.openingBalance.toFixed(2)); assert.equal(frozen.closing, prepared.closingBalance.toFixed(2));
    assert.equal((await get(statementPath, otherCookie)).status, 404);
    const pdf = await get(statementPath); assert.equal(pdf.status, 200); assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
    const preparedStatement = await prepare(statementPath.replace("/pdf?locale=en", "/pdf-download")); assert.equal(preparedStatement.status, 201);
    const statementReady = (await preparedStatement.json() as { data: { downloadUrl: string } }).data;
    assert.equal((await get(statementReady.downloadUrl)).status, 200);
    assert.equal((await get(statementReady.downloadUrl, otherCookie)).status, 404);
    await database.partnerCompany.update({ where: { id: company.id }, data: { status: "SUSPENDED" } });
    assert.equal((await get(voucherPath)).status, 403); assert.equal((await get(statementPath)).status, 403);
    assert.equal((await get(ready.downloadUrl)).status, 403);
  } finally { await database.product.update({ where: { id: product.id }, data: { status: "UNPUBLISHED" } });
    closePreparedDocumentDownloads(); await closePdfRenderer(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); await database.$disconnect(); }
});
