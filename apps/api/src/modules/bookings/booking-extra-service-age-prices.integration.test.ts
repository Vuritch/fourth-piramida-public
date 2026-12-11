import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
const url = process.env["TEST_DATABASE_URL"];
test("Age-priced extra services preserve selections, history and cancellation economics", { skip: !url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "") }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../../database.js");
  const { ProductExtraServiceService, extraServiceInput } = await import("../catalog/product-extra-services.service.js");
  const { ProductOptionService } = await import("../catalog/product-options.service.js");
  const { PrismaProductOptionRepository } = await import("../catalog/prisma-product-options.repository.js");
  const { PrismaPartnerCatalogRepository } = await import("../catalog/prisma-partner-catalog.repository.js");
  const { BookingQuoteService } = await import("./booking-quote.service.js");
  const { BookingDraftService } = await import("./booking-draft.service.js");
  const { PrismaBookingDraftRepository } = await import("./prisma-booking-draft.repository.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingAmendmentService } = await import("./booking-amendment.service.js");
  const { BookingExceptionService } = await import("./booking-exception-workflow.service.js");
  const { markExtraServiceConsumed } = await import("./booking-extra-service-consumption.service.js");
  const { bookingExtraServiceDetails } = await import("./booking-extra-service-details.js");
  const { bookingPriceBreakdown } = await import("./booking-price-breakdown.js");
  const tag = `AGE_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const admin = await db.user.create({ data: { name: tag, email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const partner = await db.user.create({ data: { name: tag, email: `${tag}-p@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
  const category = await db.productCategory.create({ data: { code: tag, name: tag } });
  const extras = new ProductExtraServiceService(), quotes = new BookingQuoteService(), drafts = new BookingDraftService(new PrismaBookingDraftRepository()),
    lifecycle = new BookingLifecycleService(), amendments = new BookingAmendmentService(), exceptions = new BookingExceptionService();
  const date = new Date(new Date(Date.now() + 25 * 86400000).toISOString().slice(0, 10));
  async function product() {
    return db.product.create({ data: { code: `${tag}_${randomUUID().slice(0,8).toUpperCase()}`, name: tag, categoryId: category.id, serviceLocation: "Cairo", durationMinutes: 120,
      bookingUnit: "PER_PERSON", status: "PUBLISHED", guideLanguageMode: "NONE",
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0,1,2,3,4,5,6] } },
      basePrices: { create: [{ chargeUnit: "ADULT", amount: "50", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "25", createdByUserId: admin.id }, { chargeUnit: "INFANT", amount: "0", createdByUserId: admin.id }] } } });
  }
  const config = (overrides = {}) => extraServiceInput.parse({ label: "Age-priced lunch", pricingUnit: "PER_PASSENGER", passengerPrices: { ADULT: "10", CHILD: "5", INFANT: "0" }, eligibleInfants: true, ...overrides });
  const counts = { adultCount: 4, childCount: 2, infantCount: 2 }, selected = { adultCount: 2, childCount: 1, infantCount: 1 };
  const input = (p: { id: string }, id: string, quantity = selected) => ({ partnerCompanyId: company.id, productId: p.id, serviceDate: date, ...counts,
    selectedOptionChoiceIds: [id], selectedOptionQuantities: {}, selectedOptionPassengerQuantities: { [id]: quantity }, requestedCapacityUnits: 1,
    settlementCurrencyCode: "USD", promotionCode: null });
  async function draft(p: { id: string }, id: string, quantity = selected) {
    return drafts.create(company.id, { ...input(p, id, quantity), serviceDate: date.toISOString().slice(0, 10), departureLocalTime: null,
      leadGuestName: "Age service audit", leadGuestPhone: "+201000000000", leadGuestEmail: null, partnerReference: null, notes: null,
      customerCurrencyCode: null, customerSellingAmount: null, declaredPartnerCollectionAmount: null, expectedFpCollectionAmount: null,
      pickupHotelName: "Test hotel", roomNumber: "101", passengers: [4, 5].map(ordinal => ({ ordinal, ageYears: 8, name: null, nationality: null, birthDate: null, identityNumber: null, identityExpiry: null })) }, partner.id);
  }
  async function confirmed(p: { id: string }, id: string, quantity = selected) {
    const row = await draft(p, id, quantity), quote = await quotes.quote(row.id, company.id);
    await lifecycle.submit(row.id, company.id, row.version, true, partner.id, quote.quoteToken);
    return (await lifecycle.confirm(row.id, admin.id)).booking;
  }
  try {
    await t.test("Different age rates charge only selected guests, including free infants", async () => {
      const p = await product(), choice = await extras.save(p.id, null, config(), admin.id), quote = await quotes.preview(input(p, choice.id), company.id);
      assert.equal(quote.addonUsdAmount, "25.00"); assert.equal(quote.finalUsdAmount, "275.00");
      assert.deepEqual(quote.lines.filter(line => line.choiceId).map(line => [line.chargeUnit, line.quantity, line.amountUsd, line.totalUsd]),
        [["ADULT", 2, "10.00", "20.00"], ["CHILD", 1, "5.00", "5.00"], ["INFANT", 1, "0.00", "0.00"]]);
    });
    await t.test("Incomplete zero selections save and resume, but cannot be submitted", async () => {
      const p = await product(), choice = await extras.save(p.id, null, config(), admin.id), zero = { adultCount: 0, childCount: 0, infantCount: 0 }, row = await draft(p, choice.id, zero);
      assert.deepEqual((await drafts.get(row.id, company.id)).selectedOptionPassengerQuantities, { [choice.id]: zero });
      await assert.rejects(quotes.quote(row.id, company.id), /at least one guest/);
      const resumed = await drafts.get(row.id, company.id);
      await drafts.update(row.id, company.id, row.version, { ...resumed, selectedOptionPassengerQuantities: null }, partner.id);
      assert.deepEqual((await drafts.get(row.id, company.id)).selectedOptionPassengerQuantities, { [choice.id]: zero });
      for (const invalid of [{ ...selected, adultCount: 5 }, { ...selected, adultCount: -1 }, { ...selected, childCount: 1.5 }])
        await assert.rejects(quotes.preview(input(p, choice.id, invalid), company.id), /guest|quantit/i);
    });
    await t.test("Disabled ages are rejected and missing age prices fail configuration validation", async () => {
      assert.equal(extraServiceInput.safeParse({ label: "Invalid", pricingUnit: "PER_PASSENGER", passengerPrices: { ADULT: "10" } }).success, false);
      const p = await product(), choice = await extras.save(p.id, null, config({ eligibleInfants: false }), admin.id);
      await assert.rejects(quotes.preview(input(p, choice.id), company.id), /eligible/);
    });
    await t.test("Bulk partner age prices are atomic, versioned, removable and fall back to global rates", async () => {
      const p = await product(), choice = await extras.save(p.id, null, config(), admin.id);
      const changed = await extras.setPartnerPrices(p.id, choice.id, company.id, { version: choice.version, prices: { ADULT: "7", CHILD: null } }, admin.id);
      const quote = await quotes.preview(input(p, choice.id), company.id); assert.equal(quote.addonUsdAmount, "19.00");
      assert.equal(quote.lines.find(line => line.chargeUnit === "ADULT" && line.choiceId)!.source, "PARTNER_OVERRIDE");
      await assert.rejects(extras.setPartnerPrices(p.id, choice.id, company.id, { version: choice.version, prices: { CHILD: "1" } }, admin.id), /changed/);
      await extras.setPartnerPrices(p.id, choice.id, company.id, { version: changed.version, prices: { ADULT: null, CHILD: null, INFANT: null } }, admin.id);
      assert.equal((await quotes.preview(input(p, choice.id), company.id)).addonUsdAmount, "25.00");
    });
    await t.test("Converting uniform prices preserves negotiated partner overrides and history", async () => {
      const p = await product(), choice = await extras.save(p.id, null, extraServiceInput.parse({ label: "Legacy", pricingUnit: "PER_PASSENGER", amount: "12" }), admin.id);
      await new ProductOptionService(new PrismaProductOptionRepository()).setPartnerPrice(p.id, choice.id, company.id, "PERSON", "9", admin.id);
      const current = (await extras.list(p.id))[0]!;
      await extras.save(p.id, choice.id, config({ eligibleInfants: false }), admin.id, current.version);
      const quote = await quotes.preview(input(p, choice.id, { ...selected, infantCount: 0 }), company.id); assert.equal(quote.addonUsdAmount, "27.00");
      assert.equal(await db.partnerProductOptionPriceOverride.count({ where: { choiceId: choice.id, unit: "PERSON", effectiveTo: { not: null } } }), 1);
      assert.equal(await db.productOptionBasePrice.count({ where: { choiceId: choice.id, unit: "PERSON", effectiveTo: { not: null } } }), 1);
    });
    await t.test("Archive and hidden partner services disappear from catalog without losing accepted details", async () => {
      const p = await product(), choice = await extras.save(p.id, null, config(), admin.id), row = await confirmed(p, choice.id);
      const before = JSON.stringify(await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: row.id } }));
      await extras.save(p.id, choice.id, config({ partnerSelectable: false }), admin.id, choice.version);
      const catalog = await new PrismaPartnerCatalogRepository().listPublished("en", company.id, { search: p.code });
      assert.equal(catalog[0]!.options.flatMap(group => group.choices).length, 0);
      const archived = await extras.deactivate(p.id, choice.id, 1, admin.id); assert.equal(archived.version, 2); assert.equal(archived.retainedForHistory, true);
      await assert.rejects(extras.deactivate(p.id, choice.id, 1, admin.id), /changed/);
      assert.equal(JSON.stringify(await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: row.id } })), before);
      const details = await bookingExtraServiceDetails(row.id, company.id); assert.equal(details.lines.length, 3); assert.equal(new Set(details.lines.map(line => line.id)).size, 3);
      assert.equal((await bookingPriceBreakdown(row.id, company.id)).total, "275.00");
      await extras.save(p.id, choice.id, config(), admin.id, archived.version);
      assert.equal((await extras.list(p.id))[0]!.isActive, true);
    });
    await t.test("Partial cancellation requires explicit ambiguous quantities and uses accepted age prices", async () => {
      const p = await product(), choice = await extras.save(p.id, null, config(), admin.id), row = await confirmed(p, choice.id);
      const selection = { travelerOrdinals: [0], expectedVersion: row.version };
      const first = await exceptions.preview(row.id, company.id, "CANCELLATION", new Date(), undefined, selection);
      assert.equal(first.needsExtraServiceSelection, true);
      await assert.rejects(exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel one adult", undefined, new Date(), undefined, selection), /extra-service quantities/);
      const canceled = { [choice.id]: { adultCount: 1, childCount: 0, infantCount: 0 } };
      const preview = await exceptions.preview(row.id, company.id, "CANCELLATION", new Date(), undefined, selection, canceled);
      assert.equal(preview.confirmedB2bEntitlement, "60.00");
      await exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel adult with lunch", undefined, new Date(), undefined, selection, undefined, undefined, undefined, undefined, canceled);
      const next = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
      assert.deepEqual(next.selectedOptionPassengerQuantities, { [choice.id]: { adultCount: 1, childCount: 1, infantCount: 1 } });
      assert.equal(next.adultCount, 3); assert.equal((await bookingPriceBreakdown(row.id, company.id)).total, "215.00");
      const secondSelection = { travelerOrdinals: [0], expectedVersion: next.version }, none = { [choice.id]: { adultCount: 0, childCount: 0, infantCount: 0 } };
      const second = await exceptions.preview(row.id, company.id, "CANCELLATION", new Date(), undefined, secondSelection, none); assert.equal(second.confirmedB2bEntitlement, "50.00");
      await exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel adult without lunch", undefined, new Date(), undefined, secondSelection, undefined, undefined, undefined, undefined, none);
      const full = await exceptions.preview(row.id, company.id, "CANCELLATION"); assert.equal(full.confirmedB2bEntitlement, "165.00"); assert.equal(full.needsExtraServiceSelection, false);
    });
    await t.test("Quantity amendments retain every age row, accepted history and stale-review protection", async () => {
      const p = await product(), choice = await extras.save(p.id, null, config(), admin.id), row = await confirmed(p, choice.id);
      const original = JSON.stringify(await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: row.id } }));
      const request = await amendments.request(row.id, company.id, row.version,
        { selectedOptionPassengerQuantities: { [choice.id]: { adultCount: 1, childCount: 2, infantCount: 1 } } }, partner.id, "Change the selected lunch participants");
      const impact = await amendments.impact(row.id, request.id);
      assert.ok(impact.rows.find(item => item.key === "addon:" + choice.id)!.after.includes("CHILD 2"));
      await amendments.decide(row.id, request.id, admin.id, true, "Approve reviewed lunch participant quantities", impact.previewToken);
      assert.equal(JSON.stringify(await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: row.id } })), original);
      const updated = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
      assert.deepEqual(updated.selectedOptionPassengerQuantities, { [choice.id]: { adultCount: 1, childCount: 2, infantCount: 1 } });
      const receipt = await bookingPriceBreakdown(row.id, company.id); assert.equal(receipt.lines.filter(line => line.choiceId === choice.id).length, 3);
      const pending = await amendments.request(row.id, company.id, updated.version,
        { selectedOptionPassengerQuantities: { [choice.id]: selected } }, partner.id, "Review another participant change");
      const stale = await amendments.impact(row.id, pending.id);
      await extras.save(p.id, choice.id, config({ passengerPrices: { ADULT: "11", CHILD: "5", INFANT: "0" } }), admin.id, choice.version);
      await assert.rejects(amendments.decide(row.id, pending.id, admin.id, true, "Reject stale price approval attempt", stale.previewToken), /changed/);
    });
    await t.test("Missing selections, foreign selections and impossible cancellations are rejected", async () => {
      const p = await product(), choice = await extras.save(p.id, null, config(), admin.id);
      const missing = { ...input(p, choice.id), selectedOptionPassengerQuantities: {} };
      await assert.rejects(quotes.preview(missing, company.id), /how many guests/);
      await assert.rejects(quotes.preview({ ...input(p, choice.id), selectedOptionPassengerQuantities: { [randomUUID()]: selected } }, company.id), /selected extra/);
      const row = await confirmed(p, choice.id), selection = { travelerOrdinals: [0], expectedVersion: row.version };
      await assert.rejects(exceptions.preview(row.id, company.id, "CANCELLATION", new Date(), undefined, selection,
        { [choice.id]: { adultCount: 2, childCount: 0, infantCount: 0 } }), /cancellation quantities/);
      await assert.rejects(bookingExtraServiceDetails(row.id, randomUUID()), /not found/);
    });
    await t.test("Consumed service protects every age line and cannot change quantities", async () => {
      const p = await product(), choice = await extras.save(p.id, null, config(), admin.id), row = await confirmed(p, choice.id);
      const consumed = await markExtraServiceConsumed(row.id, choice.id, row.version, admin.id, "All selected lunch services have been delivered");
      await extras.deactivate(p.id, choice.id, choice.version, admin.id);
      const quote = await quotes.calculate(db, row.id, company.id, new Date(), { adultCount: 5 });
      assert.equal(quote.lines.filter(line => line.choiceId === choice.id).length, 3); assert.equal(quote.addonUsdAmount, "25.00");
      await assert.rejects(quotes.calculate(db, row.id, company.id, new Date(), { selectedOptionPassengerQuantities: { [choice.id]: { adultCount: 1, childCount: 1, infantCount: 1 } } }), /consumed/);
      const detail = await lifecycle.detail(row.id, company.id); assert.equal(detail.consumedExtraServices.length, 1); assert.deepEqual(detail.selectedOptionPassengerQuantities, { [choice.id]: selected });
      const cancel = await exceptions.preview(row.id, company.id, "CANCELLATION"); assert.equal(cancel.retainedConsumedAmount, "25.00"); assert.equal(cancel.extraServiceOptions.length, 0);
      assert.equal(consumed.consumedOptionChoiceIds.length, 1);
    });
    await t.test("Age-priced per-booking service applies to all booking guests automatically with age prices", async () => {
      const p = await product();
      const bookingConfig = extraServiceInput.parse({
        label: "Entry fee per booking",
        pricingUnit: "PER_BOOKING",
        passengerPrices: { ADULT: "20", CHILD: "10", INFANT: "0" },
        eligibleInfants: true,
      });
      const choice = await extras.save(p.id, null, bookingConfig, admin.id);
      const quote = await quotes.preview({
        partnerCompanyId: company.id,
        productId: p.id,
        serviceDate: date,
        adultCount: 3,
        childCount: 2,
        infantCount: 0,
        selectedOptionChoiceIds: [choice.id],
        selectedOptionQuantities: {},
        requestedCapacityUnits: 1,
        settlementCurrencyCode: "USD",
        promotionCode: null,
      }, company.id);
      assert.equal(quote.addonUsdAmount, "80.00");
      const addonLines = quote.lines.filter(line => line.choiceId === choice.id);
      assert.equal(addonLines.length, 2);
      assert.deepEqual(addonLines.map(line => [line.chargeUnit, line.quantity, line.amountUsd, line.totalUsd]), [
        ["ADULT", 3, "20.00", "60.00"],
        ["CHILD", 2, "10.00", "20.00"],
      ]);
    });
  } finally { await db.$disconnect(); }
});
