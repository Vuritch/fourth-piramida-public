import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));
test("Delivery 3: durable document review, effective readiness and operational completion", { skip: !isolated }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db, databaseSchemaSql: sql } = await import("../../database.js");
  const { BookingDocumentService } = await import("./booking-document.service.js");
  const { BookingRequirementsService, evaluateBookingRequirements } = await import("./booking-requirements.service.js");
  const { completeBookingOperation } = await import("./booking-operational-completion.service.js");
  const { BookingOperationalNotificationService, queueOperationalNotification } = await import("./booking-operational-notifications.js");
  const { processReadiness } = await import("./booking-readiness-processing.js");
  const { ReadinessInvalidInputError } = await import("./booking-readiness-work.js");
  const tag = `D3_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: `${tag} other`, status: "ACTIVE" } });
  const admin = await db.user.create({ data: { name: "D3 Admin", email: `${tag}-admin@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await db.user.create({ data: { name: "D3 Partner", email: `${tag}-partner@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
  const category = await db.productCategory.create({ data: { code: tag, name: tag } });
  const product = await db.product.create({ data: { code: tag, name: tag, categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", durationMinutes: 120 } });
  const rule = await db.productDocumentRequirement.create({ data: { productId: product.id, code: "PASS", title: "Passport", scope: "BOOKING", isRequired: true, allowedMimeTypes: ["image/png"], maxSizeBytes: 100000 } });
  const files = new Map<string, Buffer>(), docs = new BookingDocumentService({ put: async (k, b) => { files.set(k, b); }, get: async k => files.get(k)!, remove: async k => { files.delete(k); } });
  const req = new BookingRequirementsService(), notices = new BookingOperationalNotificationService();
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwDC0JALoev0GybL49AAAAAElFTkSuQmCC", "base64");
  const frozenDocument = { id: rule.id, code: rule.code, title: rule.title, scope: "BOOKING" as const, adultRequirement: "REQUIRED" as const, childRequirement: "REQUIRED" as const, infantRequirement: "REQUIRED" as const };
  async function booking(extra: object = {}, policy: object = { documents: [frozenDocument], hotelName: true, roomNumber: true }) {
    const start = new Date(Date.now() + 3 * 86400000);
    return db.booking.create({ data: { partnerCompanyId: company.id, productId: product.id, officialReference: `D3-${randomUUID()}`, adultCount: 3,
      // This suite covers retained legacy operational completion. Current departure
      // cancellation and fees are covered by booking-workflow-changes.integration.test.ts.
      leadGuestName: "D3 guest", leadGuestPhone: "+201000000000", approvalStatus: "CONFIRMED", businessRulesVersion: 2, documentCancellationEnabled: false,
      serviceStartsAt: start, serviceEndsAt: new Date(start.getTime() + 7200000), pickupHotelName: "Hotel", roomNumber: "101",
      createdByUserId: partner.id, updatedByUserId: partner.id,
      commercialSnapshot: { create: { baseUsdAmount: "300", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "300", settlementAmount: "300", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id, details: { requirements: policy } } }, ...extra } });
  }
  const saved = (id: string) => db.booking.findUniqueOrThrow({ where: { id } });
  const upload = (id: string, scope = company.id) => docs.upload({ bookingId: id, scopePartnerCompanyId: scope, actorId: partner.id, code: "PASS", passengerOrdinal: null, fileName: "passport.png", declaredMimeType: "image/png", bytes });
  async function failNotices(id: string) {
    await db.$executeRawUnsafe(`CREATE FUNCTION ${sql}.d3_notice_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.deep_link LIKE '%${id}%' THEN RAISE EXCEPTION 'D3 simulated notice database outage'; END IF; RETURN NEW; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER d3_notice_failure BEFORE INSERT ON ${sql}.notifications FOR EACH ROW EXECUTE FUNCTION ${sql}.d3_notice_failure()`);
  }
  async function restoreNotices() { await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS d3_notice_failure ON ${sql}.notifications`); await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${sql}.d3_notice_failure()`); }
  try {
    await t.test("initial snapshot publication keeps never-evaluated metadata stable and invalidates any already-evaluated input", async () => {
      for (const evaluated of [false, true]) {
        const row = await booking({ commercialSnapshot: undefined });
        if (evaluated) await req.process(row.id);
        const before = await saved(row.id);
        await db.bookingCommercialSnapshot.create({ data: { bookingId: row.id, baseUsdAmount: "300", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "300", settlementAmount: "300", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id, details: { requirements: { documents: [], hotelName: false, roomNumber: false } } } });
        const after = await saved(row.id);
        assert.equal(after.readinessInputRevision, before.readinessInputRevision + (evaluated ? 1 : 0));
        if (!evaluated) assert.equal(JSON.stringify(after), JSON.stringify(before));
        assert.equal((await db.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: row.id } })).requestedRevision, after.readinessInputRevision);
        await req.process(row.id); assert.equal((await saved(row.id)).readinessStatus, "READY");
      }
    });
    await t.test("malformed frozen policy fails closed, remains ATTENTION and never prevents otherwise eligible completion", async () => {
      const row = await booking({}, { documents: "malformed", hotelName: true, roomNumber: true });
      await assert.rejects(req.context(row.id, company.id), /needs Admin review/);
      await assert.rejects(docs.context(row.id, company.id), /needs Admin review/);
      await assert.rejects(upload(row.id), /needs Admin review/);
      await assert.rejects(req.process(row.id), /needs Admin review/);
      assert.equal((await db.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: row.id } })).status, "ATTENTION");
      const end = new Date(Date.now() - 1000);
      await db.booking.update({ where: { id: row.id }, data: { serviceStartsAt: new Date(end.getTime() - 7200000), serviceEndsAt: end } });
      assert.equal(await db.$transaction(tx => completeBookingOperation(tx, row.id, new Date(), null)), true);
      assert.equal((await saved(row.id)).completionStatus, "COMPLETED");
      assert.equal((await db.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: row.id } })).status, "ATTENTION");
      for (const recipient of [admin, partner]) assert.equal(await db.notification.count({ where: { recipientUserId: recipient.id, deepLink: { contains: row.id }, title: "Tour completed: requirements need review" } }), 1);
      assert.equal(await db.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
      assert.equal(await db.capacityReservationEvent.count({ where: { bookingId: row.id } }), 0);
    });
    await t.test("automatic acceptance covers the whole Booking, then Admin rejection records reason/reviewer/time and allows replacement", async () => {
      const row = await booking(), original = JSON.stringify(await db.bookingCommercialSnapshot.findUnique({ where: { bookingId: row.id } }));
      const doc = await upload(row.id); assert.equal(doc.reviewStatus, "APPROVED"); assert.equal((await saved(row.id)).readinessStatus, "READY");
      assert.equal((await req.context(row.id, company.id)).missing.length, 0);
      const rejected = await docs.review(row.id, doc.id, admin.id, "REJECT_UPLOAD", "Wrong passport: provide the correct traveler document", doc.reviewVersion);
      assert.equal(rejected.reviewVersion, doc.reviewVersion + 1);
      const listed = (await docs.list(row.id, company.id))[0]!; assert.equal(listed.reviewedBy!.name, admin.name); assert.ok(listed.reviewedAt); assert.match(listed.reviewReason!, /Wrong passport/);
      assert.equal((await req.context(row.id, company.id)).missing.filter(item => item.kind === "DOCUMENT").length, 1);
      assert.equal((await upload(row.id)).reviewStatus, "APPROVED"); assert.equal((await saved(row.id)).readinessStatus, "READY");
      assert.equal(JSON.stringify(await db.bookingCommercialSnapshot.findUnique({ where: { bookingId: row.id } })), original);
      assert.equal((await saved(row.id)).version, row.version);
    });
    await t.test("short review reasons, Partner review and cross-company document/readiness access fail closed", async () => {
      const row = await booking(), doc = await upload(row.id);
      await assert.rejects(docs.review(row.id, doc.id, admin.id, "REJECT_UPLOAD", "Bad"));
      await assert.rejects(docs.review(row.id, doc.id, partner.id, "REJECT_UPLOAD", "Partner cannot impersonate document review"), /Only Platform Admin/);
      for (const operation of [() => docs.list(row.id, other.id), () => upload(row.id, other.id), () => docs.download(row.id, doc.id, other.id), () => req.context(row.id, other.id), () => req.retry(row.id, other.id)]) await assert.rejects(operation());
      await assert.rejects(req.waive(row.id, "room-number", partner.id, "Partner cannot waive this requirement"), /Only Platform Admin/);
    });
    await t.test("same-version duplicate and approve/reject reviews have one auditable winner", async () => {
      for (const decisions of [["REJECT_UPLOAD", "REJECT_UPLOAD"], ["APPROVE_UPLOAD", "REJECT_UPLOAD"]] as const) {
        const row = await booking(), doc = await upload(row.id);
        if (decisions[0] === "APPROVE_UPLOAD") await db.bookingDocument.update({ where: { id: doc.id }, data: { reviewStatus: "PENDING" } });
        const version = (await db.bookingDocument.findUniqueOrThrow({ where: { id: doc.id } })).reviewVersion;
        const result = await Promise.allSettled(decisions.map(action => docs.review(row.id, doc.id, admin.id, action, "Versioned concurrent document decision", version)));
        assert.equal(result.filter(item => item.status === "fulfilled").length, 1);
        assert.equal(await db.administrativeAuditEvent.count({ where: { entityId: doc.id, action: { startsWith: "DOCUMENT_", not: "DOCUMENT_UPLOADED" } } }), 1);
      }
    });
    for (const terminal of ["DEPARTED", "COMPLETED", "CANCELLED", "NO_SHOW"] as const) await t.test(`all document and waiver mutations stop for ${terminal}`, async () => {
      const row = await booking(), doc = await upload(row.id);
      await db.booking.update({ where: { id: row.id }, data: terminal === "DEPARTED" ? { serviceStartsAt: new Date(Date.now() - 1000) } : terminal === "COMPLETED" ? { completionStatus: "COMPLETED" } : { exceptionStatus: terminal } });
      await assert.rejects(upload(row.id)); await assert.rejects(docs.remove(row.id, doc.id, company.id, partner.id));
      await assert.rejects(docs.review(row.id, doc.id, admin.id, "REJECT_UPLOAD", "Review after the operational cutoff", doc.reviewVersion));
      await assert.rejects(req.waive(row.id, "room-number", admin.id, "Waiver after the operational cutoff"));
    });
    await t.test("transaction rollback preserves prior revisions, work and document metadata", async () => {
      const row = await booking(); await req.process(row.id); const before = await saved(row.id), work = await db.bookingReadinessWork.findUnique({ where: { bookingId: row.id } });
      await assert.rejects(db.$transaction(async tx => { await tx.booking.update({ where: { id: row.id }, data: { roomNumber: null } }); await tx.bookingDocument.create({ data: { bookingId: row.id, requirementId: rule.id, originalFileName: "rollback.png", mimeType: "image/png", byteSize: 1, storageKey: randomUUID(), uploadedByUserId: partner.id } }); throw new Error("Crash before commit"); }));
      assert.equal((await saved(row.id)).readinessInputRevision, before.readinessInputRevision); assert.deepEqual(await db.bookingReadinessWork.findUnique({ where: { bookingId: row.id } }), work);
      assert.equal(await db.bookingDocument.count({ where: { bookingId: row.id } }), 0);
    });
    await t.test("committed changes survive restart beyond 48 hours and future work does not hide dirty inputs", async () => {
      const row = await booking({ serviceStartsAt: new Date(Date.now() - 7 * 86400000), serviceEndsAt: new Date(Date.now() - 6 * 86400000) });
      await db.bookingReadinessWork.update({ where: { bookingId: row.id }, data: { createdAt: new Date(Date.now() - 9 * 86400000), nextAttemptAt: new Date(Date.now() - 8 * 86400000) } });
      await new BookingRequirementsService().run(); assert.equal((await saved(row.id)).readinessStatus, "NOT_READY");
      await db.booking.update({ where: { id: row.id }, data: { roomNumber: null } }); await new BookingRequirementsService().run();
      assert.ok(((await saved(row.id)).missingRequirements as { key: string }[]).some(item => item.key === "room-number"));
    });
    await t.test("retryable evaluation failure preserves business status and latest mutation supersedes its backoff", async () => {
      const row = await booking(); const before = await saved(row.id);
      await assert.rejects(processReadiness(async () => { throw new Error("Temporary database read unavailable"); }, row.id));
      const work = await db.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: row.id } }); assert.equal(work.status, "RETRY"); assert.ok(work.nextAttemptAt > new Date());
      assert.equal((await saved(row.id)).readinessStatus, before.readinessStatus);
      assert.equal((await req.context(row.id, company.id)).freshness.status, "RETRY");
      await db.booking.update({ where: { id: row.id }, data: { roomNumber: "202" } });
      assert.equal((await db.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: row.id } })).status, "PENDING");
      await req.run(); assert.equal((await req.context(row.id, null)).freshness.status, "CURRENT");
    });
    await t.test("permanent invalid records become attention work and do not strand valid work", async () => {
      const invalid = await booking({ serviceStartsAt: null, serviceEndsAt: null }), valid = await booking({}, { documents: [], hotelName: false, roomNumber: false });
      await assert.rejects(req.run()); assert.equal((await db.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: invalid.id } })).status, "ATTENTION");
      assert.equal((await saved(valid.id)).readinessStatus, "READY");
      await assert.rejects(processReadiness(async () => { throw new ReadinessInvalidInputError("FROZEN_REQUIREMENTS_INVALID", "Invalid policy"); }, invalid.id));
      await db.booking.update({ where: { id: invalid.id }, data: { serviceStartsAt: new Date(Date.now() + 3 * 86400000) } }); await req.process(invalid.id);
    });
    await t.test("bounded worker batches leave the remainder durable and two workers converge without duplicate transitions", async () => {
      const rows = []; for (let i = 0; i < 9; i++) rows.push(await booking({}, { documents: [], hotelName: false, roomNumber: false }));
      const one = await req.run(new Date(), 1); assert.ok(one.checked <= 5); assert.ok(await db.bookingReadinessWork.count({ where: { bookingId: { in: rows.map(row => row.id) } } }) >= 4);
      await Promise.allSettled([new BookingRequirementsService().run(), new BookingRequirementsService().run()]); await req.run(new Date(Date.now() + 60000));
      for (const row of rows) { const current = await saved(row.id); assert.equal(current.readinessStatus, "READY"); assert.equal(current.readinessEvaluatedRevision, current.readinessInputRevision); assert.equal(await db.administrativeAuditEvent.count({ where: { entityId: row.id, action: "BOOKING_READINESS_UPDATED" } }), 1); }
    });
    await t.test("notification database outage cannot roll back an accepted upload or readiness, and concurrent retry delivers each recipient once", async () => {
      const row = await booking(); await failNotices(row.id);
      try { await upload(row.id); assert.equal((await saved(row.id)).readinessStatus, "READY"); assert.ok(await db.bookingOperationalNotification.count({ where: { bookingId: row.id, status: "RETRY" } })); assert.equal(files.size > 0, true); }
      finally { await restoreNotices(); }
      const at = new Date(Date.now() + 60000); await Promise.all([notices.run(at), new BookingOperationalNotificationService().run(at)]);
      for (const recipient of [admin, partner]) assert.equal(await db.notification.count({ where: { recipientUserId: recipient.id, deepLink: { contains: row.id }, title: "New document uploaded" } }), 1);
      await notices.run(at); assert.equal(await db.bookingOperationalNotification.count({ where: { bookingId: row.id, status: { not: "DELIVERED" } } }), 0);
    });
    await t.test("prior tour time slot warning never prevents exact missing-state persistence or a distinct material-change notice", async () => {
      const row = await booking({ serviceStartsAt: new Date(Date.now() - 3600000), roomNumber: null });
      await req.process(row.id, new Date(row.serviceStartsAt!.getTime() - 12 * 3600000)); await req.process(row.id);
      await db.bookingDocument.create({ data: { bookingId: row.id, requirementId: rule.id, originalFileName: "Earlier authorized passport.png", mimeType: "image/png", byteSize: 1, storageKey: randomUUID(), uploadedByUserId: partner.id } });
      await req.process(row.id); const current = await saved(row.id); assert.deepEqual((current.missingRequirements as { key: string }[]).map(item => item.key), ["room-number"]);
      assert.equal(await db.administrativeAuditEvent.count({ where: { entityId: row.id, action: "REQUIREMENTS_WARNING_" + row.serviceStartsAt!.getTime() } }), 1);
      const count = await db.notification.count({ where: { deepLink: { contains: row.id } } }); await req.process(row.id); assert.equal(await db.notification.count({ where: { deepLink: { contains: row.id } } }), count);
    });
    for (const kind of ["ALL_READY", "OPTIONAL", "WAIVED", "HOTEL", "ROOM", "DOCUMENT", "ALL_MISSING"] as const) await t.test(`frozen completion matrix ${kind} preserves finance/capacity and excludes mutable Product duration`, async () => {
      const start = new Date(Date.now() - 3 * 3600000), end = new Date(Date.now() - 3600000);
      const policy = kind === "OPTIONAL" ? { documents: [], hotelName: false, roomNumber: false } : { documents: [frozenDocument], hotelName: true, roomNumber: true };
      const row = await booking({ serviceStartsAt: start, serviceEndsAt: end, pickupHotelName: ["HOTEL", "ALL_MISSING", "OPTIONAL", "WAIVED"].includes(kind) ? null : "Hotel", roomNumber: ["ROOM", "ALL_MISSING", "OPTIONAL", "WAIVED"].includes(kind) ? null : "101", readinessStatus: "NOT_READY" }, policy);
      if (!["DOCUMENT", "ALL_MISSING", "OPTIONAL"].includes(kind)) await db.bookingDocument.create({ data: { bookingId: row.id, requirementId: rule.id, originalFileName: "Predeparture passport.png", mimeType: "image/png", byteSize: 1, storageKey: randomUUID(), uploadedByUserId: partner.id } });
      if (kind === "WAIVED") await db.bookingRequirementWaiver.createMany({ data: ["hotel-name", "room-number"].map(requirementKey => ({ bookingId: row.id, requirementKey, partyRevision: row.partyRevision, reason: "Existing predeparture Admin waiver", actorId: admin.id })) });
      await db.product.update({ where: { id: product.id }, data: { durationMinutes: 9999 } });
      const snapshot = JSON.stringify(await db.bookingCommercialSnapshot.findUnique({ where: { bookingId: row.id } }));
      assert.equal(await db.$transaction(tx => completeBookingOperation(tx, row.id, end, null)), true); const current = await saved(row.id);
      assert.equal(current.completionStatus, "COMPLETED"); assert.equal(current.readinessStatus, kind === "WAIVED" ? "READY_WITH_WAIVER" : ["ALL_READY", "OPTIONAL"].includes(kind) ? "READY" : "NOT_READY");
      assert.equal(current.readinessEvaluatedRevision, current.readinessInputRevision); assert.equal(current.serviceEndsAt!.getTime(), end.getTime());
      assert.equal(JSON.stringify(await db.bookingCommercialSnapshot.findUnique({ where: { bookingId: row.id } })), snapshot);
      assert.equal(await db.ledgerEntry.count({ where: { bookingId: row.id } }), 0); assert.equal(await db.capacityReservationEvent.count({ where: { bookingId: row.id } }), 0); assert.equal(await db.bookingExceptionCase.count({ where: { bookingId: row.id } }), 0);
      assert.equal(await db.$transaction(tx => completeBookingOperation(tx, row.id, end, null)), false);
      for (const recipient of [admin, partner]) assert.equal(await db.notification.count({ where: { recipientUserId: recipient.id, deepLink: { contains: row.id }, title: "Tour completed with missing details" } }), ["HOTEL", "ROOM", "DOCUMENT", "ALL_MISSING"].includes(kind) ? 1 : 0);
    });
    await t.test("completion succeeds during notification outage and dirty COMPLETED records recover without reopening document editing", async () => {
      const row = await booking({ serviceStartsAt: new Date(Date.now() - 3 * 3600000), serviceEndsAt: new Date(Date.now() - 3600000), roomNumber: null });
      await failNotices(row.id); try { assert.equal(await db.$transaction(tx => completeBookingOperation(tx, row.id, new Date(), null)), true); assert.equal((await saved(row.id)).readinessStatus, "NOT_READY"); } finally { await restoreNotices(); }
      await notices.run(new Date(Date.now() + 60000));
      await db.booking.update({ where: { id: row.id }, data: { pickupHotelName: null } }); await req.run(); assert.ok(((await saved(row.id)).missingRequirements as { key: string }[]).some(item => item.key === "hotel-name"));
      assert.equal((await docs.context(row.id, company.id)).canEdit, false);
    });
    for (const exceptionStatus of ["CANCELLED", "NO_SHOW"] as const) await t.test(`${exceptionStatus} never completes or creates a readiness penalty`, async () => {
      const row = await booking({ exceptionStatus, serviceStartsAt: new Date(Date.now() - 3 * 3600000), serviceEndsAt: new Date(Date.now() - 3600000) });
      assert.equal(await db.$transaction(tx => completeBookingOperation(tx, row.id, new Date(), null)), false); assert.equal(await req.process(row.id), "SKIPPED"); assert.equal(await db.bookingReadinessWork.count({ where: { bookingId: row.id } }), 0);
    });
    await t.test("effective age categories, ordinals and party-scoped waivers use frozen rules", async () => {
      const policy = { documents: [{ ...frozenDocument, scope: "PASSENGER" as const, childRequirement: "OPTIONAL" as const, infantRequirement: "NOT_REQUIRED" as const }], hotelName: false, roomNumber: false };
      const input = { adultCount: 2, childCount: 1, infantCount: 1, passengers: [], pickupHotelName: null, roomNumber: null, partyRevision: 3 };
      const context = evaluateBookingRequirements(input, policy, [{ requirementId: rule.id, passengerOrdinal: 0 }], [{ requirementKey: `document:${rule.id}:1`, partyRevision: 2 }]);
      assert.deepEqual(context.missing.map(item => item.passengerOrdinal), [1]);
      assert.equal(evaluateBookingRequirements(input, policy, [{ requirementId: rule.id, passengerOrdinal: 0 }], [{ requirementKey: `document:${rule.id}:1`, partyRevision: 3 }]).missing.length, 0);
      assert.equal(evaluateBookingRequirements(input, { documents: [], hotelName: false, roomNumber: false }, [], [{ requirementKey: "room-number", partyRevision: 3 }]).activeWaivers.length, 0);
    });
    await t.test("catalog changes do not retroactively inject requirements into a confirmed Booking", async () => {
      const row = await booking({}, { documents: [], hotelName: false, roomNumber: false });
      assert.equal((await docs.context(row.id, company.id)).requirements.length, 0); assert.equal((await req.context(row.id, company.id)).missing.length, 0);
      await assert.rejects(upload(row.id), /not available/);
    });
    await t.test("frozen optional Booking documents remain uploadable without creating a missing requirement", async () => {
      const row = await booking({}, { documents: [{ ...frozenDocument, isRequired: false }], hotelName: false, roomNumber: false });
      assert.equal((await docs.context(row.id, company.id)).requirements[0]!.isRequired, false);
      assert.equal((await req.context(row.id, company.id)).missing.length, 0);
      await upload(row.id); assert.equal((await saved(row.id)).readinessStatus, "READY");
    });
    await t.test("operational event payload conflicts cannot overwrite a previously queued notice", async () => {
      const row = await booking(), id = randomUUID(); await queueOperationalNotification(db, row.id, id, "Booking requirements completed", "BOTH");
      await assert.rejects(queueOperationalNotification(db, row.id, id, "Different event", "BOTH"), /needs Admin review/);
      assert.equal((await db.bookingOperationalNotification.findUniqueOrThrow({ where: { eventId: id } })).title, "Booking requirements completed");
    });
    await t.test("duplicate simultaneous uploads retain one active file and compensate only the losing blob", async () => {
      const row = await booking(), before = files.size;
      const results = await Promise.allSettled([upload(row.id), upload(row.id)]);
      assert.equal(results.filter(item => item.status === "fulfilled").length, 1);
      assert.equal(await db.bookingDocument.count({ where: { bookingId: row.id, reviewStatus: "APPROVED", deletedAt: null } }), 1);
      assert.equal(files.size, before + 1);
    });
    await t.test("remove/review contention cannot resurrect or silently rereview a removed upload", async () => {
      const row = await booking(), doc = await upload(row.id);
      await Promise.allSettled([docs.remove(row.id, doc.id, company.id, partner.id), docs.review(row.id, doc.id, admin.id, "REJECT_UPLOAD", "Concurrent review and removal of this upload", doc.reviewVersion)]);
      assert.ok((await db.bookingDocument.findUniqueOrThrow({ where: { id: doc.id } })).deletedAt);
      assert.equal((await req.context(row.id, company.id)).missing.filter(item => item.kind === "DOCUMENT").length, 1);
    });
    await t.test("an older locked evaluation cannot overwrite a committed later mutation", async () => {
      const row = await booking({}, { documents: [], hotelName: true, roomNumber: true });
      let ready!: () => void, release!: () => void;
      const locked = new Promise<void>(resolve => { ready = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
      const worker = processReadiness(async (tx, id, at) => { const value = await req.contextInTransaction(tx, id, null, at); ready(); await gate; return value; }, row.id);
      await locked;
      const writer = db.booking.update({ where: { id: row.id }, data: { roomNumber: null } }).then(value => value);
      try {
        const deadline = Date.now() + 5000; let waiting = false;
        while (Date.now() < deadline) { const [activity] = await db.$queryRawUnsafe<{ waiting: number }[]>("SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE $1", `%${sql}."bookings"%`); if (activity!.waiting) { waiting = true; break; } await new Promise(resolve => setTimeout(resolve, 20)); }
        assert.equal(waiting, true, "observe the real writer waiting on the worker's Booking lock");
      } finally { release(); }
      await worker; await writer;
      const dirty = await saved(row.id); assert.ok(dirty.readinessInputRevision > dirty.readinessEvaluatedRevision);
      assert.equal((await db.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: row.id } })).requestedRevision, dirty.readinessInputRevision);
      await req.run(); assert.equal((await saved(row.id)).readinessStatus, "PENDING");
      assert.deepEqual(((await saved(row.id)).missingRequirements as { key: string }[]).map(item => item.key), ["room-number"]);
    });
    await t.test("evaluation persistence error rolls back its partial state and retains retryable committed input work", async () => {
      const row = await booking({}, { documents: [], hotelName: false, roomNumber: false });
      await db.$executeRawUnsafe(`CREATE FUNCTION ${sql}.d3_evaluation_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id='${row.id}'::uuid AND NEW.readiness_evaluated_revision <> OLD.readiness_evaluated_revision THEN RAISE EXCEPTION 'D3 simulated persist failure'; END IF; RETURN NEW; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER d3_evaluation_failure BEFORE UPDATE ON ${sql}.bookings FOR EACH ROW EXECUTE FUNCTION ${sql}.d3_evaluation_failure()`);
      try { await assert.rejects(req.process(row.id)); assert.equal((await saved(row.id)).readinessEvaluatedRevision, 0); assert.equal((await db.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: row.id } })).status, "RETRY"); }
      finally { await db.$executeRawUnsafe(`DROP TRIGGER d3_evaluation_failure ON ${sql}.bookings`); await db.$executeRawUnsafe(`DROP FUNCTION ${sql}.d3_evaluation_failure()`); }
      await req.retry(row.id, company.id); assert.equal((await saved(row.id)).readinessStatus, "READY");
    });
    await t.test("historical readiness diagnostics run under enforced read-only transactions and leave finance and business state unchanged", async () => {
      const { inspectBookingReadiness } = await import("./booking-readiness-integrity.js");
      const row = await booking({ completionStatus: "COMPLETED", readinessStatus: "READY", missingRequirements: [] });
      const before = JSON.stringify(await saved(row.id));
      const report = await db.$transaction(async tx => { await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY"); return inspectBookingReadiness(tx); }, { isolationLevel: "RepeatableRead" });
      assert.ok(report.findings.some(item => item.bookingId === row.id && item.kind === "STALE_MISSING_REQUIREMENTS"));
      assert.equal(JSON.stringify(await saved(row.id)), before);
      await assert.rejects(db.$transaction(async tx => { await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY"); await tx.booking.update({ where: { id: row.id }, data: { roomNumber: "Forbidden repair" } }); }), /read.only/i);
    });
    await t.test("mandatory tour time slot/completion warnings reach both roles despite muted routine Booking notices", async () => {
      await db.notificationPreference.create({ data: { userId: partner.id, category: "BOOKING", enabled: false } });
      try {
        const row = await booking({ serviceStartsAt: new Date(Date.now() - 3 * 3600000), serviceEndsAt: new Date(Date.now() - 3600000) });
        await req.process(row.id, new Date(row.serviceStartsAt!.getTime() - 12 * 3600000)); await req.process(row.id); await db.$transaction(tx => completeBookingOperation(tx, row.id, new Date(), null));
        for (const actor of [admin, partner]) for (const title of ["Required booking details missing before the tour time slot", "Tour completed with missing details"])
          assert.equal(await db.notification.count({ where: { recipientUserId: actor.id, deepLink: { contains: row.id }, title } }), 1);
      } finally { await db.notificationPreference.deleteMany({ where: { userId: partner.id, category: "BOOKING" } }); }
    });
  } finally {
    await restoreNotices();
    // These are this file's owned synthetic outage fixtures. Keep their old due
    // dates from affecting other tests that exercise the global completion job.
    await db.booking.updateMany({ where: { partnerCompanyId: company.id, exceptionStatus: "NONE", completionStatus: { not: "COMPLETED" }, serviceEndsAt: { lte: new Date() } }, data: { exceptionStatus: "NO_SHOW" } });
    await db.$disconnect();
  }
});
