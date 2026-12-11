import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));
test("Delivery 2: frozen timing and authoritative amendment impact", { skip: !isolated }, async (t) => {
  process.env["DATABASE_URL"] = url!;
  const { database: db, databaseSchemaSql } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingAmendmentService } = await import("./booking-amendment.service.js");
  const { BookingCapacityService } = await import("./booking-capacity.service.js");
  const { BookingRequirementsService } = await import("./booking-requirements.service.js");
  const { completeBookingOperation } = await import("./booking-operational-completion.service.js");
  const { GuideService } = await import("../catalog/guide.service.js");
  const { localDateTimeToUtc } = await import("../catalog/product-availability.service.js");
  const tag = `D2_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const admin = await db.user.create({ data: { name: "Delivery 2 Admin", email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await db.user.create({ data: { name: "Delivery 2 Partner", email: `${tag}-p@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
  const category = await db.productCategory.create({ data: { code: tag, name: tag } });
  const date = new Date(new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10));
  const lifecycle = new BookingLifecycleService(), amendments = new BookingAmendmentService(), capacity = new BookingCapacityService();
  let serial = 0;
  async function product(limit?: number, scheduled = false, languages = false) {
    const p = await db.product.create({ data: { code: `${tag}_${serial++}`, name: "Delivery 2 synthetic tour", categoryId: category.id,
      serviceLocation: "Cairo", durationMinutes: 120, bookingUnit: "PER_PERSON", status: "PUBLISHED", guideLanguageMode: languages ? "REQUIRED" : "NONE", guestLanguageCodes: ["en", "de"],
      availabilityPolicy: { create: { serviceMode: scheduled ? "SCHEDULED" : "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
      basePrices: { create: [{ chargeUnit: "ADULT", amount: "100", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "50", createdByUserId: admin.id }] },
      exceptionRules: { create: { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "FIXED_USD", chargeValue: "20" } },
      ...(limit !== undefined ? { dateOverrides: { create: { serviceDate: date, state: "OPEN", capacityLimit: limit } } } : {}),
      ...(scheduled ? { departureRules: { create: ["09:00", "14:00"].map((localTime) => ({ startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6], localTime, capacityLimit: limit ?? null })) } } : {}) } });
    if (languages) await new GuideService().applyScheduleRule({ productId: p.id, languageCode: "en", specificDates: [date.toISOString().slice(0, 10)], departureLocalTimes: ["09:00"] }, admin.id);
    return p;
  }
  async function submitted(p: { id: string }, count = 2, time: string | null = null) {
    return db.booking.create({ data: { productId: p.id, partnerCompanyId: company.id, serviceDate: date, departureLocalTime: time,
      adultCount: count, leadGuestName: "Synthetic leader", leadGuestPhone: "+201000000000", guestLanguageCode: "en", businessRulesVersion: 2,
      approvalStatus: "SUBMITTED", pickupHotelName: "Fixture hotel", roomNumber: "101", settlementCurrencyCode: "USD",
      createdByUserId: partner.id, updatedByUserId: partner.id } });
  }
  async function confirmed(p: { id: string }, count = 2, time: string | null = null) {
    const row = await submitted(p, count, time); await capacity.reserve(row.id, partner.id);
    return (await lifecycle.confirm(row.id, admin.id)).booking;
  }
  const saved = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, include: { capacityReservation: true } });
  const propose = (row: { id: string; version: number }, fields: Parameters<typeof amendments.request>[3]) => amendments.request(row.id, company.id, row.version, fields, partner.id, "Request this reviewed synthetic booking change");
  const approve = (row: { id: string }, request: { id: string }, token: string) => amendments.decide(row.id, request.id, admin.id, true, "Approve the fully reviewed amendment impact", token);
  const state = async (id: string) => JSON.stringify({ booking: await saved(id),
    snapshots: await db.bookingCommercialSnapshot.findMany({ where: { bookingId: id } }), revisions: await db.bookingCommercialRevision.findMany({ where: { bookingId: id } }),
    reservations: await db.capacityReservationEvent.findMany({ where: { bookingId: id }, orderBy: { createdAt: "asc" } }),
    proposals: await db.bookingAmendment.findMany({ where: { bookingId: id } }), ledger: await db.ledgerEntry.findMany({ where: { bookingId: id } }) });
  const effective = async (id: string) => (await db.bookingCommercialRevision.findFirst({ where: { bookingId: id }, orderBy: { confirmedAt: "desc" } }))?.details ??
    (await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: id } })).details;

  async function waitForQuery(fragment: string, count = 1) {
    const deadline = Date.now() + 6000;
    do {
      const [row] = await db.$queryRaw<{ waiting: number }[]>`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE ${`%${fragment}%`}`;
      if (row!.waiting >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    } while (Date.now() < deadline);
    throw new Error(`No controlled lock wait observed for ${fragment}`);
  }
  async function orderedProductRace(id: string, first: () => Promise<unknown>, second: () => Promise<unknown>) {
    let release!: () => void, ready!: () => void;
    const pause = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { ready = resolve; });
    const holder = db.$transaction(async tx => { await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.products WHERE id=$1::uuid FOR UPDATE`, id); ready(); await pause; }, { timeout: 15000 });
    const settle = (work: () => Promise<unknown>) => work().then(value => ({ status: "fulfilled", value }), reason => ({ status: "rejected", reason }));
    await started;
    let one, two;
    try { one = settle(first); await waitForQuery(`${databaseSchemaSql}."products"`); two = settle(second); await waitForQuery(`${databaseSchemaSql}."products"`, 2); }
    finally { release(); await holder; }
    return Promise.all([one!, two!]);
  }
  try {
    for (const kind of ["party", "options", "language", "operational", "collection", "passengers", "price"] as const) await t.test(`${kind} amendment preserves frozen start/end/duration/timezone/cancellation policy despite live drift`, async () => {
      const p = await product(), row = await confirmed(p), oldDetails = await effective(row.id) as Record<string, unknown>;
      const option = await db.productOptionGroup.create({ data: { productId: p.id, code: "EXTRA", label: "Extra", selectionMode: "SINGLE",
        choices: { create: { code: "INCLUDED", label: "Included extra", isIncluded: true } } }, include: { choices: true } });
      await db.product.update({ where: { id: p.id }, data: { durationMinutes: null } });
      await db.productAvailabilityPolicy.update({ where: { productId: p.id }, data: { timeZone: "UTC", localStartTime: "11:00" } });
      const fields = kind === "party" ? { adultCount: 3 } : kind === "options" ? { selectedOptionChoiceIds: [option.choices[0]!.id] } :
        kind === "language" ? { guestLanguageCode: "de" } : kind === "operational" ? { pickupHotelName: "Updated fixture hotel" } :
        kind === "collection" ? { customerCollectionMode: "FOURTH_PIRAMIDA" as const, customerCurrencyCode: "USD" as const, expectedFpCollectionAmount: "320.00" } :
        kind === "passengers" ? { passengers: [{ ordinal: 0, name: "Updated passenger" }] } : { priceAdjustment: { kind: "FIXED_SURCHARGE" as const, value: "10", reason: "Synthetic approved pricing adjustment" } };
      if (kind === "price") await amendments.apply(row.id, row.version, fields, admin.id, "Apply this approved commercial adjustment");
      else { const request = await propose(row, fields), impact = await amendments.impact(row.id, request.id);
        assert.deepEqual(impact.before.timing, impact.after.timing); assert.equal(impact.rows.find(item => item.key === "duration")!.after, "120");
        await approve(row, request, impact.previewToken); }
      const after = await saved(row.id), details = await effective(row.id) as Record<string, unknown>;
      assert.equal(after.serviceStartsAt!.getTime(), row.serviceStartsAt!.getTime()); assert.equal(after.serviceEndsAt!.getTime(), row.serviceEndsAt!.getTime());
      assert.equal(after.serviceTimingSource, row.serviceTimingSource); assert.deepEqual(details["serviceTiming"], oldDetails["serviceTiming"]);
      assert.deepEqual(details["exceptionPolicy"], oldDetails["exceptionPolicy"]); assert.equal(after.capacityReservation!.status, "CONFIRMED");
    });
    await t.test("explicit tour time slot move uses target timing and releases old slot atomically", async () => {
      const p = await product(8, true), row = await confirmed(p, 2, "09:00");
      await db.product.update({ where: { id: p.id }, data: { durationMinutes: 300 } });
      const request = await propose(row, { departureLocalTime: "14:00" }), impact = await amendments.impact(row.id, request.id);
      assert.equal(impact.after.timing.durationMinutes, 300); assert.equal(impact.capacity.releasesCurrentSlot, true);
      assert.equal(impact.capacity.currentRemainingAfter, 8); assert.equal(impact.capacity.target.remainingAfter, 6);
      await approve(row, request, impact.previewToken);
      const after = await saved(row.id); assert.equal(after.departureLocalTime, "14:00");
      assert.equal(after.serviceStartsAt!.getTime(), localDateTimeToUtc(date.toISOString().slice(0, 10), "14:00", "Africa/Cairo").getTime());
      assert.equal(after.serviceEndsAt!.getTime() - after.serviceStartsAt!.getTime(), 300 * 60000); assert.equal(after.capacityReservation!.departureLocalTime, "14:00");
    });
    await t.test("impact is read-only and deterministic, with authoritative prices, deltas and unlimited capacity", async () => {
      const p = await product(), row = await confirmed(p), request = await propose(row, { adultCount: 5 });
      const before = await state(row.id), impact = await amendments.impact(row.id, request.id);
      assert.equal(await state(row.id), before); assert.equal((await amendments.impact(row.id, request.id)).previewToken, impact.previewToken);
      assert.equal(impact.before.price.settlementAmount, "200.00"); assert.equal(impact.after.price.settlementAmount, "500.00");
      assert.equal(impact.rows.find(item => item.key === "adults")!.difference, "3"); assert.equal(impact.capacity.target.remainingAfter, null);
      assert.equal(impact.rows.find(item => item.key === "targetCapacity")!.after, "Unlimited"); assert.equal(impact.after.collection.amount, null);
    });
    await t.test("required documents share readiness rules, retain uploads, expire party waivers and preserve frozen policy", async () => {
      const p = await product(), requirement = await db.productDocumentRequirement.create({ data: { productId: p.id, code: "PASS", title: "Passport", scope: "PASSENGER", adultRequirement: "REQUIRED", childRequirement: "OPTIONAL", infantRequirement: "NOT_REQUIRED", allowedMimeTypes: ["application/pdf"], maxSizeBytes: 100000 } });
      const row = await confirmed(p);
      await db.bookingDocument.create({ data: { bookingId: row.id, requirementId: requirement.id, passengerOrdinal: 0, originalFileName: "synthetic.pdf",
        mimeType: "application/pdf", byteSize: 10, storageKey: randomUUID(), uploadedByUserId: partner.id, reviewStatus: "APPROVED" } });
      await new BookingRequirementsService().waive(row.id, `document:${requirement.id}:1`, admin.id, "Waive the second synthetic traveler document");
      await db.productDocumentRequirement.update({ where: { id: requirement.id }, data: { adultRequirement: "NOT_REQUIRED" } });
      const request = await propose(row, { adultCount: 3 }), impact = await amendments.impact(row.id, request.id);
      assert.equal(impact.before.requirements.required, 2); assert.equal(impact.before.requirements.uploaded, 1); assert.equal(impact.before.requirements.waived, 1);
      assert.equal(impact.after.requirements.required, 3); assert.equal(impact.after.requirements.uploaded, 1); assert.equal(impact.after.requirements.waived, 0); assert.equal(impact.after.requirements.outstanding, 2);
      await approve(row, request, impact.previewToken); const readiness = await new BookingRequirementsService().context(row.id, null);
      assert.deepEqual(readiness.missing, impact.after.requirements.missing);
    });
    await t.test("document changes after preview invalidate its token without changing booked coverage", async () => {
      const p = await product(), row = await confirmed(p), request = await propose(row, { adultCount: 3 }), impact = await amendments.impact(row.id, request.id);
      await db.bookingRequirementWaiver.create({ data: { bookingId: row.id, requirementKey: "hotel-name", partyRevision: row.partyRevision, actorId: admin.id, reason: "Synthetic material requirement state change" } });
      // A newly waived already-satisfied hotel does not change material impact. An actual missing room does.
      await db.booking.update({ where: { id: row.id }, data: { roomNumber: null } });
      const before = await state(row.id); await assert.rejects(approve(row, request, impact.previewToken), /impact changed/); assert.equal(await state(row.id), before);
      const refreshed = await amendments.impact(row.id, request.id); await approve(row, request, refreshed.previewToken);
    });
    await t.test("supported language remains bookable without an individual guide assignment", async () => {
      const p = await product(10, true, true), row = await confirmed(p, 2, "09:00"), request = await propose(row, { departureLocalTime: "14:00" });
      const current = await amendments.impact(row.id, request.id);
      assert.equal(current.canApprove, true); assert.deepEqual(current.after.language.availableLanguages, []); assert.equal(JSON.stringify(current.after.language).includes("guideId"), false);
      await approve(row, request, current.previewToken);
    });
    for (const change of ["price", "stop", "access", "dailyCapacity", "exceptionPolicy"] as const) await t.test(`${change} change after preview is revalidated and cannot silently apply`, async () => {
      const p = await product(10, true), row = await confirmed(p, 2, "09:00"), request = await propose(row, { departureLocalTime: "14:00", adultCount: 3 });
      const impact = await amendments.impact(row.id, request.id);
      if (change === "price") await db.productBasePrice.updateMany({ where: { productId: p.id, chargeUnit: "ADULT" }, data: { amount: "101" } });
      if (change === "stop") await db.productStopSellEvent.create({ data: { productId: p.id, serviceDate: date, localTime: "14:00", isStopped: true, reason: "Synthetic closure after preview", actorId: admin.id } });
      if (change === "access") await db.productAccessRule.create({ data: { productId: p.id, target: "PARTNER", effect: "DENY", partnerCompanyId: company.id } });
      if (change === "dailyCapacity") await db.productDateOverride.update({ where: { productId_serviceDate: { productId: p.id, serviceDate: date } }, data: { capacityLimit: 2 } });
      if (change === "exceptionPolicy") await db.productExceptionRule.updateMany({ where: { productId: p.id }, data: { chargeValue: "40" } });
      const before = await state(row.id); await assert.rejects(approve(row, request, impact.previewToken), /impact changed|access|price changed/); assert.equal(await state(row.id), before);
    });
    for (const first of ["hold", "approve"] as const) await t.test(`controlled ${first}-first last-seat race cannot oversell`, async () => {
      const p = await product(4), row = await confirmed(p), competing = await submitted(p), request = await propose(row, { adultCount: 3 }), impact = await amendments.impact(row.id, request.id);
      const hold = () => capacity.reserve(competing.id, partner.id), decision = () => approve(row, request, impact.previewToken);
      const results = await orderedProductRace(p.id, first === "hold" ? hold : decision, first === "hold" ? decision : hold);
      assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
      const usage = await capacity.usage(p.id, date.toISOString().slice(0, 10), null, 4, "UNLIMITED"); assert.ok(usage.held + usage.confirmed <= 4);
      const after = await saved(row.id); assert.equal(after.capacityReservation!.status, "CONFIRMED"); assert.equal(after.capacityReservation!.units, after.adultCount);
      if (first === "hold") { const refresh = await amendments.impact(row.id, request.id); assert.equal(refresh.canApprove, false); await assert.rejects(approve(row, request, refresh.previewToken), /insufficient capacity/); }
    });
    await t.test("mid-application failure rolls back booking, capacity, revision, proposal and immutable finance", async () => {
      const p = await product(), row = await confirmed(p), request = await propose(row, { adultCount: 3 }), impact = await amendments.impact(row.id, request.id), before = await state(row.id);
      await db.$executeRawUnsafe(`CREATE FUNCTION ${databaseSchemaSql}.delivery2_injected_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Delivery 2 injected failure'; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER delivery2_injected_failure BEFORE INSERT ON ${databaseSchemaSql}.booking_commercial_revisions FOR EACH ROW WHEN (NEW.booking_id='${row.id}'::uuid) EXECUTE FUNCTION ${databaseSchemaSql}.delivery2_injected_failure()`);
      try { await assert.rejects(approve(row, request, impact.previewToken), /injected failure/); assert.equal(await state(row.id), before); }
      finally { await db.$executeRawUnsafe(`DROP TRIGGER delivery2_injected_failure ON ${databaseSchemaSql}.booking_commercial_revisions`); await db.$executeRawUnsafe(`DROP FUNCTION ${databaseSchemaSql}.delivery2_injected_failure()`); }
      await approve(row, request, (await amendments.impact(row.id, request.id)).previewToken);
    });
    await t.test("duplicate approvals with one reviewed token create one revision and one final decision", async () => {
      const p = await product(), row = await confirmed(p), request = await propose(row, { adultCount: 3 }), impact = await amendments.impact(row.id, request.id);
      const results = await Promise.allSettled([approve(row, request, impact.previewToken), approve(row, request, impact.previewToken)]);
      assert.equal(results.filter(result => result.status === "fulfilled").length, 1); assert.equal(await db.bookingCommercialRevision.count({ where: { bookingId: row.id } }), 1);
      assert.equal((await saved(row.id)).version, row.version + 1); assert.equal((await saved(row.id)).capacityReservation!.units, 3);
    });
    await t.test("catalog price writes wait until the approval transaction has committed", async () => {
      const p = await product(), row = await confirmed(p), request = await propose(row, { adultCount: 3 }), impact = await amendments.impact(row.id, request.id);
      let release!: () => void, ready!: () => void;
      const pause = new Promise<void>(resolve => { release = resolve; }), started = new Promise<void>(resolve => { ready = resolve; });
      const holder = db.$transaction(async tx => { await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}."user" WHERE id=$1::uuid FOR UPDATE`, admin.id); ready(); await pause; }, { timeout: 15000 });
      await started;
      const decision = approve(row, request, impact.previewToken);
      let writer: ReturnType<typeof db.productBasePrice.updateMany> | undefined;
      try {
        await waitForQuery(`${databaseSchemaSql}."capacity_reservation_events"`);
        writer = db.productBasePrice.updateMany({ where: { productId: p.id, chargeUnit: "ADULT" }, data: { amount: "110" } });
        // Prisma operations are lazy; explicitly start the writer before observing its wait.
        const writing = writer.then(value => value);
        await waitForQuery(`${databaseSchemaSql}."product_base_prices"`);
        release(); await holder; await decision; await writing;
        assert.equal((await db.bookingCommercialRevision.findFirstOrThrow({ where: { bookingId: row.id } })).finalUsdAmount.toFixed(2), "300.00");
        assert.equal((await db.productBasePrice.findFirstOrThrow({ where: { productId: p.id, chargeUnit: "ADULT" } })).amount.toFixed(2), "110.00");
      } finally { release(); await holder; await decision.catch(() => undefined); }
    });
    await t.test("Partner cannot change tour while Admin can explicitly move the tour and date", async () => {
      const p = await product(), target = await product(), row = await confirmed(p);
      await db.product.update({ where: { id: target.id }, data: { durationMinutes: 180 } });
      await db.productDocumentRequirement.create({ data: { productId: target.id, code: "NEW", title: "Target document", scope: "PASSENGER", adultRequirement: "REQUIRED", allowedMimeTypes: ["application/pdf"], maxSizeBytes: 100000 } });
      const nextDate = new Date(date.getTime() + 86400000).toISOString().slice(0, 10), fields = { productId: target.id, serviceDate: nextDate };
      await assert.rejects(propose(row, fields), /tour cannot be changed/);
      const preview = await amendments.preview(row.id, null, row.version, fields);
      await amendments.apply(row.id, row.version, fields, admin.id, "Admin explicitly moves the accepted tour and date", undefined, preview.previewToken);
      const after = await saved(row.id); assert.equal(after.productId, target.id); assert.equal(after.capacityReservation!.productId, target.id);
      assert.equal(after.serviceEndsAt!.getTime() - after.serviceStartsAt!.getTime(), 180 * 60000);
      assert.equal(after.serviceStartsAt!.getTime(), localDateTimeToUtc(nextDate, "09:00", "Africa/Cairo").getTime());
    });
    await t.test("timing previews use the target timezone across the Cairo daylight-saving boundary", async () => {
      const p = await product(), row = await confirmed(p);
      const winterDate = `${new Date().getUTCFullYear() + 1}-11-05`;
      const request = await propose(row, { serviceDate: winterDate });
      const impact = await amendments.impact(row.id, request.id); assert.equal(impact.after.timing.serviceStartsAt, `${winterDate}T07:00:00.000Z`);
      await approve(row, request, impact.previewToken); assert.equal((await saved(row.id)).serviceStartsAt!.toISOString(), `${winterDate}T07:00:00.000Z`);
    });
    await t.test("current FX and Partner override versions are authoritative and stale FX cannot be approved", async () => {
      const p = await product();
      await db.settlementCurrency.upsert({ where: { code: "XTS" }, update: { isEnabled: true }, create: { code: "XTS", displayName: "Synthetic test currency", isEnabled: true } });
      try {
      const rate = await db.commercialFxRate.create({ data: { currencyCode: "XTS", unitsPerUsd: "0.90", effectiveFrom: new Date(Date.now() - 1000), createdByUserId: admin.id } });
      await db.partnerProductPriceOverride.create({ data: { productId: p.id, partnerCompanyId: company.id, chargeUnit: "ADULT", amount: "80", createdByUserId: admin.id } });
      const draft = await submitted(p); await db.booking.update({ where: { id: draft.id }, data: { settlementCurrencyCode: "XTS" } });
      await capacity.reserve(draft.id, partner.id); const row = (await lifecycle.confirm(draft.id, admin.id)).booking;
      const request = await propose(row, { adultCount: 3 }), impact = await amendments.impact(row.id, request.id);
      assert.equal(impact.before.price.settlementAmount, "144.00"); assert.equal(impact.after.price.settlementAmount, "216.00");
      assert.equal((impact.after.price.lines as { source: string }[])[0]!.source, "PARTNER_OVERRIDE"); assert.equal(impact.after.price.fx.rateVersionId, rate.id);
      const changedAt = new Date(); await db.commercialFxRate.update({ where: { id: rate.id }, data: { effectiveTo: changedAt } });
      await db.commercialFxRate.create({ data: { currencyCode: "XTS", unitsPerUsd: "0.80", effectiveFrom: changedAt, createdByUserId: admin.id } });
      const before = await state(row.id); await assert.rejects(approve(row, request, impact.previewToken), /impact changed/); assert.equal(await state(row.id), before);
      const refreshed = await amendments.impact(row.id, request.id); assert.equal(refreshed.after.price.settlementAmount, "192.00");
      assert.equal(refreshed.canApprove, false); await assert.rejects(approve(row, request, refreshed.previewToken), /price changed/);
      await amendments.decide(row.id, request.id, admin.id, false, "Reject the expired FX quote and request current commercial terms");
      const freshRequest = await propose(row, { adultCount: 3 }), freshImpact = await amendments.impact(row.id, freshRequest.id);
      await approve(row, freshRequest, freshImpact.previewToken); assert.equal((await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: row.id } })).settlementAmount.toFixed(2), "144.00");
      } finally {
        // Only this newly owned synthetic currency is touched; standard currency fixtures remain pristine.
        await db.settlementCurrency.update({ where: { code: "XTS" }, data: { isEnabled: false } });
      }
    });
    await t.test("passenger-type document projection agrees with committed ordinal remapping", async () => {
      const p = await product(), requirement = await db.productDocumentRequirement.create({ data: { productId: p.id, code: "PASS", title: "Child passport", scope: "PASSENGER", adultRequirement: "OPTIONAL", childRequirement: "REQUIRED", infantRequirement: "NOT_REQUIRED", allowedMimeTypes: ["application/pdf"], maxSizeBytes: 100000 } });
      const draft = await submitted(p); await db.booking.update({ where: { id: draft.id }, data: { childCount: 1, passengers: [{ ordinal: 2, ageYears: 8 }] } });
      await capacity.reserve(draft.id, partner.id); const row = (await lifecycle.confirm(draft.id, admin.id)).booking;
      const file = await db.bookingDocument.create({ data: { bookingId: row.id, requirementId: requirement.id, passengerOrdinal: 2, originalFileName: "child.pdf", mimeType: "application/pdf", byteSize: 10, storageKey: randomUUID(), uploadedByUserId: partner.id, reviewStatus: "APPROVED" } });
      const request = await propose(row, { adultCount: 1 }), impact = await amendments.impact(row.id, request.id);
      assert.equal(impact.after.requirements.slots[0]!.passengerOrdinal, 1); assert.equal(impact.after.requirements.uploaded, 1); assert.equal(impact.after.requirements.outstanding, 0);
      await approve(row, request, impact.previewToken); assert.equal((await db.bookingDocument.findUniqueOrThrow({ where: { id: file.id } })).passengerOrdinal, 1);
    });
    await t.test("pending-request commercial price drift remains a blocker even after refreshing impact", async () => {
      const p = await product(), row = await confirmed(p), request = await propose(row, { adultCount: 3 });
      await db.productBasePrice.updateMany({ where: { productId: p.id, chargeUnit: "ADULT" }, data: { amount: "120" } });
      const current = await amendments.impact(row.id, request.id); assert.equal(current.canApprove, false); assert.match(current.blockers.join(" "), /price changed/);
      const before = await state(row.id); await assert.rejects(approve(row, request, current.previewToken), /price changed/); assert.equal(await state(row.id), before);
      await amendments.decide(row.id, request.id, admin.id, false, "Reject stale commercial terms and request a new amendment");
    });
    await t.test("real optimistic-version changes still refuse a pending amendment and retain its proposal", async () => {
      const p = await product(), row = await confirmed(p), request = await propose(row, { adultCount: 3 }), impact = await amendments.impact(row.id, request.id);
      await db.booking.update({ where: { id: row.id }, data: { version: { increment: 1 } } });
      const before = await state(row.id); await assert.rejects(approve(row, request, impact.previewToken), /booking changed/); assert.equal(await state(row.id), before);
      await assert.rejects(amendments.impact(row.id, request.id), /booking changed/);
    });
    await t.test("non-timing amendment still completes with missing requirements at original frozen end", async () => {
      const p = await product(), row = await confirmed(p); await db.product.update({ where: { id: p.id }, data: { durationMinutes: 300 } });
      const request = await propose(row, { adultCount: 3 }), impact = await amendments.impact(row.id, request.id); await approve(row, request, impact.previewToken);
      await db.booking.update({ where: { id: row.id }, data: { roomNumber: null } });
      assert.equal(await db.$transaction(tx => completeBookingOperation(tx, row.id, row.serviceEndsAt!, null)), true);
      const after = await saved(row.id); assert.equal(after.completionStatus, "COMPLETED"); assert.equal(after.readinessStatus, "NOT_READY");
      assert.equal(after.financialPostedAt, null); assert.equal(after.capacityReservation!.status, "CONFIRMED");
      assert.equal(await db.$transaction(tx => completeBookingOperation(tx, row.id, row.serviceEndsAt!, null)), false);
    });
  } finally { await db.$disconnect(); }
});
