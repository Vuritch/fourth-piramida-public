import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
test("Delivery 2.5A: paid extra services reuse immutable booking commerce", { skip: !url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "") }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db, databaseSchemaSql } = await import("../../database.js");
  const { ProductExtraServiceService, extraServiceInput } = await import("../catalog/product-extra-services.service.js");
  const { ProductOptionService } = await import("../catalog/product-options.service.js");
  const { PrismaProductOptionRepository } = await import("../catalog/prisma-product-options.repository.js");
  const { BookingQuoteService } = await import("./booking-quote.service.js");
  const { BookingDraftService } = await import("./booking-draft.service.js");
  const { PrismaBookingDraftRepository } = await import("./prisma-booking-draft.repository.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingAmendmentService } = await import("./booking-amendment.service.js");
  const { BookingExceptionService } = await import("./booking-exception-workflow.service.js");
  const { markExtraServiceConsumed } = await import("./booking-extra-service-consumption.service.js");
  const { bookingExtraServiceDetails } = await import("./booking-extra-service-details.js");
  const { bookingPriceBreakdown } = await import("./booking-price-breakdown.js");
  const tag = `D25A_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const admin = await db.user.create({ data: { name: tag, email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const partner = await db.user.create({ data: { name: tag, email: `${tag}-p@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
  const category = await db.productCategory.create({ data: { code: tag, name: tag } });
  const extras = new ProductExtraServiceService(), quotes = new BookingQuoteService(), lifecycle = new BookingLifecycleService(), amendments = new BookingAmendmentService();
  const drafts = new BookingDraftService(new PrismaBookingDraftRepository()), exceptions = new BookingExceptionService();
  const date = new Date(new Date(Date.now() + 25 * 86400000).toISOString().slice(0, 10));
  let sequence = 0;
  async function product() {
    return db.product.create({ data: { code: `${tag}_${sequence++}`, name: "Synthetic paid extras tour", categoryId: category.id,
      serviceLocation: "Cairo", durationMinutes: 120, bookingUnit: "PER_PERSON", status: "PUBLISHED", guideLanguageMode: "NONE",
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
      basePrices: { create: [{ chargeUnit: "ADULT", amount: "50", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "50", createdByUserId: admin.id }, { chargeUnit: "INFANT", amount: "0", createdByUserId: admin.id }] },
      exceptionRules: { create: { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "PERCENTAGE", chargeValue: "50" } } } });
  }
  const config = (label: string, unit = "PER_BOOKING", amount = "25.00", overrides = {}) => extraServiceInput.parse({ label, pricingUnit: unit, amount, ...overrides });
  const create = (p: { id: string }, label: string, unit?: string, amount?: string, overrides?: object) => extras.save(p.id, null, config(label, unit, amount, overrides), admin.id);
  const input = (p: { id: string }, selected: string[] = [], quantities = {}, currency = "USD", counts = { adultCount: 2, childCount: 1, infantCount: 0 }) => ({
    partnerCompanyId: company.id, productId: p.id, serviceDate: date, ...counts, selectedOptionChoiceIds: selected, selectedOptionQuantities: quantities,
    requestedCapacityUnits: 1, settlementCurrencyCode: currency, promotionCode: null });
  async function draft(p: { id: string }, selected: string[] = [], quantities = {}, currency = "USD", counts?: { adultCount: number; childCount: number; infantCount: number }) {
    return drafts.create(company.id, { ...input(p, selected, quantities, currency, counts), serviceDate: date.toISOString().slice(0, 10), departureLocalTime: null,
      leadGuestName: "Synthetic extra-service traveler", leadGuestPhone: "+201000000000", leadGuestEmail: null, partnerReference: randomUUID(), notes: null,
      customerCurrencyCode: null, customerSellingAmount: null, declaredPartnerCollectionAmount: null, expectedFpCollectionAmount: null,
      passengers: Array.from({ length: counts?.childCount ?? 1 }, (_, i) => ({ ordinal: (counts?.adultCount ?? 2) + i, name: null, ageYears: 8, nationality: null, birthDate: null, identityNumber: null, identityExpiry: null })),
      roomNumber: "101", pickupHotelName: "Synthetic hotel" }, partner.id);
  }
  async function confirm(p: { id: string }, selected: string[] = [], quantities = {}, currency = "USD", counts?: { adultCount: number; childCount: number; infantCount: number }) {
    const row = await draft(p, selected, quantities, currency, counts), quote = await quotes.quote(row.id, company.id);
    await lifecycle.submit(row.id, company.id, row.version, true, partner.id, quote.quoteToken);
    return (await lifecycle.confirm(row.id, admin.id)).booking;
  }
  const snapshot = (id: string) => db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: id } });
  const state = async (id: string) => JSON.stringify({ booking: await db.booking.findUniqueOrThrow({ where: { id }, include: { capacityReservation: true } }),
    snapshots: await db.bookingCommercialSnapshot.findMany({ where: { bookingId: id } }), revisions: await db.bookingCommercialRevision.findMany({ where: { bookingId: id } }),
    amendments: await db.bookingAmendment.findMany({ where: { bookingId: id } }), events: await db.capacityReservationEvent.findMany({ where: { bookingId: id }, orderBy: { createdAt: "asc" } }),
    ledger: await db.ledgerEntry.findMany({ where: { bookingId: id } }) });
  const propose = (row: { id: string; version: number }, fields: Parameters<typeof amendments.request>[3]) => amendments.request(row.id, company.id, row.version, fields, partner.id, "Review this synthetic paid extra-service change");
  async function approve(row: { id: string }, request: { id: string }) { const impact = await amendments.impact(row.id, request.id); return amendments.decide(row.id, request.id, admin.id, true, "Approve the fully reviewed paid extra-service impact", impact.previewToken); }
  async function orderedCatalogRace(productId: string, first: () => Promise<unknown>, second: () => Promise<unknown>) {
    let release!: () => void, ready!: () => void;
    const pause = new Promise<void>(resolve => { release = resolve; }), started = new Promise<void>(resolve => { ready = resolve; });
    const holder = db.$transaction(async tx => { await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.products WHERE id=$1::uuid FOR UPDATE`, productId); ready(); await pause; }, { timeout: 15000 });
    const settle = (work: () => Promise<unknown>) => work().then(value => ({ status: "fulfilled", value }), reason => ({ status: "rejected", reason }));
    async function waitFor(count: number) {
      const deadline = Date.now() + 6000;
      do {
        const [row] = await db.$queryRaw<{ waiting: number }[]>`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE ${`%${databaseSchemaSql}."products"%`}`;
        if (row!.waiting >= count) return;
        await new Promise(resolve => setTimeout(resolve, 20));
      } while (Date.now() < deadline);
      throw new Error("Expected controlled Product lock barrier");
    }
    await started; let one, two;
    try { one = settle(first); await waitFor(1); two = settle(second); await waitFor(2); }
    finally { release(); await holder; }
    return Promise.all([one!, two!]);
  }
  try {
    await t.test("Admin configuration save/reload preserves Tour settings and uses the existing optional MULTI group", async () => {
      const p = await product(), saved = await create(p, "Private transfer"), [row] = await extras.list(p.id);
      assert.equal(row!.id, saved.id); assert.equal(row!.amount, "25.00"); assert.equal(row!.eligibleInfants, false);
      const group = await db.productOptionGroup.findUniqueOrThrow({ where: { id: row!.groupId } });
      assert.equal(group.isRequired, false); assert.equal(group.selectionMode, "MULTI");
      assert.equal((await db.product.findUniqueOrThrow({ where: { id: p.id } })).durationMinutes, 120);
      await extras.save(p.id, saved.id, config("Updated transfer", "PER_UNIT", "35.12", { description: "Changed description", minQuantity: 2, maxQuantity: 5, sortOrder: 7, isActive: false }), admin.id, saved.version);
      const [updated] = await extras.list(p.id); assert.equal(updated!.description, "Changed description"); assert.equal(updated!.pricingUnit, "PER_UNIT");
      assert.equal(updated!.amount, "35.12"); assert.equal(updated!.isActive, false); assert.equal(updated!.version, 1);
      assert.equal(await db.productOptionBasePrice.count({ where: { choiceId: saved.id } }), 2);
      await assert.rejects(extras.save(p.id, saved.id, config("Lost update"), admin.id, saved.version), /changed/);
      await extras.save(p.id, saved.id, config("Enabled again"), admin.id, updated!.version);
      assert.equal((await extras.list(p.id))[0]!.isActive, true);
    });
    for (const invalid of [{ label: " " }, { amount: "-1" }, { amount: "0.001" }, { pricingUnit: "STOCK" }, { minQuantity: 0 }, { maxQuantity: 1, minQuantity: 2 }, { maxQuantity: 1.5 }, { pricingUnit: "PER_PASSENGER", eligibleAdults: false, eligibleChildren: false, eligibleInfants: false }])
      await t.test(`Invalid Admin configuration rejected: ${JSON.stringify(invalid)}`, () => { assert.equal(extraServiceInput.safeParse({ ...config("Valid"), ...invalid }).success, false); });
    await t.test("Zero prices follow the existing nonnegative option-price policy without phantom charges", async () => {
      const p = await product(), choice = await create(p, "Free configured extra", "PER_BOOKING", "0");
      const quote = await quotes.preview(input(p, [choice.id]), company.id); assert.equal(quote.addonUsdAmount, "0.00"); assert.equal(quote.finalUsdAmount, "150.00");
    });
    await t.test("Tour without extras and zero selected extras remain valid", async () => {
      const p = await product(); assert.equal((await extras.list(p.id)).length, 0);
      assert.equal((await quotes.preview(input(p), company.id)).addonUsdAmount, "0.00");
      await create(p, "Optional transfer"); const row = await confirm(p); assert.equal((await snapshot(row.id)).addonUsdAmount.toFixed(2), "0.00");
    });
    await t.test("Multiple extras reproduce the brief's 240 USD example without charging infants", async () => {
      const p = await product(), transfer = await create(p, "Private transfer"), vip = await create(p, "VIP", "PER_PASSENGER", "15"), rental = await create(p, "Equipment", "PER_UNIT", "10", { maxQuantity: 5 });
      const quote = await quotes.preview(input(p, [transfer.id, vip.id, rental.id], { [rental.id]: 2 }), company.id);
      assert.equal(quote.baseUsdAmount, "150.00"); assert.equal(quote.addonUsdAmount, "90.00"); assert.equal(quote.finalUsdAmount, "240.00");
      assert.equal(quote.lines.find(line => line.choiceId === vip.id)!.quantity, 3);
      const infant = await quotes.preview(input(p, [vip.id], {}, "USD", { adultCount: 2, childCount: 1, infantCount: 1 }), company.id);
      assert.equal(infant.addonUsdAmount, "45.00");
      await extras.save(p.id, vip.id, config("VIP", "PER_PASSENGER", "15", { eligibleInfants: true }), admin.id, vip.version);
      assert.equal((await quotes.preview(input(p, [vip.id], {}, "USD", { adultCount: 2, childCount: 1, infantCount: 1 }), company.id)).addonUsdAmount, "60.00");
    });
    await t.test("Adult-only and child-only eligibility, and zero eligible quantities, are explicit", async () => {
      const p = await product(), adult = await create(p, "Adult upgrade", "PER_PASSENGER", "7.25", { eligibleChildren: false }), child = await create(p, "Child upgrade", "PER_PASSENGER", "3", { eligibleAdults: false });
      const quote = await quotes.preview(input(p, [adult.id, child.id]), company.id); assert.equal(quote.addonUsdAmount, "17.50");
      const infants = await quotes.preview(input(p, [adult.id], {}, "USD", { adultCount: 0, childCount: 0, infantCount: 2 }), company.id);
      assert.equal(infants.addonUsdAmount, "0.00"); assert.equal(infants.lines.find(line => line.choiceId === adult.id)!.quantity, 0);
    });
    await t.test("Quantities, duplicate IDs, foreign IDs, hidden services and injected prices never become charges", async () => {
      const p = await product(), other = await product(), choice = await create(p, "Rental", "PER_UNIT", "10", { minQuantity: 2, maxQuantity: 4 }), fixed = await create(p, "Fixed transfer"), hidden = await create(p, "Internal service", "PER_BOOKING", "25", { partnerSelectable: false });
      for (const quantity of [0, 1, 5, 1.5, -1]) await assert.rejects(quotes.preview(input(p, [choice.id], { [choice.id]: quantity }), company.id), /quantit/);
      await assert.rejects(quotes.preview(input(p, [choice.id]), company.id), /quantit/);
      await assert.rejects(quotes.preview(input(p, [fixed.id], { [fixed.id]: 2 }), company.id), /fixed quantity/);
      await assert.rejects(quotes.preview(input(p, [fixed.id, fixed.id]), company.id), /once/);
      await assert.rejects(quotes.preview(input(other, [fixed.id]), company.id), /not active/);
      await assert.rejects(quotes.preview(input(p, [hidden.id]), company.id), /not available/);
      await assert.rejects(quotes.preview(input(p, [], { [choice.id]: 2 }), company.id), /selected/);
      const manipulated = { ...input(p, [fixed.id]), finalUsdAmount: "0", addonUsdAmount: "0" };
      assert.equal((await quotes.preview(manipulated, company.id)).addonUsdAmount, "25.00");
    });
    await t.test("Draft save/resume preserves per-unit quantities, selected identifiers and booked currency", async () => {
      const p = await product(), choice = await create(p, "Rental", "PER_UNIT", "10"); const row = await draft(p, [choice.id], { [choice.id]: 3 });
      const resumed = await drafts.get(row.id, company.id); assert.deepEqual(resumed.selectedOptionQuantities, { [choice.id]: 3 });
      assert.deepEqual(resumed.selectedOptionChoiceIds, [choice.id]); assert.equal((await quotes.quote(row.id, company.id)).addonUsdAmount, "30.00");
      await assert.rejects(drafts.get(row.id, randomUUID()), /not found/);
    });
    await t.test("New bookings require a reviewed quote and stale submission rolls back all lifecycle/capacity effects", async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await draft(p, [choice.id]), quote = await quotes.quote(row.id, company.id);
      await assert.rejects(lifecycle.submit(row.id, company.id, row.version, true, partner.id), /quote changed/);
      await extras.save(p.id, choice.id, config("Transfer", "PER_BOOKING", "35"), admin.id, choice.version);
      const before = await state(row.id); await assert.rejects(lifecycle.submit(row.id, company.id, row.version, true, partner.id, quote.quoteToken), /quote changed/);
      assert.equal(await state(row.id), before); const fresh = await quotes.quote(row.id, company.id);
      await lifecycle.submit(row.id, company.id, row.version, true, partner.id, fresh.quoteToken);
      assert.equal((await lifecycle.confirm(row.id, admin.id)).quote.addonUsdAmount, "35.00");
    });
    await t.test("Catalog changes after submission require explicit current-price Admin review at confirmation", async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await draft(p, [choice.id]), quote = await quotes.quote(row.id, company.id);
      await lifecycle.submit(row.id, company.id, row.version, true, partner.id, quote.quoteToken);
      await extras.save(p.id, choice.id, config("Transfer", "PER_BOOKING", "35"), admin.id, choice.version);
      const before = await state(row.id); await assert.rejects(lifecycle.confirm(row.id, admin.id), /changed after submission/); assert.equal(await state(row.id), before);
      const fresh = await quotes.quote(row.id, company.id); const confirmed = await lifecycle.confirm(row.id, admin.id, null, { finalUsdAmount: fresh.finalUsdAmount, settlementAmount: fresh.settlementAmount, fxRateVersionId: fresh.fx.rateVersionId, quoteToken: fresh.quoteToken });
      assert.equal(confirmed.quote.addonUsdAmount, "35.00");
    });
    await t.test("Confirmed service identity, label, price, quantity and history survive catalog edits/deactivation", async () => {
      const p = await product(), choice = await create(p, "Original transfer"), row = await confirm(p, [choice.id]), old = JSON.stringify(await snapshot(row.id));
      await extras.save(p.id, choice.id, config("Renamed transfer", "PER_BOOKING", "35"), admin.id, choice.version);
      await extras.deactivate(p.id, choice.id, 1); assert.equal(JSON.stringify(await snapshot(row.id)), old);
      const details = await bookingExtraServiceDetails(row.id, company.id); assert.equal(details.lines[0]!.label, "Original transfer"); assert.equal(details.lines[0]!.totalUsd, "25.00");
      const receipt = await bookingPriceBreakdown(row.id, company.id);
      assert.equal(receipt.total, "175.00"); assert.equal(receipt.source, "FROZEN");
      assert.equal(receipt.lines.find(item => item.kind === "ADDON")!.label, "Original transfer");
      assert.equal(receipt.lines.find(item => item.kind === "ADDON")!.amount, "25.00");
      await assert.rejects(quotes.preview(input(p, [choice.id]), company.id), /not active/);
      await assert.rejects(db.productOptionChoice.delete({ where: { id: choice.id } }));
      await assert.rejects(db.bookingCommercialSnapshot.update({ where: { bookingId: row.id }, data: { addonUsdAmount: "0" } }), /immutable/);
    });
    await t.test("Price receipt distinguishes a live draft quote, preserves scope, and makes no writes", async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await draft(p, [choice.id]);
      const before = await state(row.id), receipt = await bookingPriceBreakdown(row.id, company.id);
      assert.equal(receipt.source, "CURRENT_QUOTE"); assert.equal(receipt.total, "175.00");
      assert.equal(await state(row.id), before);
      await assert.rejects(bookingPriceBreakdown(row.id, randomUUID()), /not found/);
    });
    await t.test("Price receipt reconciles fractional FX units and component rounding without repricing", async () => {
      const p = await product(), a = await create(p, "Tiny A", "PER_BOOKING", "0.01"), b = await create(p, "Tiny B", "PER_BOOKING", "0.01");
      await db.settlementCurrency.upsert({ where: { code: "XRC" }, update: { isEnabled: true }, create: { code: "XRC", displayName: "Receipt test", isEnabled: true } });
      await db.commercialFxRate.create({ data: { currencyCode: "XRC", unitsPerUsd: "0.50000000", effectiveFrom: new Date(Date.now()-1000), createdByUserId: admin.id } });
      const row = await confirm(p, [a.id,b.id], {}, "XRC"), receipt = await bookingPriceBreakdown(row.id, company.id);
      assert.equal(receipt.total, "75.01"); assert.equal(receipt.roundingAmount, "-0.01");
      assert.equal(receipt.lines.find(item=>item.label==="Tiny A")!.unitAmount,"0.005");
      assert.equal(receipt.lines.find(item=>item.label==="Tiny A")!.amount,"0.01");
      assert.equal(receipt.currency, "XRC");
    });
    for (const [kind,value,adjustment,total] of [["FIXED_DISCOUNT","20","-20.00","155.00"],["FIXED_SURCHARGE","20","20.00","195.00"],["FULL_OVERRIDE","100","-75.00","100.00"]] as const) await t.test(`Receipt preserves approved ${kind} instead of presenting gross charges as the final price`, async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await draft(p, [choice.id]), quote = await quotes.quote(row.id,company.id);
      await lifecycle.submit(row.id,company.id,row.version,true,partner.id,quote.quoteToken);
      await lifecycle.confirm(row.id,admin.id,{kind,value,reason:"Approved receipt adjustment fixture"});
      const receipt = await bookingPriceBreakdown(row.id,company.id);
      assert.equal(receipt.adjustmentAmount,adjustment); assert.equal(receipt.total,total);
      assert.equal(receipt.lines.find(item=>item.kind==="ADDON")!.amount,"25.00");
    });
    await t.test("Incomplete frozen price details fail visibly without returning an empty or repriced receipt", async () => {
      const p = await product(), row = await draft(p), quote = await quotes.quote(row.id,company.id);
      await db.bookingCommercialSnapshot.create({data:{bookingId:row.id,baseUsdAmount:quote.baseUsdAmount,addonUsdAmount:quote.addonUsdAmount,discountUsdAmount:quote.discountUsdAmount,finalUsdAmount:quote.finalUsdAmount,settlementAmount:quote.settlementAmount,settlementCurrencyCode:quote.settlementCurrencyCode,unitsPerUsd:quote.fx.unitsPerUsd,fxRateVersionId:quote.fx.rateVersionId,confirmedByUserId:admin.id,details:{lines:[]}}});
      const before = await state(row.id);
      await assert.rejects(bookingPriceBreakdown(row.id,company.id),/inconsistent/);assert.equal(await state(row.id),before);
    });
    await t.test("Partner-specific option prices use existing override versions", async () => {
      const p = await product(), choice = await create(p, "Transfer");
      await new ProductOptionService(new PrismaProductOptionRepository()).setPartnerPrice(p.id, choice.id, company.id, "BOOKING", "19.99", admin.id);
      const quote = await quotes.preview(input(p, [choice.id]), company.id), line = quote.lines.find(line => line.choiceId === choice.id)!;
      assert.equal(line.amountUsd, "19.99"); assert.equal(line.source, "PARTNER_OVERRIDE"); assert.ok(line.partnerOverrideId);
    });
    await t.test("Commercial FX converts precise line and total amounts, freezes accepted rate, and rejects stale versions", async () => {
      const p = await product(), choice = await create(p, "Tiny rental", "PER_UNIT", "0.01");
      await db.settlementCurrency.upsert({ where: { code: "XAD" }, update: { isEnabled: true }, create: { code: "XAD", displayName: "Synthetic add-on test currency", isEnabled: true } });
      const rate = await db.commercialFxRate.create({ data: { currencyCode: "XAD", unitsPerUsd: "0.50000000", effectiveFrom: new Date(Date.now() - 1000), createdByUserId: admin.id } });
      const quote = await quotes.preview(input(p, [choice.id], { [choice.id]: 3 }, "XAD"), company.id);
      assert.equal(quote.addonUsdAmount, "0.03"); assert.equal(quote.lines.find(line => line.choiceId === choice.id)!.totalSettlementAmount, "0.02"); assert.equal(quote.settlementAmount, "75.02");
      const row = await confirm(p, [choice.id], { [choice.id]: 3 }, "XAD"), old = JSON.stringify(await snapshot(row.id));
      const pending = await draft(p, [choice.id], { [choice.id]: 3 }, "XAD"), stale = await quotes.quote(pending.id, company.id);
      const at = new Date(); await db.commercialFxRate.update({ where: { id: rate.id }, data: { effectiveTo: at } });
      await db.commercialFxRate.create({ data: { currencyCode: "XAD", unitsPerUsd: "0.80000000", effectiveFrom: at, createdByUserId: admin.id } });
      assert.equal(JSON.stringify(await snapshot(row.id)), old); assert.equal((await quotes.preview(input(p, [choice.id], { [choice.id]: 3 }, "XAD"), company.id)).settlementAmount, "120.02");
      const before = await state(pending.id);
      await assert.rejects(lifecycle.submit(pending.id, company.id, pending.version, true, partner.id, stale.quoteToken), /changed|review/);
      assert.equal(await state(pending.id), before);
      await db.settlementCurrency.update({ where: { code: "XAD" }, data: { isEnabled: false } });
    });
    for (const operation of ["add", "remove", "quantity", "increase", "decrease"] as const) await t.test(`Approved ${operation} amendment preserves timing, immutable snapshot, FP collection and confirmed capacity`, async () => {
      const p = await product(), fixed = await create(p, "Transfer"), passenger = await create(p, "VIP", "PER_PASSENGER", "15"), unit = await create(p, "Rental", "PER_UNIT", "10");
      const selected = operation === "add" ? [passenger.id, unit.id] : [fixed.id, passenger.id, unit.id];
      const row = await confirm(p, selected, { [unit.id]: 2 }), old = JSON.stringify(await snapshot(row.id));
      await db.product.update({ where: { id: p.id }, data: { durationMinutes: 300 } });
      const fields = operation === "add" ? { selectedOptionChoiceIds: [...selected, fixed.id] } : operation === "remove" ? { selectedOptionChoiceIds: selected.filter(id => id !== fixed.id) } :
        operation === "quantity" ? { selectedOptionQuantities: { [unit.id]: 3 } } : { adultCount: operation === "increase" ? 3 : 1 };
      const request = await propose(row, fields), impact = await amendments.impact(row.id, request.id);
      assert.ok(impact.rows.find(item => item.key === "addonTotal")); assert.ok(impact.rows.find(item => item.key === `addon:${fixed.id}`));
      assert.equal(impact.timingChanged, false); await approve(row, request);
      const next = await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { capacityReservation: true } });
      assert.equal(next.serviceStartsAt!.getTime(), row.serviceStartsAt!.getTime()); assert.equal(next.serviceEndsAt!.getTime(), row.serviceEndsAt!.getTime());
      const receipt = await bookingPriceBreakdown(row.id, company.id);
      assert.equal(receipt.total, (await db.bookingCommercialRevision.findFirstOrThrow({ where: { bookingId: row.id }, orderBy: { bookingVersion: "desc" } })).settlementAmount.toFixed(2));
      assert.equal(receipt.version, next.version);
      assert.equal(next.expectedFpCollectionAmount, null); assert.equal(next.capacityReservation!.status, "CONFIRMED");
      assert.equal(JSON.stringify(await snapshot(row.id)), old); assert.equal(await db.bookingCommercialRevision.count({ where: { bookingId: row.id } }), 1);
      assert.equal(await db.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
    });
    await t.test("Material price/configuration changes invalidate impact and immutable proposal rather than silently rebase", async () => {
      const p = await product(), choice = await create(p, "VIP", "PER_PASSENGER", "15"), row = await confirm(p, [choice.id]), request = await propose(row, { adultCount: 3 });
      const impact = await amendments.impact(row.id, request.id); await extras.save(p.id, choice.id, config("VIP", "PER_PASSENGER", "15", { eligibleChildren: false }), admin.id, choice.version);
      const before = await state(row.id); await assert.rejects(amendments.decide(row.id, request.id, admin.id, true, "Approve stale impact must be rejected", impact.previewToken), /price changed|impact changed/);
      assert.equal(await state(row.id), before); assert.equal((await amendments.impact(row.id, request.id)).canApprove, false);
      await amendments.decide(row.id, request.id, admin.id, false, "Reject obsolete extra-service pricing and eligibility");
      assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).approvalStatus, "CONFIRMED");
    });
    await t.test("Duplicate approval creates exactly one revision and one optimistic version increment", async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await confirm(p), request = await propose(row, { selectedOptionChoiceIds: [choice.id] }), impact = await amendments.impact(row.id, request.id);
      const attempts = await Promise.allSettled([1, 2].map(() => amendments.decide(row.id, request.id, admin.id, true, "Approve this same reviewed extra-service change", impact.previewToken)));
      assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1);
      assert.equal(await db.bookingCommercialRevision.count({ where: { bookingId: row.id } }), 1); assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).version, row.version + 1);
    });
    await t.test("Mid-amendment revision failure rolls back Booking, capacity, proposal and history, and retry succeeds", async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await confirm(p), request = await propose(row, { selectedOptionChoiceIds: [choice.id] });
      const before = await state(row.id);
      await db.$executeRawUnsafe(`CREATE FUNCTION ${databaseSchemaSql}.d25a_fail_revision() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.booking_id='${row.id}'::uuid THEN RAISE EXCEPTION 'injected extra-service revision failure'; END IF; RETURN NEW; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER d25a_fail_revision BEFORE INSERT ON ${databaseSchemaSql}.booking_commercial_revisions FOR EACH ROW EXECUTE FUNCTION ${databaseSchemaSql}.d25a_fail_revision()`);
      try { await assert.rejects(approve(row, request), /injected extra-service/); assert.equal(await state(row.id), before); }
      finally { await db.$executeRawUnsafe(`DROP TRIGGER d25a_fail_revision ON ${databaseSchemaSql}.booking_commercial_revisions`); await db.$executeRawUnsafe(`DROP FUNCTION ${databaseSchemaSql}.d25a_fail_revision()`); }
      await approve(row, request);
    });
    for (const catalogFirst of [false, true]) await t.test(`Controlled ${catalogFirst ? "catalog/submission" : "submission/catalog"} race cannot silently accept a changed extra-service charge`, async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await draft(p, [choice.id]), quote = await quotes.quote(row.id, company.id);
      const submit = () => lifecycle.submit(row.id, company.id, row.version, true, partner.id, quote.quoteToken), edit = () => extras.save(p.id, choice.id, config("Transfer", "PER_BOOKING", "35"), admin.id, choice.version);
      const results = await orderedCatalogRace(p.id, catalogFirst ? edit : submit, catalogFirst ? submit : edit);
      if (catalogFirst) { assert.equal(results[0]!.status, "fulfilled"); assert.equal(results[1]!.status, "rejected"); assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).approvalStatus, "DRAFT"); }
      else { assert.equal(results[0]!.status, "fulfilled"); if (results[1]!.status === "rejected") await edit(); await assert.rejects(lifecycle.confirm(row.id, admin.id), /changed after submission/); }
      assert.equal(await db.bookingCommercialSnapshot.count({ where: { bookingId: row.id } }), 0);
    });
    for (const catalogFirst of [false, true]) await t.test(`Controlled ${catalogFirst ? "catalog/approval" : "approval/catalog"} race preserves reviewed amendment and immutable historical charges`, async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await confirm(p), request = await propose(row, { selectedOptionChoiceIds: [choice.id] }), impact = await amendments.impact(row.id, request.id);
      const old = JSON.stringify(await snapshot(row.id)), before = await state(row.id);
      const approval = () => amendments.decide(row.id, request.id, admin.id, true, "Approve this reviewed paid service under locks", impact.previewToken), edit = () => extras.save(p.id, choice.id, config("Transfer", "PER_BOOKING", "35"), admin.id, choice.version);
      const results = await orderedCatalogRace(p.id, catalogFirst ? edit : approval, catalogFirst ? approval : edit);
      if (catalogFirst) { assert.equal(results[0]!.status, "fulfilled"); assert.equal(results[1]!.status, "rejected"); assert.equal(await state(row.id), before); }
      else { assert.equal(results[0]!.status, "fulfilled"); if (results[1]!.status === "rejected") await edit(); const revision = await db.bookingCommercialRevision.findFirstOrThrow({ where: { bookingId: row.id } }); assert.equal(revision.addonUsdAmount.toFixed(2), "25.00"); }
      assert.equal(JSON.stringify(await snapshot(row.id)), old);
    });
    await t.test("Partial cancellation credits eligible passenger charges and retains fixed/per-unit charges without rewriting history", async () => {
      const p = await product(), fixed = await create(p, "Transfer"), passenger = await create(p, "VIP", "PER_PASSENGER", "15"), unit = await create(p, "Rental", "PER_UNIT", "10");
      const row = await confirm(p, [fixed.id, passenger.id, unit.id], { [unit.id]: 2 }), old = JSON.stringify(await snapshot(row.id));
      const selection = { travelerOrdinals: [2], expectedVersion: row.version };
      const preview = await exceptions.preview(row.id, company.id, "CANCELLATION", new Date(), { adultCount: 0, childCount: 1, infantCount: 0 }, selection);
      assert.equal(preview.confirmedB2bEntitlement, "65.00"); assert.equal(preview.proposedCharge, "0.00");
      await exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel one eligible child traveler", { adultCount: 0, childCount: 1, infantCount: 0 }, new Date(), undefined, selection);
      const next = await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { capacityReservation: true } });
      assert.equal(next.cancelledEntitlementAmount.toFixed(2), "65.00"); assert.equal(next.childCount, 0); assert.equal(next.capacityReservation!.status, "CONFIRMED");
      assert.equal(JSON.stringify(await snapshot(row.id)), old); const details = await bookingExtraServiceDetails(row.id, company.id);
      assert.equal(details.lines.find(line => line.choiceId === fixed.id)!.remainingQuantity, 1); assert.equal(details.lines.find(line => line.choiceId === unit.id)!.remainingQuantity, 2);
      assert.equal(details.lines.find(line => line.choiceId === passenger.id)!.remainingQuantity, 2);
      const receipt = await bookingPriceBreakdown(row.id, company.id);
      assert.equal(receipt.acceptedTotal, "240.00"); assert.equal(receipt.releasedAmount, "65.00"); assert.equal(receipt.total, "175.00");
      const all = await exceptions.preview(row.id, company.id, "CANCELLATION"); assert.equal(all.confirmedB2bEntitlement, "175.00");
    });
    await t.test("Full unconsumed cancellation follows Tour policy with no phantom refund or negative charge", async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await confirm(p, [choice.id]);
      const old = JSON.stringify(await snapshot(row.id)); const preview = await exceptions.preview(row.id, company.id, "CANCELLATION");
      assert.equal(preview.confirmedB2bEntitlement, "175.00"); assert.equal(preview.proposedCharge, "0.00");
      await exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel full unconsumed paid extra booking", undefined, undefined, undefined, undefined, undefined, undefined, undefined, row.version);
      assert.equal(JSON.stringify(await snapshot(row.id)), old);
      assert.equal((await db.capacityReservation.findUniqueOrThrow({ where: { bookingId: row.id } })).status, "RELEASED");
      assert.equal(await db.ledgerEntry.count({ where: { bookingId: row.id, signedAmount: { lt: 0 } } }), 0);
      const receipt = await bookingPriceBreakdown(row.id, company.id);
      assert.equal(receipt.releasedAmount, "175.00"); assert.equal(receipt.total, "0.00");
    });
    await t.test("Consumed service marker is audited, invalidates pending review, and protects charges from amendment/refund", async () => {
      const p = await product(), choice = await create(p, "Transfer"), row = await confirm(p, [choice.id]), old = JSON.stringify(await snapshot(row.id)), request = await propose(row, { adultCount: 3 });
      const consumed = await markExtraServiceConsumed(row.id, choice.id, row.version, admin.id, "Transfer has already been delivered to travelers");
      assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: request.id } })).status, "INVALIDATED"); assert.equal(consumed.version, row.version + 1);
      await assert.rejects(propose(consumed, { selectedOptionChoiceIds: [] }), /consumed/);
      assert.equal(JSON.stringify(await snapshot(row.id)), old);
      const preview = await exceptions.preview(row.id, company.id, "CANCELLATION"); assert.equal(preview.retainedConsumedAmount, "25.00"); assert.equal(preview.automaticallyFree, false);
      const cancellationCase = await exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel while preserving consumed transfer charges", undefined, undefined, undefined, undefined, undefined, undefined, undefined, consumed.version);
      const locked = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
      await assert.rejects(markExtraServiceConsumed(row.id, choice.id, locked.version, admin.id, "Consumed markers are locked during cancellation"), /pending cancellation/);
      assert.equal(JSON.stringify(await db.booking.findUniqueOrThrow({ where: { id: row.id } })), JSON.stringify(locked));
      await assert.rejects(exceptions.decide(row.id, admin.id, "WAIVE", "Attempt to waive the consumed paid service charge", null, undefined, { caseId: cancellationCase.id, expectedVersion: locked.version }), /Consumed extra-service charges/);
      await exceptions.decide(row.id, admin.id, "APPLY", "Keep the consumed transfer charge under approved policy", null, undefined, { caseId: cancellationCase.id, expectedVersion: locked.version });
      assert.equal((await db.bookingExceptionCase.findFirstOrThrow({ where: { bookingId: row.id } })).finalAmount!.toFixed(2), "25.00");
      const receipt = await bookingPriceBreakdown(row.id,company.id);
      assert.equal(receipt.releasedAmount,"175.00");assert.equal(receipt.exceptionFeeAmount,"25.00");assert.equal(receipt.total,"25.00");
      assert.equal(JSON.stringify(await snapshot(row.id)), old);
    });
    await t.test("Partner/base price history edits invalidate stale service editors and cannot attach a wrong unit", async () => {
      const p = await product(), choice = await create(p, "Stable service"); const { ProductOptionService } = await import("../catalog/product-options.service.js");
      const { PrismaProductOptionRepository } = await import("../catalog/prisma-product-options.repository.js"); const prices = new ProductOptionService(new PrismaProductOptionRepository());
      await prices.setPartnerPrice(p.id, choice.id, company.id, "BOOKING", "20.00", admin.id);
      await assert.rejects(extras.save(p.id, choice.id, config("Stale editor", "PER_BOOKING", "26.00"), admin.id, choice.version), /changed/);
      await assert.rejects(prices.setBasePrice(p.id, choice.id, "FLAT", "10.00", admin.id), /configuration changed/);
      assert.equal((await extras.list(p.id))[0]!.amount, "25.00");
    });
    await t.test("Non-null Expected FP Collection and immutable actual collections survive an add-on amendment", async () => {
      const p = await product(), choice = await create(p, "Optional rental", "PER_UNIT", "10"), pending = await draft(p);
      await db.booking.update({ where: { id: pending.id }, data: { customerCollectionMode: "FOURTH_PIRAMIDA", customerCurrencyCode: "USD", expectedFpCollectionAmount: "300" } });
      const quote = await quotes.quote(pending.id, company.id); await lifecycle.submit(pending.id, company.id, pending.version, true, partner.id, quote.quoteToken);
      const row = (await lifecycle.confirm(pending.id, admin.id)).booking;
      const method = await db.paymentMethod.upsert({ where: { code: `D25A_${tag.slice(-10)}` }, update: {}, create: { code: `D25A_${tag.slice(-10)}`, name: "Synthetic payment", isActive: true, createdByUserId: admin.id } });
      const collection = await db.bookingCustomerCollection.create({ data: { bookingId: row.id, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", signedAmount: "30", currencyCode: "USD", methodCode: method.code, occurredAt: new Date(), recordedByUserId: admin.id } });
      const oldCollection = JSON.stringify(collection), original = JSON.stringify(await snapshot(row.id));
      const request = await propose(row, { selectedOptionChoiceIds: [choice.id], selectedOptionQuantities: { [choice.id]: 2 } }); await approve(row, request);
      assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).expectedFpCollectionAmount!.toFixed(2), "300.00");
      assert.equal(JSON.stringify(await db.bookingCustomerCollection.findUniqueOrThrow({ where: { id: collection.id } })), oldCollection);
      assert.equal(JSON.stringify(await snapshot(row.id)), original); assert.equal(await db.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
    });
    await t.test("Malformed managed snapshots fail closed instead of reverting to whole-booking cancellation proration", async () => {
      const { frozenExtraLines, extraCancellationAllocation } = await import("./booking-extra-service-cancellation.js");
      assert.throws(() => frozenExtraLines({ lines: [{ kind: "ADDON", choiceId: randomUUID(), quantity: "bad" }] }), /invalid/);
      const counts = { adultCount: 2, childCount: 1, infantCount: 0 }, one = { adultCount: 0, childCount: 1, infantCount: 0 };
      const details = { travelerCounts: counts, lines: [{ kind: "BASE", code: "GROUP", amountUsd: "150.00", totalUsd: "150.00", quantity: 1, chargeUnit: "GROUP" },
        { kind: "ADDON", code: "FIXED", amountUsd: "25.00", totalUsd: "25.00", quantity: 1, choiceId: randomUUID(), pricingUnit: "PER_BOOKING" }] };
      assert.equal(extraCancellationAllocation(details, counts, one, 17500n)!.entitlement, 5000n);
      const consumed = details.lines[1]!.choiceId!;
      assert.equal(extraCancellationAllocation(details, counts, counts, 15750n, [consumed])!.retainedConsumed, 2250n);
    });
  } finally { await db.$disconnect(); }
});
