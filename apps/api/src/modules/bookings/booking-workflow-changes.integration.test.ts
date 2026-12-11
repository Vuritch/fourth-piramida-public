import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));

test("booking workflow: document deadlines, cancellation revisions, restoration, retention and partner review", { skip: !isolated }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  t.after(async () => { await database.$disconnect(); });
  const { BookingRequirementsService } = await import("./booking-requirements.service.js");
  const { BookingExceptionService } = await import("./booking-exception.service.js");
  const { BookingCancellationRevisionService } = await import("./booking-cancellation-revision.service.js");
  const { BookingOperationalCompletionService } = await import("./booking-operational-completion.service.js");
  const { BookingAmendmentService } = await import("./booking-amendment.service.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingDocumentCleanupService } = await import("./booking-document-cleanup.service.js");
  const { BookingDocumentService } = await import("./booking-document.service.js");
  const tag = randomUUID().slice(0, 8).toUpperCase();
  const partner = await database.partnerCompany.create({ data: { legalName: `Workflow ${tag}`, status: "ACTIVE" } });
  const admin = await database.user.create({ data: { name: "Workflow admin", email: `wf-${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const operator = await database.user.create({ data: { name: "Workflow partner", email: `wf-p-${tag}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  const category = await database.productCategory.create({ data: { name: tag, code: `WF_${tag}` } });
  const product = await database.product.create({ data: { code: `WF_${tag}`, name: "Workflow tour", categoryId: category.id,
    status: "PUBLISHED", serviceLocation: "Cairo", bookingUnit: "PER_PERSON", durationMinutes: 180, guideLanguageMode: "NONE",
    availabilityPolicy: { create: { timeZone: "UTC", localStartTime: "09:00", serviceMode: "DATE_ONLY", capacityMode: "UNLIMITED" } },
    operatingSeasons: { create: { startDate: new Date("2020-01-01"), endDate: new Date("2099-12-31"), weekdays: [0,1,2,3,4,5,6] } },
    basePrices: { create: { chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id } },
  } });
  const requirement = await database.productDocumentRequirement.create({ data: { productId: product.id, code: "PASSPORT", title: "Passport",
    scope: "PASSENGER", isRequired: true, adultRequirement: "REQUIRED", childRequirement: "REQUIRED", infantRequirement: "NOT_REQUIRED",
    visibility: "PARTNER_AND_PLATFORM", allowedMimeTypes: ["application/pdf"], maxSizeBytes: 1048576 } });
  const serviceDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const start = new Date(`${serviceDate}T09:00:00Z`), end = new Date(start.getTime() + 3 * 3600000);
  const make = (documents = true, adults = 1) => database.booking.create({ data: {
    partnerCompanyId: partner.id, productId: product.id, businessRulesVersion: 2, approvalStatus: "CONFIRMED", version: 0,
    serviceDate: new Date(serviceDate), serviceStartsAt: start, serviceEndsAt: end, serviceTimingSource: "FROZEN",
    leadGuestName: "Workflow guest", leadGuestPhone: "+48123456789", pickupHotelName: "Workflow hotel", roomNumber: "101",
    adultCount: adults, settlementCurrencyCode: "USD", createdByUserId: operator.id, updatedByUserId: admin.id, confirmedAt: new Date(),
    capacityReservation: { create: { productId: product.id, serviceDate: new Date(serviceDate), capacityMode: "UNLIMITED", units: adults, status: "CONFIRMED" } },
    commercialSnapshot: { create: { baseUsdAmount: (100 * adults).toFixed(2), addonUsdAmount: "0.00", discountUsdAmount: "0.00", finalUsdAmount: (100 * adults).toFixed(2),
      settlementAmount: (100 * adults).toFixed(2), settlementCurrencyCode: "USD", unitsPerUsd: "1.00000000", confirmedByUserId: admin.id,
      details: { requirements: { hotelName: true, roomNumber: true, documents: documents ? [{ id: requirement.id, code: "PASSPORT", title: "Passport", scope: "PASSENGER", isRequired: true, adultRequirement: "REQUIRED", childRequirement: "REQUIRED", infantRequirement: "NOT_REQUIRED" }] : [] },
        exceptionPolicy: { serviceStartsAt: start.toISOString(), rules: [{ kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "PERCENTAGE", chargeValue: "50.00" }] },
        lines: [{ kind: "BASE", code: "ADULT", amountUsd: "100.00" }] } } },
  } });
  const requirements = new BookingRequirementsService(), exceptions = new BookingExceptionService(), revisions = new BookingCancellationRevisionService();
  const files = new Map<string, Buffer>();
  const storage = { async put(key: string, bytes: Buffer) { files.set(key, bytes); }, async get(key: string) { const bytes = files.get(key); if (!bytes) throw Error("Missing object"); return bytes; }, async remove(key: string) { files.delete(key); } };
  const documents = new BookingDocumentService(storage);
  try {
    await t.test("change requests accept a reason alone or No availability, preserving notes and archived tags", async () => {
      const lifecycle = new BookingLifecycleService();
      const archived = await database.bookingTag.create({ data: { label: `Archived ${tag}`, isActive: false } });
      for (const sections of [[], ["NO_AVAILABILITY"]]) {
        const row = await database.booking.create({ data: { partnerCompanyId: partner.id, productId: product.id,
          approvalStatus: "SUBMITTED", serviceDate: new Date(serviceDate), serviceStartsAt: start, serviceEndsAt: end,
          adultCount: 1, leadGuestName: "Requested guest", leadGuestPhone: "+48123456789", pickupHotelName: "Requested hotel",
          notes: "Keep the operational notes", tagIds: [archived.id], customTags: ["Late arrival"], createdByUserId: operator.id, updatedByUserId: operator.id,
          capacityReservation: { create: { productId: product.id, serviceDate: new Date(serviceDate), capacityMode: "UNLIMITED", units: 1, status: "HELD" } } } });
        await assert.rejects(lifecycle.requestChanges(row.id, admin.id, "Too short", sections, 0), /clear reason/);
        await lifecycle.requestChanges(row.id, admin.id, "Please review the requested service date.", sections, 0);
        const request = await lifecycle.changeRequest(row.id, partner.id);
        assert.deepEqual(request.affectedSections, sections);
        const detail = await lifecycle.detail(row.id, null);
        assert.equal(detail.notes, "Keep the operational notes");
        assert.deepEqual(detail.tags, [{ id: archived.id, label: archived.label }]);
        assert.deepEqual(detail.customTags, ["Late arrival"]);
      }
    });
    await t.test("warning is twelve hours before the tour time slot, deduplicated and specific", async () => {
      const booking = await make();
      assert.equal((await requirements.context(booking.id, null)).deadline?.toISOString(), new Date(start.getTime() - 12 * 3600000).toISOString());
      const at = new Date(start.getTime() - 12 * 3600000);
      await requirements.process(booking.id, at); await requirements.process(booking.id, at);
      assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: booking.id, action: `REQUIREMENTS_WARNING_${start.getTime()}` } }), 1);
    });
    await t.test("missing documents cancel once when the tour time slot starts with frozen fees and released seats", async () => {
      const booking = await make();
      await requirements.process(booking.id, start); await requirements.process(booking.id, start);
      const closed = await database.booking.findUniqueOrThrow({ where: { id: booking.id }, include: { exceptionCases: true, capacityReservation: true } });
      assert.equal(closed.exceptionStatus, "CANCELLED"); assert.equal(closed.exceptionCases.length, 1);
      assert.equal(closed.exceptionCases[0]?.finalAmount?.toFixed(2), "50.00");
      assert.equal(closed.capacityReservation?.status, "RELEASED");
      await exceptions.postAutomaticCancellation(booking.id); await exceptions.postAutomaticCancellation(booking.id);
      assert.equal(await database.ledgerEntry.count({ where: { bookingId: booking.id, type: "CANCELLATION_CHARGE" } }), 1);
    });
    await t.test("hotel and room gaps alone do not cancel, and waived documents do not cancel", async () => {
      const booking = await make(false);
      await database.booking.update({ where: { id: booking.id }, data: { pickupHotelName: null, roomNumber: null } });
      await requirements.process(booking.id, start);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).exceptionStatus, "NONE");
      const waived = await make();
      await requirements.waive(waived.id, `document:${requirement.id}:0`, admin.id, "Admin explicitly waives this passport requirement.");
      await requirements.process(waived.id, start);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: waived.id } })).exceptionStatus, "NONE");
    });
    await t.test("a pending partner cancellation is superseded when the tour time slot starts without duplicate fees", async () => {
      const booking = await make();
      const pending = await exceptions.request(booking.id, partner.id, "CANCELLATION", operator.id,
        "Partner requests cancellation shortly before the tour time slot.", undefined, new Date(start.getTime() - 3600000), undefined, undefined, undefined, undefined, undefined, booking.version);
      assert.equal(pending.status, "PENDING");
      await requirements.process(booking.id, start);
      const cases = await database.bookingExceptionCase.findMany({ where: { bookingId: booking.id } });
      assert.equal(cases.filter(row => row.status === "PENDING").length, 0);
      assert.equal(cases.filter(row => row.status === "APPLIED").length, 1);
      assert.equal(cases.find(row => row.id === pending.id)?.status, "REJECTED");
      await exceptions.postAutomaticCancellation(booking.id);
      assert.equal(await database.ledgerEntry.count({ where: { bookingId: booking.id, type: "CANCELLATION_CHARGE" } }), 1);
    });
    await t.test("first-review requests are not charged; submission requires a hotel", async () => {
      const common = { partnerCompanyId: partner.id, productId: product.id, businessRulesVersion: 2, serviceDate: new Date(serviceDate),
        serviceStartsAt: start, serviceEndsAt: end, adultCount: 1, leadGuestName: `Initial ${randomUUID()}`, leadGuestPhone: "+48123456789",
        settlementCurrencyCode: "USD", createdByUserId: operator.id, updatedByUserId: operator.id };
      const initial = await database.booking.create({ data: { ...common, approvalStatus: "SUBMITTED", pickupHotelName: "Initial hotel" } });
      await requirements.process(initial.id, start);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: initial.id } })).exceptionStatus, "NONE");
      assert.equal(await database.ledgerEntry.count({ where: { bookingId: initial.id } }), 0);
      const draft = await database.booking.create({ data: { ...common, approvalStatus: "DRAFT" } });
      await assert.rejects(new BookingLifecycleService().submit(draft.id, partner.id, 0, true, operator.id), /Hotel name is required/);
    });
    await t.test("delayed completion worker cancels missing documents before completing the tour", async () => {
      const booking = await make();
      await new BookingOperationalCompletionService().run(new Date(end.getTime() + 1000));
      const row = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      assert.equal(row.exceptionStatus, "CANCELLED"); assert.notEqual(row.completionStatus, "COMPLETED");
    });
    await t.test("notes require approval, review filtering moves bookings, and tour changes are rejected", async () => {
      const booking = await make(false), amendments = new BookingAmendmentService(), lifecycle = new BookingLifecycleService();
      const initial = await lifecycle.summary(partner.id);
      const proposed = await amendments.request(booking.id, partner.id, 0, { notes: "Partner changed these notes." }, operator.id);
      assert.equal(proposed.status, "PENDING");
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).notes, null);
      const review = await lifecycle.unifiedPage(partner.id, null, 100, { status: "REVIEW" });
      assert.ok(review.submitted.some(row => row.id === booking.id && row.editedByPartner));
      const confirmed = await lifecycle.unifiedPage(partner.id, null, 100, { status: "CONFIRMED" });
      assert.ok(!confirmed.submitted.some(row => row.id === booking.id));
      const summary = await lifecycle.summary(partner.id), detail = await lifecycle.detail(booking.id, partner.id);
      assert.equal(summary.review, initial.review + 1); assert.equal(summary.confirmed, initial.confirmed - 1);
      assert.equal(detail.displayStatus, "REVIEW"); assert.equal(detail.pendingChange?.id, proposed.id);
      assert.equal((await lifecycle.unifiedPage(partner.id, null, 1, { status: "REVIEW" })).total, review.total);
      await assert.rejects(amendments.apply(booking.id, 0, { notes: "Bypass attempt" }, operator.id, undefined, undefined, undefined, partner.id), /require admin review/);
      await assert.rejects(amendments.preview(booking.id, partner.id, 0, { productId: randomUUID() }), /tour cannot be changed/);
      await assert.rejects(amendments.preview(booking.id, partner.id, 0, { pickupHotelName: null }), /Hotel name is required/);
    });
    await t.test("pending date proposals retain the approved document deadline and cancellation fees", async () => {
      const booking = await make(), amendments = new BookingAmendmentService();
      const proposal = await amendments.request(booking.id, partner.id, 0,
        { serviceDate: new Date(start.getTime() + 86400000).toISOString().slice(0,10) }, operator.id, "Propose moving this booking to the next service day.");
      assert.equal((await requirements.context(booking.id, partner.id)).departure?.getTime(), start.getTime());
      await requirements.process(booking.id, start); await exceptions.postAutomaticCancellation(booking.id);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).exceptionStatus, "CANCELLED");
      assert.equal((await database.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } })).status, "INVALIDATED");
      assert.equal((await database.ledgerEntry.findFirstOrThrow({ where: { bookingId: booking.id, type: "CANCELLATION_CHARGE" } })).signedAmount.toFixed(2), "50.00");
    });
    await t.test("tour time slot cancellation and an in-flight upload serialize without orphaned files or duplicate fees", async () => {
      const booking = await make();
      let resume!: () => void, announce!: () => void;
      const paused = new Promise<void>(resolve => { resume = resolve; }), started = new Promise<void>(resolve => { announce = resolve; });
      let temporaryKey = "";
      const delayed = new BookingDocumentService({ ...storage, async put(key, bytes) {
        temporaryKey = key; await storage.put(key, bytes); announce(); await paused;
      } });
      const upload = delayed.upload({ bookingId: booking.id, scopePartnerCompanyId: partner.id, code: "PASSPORT", passengerOrdinal: 0,
        fileName: "concurrent.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.4\nrace"), actorId: operator.id });
      const rejected = assert.rejects(upload, /editable|departure|changed|closed|cancel/i);
      await started;
      try { await requirements.process(booking.id, start); } finally { resume(); }
      await rejected; await exceptions.postAutomaticCancellation(booking.id); await requirements.process(booking.id, start);
      assert.equal(files.has(temporaryKey), false);
      assert.equal(await database.bookingDocument.count({ where: { bookingId: booking.id } }), 0);
      assert.equal(await database.bookingExceptionCase.count({ where: { bookingId: booking.id } }), 1);
      assert.equal(await database.ledgerEntry.count({ where: { bookingId: booking.id, type: "CANCELLATION_CHARGE" } }), 1);
    });
    await t.test("cancellation fees can be revised repeatedly, then restoration reverses current charges", async () => {
      const booking = await make(false);
      const cancelled = await exceptions.request(booking.id, null, "CANCELLATION", admin.id, "Admin cancels this booking for testing.", undefined,
        new Date(start.getTime() - 3600000), undefined, undefined, undefined, undefined, undefined, 0);
      let row = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      const due = row.documentCleanupDueAt?.toISOString();
      const first = { caseId: cancelled.id, expectedVersion: row.version, requestId: randomUUID(), reason: "Admin corrects the cancellation fee.", fee: { mode: "CUSTOM" as const, value: "30.00" } };
      await revisions.revise(booking.id, admin.id, "FEE_EDIT", first);
      await revisions.revise(booking.id, admin.id, "FEE_EDIT", first);
      await assert.rejects(database.bookingExceptionCase.update({ where: { id: cancelled.id }, data: { finalAmount: "1.00" } }), /immutable/);
      const evidence = await database.bookingCancellationRevision.findUniqueOrThrow({ where: { requestId: first.requestId } });
      await assert.rejects(database.bookingCancellationRevision.update({ where: { id: evidence.id }, data: { reason: "Tamper with the original decision evidence." } }), /immutable/);
      await assert.rejects(revisions.revise(booking.id, admin.id, "FEE_EDIT", { ...first, requestId: randomUUID() }), /booking changed/);
      await assert.rejects(revisions.revise(booking.id, admin.id, "FEE_EDIT", { ...first, fee: { mode: "FREE" } }), /request ID/);
      row = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      assert.equal(row.documentCleanupDueAt?.toISOString(), due);
      await revisions.revise(booking.id, admin.id, "FEE_EDIT", { ...first, expectedVersion: row.version, requestId: randomUUID(), fee: { mode: "CUSTOM", value: "20.00" } });
      row = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      await revisions.revise(booking.id, admin.id, "RESTORE", { caseId: cancelled.id, expectedVersion: row.version, requestId: randomUUID(), reason: "Admin restores the previously cancelled reservation." });
      row = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      assert.equal(row.exceptionStatus, "NONE"); assert.equal(row.documentCleanupDueAt, null);
      assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: booking.id } })).status, "CONFIRMED");
      const entries = await database.ledgerEntry.findMany({ where: { bookingId: booking.id } });
      assert.equal(entries.reduce((sum, entry) => sum + Number(entry.signedAmount), 0), 0);
      assert.equal(await database.bookingCancellationRevision.count({ where: { bookingId: booking.id } }), 3);
    });
    await t.test("restoration retains earlier partial cancellations and closes pending proposals", async () => {
      const booking = await make(false, 2);
      const partial = await exceptions.request(booking.id, null, "CANCELLATION", admin.id, "Cancel one traveler from the original accepted booking.",
        { adultCount: 1, childCount: 0, infantCount: 0 }, new Date(start.getTime() - 3600000), undefined, { travelerOrdinals: [0], expectedVersion: 0 }, undefined, undefined, undefined, 0);
      let row = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      assert.equal(row.adultCount, 1); assert.equal(row.cancelledEntitlementAmount.toFixed(2), "100.00");
      const amendments = new BookingAmendmentService();
      await amendments.request(booking.id, partner.id, row.version, { notes: "An unapproved note that must remain closed." }, operator.id);
      row = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      const closing = await exceptions.request(booking.id, null, "CANCELLATION", admin.id, "Cancel the entire remaining accepted booking.",
        undefined, new Date(start.getTime() - 3500000), undefined, undefined, undefined, undefined, undefined, row.version);
      row = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      await revisions.revise(booking.id, admin.id, "RESTORE", { caseId: closing.id, expectedVersion: row.version, requestId: randomUUID(), reason: "Restore only the last accepted remaining traveler configuration." });
      row = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      assert.equal(row.adultCount, 1); assert.equal(row.cancelledEntitlementAmount.toFixed(2), "100.00"); assert.equal(row.notes, null);
      assert.equal((await database.bookingExceptionCase.findUniqueOrThrow({ where: { id: partial.id } })).status, "APPLIED");
      assert.equal(await database.bookingAmendment.count({ where: { bookingId: booking.id, status: "PENDING" } }), 0);
      const entries = await database.ledgerEntry.findMany({ where: { bookingId: booking.id } });
      assert.equal(entries.reduce((sum, entry) => sum + Number(entry.signedAmount), 0), 50);
    });
    await t.test("restoration refuses unavailable seats without changing cancellation or finance", async () => {
      const booking = await make(false);
      const cancelled = await exceptions.request(booking.id, null, "CANCELLATION", admin.id, "Cancel before the available capacity becomes exhausted.",
        undefined, new Date(start.getTime() - 3600000), undefined, undefined, undefined, undefined, undefined, 0);
      const closed = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      const limit = await database.productDateOverride.create({ data: { productId: product.id, serviceDate: new Date(serviceDate), state: "OPEN", capacityLimit: 1 } });
      try {
        await assert.rejects(revisions.revise(booking.id, admin.id, "RESTORE", { caseId: cancelled.id, expectedVersion: closed.version,
          requestId: randomUUID(), reason: "Check capacity before attempting to restore the reservation." }), /capacity|available|seats/i);
        assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).exceptionStatus, "CANCELLED");
        assert.equal(await database.bookingCancellationRevision.count({ where: { bookingId: booking.id } }), 0);
        assert.equal(await database.ledgerEntry.count({ where: { bookingId: booking.id, type: "REVERSAL" } }), 0);
      } finally {
        await database.productDateOverride.delete({ where: { id: limit.id } });
      }
    });
    await t.test("retention deletes bytes after 24h, retries storage failures, and keeps history", async () => {
      const booking = await make();
      const uploaded = await documents.upload({ bookingId: booking.id, scopePartnerCompanyId: partner.id, code: "PASSPORT", passengerOrdinal: 0,
        fileName: "passport.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.4\nworkflow"), actorId: operator.id });
      assert.equal(files.size, 1);
      const terminal = new Date();
      await database.booking.update({ where: { id: booking.id }, data: { completionStatus: "COMPLETED", operationalCompletedAt: terminal,
        documentClosedAt: terminal, documentCleanupDueAt: new Date(terminal.getTime() + 86400000) } });
      const cleanup = new BookingDocumentCleanupService(storage);
      await cleanup.run(new Date(terminal.getTime() + 86400000 - 1)); assert.ok(files.has(uploaded.storageKey));
      let fail = true;
      const retryCleanup = new BookingDocumentCleanupService({ ...storage, async remove(key) { if (fail) throw Error("Unavailable"); await storage.remove(key); } });
      const failed = await retryCleanup.run(new Date(terminal.getTime() + 86400000)); assert.ok(failed.failed > 0);
      fail = false; await retryCleanup.run(new Date(terminal.getTime() + 86400000 + 60001));
      assert.equal(files.has(uploaded.storageKey), false);
      assert.ok((await database.bookingDocument.findUniqueOrThrow({ where: { id: uploaded.id } })).purgedAt);
      await assert.rejects(documents.download(booking.id, uploaded.id, partner.id), /retention policy/);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).completionStatus, "COMPLETED");
    });
    await t.test("restoration during a tour requires waivers and restoration at tour end becomes Completed", async () => {
      const booking = await make();
      await requirements.process(booking.id, start);
      const closed = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      const cancelled = await exceptions.detail(booking.id, null);
      assert.ok(cancelled);
      const request = { caseId: cancelled.id, expectedVersion: closed.version, requestId: randomUUID(), reason: "Admin explicitly restores the cancelled tour during operation." };
      await assert.rejects(revisions.revise(booking.id, admin.id, "RESTORE", request, new Date(start.getTime() + 60000)), /explicitly waive/);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).exceptionStatus, "CANCELLED");
      await revisions.revise(booking.id, admin.id, "RESTORE", { ...request, waiverKeys: [`document:${requirement.id}:0`] }, new Date(start.getTime() + 60000));
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).exceptionStatus, "NONE");
      const other = await make(false);
      const final = await exceptions.request(other.id, null, "CANCELLATION", admin.id, "Admin cancellation for end boundary verification.", undefined,
        new Date(start.getTime() - 3600000), undefined, undefined, undefined, undefined, undefined, 0);
      const otherClosed = await database.booking.findUniqueOrThrow({ where: { id: other.id } });
      await revisions.revise(other.id, admin.id, "RESTORE", { ...request, caseId: final.id, expectedVersion: otherClosed.version, requestId: randomUUID() }, end);
      assert.equal((await database.booking.findUniqueOrThrow({where:{id:other.id}})).completionStatus,"COMPLETED");
    });
    await t.test("restoration cancels unclaimed retention but claimed files stay unavailable and can be replaced", async () => {
      const booking = await make();
      const uploaded = await documents.upload({ bookingId: booking.id, scopePartnerCompanyId: partner.id, code: "PASSPORT", passengerOrdinal: 0,
        fileName: "restore-passport.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.4\nrestore"), actorId: operator.id });
      const cancelled = await exceptions.request(booking.id, null, "CANCELLATION", admin.id, "Admin cancellation to verify retention and restore.", undefined,
        new Date(start.getTime() - 3600000), undefined, undefined, undefined, undefined, undefined, 0);
      await database.bookingDocument.update({ where: { id: uploaded.id }, data: { purgeClaimedAt: new Date() } });
      const closed = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      await revisions.revise(booking.id, admin.id, "RESTORE", { caseId: cancelled.id, expectedVersion: closed.version, requestId: randomUUID(), reason: "Admin restores before the tour time slot and replaces expired documents." });
      assert.ok((await requirements.context(booking.id, partner.id)).missing.some(row => row.kind === "DOCUMENT"));
      const replacement = await documents.upload({ bookingId: booking.id, scopePartnerCompanyId: partner.id, code: "PASSPORT", passengerOrdinal: 0,
        fileName: "replacement.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.4\nnew"), actorId: operator.id });
      await new BookingDocumentCleanupService(storage).run();
      assert.equal(files.has(uploaded.storageKey), false); assert.ok(files.has(replacement.storageKey));
      assert.ok(!(await requirements.context(booking.id, partner.id)).missing.some(row => row.kind === "DOCUMENT"));
    });
    await t.test("retention cutoff blocks downloads before delayed cleanup, while restoration cancels unclaimed deletion", async () => {
      const booking = await make();
      const uploaded = await documents.upload({ bookingId: booking.id, scopePartnerCompanyId: partner.id, code: "PASSPORT", passengerOrdinal: 0,
        fileName: "cutoff.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.4\ncutoff"), actorId: operator.id });
      const cancelled = await exceptions.request(booking.id, null, "CANCELLATION", admin.id, "Cancel to verify the retention cutoff independently of worker timing.",
        undefined, new Date(start.getTime() - 3600000), undefined, undefined, undefined, undefined, undefined, 0);
      const terminal = new Date(Date.now() - 86400001);
      const closed = await database.booking.update({ where: { id: booking.id }, data: { documentClosedAt: terminal, documentCleanupDueAt: new Date(terminal.getTime() + 86400000) } });
      assert.equal((await documents.list(booking.id, partner.id))[0]?.unavailable, true);
      assert.ok(files.has(uploaded.storageKey));
      await assert.rejects(documents.download(booking.id, uploaded.id, partner.id), /retention policy/);
      await revisions.revise(booking.id, admin.id, "RESTORE", { caseId: cancelled.id, expectedVersion: closed.version, requestId: randomUUID(), reason: "Restore the tour before unclaimed cleanup deletes the retained file." });
      assert.equal((await documents.list(booking.id, partner.id))[0]?.unavailable, false);
      assert.ok((await documents.download(booking.id, uploaded.id, partner.id)).bytes.length);
      await new BookingDocumentCleanupService(storage).run(); assert.ok(files.has(uploaded.storageKey));
    });
    await t.test("uploads notify admin without creating amendments and stop at the tour time slot boundary", async () => {
      const booking = await make();
      await documents.upload({ bookingId: booking.id, scopePartnerCompanyId: partner.id, code: "PASSPORT", passengerOrdinal: 0,
        fileName: "notification.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.4\nnotify"), actorId: operator.id });
      assert.equal(await database.bookingAmendment.count({ where: { bookingId: booking.id } }), 0);
      assert.ok(await database.bookingOperationalNotification.count({ where: { bookingId: booking.id, title: "New document uploaded" } }));
      const departed = await make();
      await database.booking.update({ where: { id: departed.id }, data: { serviceStartsAt: new Date(Date.now() - 1000) } });
      await assert.rejects(documents.upload({ bookingId: departed.id, scopePartnerCompanyId: partner.id, code: "PASSPORT", passengerOrdinal: 0,
        fileName: "too-late.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.4\nlate"), actorId: operator.id }), /stop when the tour time slot starts/);
    });
    await t.test("new no-show writes and unauthorized restoration are rejected", async () => {
      const booking = await make(false);
      await assert.rejects(exceptions.preview(booking.id, null, "NO_SHOW"), /Use cancellation/);
      await assert.rejects(revisions.revise(booking.id, operator.id, "RESTORE", { caseId: randomUUID(), expectedVersion: 0, requestId: randomUUID(), reason: "Unauthorized restoration attempt by the partner." }), /Only Platform Admin/);
    });
    await t.test("monthly restoration leaves posted cash and unrelated Wallet holds intact", async () => {
      const core = await import("../wallet/wallet-core.js");
      const { WalletFundingService, WalletProofService } = await import("../wallet/wallet-funding.js");
      const { confirmWalletBooking } = await import("../wallet/wallet-booking.js");
      const funding = new WalletFundingService();
      const method = await funding.saveMethod(partner.id, admin.id, { name: "Workflow bank", kind: "BANK_TRANSFER", currencies: ["USD"],
        details: { Account: "Fictional workflow account" }, status: "PUBLISHED", reason: "Publish the fictional workflow account." });
      const methodRevision = await database.walletPaymentMethodRevision.findFirstOrThrow({ where: { methodId: method.id } });
      const proofs = new WalletProofService({ async put() {}, async get() { return Buffer.from("%PDF-workflow"); }, async remove() {} });
      const proof = await proofs.upload(partner.id, operator.id, "WALLET_TOP_UP", "bank-receipt.pdf", "application/pdf", Buffer.from("%PDF-workflow-receipt"));
      const topUp = await funding.topUp(partner.id, operator.id, { requestId: randomUUID(), methodRevisionId: methodRevision.id,
        receiptId: proof.id, amount: "1000", currency: "USD", reference: randomUUID() });
      await funding.decideTopUp(partner.id, admin.id, topUp.id, { requestId: randomUUID(), expectedVersion: 0, decision: "APPROVE", gross: "1000", fee: "0", zeroFeesConfirmed: true, reason: "Verified the fictional workflow bank transfer." });
      const booking = await make(false);
      await database.bookingWalletFunding.create({ data: { bookingId: booking.id, partnerCompanyId: partner.id, source: "WALLET", policy: { mode: "OPTIONAL" } } });
      await database.$transaction(tx => confirmWalletBooking(tx, booking.id, "100.00", admin.id));
      assert.equal((await core.balance(database, partner.id)).total, 100000n);
      assert.equal((await database.bookingWalletFunding.findUniqueOrThrow({ where: { bookingId: booking.id } })).source, "ACCOUNT");
      const cancelled = await exceptions.request(booking.id, null, "CANCELLATION", admin.id, "Admin cancels this prepaid workflow booking.", undefined,
        new Date(start.getTime() - 3600000), undefined, undefined, undefined, undefined, undefined, 0);
      assert.equal((await core.balance(database, partner.id)).total, 100000n);
      const holdId = randomUUID();
      await database.$transaction(tx => core.reserve(tx, partner.id, "PAYOUT", holdId, 100000n, admin.id, "Reserve all available cash for an unrelated payout."));
      const closed = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      const restore = { caseId: cancelled.id, expectedVersion: closed.version, requestId: randomUUID(), reason: "Admin restores this monthly reservation while unrelated payout cash remains reserved." };
      await revisions.revise(booking.id, admin.id, "RESTORE", restore);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).exceptionStatus, "NONE");
      assert.equal(await database.bookingCancellationRevision.count({ where: { bookingId: booking.id } }), 1);
      assert.equal((await core.balance(database, partner.id)).reserved, 100000n);
      await database.$transaction(tx => core.reserve(tx, partner.id, "PAYOUT", holdId, 0n, admin.id, "Release the temporary workflow reservation."));
      await revisions.revise(booking.id, admin.id, "RESTORE", restore);
      assert.equal((await core.balance(database, partner.id)).total, 100000n);
      assert.ok(await database.financeReceipt.findUnique({ where: { id: proof.id } }));
    });
    await t.test("financial projections and wallet funding remain consistent", async () => {
      const { checkFinancialIntegrity } = await import("../../operational-jobs.js");
      const { inspectWalletIntegrity } = await import("../wallet/wallet-integrity.js");
      assert.deepEqual(await checkFinancialIntegrity(), {
        projectionMismatches: 0,
        statementMismatches: 0,
        unbalancedOperations: 0,
        overReservedWallets: 0,
        unpostedCompletedTours: 0,
        duplicateTopUpReferences: 0,
      });
      const integrity = await inspectWalletIntegrity();
      assert.equal(integrity.clean, true, JSON.stringify(integrity.findings));
    });
  } finally { await database.$disconnect(); }
});
