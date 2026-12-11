import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
test("Delivery 4: authoritative activity, paged history, scoped search and readiness", async t => {
  const url = process.env["TEST_DATABASE_URL"];
  assert.match(url ? new URL(url).searchParams.get("schema") ?? "" : "", /^fp_test_[a-z0-9_]+$/);
  const { database: db, databaseSchemaSql } = await import("../../database.js");
  let fixturePartnerId: string | null = null;
  try {
  const { BookingActivityService, bookingActivityQuery } = await import("./booking-activity.service.js");
  const { BookingAmendmentService } = await import("./booking-amendment.service.js");
  const { BookingReadinessDashboardService, readinessDashboardFilters } = await import("./booking-readiness-dashboard.service.js");
  const { BookingRequirementsService } = await import("./booking-requirements.service.js");
  const { SearchService } = await import("../search/search.service.js");
  const { activeUpcomingBookingWhere } = await import("../overview/overview.routes.js");
  const suffix = randomUUID().replaceAll("-", "").toUpperCase(), at = new Date("2032-07-15T21:30:00Z");
  const admin = await db.user.create({ data: { name: "D4 Admin", email: `d4-admin-${suffix}@example.invalid`.toLowerCase(), role: "PLATFORM_ADMIN", emailVerified: true } });
  const company = await db.partnerCompany.create({ data: { legalName: `D4 ${suffix}`, status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: `D4 Other ${suffix}`, status: "ACTIVE" } });
  const partner = await db.user.create({ data: { name: "D4 Partner", email: `d4-partner-${suffix}@example.invalid`.toLowerCase(), role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true } });
  fixturePartnerId = partner.id;
  const category = await db.productCategory.create({ data: { code: `D4_${suffix}`, name: "D4" } });
  const product = await db.product.create({ data: { categoryId: category.id, code: `D4_${suffix}`, name: "D4 Tour", serviceLocation: "Cairo", bookingUnit: "PER_PERSON", durationMinutes: 120 } });
  const requirement = await db.productDocumentRequirement.create({ data: { productId: product.id, code: "PASS", title: "Passport", scope: "PASSENGER", isRequired: true, maxSizeBytes: 100000, allowedMimeTypes: ["image/png"] } });
  const frozen = { id: requirement.id, code: "PASS", title: "Passport", scope: "PASSENGER", adultRequirement: "REQUIRED", childRequirement: "OPTIONAL", infantRequirement: "NOT_REQUIRED" };
  const activity = new BookingActivityService(), dashboard = new BookingReadinessDashboardService(), requirements = new BookingRequirementsService();
  async function booking(extra: object = {}, policy: object | null = { documents: [], hotelName: false, roomNumber: false }, zone = "Africa/Cairo") {
    const start = new Date("2032-07-16T07:00:00Z");
    return db.booking.create({ data: { partnerCompanyId: company.id, productId: product.id, officialReference: `D4-${randomUUID()}`,
      approvalStatus: "CONFIRMED", adultCount: 1, childCount: 1, serviceStartsAt: start, serviceEndsAt: new Date(start.getTime() + 7200000),
      createdByUserId: partner.id, updatedByUserId: partner.id, commercialSnapshot: { create: { baseUsdAmount: "100", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "100", settlementAmount: "100", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id,
        details: policy ? { requirements: policy, serviceTiming: { timeZone: zone, serviceStartsAt: start.toISOString(), serviceEndsAt: new Date(start.getTime() + 7200000).toISOString() } } : { privateMarker: "NOT_FOR_LISTS" } } }, ...extra } });
  }
  const filters = (extra: object = {}) => readinessDashboardFilters.parse({ partnerId: company.id, ...extra });
    await t.test("legacy confirmed bookings stay unverified in details and both lists without exposing policy payloads", async () => {
      const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
      const lifecycle = new BookingLifecycleService();
      const row = await booking({ pickupHotelName: "Hotel", roomNumber: "101" }, null);
      await requirements.process(row.id, at);
      const context = await requirements.context(row.id, company.id);
      assert.equal(context.policySource, "LEGACY_FALLBACK");
      assert.equal(context.freshness.status, "UNVERIFIED");
      const list = await lifecycle.list(company.id), unified = await lifecycle.unifiedPage(company.id, null, 200, {});
      assert.equal(list.find(item => item.id === row.id)!.readinessFreshness.status, "UNVERIFIED");
      assert.equal(unified.submitted.find(item => item.id === row.id)!.readinessFreshness.status, "UNVERIFIED");
      assert.equal(JSON.stringify([list, unified]).includes("NOT_FOR_LISTS"), false);
      assert.equal("details" in list.find(item => item.id === row.id)!.commercialSnapshot!, false);
      // An effective revision restores reliable evidence even if the original snapshot is historical.
      await db.bookingCommercialRevision.create({ data: { bookingId: row.id, bookingVersion: row.version + 1,
        baseUsdAmount: "100", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "100", settlementAmount: "100",
        settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id,
        details: { requirements: { documents: [], hotelName: false, roomNumber: false } } } });
      await requirements.process(row.id, at);
      assert.equal((await requirements.context(row.id, company.id)).freshness.status, "CURRENT");
      assert.equal((await lifecycle.list(company.id)).find(item => item.id === row.id)!.readinessFreshness.status, "CURRENT");
      assert.equal((await lifecycle.unifiedPage(company.id, null, 200, {})).submitted.find(item => item.id === row.id)!.readinessFreshness.status, "CURRENT");
    });
    await t.test("default readiness scans share the queue database clock while explicit scenario clocks stay exact", async () => {
      const row = await booking();
      const work = await db.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: row.id } });
      await requirements.run(new Date(work.nextAttemptAt.getTime() - 60000));
      assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).readinessEvaluatedRevision, 0);
      const originalDate = globalThis.Date;
      const skewedDate = new Proxy(originalDate, { construct(target, args) { return Reflect.construct(target, args.length ? args : [originalDate.now() - 5000]); } });
      try {
        globalThis.Date = skewedDate;
        // Other suite fixtures may require attention; this row must still drain.
        await requirements.run().catch(error => { assert.match(String(error), /queued for recovery/); });
      } finally { globalThis.Date = originalDate; }
      const saved = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
      assert.equal(saved.readinessStatus, "READY");
      assert.equal(saved.readinessEvaluatedRevision, saved.readinessInputRevision);
      assert.equal(await db.bookingReadinessWork.count({ where: { bookingId: row.id } }), 0);
    });
    await t.test("exact references beat more than ten prefixes and one-item pagination loses no matches", async () => {
      const reference = "FP-2998-12345", exact = await booking({ officialReference: reference });
      const prefixes = []; for (let i = 0; i < 14; i++) prefixes.push(await booking({ officialReference: `${reference}${i}` }));
      assert.equal((await new SearchService().search(reference.toLowerCase(), company.id))[0]!.id, exact.id);
      let cursor: string | null = null; const found: string[] = [];
      do { const page: { items: readonly { id: string }[]; nextCursor: string | null } = await new SearchService().search(reference, company.id, { limit: 1, cursor, kind: "BOOKING" });
        found.push(...page.items.map(item => item.id)); cursor = page.nextCursor;
      } while (cursor);
      assert.equal(found[0], exact.id); assert.equal(new Set(found).size, 15); assert.equal(found.length, 15);
      assert.equal((await new SearchService().search(reference, other.id)).length, 0);
      assert.equal((await new SearchService().search(exact.id, company.id))[0]!.id, exact.id);
    });
    await t.test("partner tour search preserves the selected tour code", async () => {
      await db.product.update({ where: { id: product.id }, data: { status: "PUBLISHED" } });
      const matches = await new SearchService().search(product.name, company.id);
      assert.equal(matches.find(item => item.kind === "PRODUCT" && item.id === product.id)!.href, `/partner/products?tour=${encodeURIComponent(product.code)}`);
    });
    await t.test("workspace search finds booking details, normalized phones, dates, archived tags and terminal statuses", async () => {
      const marker = suffix.toLowerCase();
      const tag = await db.bookingTag.create({ data: { label: `Quiet ${marker}`, isActive: false } });
      const row = await booking({ leadGuestName: `Guest ${marker}`, leadGuestEmail: `${marker}@example.invalid`, leadGuestPhone: "+48123456789",
        pickupHotelName: `Hotel ${marker}`, roomNumber: "B704", notes: `Wheelchair ${marker}`, tagIds: [tag.id], customTags: [`Arrival ${marker}`], serviceDate: new Date("2032-07-16"), approvalStatus: "REJECTED" });
      const search = new SearchService();
      for (const query of [`Guest ${marker} B704`, `Wheelchair ${marker}`, `Quiet ${marker}`, `Arrival ${marker}`, `Hotel ${marker} 16-07-2032`, `${marker} rejected`, "+48(123)456-789"])
        assert.ok((await search.search(query, company.id)).some(item => item.kind === "BOOKING" && item.id === row.id), query);
      for (const query of ["+48(123)456-789", "+48 (123) 456-789", "＋４８(１２３)４５６-７８９", "+٤٨١٢٣٤٥٦٧٨٩"]) {
        assert.ok((await search.search(query, company.id, { limit: 1, cursor: null, kind: "BOOKING" })).items.some(item => item.id === row.id), query);
        assert.equal((await search.search(query, other.id, { limit: 1, cursor: null, kind: "BOOKING" })).items.some(item => item.id === row.id), false);
      }
      assert.equal((await search.search(`Wheelchair ${marker}`, other.id)).some(item => item.id === row.id), false);
      const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
      const lifecycle = new BookingLifecycleService();
      const rejected = await lifecycle.unifiedPage(company.id, null, 100, { status: "REJECTED" });
      assert.ok([...rejected.drafts, ...rejected.submitted].some(item => item.id === row.id));
      assert.ok((await lifecycle.summary(company.id)).rejected >= 1);
      await db.partnerWallet.upsert({ where: { partnerCompanyId: company.id }, create: { partnerCompanyId: company.id }, update: {} });
      const wallet = await search.search(company.legalName, company.id, { limit: 25, cursor: null, kind: "WALLET" });
      assert.equal(wallet.items[0]?.href, "/partner/wallet");
      const user = await search.search(partner.email + " active", company.id, { limit: 25, cursor: null, kind: "USER" });
      assert.ok(user.items.some(item => item.id === partner.id && item.href.startsWith(`/partner/team?userId=${partner.id}`)));
      assert.equal((await search.search(partner.email, other.id, { limit: 25, cursor: null, kind: "USER" })).items.length, 0);
      const page = await search.search(marker, company.id, { limit: 1, cursor: null, kind: "ALL" });
      assert.ok(page.nextCursor);
      await assert.rejects(search.search("different query", company.id, { limit: 1, cursor: page.nextCursor, kind: "ALL" }), /expired/);
      const pages = await search.search("pickup dispatch", null, { limit: 25, cursor: null, kind: "PAGE" });
      assert.ok(pages.items.some(item => item.href === "/pickups"));
      const started = performance.now();
      await search.search(marker, company.id, { limit: 25, cursor: null, kind: "ALL" });
      assert.ok(performance.now() - started < 2000, "Scoped search completes within two seconds on the regression dataset");
    });
    await t.test("amendment and activity histories page every tied row beyond 100 without duplicates", async () => {
      const row = await booking(), requestedAt = new Date(Date.now() - 10000);
      await db.bookingAmendment.createMany({ data: Array.from({ length: 137 }, () => ({ bookingId: row.id, bookingVersion: row.version, status: "REJECTED", proposedFields: { roomNumber: "101" }, requestedById: partner.id, requestedByName: partner.name, requestReason: "Recorded request", requestedAt, decidedAt: new Date(requestedAt.getTime() + 1000), decidedById: admin.id, decisionReason: "Recorded rejection" })) });
      const ids: string[] = []; let cursor: string | undefined;
      do { const page = await new BookingAmendmentService().history(row.id, company.id, { limit: 17, ...(cursor ? { cursor } : {}) }); ids.push(...page.items.map(item => item.id)); cursor = page.nextCursor ?? undefined; } while (cursor);
      assert.equal(ids.length, 137); assert.equal(new Set(ids).size, 137);
      const events: string[] = []; cursor = undefined;
      do { const page = await activity.list(row.id, company.id, cursor, 23); events.push(...page.items.map(item => item.id)); cursor = page.nextCursor ?? undefined; } while (cursor);
      assert.equal(events.length, 276); assert.equal(new Set(events).size, events.length);
    });
    await t.test("activity cursor freezes additions, rejects cross-Booking/company reuse and validates bounds", async () => {
      const row = await booking(), second = await booking(), page = await activity.list(row.id, company.id, undefined, 1);
      assert.ok(page.nextCursor);
      await assert.rejects(activity.list(second.id, company.id, page.nextCursor), /different Booking/);
      await assert.rejects(activity.list(row.id, other.id, page.nextCursor), /different Booking/);
      await assert.rejects(activity.list(row.id, company.id, "bad"), /invalid/);
      await assert.rejects(activity.list(row.id, company.id, undefined, 101), /page size/);
      await assert.rejects(activity.list(row.id, other.id));
      await db.bookingAdminCorrectionEvent.create({ data: { bookingId: row.id, actorId: admin.id, reason: "After first page", before: { roomNumber: null }, after: { roomNumber: "202" }, createdAt: new Date(Date.parse(page.asOf) + 1000) } });
      assert.equal((await activity.list(row.id, company.id, page.nextCursor)).items.some(item => item.reason === "After first page"), false);
    });
    await t.test("persisted sources retain safe changes while Partner activity removes private payloads", async () => {
      const row = await booking();
      await db.bookingAdminCorrectionEvent.create({ data: { bookingId: row.id, actorId: admin.id, reason: "PRIVATE_ADMIN_REASON", before: { roomNumber: null, notes: "PRIVATE_NOTE", passportNumber: "PRIVATE_PASSPORT", groupId: "PRIVATE_GROUP" }, after: { roomNumber: "303", notes: "PRIVATE_NOTE" } } });
      await db.bookingAdminCorrectionEvent.create({ data: { bookingId: row.id, actorId: admin.id, reason: "PRIVATE_GROUP_ONLY", before: { groupId: "PRIVATE_GROUP" }, after: { groupId: "PRIVATE_GROUP_2" } } });
      await db.administrativeAuditEvent.create({ data: { actorId: null, category: "BOOKING", entityType: "BOOKING", entityId: row.id, action: "OPERATIONALLY_COMPLETED", detail: JSON.stringify({ source: "AUTOMATIC", storageKey: "PRIVATE_STORAGE", passportNumber: "PRIVATE_PASSPORT" }) } });
      const visible = await activity.list(row.id, company.id), privileged = await activity.list(row.id, null);
      const serialized = JSON.stringify(visible);
      for (const privateValue of ["PRIVATE_ADMIN_REASON", "PRIVATE_NOTE", "PRIVATE_PASSPORT", "PRIVATE_GROUP", "PRIVATE_STORAGE", "PRIVATE_GROUP_ONLY"]) assert.equal(serialized.includes(privateValue), false);
      assert.ok(serialized.includes("303")); assert.ok(JSON.stringify(privileged).includes("PRIVATE_NOTE"));
      assert.equal(visible.items.find(item => item.type === "OPERATIONALLY_COMPLETED")!.actor.kind, "SYSTEM");
      assert.equal(visible.historyCoverage.historicalDetailMayBeIncomplete, true);
    });
    await t.test("actual lifecycle/document/capacity/waiver events remain chronological and read-only", async () => {
      const row = await booking(), time = new Date(Date.now() - 5000);
      await db.bookingLifecycleEvent.create({ data: { bookingId: row.id, fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: time } });
      await db.capacityReservation.create({ data: { bookingId: row.id, productId: product.id, serviceDate: new Date("2032-07-16"), capacityMode: "UNLIMITED", units: 1, status: "CONFIRMED" } });
      await db.capacityReservationEvent.create({ data: { bookingId: row.id, actorId: admin.id, status: "CONFIRMED", createdAt: time } });
      const doc = await db.bookingDocument.create({ data: { bookingId: row.id, requirementId: requirement.id, passengerOrdinal: 0, originalFileName: "private.png", mimeType: "image/png", byteSize: 1, storageKey: randomUUID(), uploadedByUserId: partner.id } });
      await db.administrativeAuditEvent.create({ data: { category: "BOOKING", entityType: "booking_document", entityId: doc.id, action: "DOCUMENT_REJECTED", actorId: admin.id, detail: JSON.stringify({ before: "APPROVED", after: "REJECTED", reason: "Replace this incorrect document" }) } });
      await db.bookingRequirementWaiver.create({ data: { bookingId: row.id, requirementKey: "room-number", partyRevision: row.partyRevision, actorId: admin.id, reason: "Recorded room waiver" } });
      const before = JSON.stringify(await db.booking.findUniqueOrThrow({ where: { id: row.id } }));
      const page = await activity.list(row.id, company.id);
      for (const type of ["BOOKING_CONFIRMED", "CAPACITY_CONFIRMED", "DOCUMENT_REJECTED", "REQUIREMENT_WAIVED"]) assert.ok(page.items.some(item => item.type === type));
      assert.equal(page.items.find(item => item.type === "DOCUMENT_REJECTED")!.after!["reviewStatus"], "REJECTED");
      assert.ok(page.items.every((item, index) => index === 0 || item.occurredAt <= page.items[index - 1]!.occurredAt));
      assert.equal(JSON.stringify(await db.booking.findUniqueOrThrow({ where: { id: row.id } })), before);
      const plan = await db.$transaction(async tx => { await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${databaseSchemaSql}`); return tx.$queryRawUnsafe(`EXPLAIN (FORMAT JSON) ${bookingActivityQuery}`, row.id, true, new Date().toISOString(), null, null, null, 31, null); });
      assert.ok(plan);
      console.log(JSON.stringify({ delivery4ActivityPlan: plan, fixtureEvents: page.items.length, pageSize: 30 }));
    });
    await t.test("finance, partial cancellation, consumption and internal documents project only permitted persisted history", async () => {
      const row = await booking(), choiceId = randomUUID();
      await db.bookingAdminCorrectionEvent.create({ data: { bookingId: row.id, actorId: admin.id, reason: "Consumed service", before: { consumedOptionChoiceIds: [] }, after: { consumedOptionChoiceIds: [choiceId] } } });
      await db.bookingExceptionCase.create({ data: { bookingId: row.id, kind: "CANCELLATION", status: "APPLIED", proposedAmount: "5", finalAmount: "5", currencyCode: "USD", policySnapshot: {}, requestNote: "One eligible adult cancelled", affectedAdultCount: 1, requestedById: partner.id, decidedById: admin.id, decidedAt: new Date(), decisionReason: "Apply approved cancellation policy" } });
      await db.ledgerEntry.createMany({ data: [company.id, other.id].map(partnerCompanyId => ({ partnerCompanyId, bookingId: row.id, currencyCode: "USD", signedAmount: "5", type: "CANCELLATION_CHARGE" as const, sourceEntityType: "BOOKING", sourceEntityId: row.id, origin: "SYSTEM" as const, memo: "PRIVATE_LEDGER_MEMO", idempotencyKey: randomUUID() })) });
      const ownLedger = await new SearchService().search(row.officialReference!, company.id, { limit: 25, cursor: null, kind: "LEDGER_ENTRY" });
      assert.equal(ownLedger.items.length, 1);
      assert.ok(ownLedger.items[0]?.href.includes("entryId="));
      assert.equal((await new SearchService().search(row.officialReference!, other.id, { limit: 25, cursor: null, kind: "LEDGER_ENTRY" })).items.length, 0);
      const method = await db.paymentMethod.create({ data: { code: `D4_${randomUUID()}`, name: "Test transfer", createdByUserId: admin.id } });
      await db.bookingCustomerCollection.create({ data: { bookingId: row.id, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", signedAmount: "20", currencyCode: "USD", methodCode: method.code, occurredAt: new Date(), recordedByUserId: admin.id, note: "PRIVATE_COLLECTION" } });
      const internal = await db.productDocumentRequirement.create({ data: { productId: product.id, code: `INTERNAL_${randomUUID().slice(0,8)}`, title: "PRIVATE_INTERNAL_DOCUMENT", visibility: "PLATFORM_ONLY", scope: "BOOKING", maxSizeBytes: 1000, allowedMimeTypes: ["image/png"] } });
      const doc = await db.bookingDocument.create({ data: { bookingId: row.id, requirementId: internal.id, originalFileName: "private.png", mimeType: "image/png", byteSize: 1, storageKey: randomUUID(), uploadedByUserId: admin.id } });
      await db.administrativeAuditEvent.create({ data: { category: "BOOKING", entityType: "booking_document", entityId: doc.id, action: "DOCUMENT_UPLOADED", actorId: admin.id } });
      const financeBefore = JSON.stringify(await db.ledgerEntry.findMany({ where: { bookingId: row.id }, orderBy: { id: "asc" } }));
      const own = await activity.list(row.id, company.id), all = await activity.list(row.id, null);
      assert.equal(own.items.filter(item => item.source === "LEDGER").length, 1); assert.equal(all.items.filter(item => item.source === "LEDGER").length, 2);
      assert.equal(own.items.some(item => item.source === "COLLECTION"), false); assert.ok(all.items.some(item => item.source === "COLLECTION"));
      assert.equal(JSON.stringify(own).includes("PRIVATE_"), false);
      assert.ok(own.items.some(item => item.type === "EXTRA_SERVICE_CONSUMED" && JSON.stringify(item.after).includes(choiceId)));
      assert.equal(own.items.find(item => item.type === "CANCELLATION_APPLIED")!.after!["affectedAdultCount"], 1);
      assert.equal(JSON.stringify(await db.ledgerEntry.findMany({ where: { bookingId: row.id }, orderBy: { id: "asc" } })), financeBefore);
    });
    await t.test("active upcoming totals and items exclude every terminal lifecycle/exception", async () => {
      const scope = await db.partnerCompany.create({ data: { legalName: `D4 upcoming ${suffix}`, status: "ACTIVE" } });
      for (const extra of [{ approvalStatus: "WITHDRAWN" }, { approvalStatus: "REJECTED" }, { approvalStatus: "DRAFT" }, { approvalStatus: "CHANGES_REQUESTED" }, { exceptionStatus: "CANCELLED" }, { exceptionStatus: "NO_SHOW" }, { completionStatus: "COMPLETED" }, {}]) await booking({ partnerCompanyId: scope.id, ...extra });
      const where = { partnerCompanyId: scope.id, ...activeUpcomingBookingWhere };
      assert.equal(await db.booking.count({ where }), 1); assert.equal((await db.booking.findMany({ where })).length, 1);
    });
    await t.test("local today/tomorrow metrics use frozen zones, not UTC or live Product settings", async () => {
      const scope = await db.partnerCompany.create({ data: { legalName: `D4 dates ${suffix}`, status: "ACTIVE" } });
      const cairo = await booking({ partnerCompanyId: scope.id }), la = await booking({ partnerCompanyId: scope.id }, undefined, "America/Los_Angeles");
      await requirements.process(cairo.id, at); await requirements.process(la.id, at);
      const page = await dashboard.list(filters({ partnerId: scope.id }), at);
      assert.equal(page.metrics.today, 1); assert.equal(page.metrics.tomorrow, 1); assert.equal(page.metrics.ready, 2);
      assert.equal(page.items.find(item => item.id === cairo.id)!.serviceDate, "2032-07-16");
      assert.equal(page.items.find(item => item.id === la.id)!.serviceDate, "2032-07-16");
      // At 21:30Z Cairo is July 16, Los Angeles is July 15.
      assert.equal((await dashboard.list(filters({ partnerId: scope.id, period: "TODAY" }), at)).total, 1);
      assert.equal((await dashboard.list(filters({ partnerId: scope.id, period: "TOMORROW" }), at)).total, 1);
    });
    await t.test("distinct follow-up counts respect optional slots, valid waivers, rejection and current freshness", async () => {
      const scope = await db.partnerCompany.create({ data: { legalName: `D4 missing ${suffix}`, status: "ACTIVE" } });
      const row = await booking({ partnerCompanyId: scope.id, partyRevision: 2 }, { documents: [frozen], hotelName: true, roomNumber: true });
      await requirements.process(row.id, at);
      let page = await dashboard.list(filters({ partnerId: scope.id }), at);
      assert.equal(page.metrics.followUp, 1); assert.equal(page.items[0]!.missing.length, 3); assert.equal(page.metrics.overdue, 1);
      await db.bookingRequirementWaiver.create({ data: { bookingId: row.id, requirementKey: "room-number", partyRevision: row.partyRevision, actorId: admin.id, reason: "Valid room waiver" } });
      await db.bookingRequirementWaiver.create({ data: { bookingId: row.id, requirementKey: `document:${requirement.id}:0`, partyRevision: row.partyRevision - 1, actorId: admin.id, reason: "Expired party waiver" } });
      const doc = await db.bookingDocument.create({ data: { bookingId: row.id, requirementId: requirement.id, passengerOrdinal: 0, originalFileName: "passport.png", mimeType: "image/png", byteSize: 1, storageKey: randomUUID(), uploadedByUserId: partner.id, reviewStatus: "REJECTED" } });
      page = await dashboard.list(filters({ partnerId: scope.id, missing: "DOCUMENT", documentCode: "PASS" }), at);
      assert.equal(page.total, 1); assert.equal(page.items[0]!.missing.length, 2); assert.equal(page.items[0]!.waiverKeys.length, 1);
      assert.equal((await dashboard.list(filters({ partnerId: scope.id, missing: "ROOM_NUMBER" }), at)).total, 0);
      await db.bookingDocument.update({ where: { id: doc.id }, data: { reviewStatus: "APPROVED" } });
      await db.booking.update({ where: { id: row.id }, data: { pickupHotelName: "Hotel" } }); await requirements.process(row.id, at);
      page = await dashboard.list(filters({ partnerId: scope.id }), at); assert.equal(page.metrics.ready, 1); assert.equal(page.items[0]!.status, "READY_WITH_WAIVER");
      await db.bookingReadinessWork.upsert({ where: { bookingId: row.id }, create: { bookingId: row.id, requestedRevision: row.readinessInputRevision, status: "RETRY", nextAttemptAt: new Date(at.getTime() + 1000) }, update: { status: "RETRY", nextAttemptAt: new Date(at.getTime() + 1000) } });
      page = await dashboard.list(filters({ partnerId: scope.id, freshness: "RETRY" }), at); assert.equal(page.metrics.ready, 0); assert.equal(page.metrics.retryAttention, 1); assert.equal(page.total, 1);
    });
    await t.test("completed missing and historical evidence gaps are separate and never repaired", async () => {
      const scope = await db.partnerCompany.create({ data: { legalName: `D4 historical ${suffix}`, status: "ACTIVE" } });
      const completed = await booking({ partnerCompanyId: scope.id, completionStatus: "COMPLETED" }, { documents: [frozen], hotelName: true, roomNumber: true });
      const legacy = await booking({ partnerCompanyId: scope.id, commercialSnapshot: undefined }), invalid = await booking({ partnerCompanyId: scope.id }, { documents: "invalid" });
      const before = await db.booking.findMany({ where: { partnerCompanyId: scope.id } });
      const page = await dashboard.list(filters({ partnerId: scope.id, period: "COMPLETED" }), at);
      assert.equal(page.total, 1); assert.equal(page.items[0]!.id, completed.id); assert.equal(page.metrics.completedMissing, 1); assert.equal(page.metrics.followUp, 0);
      const review = await dashboard.list(filters({ partnerId: scope.id, period: "DIAGNOSTICS" }), at);
      assert.equal(review.total, 2); assert.equal(review.items.every(item => item.missing.length === 0 && item.status === null), true);
      assert.equal(review.diagnostics.missingFrozenPolicy, 1); assert.equal(review.diagnostics.invalidFrozenPolicy, 1);
      assert.ok(review.items.some(item => item.id === legacy.id)); assert.ok(review.items.some(item => item.id === invalid.id));
      assert.deepEqual(await db.booking.findMany({ where: { partnerCompanyId: scope.id } }), before);
    });
    await t.test("readiness pagination handles ties, filter binding and material concurrent updates", async () => {
      const scope = await db.partnerCompany.create({ data: { legalName: `D4 pages ${suffix}`, status: "ACTIVE" } });
      const rows = []; for (let i = 0; i < 9; i++) rows.push(await booking({ partnerCompanyId: scope.id }));
      let cursor: string | undefined; const ids: string[] = [];
      do { const page = await dashboard.list(filters({ partnerId: scope.id, limit: 2, ...(cursor ? { cursor } : {}) }), at); ids.push(...page.items.map(item => item.id)); cursor = page.nextCursor ?? undefined; } while (cursor);
      assert.equal(ids.length, 9); assert.equal(new Set(ids).size, 9);
      const first = await dashboard.list(filters({ partnerId: scope.id, limit: 2 }), at); assert.ok(first.nextCursor);
      await assert.rejects(dashboard.list(filters({ partnerId: other.id, cursor: first.nextCursor }), at), /changing filters/);
      await db.booking.update({ where: { id: rows[0]!.id }, data: { roomNumber: "updated" } });
      await assert.rejects(dashboard.list(filters({ partnerId: scope.id, cursor: first.nextCursor }), at), /changed since/);
    });
    await t.test("readiness reuse spans scan batches, returns every diagnostic and observes fresh requests", async () => {
      const scope = await db.partnerCompany.create({ data: { legalName: `D4 batches ${suffix}`, status: "ACTIVE" } });
      const ids = Array.from({ length: 503 }, () => randomUUID());
      await db.booking.createMany({ data: ids.map(id => ({ id, partnerCompanyId: scope.id, productId: product.id,
        approvalStatus: "CONFIRMED", adultCount: 1, createdByUserId: partner.id, updatedByUserId: partner.id })) });
      const before = await db.booking.findMany({ where: { partnerCompanyId: scope.id }, orderBy: { id: "asc" } });
      const query = filters({ partnerId: scope.id, period: "DIAGNOSTICS", limit: 100 });
      const first = await dashboard.list(query, at);
      assert.equal(first.inspected, 503); assert.equal(first.total, 503);
      assert.equal(first.diagnostics.missingFrozenPolicy, 503);
      const found = first.items.map(item => item.id); let cursor = first.nextCursor;
      while (cursor) { const page = await dashboard.list({ ...query, cursor }, at); found.push(...page.items.map(item => item.id)); cursor = page.nextCursor; }
      assert.equal(found.length, 503); assert.deepEqual(new Set(found), new Set(ids));
      assert.deepEqual(await db.booking.findMany({ where: { partnerCompanyId: scope.id }, orderBy: { id: "asc" } }), before);
      // A committed correction must invalidate old cursors and appear in a new snapshot.
      await db.booking.update({ where: { id: ids[0]! }, data: { pickupHotelName: "New corrected hotel" } });
      await assert.rejects(dashboard.list({ ...query, cursor: first.nextCursor! }, at), /changed since/);
      const refreshed = await dashboard.list(query, at);
      assert.equal(refreshed.total, 503);
      assert.ok(refreshed.items.every(item => item.freshness.status === "PENDING" || item.freshness.status === "UNVERIFIED"));
      assert.notEqual(refreshed.nextCursor, first.nextCursor);
    });
    await t.test("HTTP APIs enforce Admin/Partner roles, own Booking scope and malformed cursors", async () => {
      const { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
      const password = "d4-isolated-test-password", passwordHash = await (await auth.$context).password.hash(password);
      const otherUser = await db.user.create({ data: { name: "Other D4", email: `d4-other-${suffix}@example.invalid`.toLowerCase(), role: "PARTNER_ADMIN", partnerCompanyId: other.id, emailVerified: true } });
      for (const user of [admin, partner, otherUser]) await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
      const server = createServer(createApp()); server.listen(0, "127.0.0.1"); await once(server, "listening");
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, row = await booking();
      try {
        const cookies = await Promise.all([admin, partner, otherUser].map(async user => { const response = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000" }, body: JSON.stringify({ email: user.email, password }) }); assert.equal(response.status, 200); return response.headers.getSetCookie().map(cookie => cookie.split(";", 1)[0]).join("; "); }));
        const get = (path: string, cookie?: string) => fetch(`${base}${path}`, { headers: cookie ? { cookie } : {} });
        assert.equal((await get("/api/platform/bookings/readiness")).status, 401);
        assert.equal((await get("/api/platform/bookings/readiness", cookies[1])).status, 403);
        assert.equal((await get(`/api/partner/bookings/submitted/${row.id}/activity`, cookies[2])).status, 404);
        const visible = await get(`/api/partner/bookings/submitted/${row.id}/activity`, cookies[1]); assert.equal(visible.status, 200); assert.equal(visible.headers.get("cache-control"), "private, no-store");
        assert.equal((await get(`/api/partner/bookings/submitted/${row.id}/activity?cursor=bad`, cookies[1])).status, 400);
        assert.equal((await get(`/api/platform/bookings/readiness?period=INVALID`, cookies[0])).status, 400);
        assert.equal((await get(`/api/platform/bookings/submitted/${row.id}/amendments?paged=1&limit=101`, cookies[0])).status, 400);
      } finally { server.close(); await once(server, "close"); }
    });
  } catch (error) { console.error(error); throw error; } finally {
    // Mutable work owned only by this isolated fixture must not change the
    // population of later global-worker tests. Persisted history stays intact.
    if (fixturePartnerId) await db.bookingReadinessWork.deleteMany({ where: { booking: { createdByUserId: fixturePartnerId } } });
    await db.$disconnect();
  }
});
