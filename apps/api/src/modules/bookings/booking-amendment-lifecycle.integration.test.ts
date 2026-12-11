import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));

test("Delivery 1: confirmed commitment and proposed amendments remain independent", { skip: !isolated }, async (t) => {
  process.env["DATABASE_URL"] = url!;
  const { database: db, databaseSchemaSql } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingAmendmentService, BookingAmendmentConflictError } = await import("./booking-amendment.service.js");
  const { BookingExceptionService } = await import("./booking-exception.service.js");
  const { BookingDocumentService } = await import("./booking-document.service.js");
  const { BookingRequirementsService } = await import("./booking-requirements.service.js");
  const { BookingAdminCorrectionService, BookingAdminCorrectionNotFoundError } = await import("./booking-admin-correction.service.js");
  const { BookingPickupAssignmentService } = await import("./booking-pickup-assignment.service.js");
  const { completeBookingOperation } = await import("./booking-operational-completion.service.js");
  const { inspectBookingLifecycle } = await import("./booking-lifecycle-integrity.js");
  const tag = `D1_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: `${tag} other`, status: "ACTIVE" } });
  const admin = await db.user.create({ data: { name: "Delivery 1 admin", email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await db.user.create({ data: { name: "Delivery 1 partner", email: `${tag}-partner@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
  const category = await db.productCategory.create({ data: { code: tag, name: tag } });
  const serviceDate = new Date(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
  const products: string[] = [];
  async function product(label: string) {
    const value = await db.product.create({ data: { code: `${tag}_${label}`, name: `${tag} ${label}`, categoryId: category.id,
      serviceLocation: "Cairo", durationMinutes: 120, bookingUnit: "PER_PERSON", status: "PUBLISHED", guideLanguageMode: "NONE",
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
      basePrices: { create: { chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id } },
      exceptionRules: { create: { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "FIXED_USD", chargeValue: "20.00" } } } });
    products.push(value.id); return value;
  }
  const tour = await product("BASE");
  await db.productDocumentRequirement.create({ data: { productId: tour.id, code: "PASS", title: "Passport",
    scope: "BOOKING", isRequired: true, allowedMimeTypes: ["application/pdf"], maxSizeBytes: 100000 } });
  const lifecycle = new BookingLifecycleService(), amendments = new BookingAmendmentService(), exceptions = new BookingExceptionService();
  const files = new Map<string, Buffer>();
  const documents = new BookingDocumentService({ put: async (key, bytes) => { files.set(key, bytes); },
    get: async (key) => files.get(key)!, remove: async (key) => { files.delete(key); } });
  const requirements = new BookingRequirementsService();
  const corrections = new BookingAdminCorrectionService(), pickups = new BookingPickupAssignmentService();
  const fileInput = (id: string, scope: string | null = company.id, actorId = partner.id) => ({ bookingId: id,
    scopePartnerCompanyId: scope, actorId, code: "PASS", passengerOrdinal: null, fileName: "cancellation-lock.pdf",
    declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.7\n") });
  const pendingCancellation = (row: { id: string; version: number; serviceStartsAt: Date | null }, counts?: { adultCount: number; childCount: number; infantCount: number }) =>
    exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Guests requested a late cancellation for review", counts, new Date(row.serviceStartsAt!.getTime() - 3600000), undefined,
      counts ? { travelerOrdinals: [0], expectedVersion: row.version } : undefined, undefined, undefined, undefined, row.version);
  async function confirmed(productId = tour.id, roomNumber: string | null = "101") {
    const row = await db.booking.create({ data: { productId, partnerCompanyId: company.id, serviceDate,
      adultCount: 2, leadGuestName: "Synthetic leader", leadGuestPhone: "+201000000000", businessRulesVersion: 2,
      approvalStatus: "SUBMITTED", pickupHotelName: "Fixture hotel", roomNumber, settlementCurrencyCode: "USD",
      createdByUserId: partner.id, updatedByUserId: partner.id,
      capacityReservation: { create: { productId, serviceDate, capacityMode: "UNLIMITED", units: 2, status: "HELD" } } } });
    return (await lifecycle.confirm(row.id, admin.id)).booking;
  }
  const snapshot = async (id: string) => JSON.stringify(await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: id } }));
  const saved = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, include: { capacityReservation: true } });
  async function reviewException(id: string) {
    const booking = await saved(id);
    const request = await db.bookingExceptionCase.findFirstOrThrow({ where: { bookingId: id, status: "PENDING" } });
    return { caseId: request.id, expectedVersion: booking.version };
  }
  const request = (row: { id: string; version: number }, fields = { roomNumber: "202" }) => amendments.request(
    row.id, company.id, row.version, fields, partner.id, "Partner requests the proposed booking change");

  // Hold the actual row, enqueue the first operation, observe its lock wait,
  // enqueue the second, then release. Both orders are exercised below.
  async function orderedRace(id: string, first: () => Promise<unknown>, second: () => Promise<unknown>) {
    let release!: () => void, ready!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    const locked = new Promise<void>((resolve) => { ready = resolve; });
    const holder = db.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.bookings WHERE id=$1::uuid FOR UPDATE`, id);
      ready(); await released;
    }, { timeout: 15000 });
    const settle = (work: () => Promise<unknown>) => work().then(
      (value): PromiseFulfilledResult<unknown> => ({ status: "fulfilled", value }),
      (reason): PromiseRejectedResult => ({ status: "rejected", reason }));
    async function waiters(count: number) {
      const deadline = Date.now() + 5000;
      do {
        const [row] = await db.$queryRaw<{ waiting: number }[]>`SELECT count(*)::int AS waiting FROM pg_stat_activity
          WHERE wait_event_type='Lock' AND (query LIKE ${`%${databaseSchemaSql}."bookings"%`}
            OR query LIKE ${`%partner-finance:${databaseSchemaSql}:%`})`;
        if (row!.waiting >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      } while (Date.now() < deadline);
      throw new Error(`Did not observe ${count} contending booking operations`);
    }
    await locked;
    let one: ReturnType<typeof settle> | undefined, two: ReturnType<typeof settle> | undefined;
    try { one = settle(first); await waiters(1); two = settle(second); await waiters(2); }
    finally { release(); await holder; }
    return Promise.all([one!, two!]);
  }

  try {
    await t.test("a pending amendment preserves commitment and can be approved directly", async () => {
      const row = await confirmed(), original = await snapshot(row.id);
      const events = await db.capacityReservationEvent.count({ where: { bookingId: row.id } });
      const proposal = await request(row);
      assert.equal(proposal.bookingVersion, row.version);
      assert.equal((await saved(row.id)).approvalStatus, "CONFIRMED");
      assert.equal((await saved(row.id)).capacityReservation!.status, "CONFIRMED");
      assert.equal((await saved(row.id)).version, row.version);
      assert.equal((await saved(row.id)).version, row.version);
      assert.equal(Object.hasOwn((await amendments.history(row.id, company.id))[0]!, "reviewStartedAt"), false);
      assert.equal(await db.administrativeAuditEvent.count({ where: { entityId: proposal.id, action: "AMENDMENT_REVIEW_STARTED" } }), 0);
      assert.equal(await db.capacityReservationEvent.count({ where: { bookingId: row.id } }), events);
      assert.equal(await snapshot(row.id), original);
      assert.ok((await lifecycle.list(null, 0, 200, true)).some((item) => item.id === row.id));
      await amendments.decide(row.id, proposal.id, admin.id, true, "Approve the reviewed room change");
      assert.equal((await saved(row.id)).roomNumber, "202");
      assert.equal((await saved(row.id)).version, row.version + 1);
      assert.equal((await saved(row.id)).capacityReservation!.units, 2);
      assert.equal(await snapshot(row.id), original);
    });

    await t.test("rejecting an amendment preserves confirmed terms without changing their version", async () => {
      const row = await confirmed(), original = await snapshot(row.id), proposal = await request(row);
      await amendments.decide(row.id, proposal.id, admin.id, false, "Keep the originally confirmed room assignment");
      const value = await saved(row.id);
      assert.equal(value.approvalStatus, "CONFIRMED"); assert.equal(value.roomNumber, "101");
      assert.equal(value.version, row.version); assert.equal(value.capacityReservation!.status, "CONFIRMED");
      assert.equal(await snapshot(row.id), original);
      await assert.rejects(amendments.decide(row.id, proposal.id, admin.id, true, "Retry an already rejected change"), /no longer pending/);
    });

    await t.test("a confirmed commitment cannot use withdraw, first-confirmation rejection or request-changes", async () => {
      const row = await confirmed(), proposal = await request(row), original = await snapshot(row.id);
      await assert.rejects(lifecycle.withdraw(row.id, partner.id, "Attempt to withdraw confirmed booking", company.id), /pre-confirmation/);
      await assert.rejects(lifecycle.reject(row.id, admin.id, "Reject the confirmed booking as a new request"), /submitted/);
      await assert.rejects(lifecycle.requestChanges(row.id, admin.id, "Return confirmed booking to initial draft", ["GUESTS"]), /submitted/);
      await assert.rejects(lifecycle.confirm(row.id, admin.id), /submitted/);
      assert.equal((await saved(row.id)).capacityReservation!.status, "CONFIRMED");
      assert.equal(await db.bookingExceptionCase.count({ where: { bookingId: row.id } }), 0);
      assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } })).status, "PENDING");
      assert.equal(await snapshot(row.id), original);
    });

    await t.test("durable confirmation evidence blocks legacy RESUBMITTED/WITHDRAWN resurrection", async () => {
      const row = await confirmed(), proposal = await request(row);
      await db.booking.update({ where: { id: row.id }, data: { approvalStatus: "RESUBMITTED", confirmedAt: null } });
      await assert.rejects(lifecycle.withdraw(row.id, partner.id, undefined, company.id), /pre-confirmation/);
      await assert.rejects(lifecycle.confirm(row.id, admin.id), /already confirmed/);
      await assert.rejects(lifecycle.reject(row.id, admin.id, "Legacy confirmed state must not use initial reject"), /submitted/);
      await assert.rejects(lifecycle.requestChanges(row.id, admin.id, "Legacy confirmed state must not become a draft", ["GUESTS"]), /submitted/);
      await db.booking.update({ where: { id: row.id }, data: { approvalStatus: "WITHDRAWN" } });
      await db.capacityReservation.update({ where: { bookingId: row.id }, data: { status: "RELEASED" } });
      await assert.rejects(amendments.decide(row.id, proposal.id, admin.id, false, "Reject an obsolete withdrawn booking amendment"), /active confirmed/);
      assert.equal((await saved(row.id)).approvalStatus, "WITHDRAWN");
      assert.equal((await saved(row.id)).capacityReservation!.status, "RELEASED");
    });

    await t.test("documents, valid review and waiver remain editable before the tour time slot during amendment review", async () => {
      const row = await confirmed(tour.id, null), proposal = await request(row);
      assert.equal((await documents.context(row.id, company.id)).canEdit, true);
      const file = await documents.upload({ bookingId: row.id, scopePartnerCompanyId: company.id, actorId: partner.id,
        code: "PASS", passengerOrdinal: null, fileName: "synthetic-passport.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.7\n") });
      await documents.remove(row.id, file.id, company.id, partner.id);
      assert.equal((await documents.list(row.id, company.id)).length, 0);
      const replacement = await documents.upload({ bookingId: row.id, scopePartnerCompanyId: company.id, actorId: partner.id,
        code: "PASS", passengerOrdinal: null, fileName: "replacement-passport.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.7\n") });
      // Legacy pending uploads still use the existing Admin review operation.
      await db.bookingDocument.update({ where: { id: replacement.id }, data: { reviewStatus: "PENDING" } });
      await documents.review(row.id, replacement.id, admin.id, "APPROVE_UPLOAD", "Approve this valid replacement passport document");
      await requirements.waive(row.id, "room-number", admin.id, "Hotel will allocate this room at check-in");
      assert.equal((await saved(row.id)).version, row.version);
      await amendments.decide(row.id, proposal.id, admin.id, true, "Approve room assignment after document review");
      const past = await confirmed();
      await db.booking.update({ where: { id: past.id }, data: { serviceStartsAt: new Date(Date.now() - 1000) } });
      assert.equal((await documents.context(past.id, company.id)).canEdit, false);
      await assert.rejects(requirements.waive(past.id, "room-number", admin.id, "No post-tour time slot waiver should be allowed"), /stop when the tour time slot starts/);
    });

    await t.test("real version conflicts and Partner scope are still enforced", async () => {
      const row = await confirmed(), proposal = await request(row);
      await assert.rejects(amendments.history(row.id, other.id), /not found/);
      await assert.rejects(amendments.request(row.id, other.id, row.version, { roomNumber: "303" }, partner.id, "Wrong company cannot request this change"), /not found/);
      await db.booking.update({ where: { id: row.id }, data: { version: { increment: 1 }, leadGuestName: "Concurrent valid correction" } });
      await assert.rejects(amendments.decide(row.id, proposal.id, admin.id, true, "Do not bypass a genuine booking version change"), /changed/);
      assert.equal((await saved(row.id)).roomNumber, "101");
      await amendments.decide(row.id, proposal.id, admin.id, false, "Reject the proposal after a real conflict");
      assert.equal((await saved(row.id)).leadGuestName, "Concurrent valid correction");
    });

    await t.test("last-seat rejection rolls back proposed counts, commercial revisions and reallocation", async () => {
      const limited = await product("LIMITED");
      await db.productDateOverride.create({ data: { productId: limited.id, serviceDate, state: "OPEN", capacityLimit: 2 } });
      const row = await confirmed(limited.id), original = await snapshot(row.id);
      const proposal = await amendments.request(row.id, company.id, row.version, { adultCount: 3 }, partner.id, "Add an adult to the fully occupied tour time slot");
      await assert.rejects(amendments.decide(row.id, proposal.id, admin.id, true, "Attempt to exceed the dated capacity limit"), /capacity|available|full/i);
      const value = await saved(row.id);
      assert.equal(value.adultCount, 2); assert.equal(value.version, row.version);
      assert.equal(value.capacityReservation!.status, "CONFIRMED"); assert.equal(value.capacityReservation!.units, 2);
      assert.equal(await db.bookingCommercialRevision.count({ where: { bookingId: row.id } }), 0);
      assert.equal(await snapshot(row.id), original);
      assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } })).status, "PENDING");
      await db.productDateOverride.update({ where: { productId_serviceDate: { productId: limited.id, serviceDate } }, data: { capacityLimit: 3 } });
      await amendments.decide(row.id, proposal.id, admin.id, true, "Retry after Admin made the third seat available");
      const retried = await saved(row.id);
      assert.equal(retried.adultCount, 3); assert.equal(retried.capacityReservation!.units, 3);
      assert.equal(retried.capacityReservation!.status, "CONFIRMED"); assert.equal(retried.version, row.version + 1);
      assert.equal(await snapshot(row.id), original);
    });

    for (const first of ["approve", "reject"] as const) await t.test(`controlled ${first}/other-decision race has one immutable decision`, async () => {
      const row = await confirmed(), proposal = await request(row);
      const approve = () => amendments.decide(row.id, proposal.id, admin.id, true, "Approve the proposed room assignment");
      const reject = () => amendments.decide(row.id, proposal.id, admin.id, false, "Reject the proposed room assignment");
      const results = await orderedRace(row.id, first === "approve" ? approve : reject, first === "approve" ? reject : approve);
      assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
      const failed = results.find((result) => result.status === "rejected")!;
      assert.ok(failed.status === "rejected" && failed.reason instanceof BookingAmendmentConflictError);
      const decision = await db.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } });
      assert.equal(decision.status, first === "approve" ? "APPLIED" : "REJECTED");
      assert.equal((await saved(row.id)).capacityReservation!.status, "CONFIRMED");
      assert.equal((await saved(row.id)).version, row.version + (decision.status === "APPLIED" ? 1 : 0));
    });

    for (const first of ["cancel", "reject"] as const) await t.test(`controlled cancellation/${first} order cannot resurrect released capacity`, async () => {
      const row = await confirmed(), proposal = await request(row);
      const cancel = (version = row.version) => exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel the remaining confirmed travelers", undefined, undefined, undefined, undefined, undefined, undefined, undefined, version);
      const reject = () => amendments.decide(row.id, proposal.id, admin.id, false, "Reject the requested room assignment");
      await orderedRace(row.id, first === "cancel" ? cancel : reject, first === "cancel" ? reject : cancel);
      if ((await saved(row.id)).exceptionStatus === "NONE") await cancel((await saved(row.id)).version);
      const value = await saved(row.id);
      assert.equal(value.exceptionStatus, "CANCELLED"); assert.equal(value.capacityReservation!.status, "RELEASED");
      assert.equal(value.approvalStatus, "CONFIRMED");
      assert.ok(["INVALIDATED", "REJECTED"].includes((await db.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } })).status));
      await assert.rejects(amendments.decide(row.id, proposal.id, admin.id, false, "An obsolete rejection must not revive this booking"), /no longer pending/);
    });

    for (const first of ["cancel", "approve"] as const) await t.test(`controlled cancellation/${first} order keeps capacity consistent`, async () => {
      const row = await confirmed(), proposal = await request(row);
      const cancel = (version = row.version) => exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel the remaining confirmed travelers", undefined, undefined, undefined, undefined, undefined, undefined, undefined, version);
      const approve = () => amendments.decide(row.id, proposal.id, admin.id, true, "Approve the proposed room assignment");
      await orderedRace(row.id, first === "cancel" ? cancel : approve, first === "cancel" ? approve : cancel);
      if ((await saved(row.id)).exceptionStatus === "NONE") await cancel((await saved(row.id)).version);
      const value = await saved(row.id);
      assert.equal(value.exceptionStatus, "CANCELLED"); assert.equal(value.capacityReservation!.status, "RELEASED");
      assert.equal(value.approvalStatus, "CONFIRMED");
      const decision = await db.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } });
      assert.equal(decision.status, first === "approve" ? "APPLIED" : "INVALIDATED");
    });

    await t.test("pre-confirmation withdrawal remains available and releases only its initial hold", async () => {
      const row = await db.booking.create({ data: { partnerCompanyId: company.id, productId: tour.id, serviceDate,
        approvalStatus: "SUBMITTED", createdByUserId: partner.id, updatedByUserId: partner.id,
        capacityReservation: { create: { productId: tour.id, serviceDate, capacityMode: "UNLIMITED", units: 2, status: "HELD" } } } });
      await lifecycle.withdraw(row.id, partner.id, "Withdraw the original unconfirmed request", company.id);
      assert.equal((await saved(row.id)).approvalStatus, "WITHDRAWN");
      assert.equal((await saved(row.id)).capacityReservation!.status, "RELEASED");
      assert.equal(await db.bookingCommercialSnapshot.count({ where: { bookingId: row.id } }), 0);
    });

    await t.test("existing nonempty finance history is unchanged by request, review, rejection and approval", async () => {
      const row = await confirmed(), original = await snapshot(row.id);
      const method = await db.paymentMethod.create({ data: { code: `${tag}_CASH`.slice(0, 50), name: "Synthetic cash", forCustomerCollection: true, createdByUserId: admin.id } });
      await db.booking.update({ where: { id: row.id }, data: { customerCurrencyCode: "USD" } });
      await db.bookingCustomerCollection.create({ data: { bookingId: row.id, collector: "PARTNER", kind: "PAYMENT", signedAmount: "50",
        currencyCode: "USD", methodCode: method.code, occurredAt: new Date(), recordedByUserId: admin.id } });
      await db.ledgerEntry.create({ data: { bookingId: row.id, partnerCompanyId: company.id, currencyCode: "USD", signedAmount: "5",
        type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN", createdByUserId: admin.id, sourceEntityType: "DELIVERY1_FIXTURE",
        sourceEntityId: randomUUID(), idempotencyKey: randomUUID(), memo: "Synthetic existing immutable finance record" } });
      const history = async () => JSON.stringify({ collections: await db.bookingCustomerCollection.findMany({ where: { bookingId: row.id } }),
        ledger: await db.ledgerEntry.findMany({ where: { bookingId: row.id } }) });
      const before = await history(), rejected = await request(row);
      await amendments.decide(row.id, rejected.id, admin.id, false, "Keep the original operational booking details");
      const approved = await request(await saved(row.id));
      await amendments.decide(row.id, approved.id, admin.id, true, "Approve the reviewed operational booking detail");
      assert.equal(await history(), before); assert.equal(await snapshot(row.id), original);
    });

    await t.test("cancellation for non-attendance and Admin tour time slot cancellation close pending amendments", async () => {
      const row = await confirmed(), proposal = await request(row);
      await exceptions.request(row.id, null, "CANCELLATION", admin.id, "Synthetic non-attendance cancellation when the tour time slot starts", undefined, row.serviceStartsAt!, undefined, undefined, undefined, undefined, undefined, row.version);
      assert.equal((await saved(row.id)).exceptionStatus, "CANCELLED");
      assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } })).status, "INVALIDATED");
      assert.equal(await db.$transaction((tx) => completeBookingOperation(tx, row.id, row.serviceEndsAt!, null)), false);
      const isolatedTour = await product("DEPARTURE"), next = await confirmed(isolatedTour.id), nextProposal = await request(next);
      const { ProductDepartureOperationsService } = await import("../catalog/product-departure-operations.service.js");
      await new ProductDepartureOperationsService().cancelDeparture(isolatedTour.id, serviceDate.toISOString().slice(0, 10), null,
        "Admin cancelled this synthetic tour time slot", admin.id);
      assert.equal((await saved(next.id)).exceptionStatus, "CANCELLED"); assert.equal((await saved(next.id)).capacityReservation!.status, "RELEASED");
      assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: nextProposal.id } })).status, "INVALIDATED");
      assert.equal(await db.$transaction((tx) => completeBookingOperation(tx, next.id, next.serviceEndsAt!, null)), false);
    });

    await t.test("duplicate requests and approvals serialize without duplicate decisions or allocations", async () => {
      const row = await confirmed();
      const requests = await orderedRace(row.id, () => request(row), () => request(row));
      assert.equal(requests.filter((result) => result.status === "fulfilled").length, 1);
      assert.equal(await db.bookingAmendment.count({ where: { bookingId: row.id, status: "PENDING" } }), 1);
      const proposal = await db.bookingAmendment.findFirstOrThrow({ where: { bookingId: row.id, status: "PENDING" } });
      const approve = () => amendments.decide(row.id, proposal.id, admin.id, true, "Approve the proposed room assignment once");
      const results = await orderedRace(row.id, approve, approve);
      assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
      assert.equal((await saved(row.id)).version, row.version + 1);
      assert.equal((await saved(row.id)).capacityReservation!.units, 2);
    });

    await t.test("pending cancellation freezes all detail and document mutations for both scopes without changing coverage or finance", async () => {
      await assert.rejects(corrections.correct(randomUUID(), 0, { notes: "Missing booking" }, admin.id, "Missing booking must retain its not found contract"), BookingAdminCorrectionNotFoundError);
      const row = await confirmed(tour.id, null), original = await snapshot(row.id);
      const file = await documents.upload(fileInput(row.id));
      const cancellation = await pendingCancellation(row);
      const before = JSON.stringify(await saved(row.id)), storageCount = files.size;
      for (const scope of [null, company.id]) {
        assert.equal((await requirements.context(row.id, scope)).canEdit, false);
        assert.equal((await documents.context(row.id, scope)).canEdit, false);
        await assert.rejects(documents.upload(fileInput(row.id, scope, scope ? partner.id : admin.id)), /read-only/);
        await assert.rejects(documents.remove(row.id, file.id, scope, scope ? partner.id : admin.id), /read-only/);
        await assert.rejects(amendments.apply(row.id, row.version, { roomNumber: "902" }, scope ? partner.id : admin.id,
          "Booking edits must wait for cancellation", undefined, undefined, scope), /pending cancellation/);
        assert.equal((await documents.list(row.id, scope))[0]!.id, file.id);
        assert.equal((await lifecycle.detail(row.id, scope)).exceptionCase!.id, cancellation.id);
      }
      await assert.rejects(request(row), /pending cancellation/);
      await assert.rejects(corrections.correct(row.id, row.version, { notes: "Forbidden pending edit" }, admin.id, "Admin must wait for cancellation review"), /read-only/);
      await assert.rejects(pickups.assign(row.id, admin.id, { expectedVersion: row.version, pickupLocalTime: "08:00", pickupPartnerNote: null,
        pickupInternalNote: null, reason: "Pickup must wait for cancellation review" }), /read-only/);
      await assert.rejects(requirements.waive(row.id, "room-number", admin.id, "Waiver must wait for cancellation review"), /pending cancellation/);
      await assert.rejects(documents.review(row.id, file.id, admin.id, "REJECT_UPLOAD", "Review must wait for cancellation request"), /read-only/);
      assert.equal(JSON.stringify(await saved(row.id)), before);
      assert.equal(await snapshot(row.id), original); assert.equal(files.size, storageCount);
      assert.equal(await db.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
      assert.equal((await saved(row.id)).capacityReservation!.status, "CONFIRMED");
    });

    for (const role of ["Partner", "Admin"]) await t.test(`${role} can withdraw a pending cancellation and restore permitted edits without releasing capacity`, async () => {
      const row = await confirmed(), original = await snapshot(row.id);
      const cancellation = await pendingCancellation(row);
      const withdrawn = await exceptions.withdraw(row.id, role === "Partner" ? company.id : null,
        role === "Partner" ? partner.id : admin.id, "The guests will keep their confirmed booking", { caseId: cancellation.id, expectedVersion: row.version });
      assert.equal(withdrawn.status, "REJECTED"); assert.equal((withdrawn.decisionDetails as { withdrawn: boolean }).withdrawn, true);
      assert.equal((await saved(row.id)).exceptionStatus, "NONE"); assert.equal((await saved(row.id)).version, row.version);
      assert.equal((await saved(row.id)).capacityReservation!.status, "CONFIRMED");
      for (const scope of [null, company.id]) assert.equal((await documents.context(row.id, scope)).canEdit, true);
      await documents.upload(fileInput(row.id));
      const edit = await amendments.request(row.id, company.id, row.version, { roomNumber: "303" }, partner.id, "Edit proposed after cancellation withdrawal");
      assert.notEqual((await saved(row.id)).roomNumber, "303");
      await amendments.decide(row.id, edit.id, admin.id, true, "Admin approves the proposed room correction");
      assert.equal((await saved(row.id)).roomNumber, "303"); assert.equal(await snapshot(row.id), original);
      assert.equal(await db.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
      assert.equal(await db.bookingExceptionCase.count({ where: { bookingId: row.id, status: "PENDING" } }), 0);
      await assert.rejects(exceptions.withdraw(row.id, null, admin.id), /no pending cancellation/);
      assert.equal(await db.administrativeAuditEvent.count({ where: { entityId: row.id, action: "CANCELLATION_REQUEST_WITHDRAWN", detail: { contains: cancellation.id } } }), 1);
    });

    await t.test("rejected cancellation unlocks edits while approved full cancellation remains read-only and cannot be withdrawn", async () => {
      const rejected = await confirmed(); await pendingCancellation(rejected);
      await exceptions.decide(rejected.id, admin.id, "REJECT", "The guests decided to keep this booking", null, undefined, await reviewException(rejected.id));
      assert.equal((await requirements.context(rejected.id, company.id)).canEdit, true);
      await corrections.correct(rejected.id, rejected.version, { notes: "Allowed after cancellation rejection" }, admin.id, "Correct the booking after cancellation rejection");
      const row = await confirmed(tour.id, null), original = await snapshot(row.id);
      const file = await documents.upload(fileInput(row.id)); await pendingCancellation(row);
      await exceptions.decide(row.id, admin.id, "WAIVE", "Approve full cancellation and waive the fee", null, undefined, await reviewException(row.id));
      const closed = await saved(row.id), before = JSON.stringify(closed);
      assert.equal(closed.exceptionStatus, "CANCELLED"); assert.equal(closed.capacityReservation!.status, "RELEASED");
      for (const scope of [null, company.id]) {
        assert.equal((await documents.context(row.id, scope)).canEdit, false);
        assert.equal((await requirements.context(row.id, scope)).canEdit, false);
        await assert.rejects(documents.upload(fileInput(row.id, scope)), /editable/);
        await assert.rejects(documents.remove(row.id, file.id, scope, admin.id), /editable/);
        await assert.rejects(exceptions.withdraw(row.id, scope, scope ? partner.id : admin.id), /Approved cancellations are closed/);
        await assert.rejects(amendments.apply(row.id, closed.version, { roomNumber: "777" }, admin.id, "Cancelled bookings must remain read only", undefined, undefined, scope), /edits stop/);
      }
      await assert.rejects(corrections.correct(row.id, closed.version, { notes: "Blocked closed edit" }, admin.id, "Cancelled bookings must remain read only"), /closed/);
      await assert.rejects(requirements.waive(row.id, "room-number", admin.id, "Cancelled bookings must remain read only"), /closed/);
      assert.equal(JSON.stringify(await saved(row.id)), before); assert.equal(await snapshot(row.id), original);
      assert.equal((await documents.list(row.id, company.id))[0]!.id, file.id);
    });

    await t.test("approved partial cancellation retains the remaining active travelers and normal detail edit rules", async () => {
      const row = await confirmed(); await pendingCancellation(row, { adultCount: 1, childCount: 0, infantCount: 0 });
      await exceptions.decide(row.id, admin.id, "WAIVE", "Approve one traveler cancellation only", null, undefined, await reviewException(row.id));
      const remaining = await saved(row.id);
      assert.equal(remaining.exceptionStatus, "NONE"); assert.equal(remaining.adultCount, 1);
      assert.equal(remaining.capacityReservation!.status, "CONFIRMED"); assert.equal(remaining.capacityReservation!.units, 1);
      assert.equal((await documents.context(row.id, company.id)).canEdit, true);
      await corrections.correct(row.id, remaining.version, { notes: "Remaining guest still travels" }, admin.id, "Update details for the remaining traveler");
    });

    await t.test("cancellation and stale admin/document edits serialize on the booking row and roll back blocked changes", async () => {
      for (const editKind of ["correction", "upload", "waiver", "pickup", "remove", "review"]) {
        const row = await confirmed(tour.id, null);
        const file = ["remove", "review"].includes(editKind) ? await documents.upload(fileInput(row.id)) : null;
        const storageCount = files.size;
        const edit = editKind === "correction" ? () => corrections.correct(row.id, row.version, { notes: "Must not persist" }, admin.id, "Concurrent correction must wait for cancellation") :
          editKind === "upload" ? () => documents.upload(fileInput(row.id)) :
          editKind === "waiver" ? () => requirements.waive(row.id, "room-number", admin.id, "Concurrent waiver must wait for cancellation") :
          editKind === "remove" ? () => documents.remove(row.id, file!.id, company.id, partner.id) :
          editKind === "review" ? () => documents.review(row.id, file!.id, admin.id, "REJECT_UPLOAD", "Concurrent review must wait for cancellation") :
          () => pickups.assign(row.id, admin.id, { expectedVersion: row.version, pickupLocalTime: "08:00", pickupPartnerNote: null, pickupInternalNote: null, reason: "Concurrent pickup must wait for cancellation" });
        const results = await orderedRace(row.id, () => pendingCancellation(row), edit);
        assert.equal(results[0]!.status, "fulfilled", editKind); assert.equal(results[1]!.status, "rejected", editKind);
        assert.equal((await saved(row.id)).notes, null); assert.equal((await saved(row.id)).version, row.version);
        assert.equal(await db.bookingDocument.count({ where: { bookingId: row.id, deletedAt: null, reviewStatus: "APPROVED" } }), file ? 1 : 0);
        assert.equal(files.size, storageCount);
        assert.equal(await db.bookingRequirementWaiver.count({ where: { bookingId: row.id } }), 0);
        assert.equal(await db.bookingPickupAssignmentEvent.count({ where: { bookingId: row.id } }), 0);
      }
    });

    for (const withdrawFirst of [true, false]) await t.test(`withdrawal and approval race: ${withdrawFirst ? "withdrawal" : "approval"} first yields one decision`, async () => {
      const row = await confirmed(); await pendingCancellation(row);
      const reviewed = await reviewException(row.id);
      const withdraw = () => exceptions.withdraw(row.id, company.id, partner.id, "Guests request to keep the booking instead", reviewed);
      const approve = () => exceptions.decide(row.id, admin.id, "WAIVE", "Approve this cancellation once only", null, undefined, reviewed);
      const results = await orderedRace(row.id, withdrawFirst ? withdraw : approve, withdrawFirst ? approve : withdraw);
      assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
      const current = await saved(row.id);
      assert.equal(current.exceptionStatus, withdrawFirst ? "NONE" : "CANCELLED");
      assert.equal(current.capacityReservation!.status, withdrawFirst ? "CONFIRMED" : "RELEASED");
      assert.equal(await db.bookingExceptionCase.count({ where: { bookingId: row.id, status: "PENDING" } }), 0);
    });

    await t.test("late cancellation keeps confirmed coverage pending an Admin decision", async () => {
      const row = await confirmed(), proposal = await request(row);
      const at = new Date(row.serviceStartsAt!.getTime() - 3600000);
      await assert.rejects(exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "", undefined, at, undefined, undefined, undefined, undefined, undefined, row.version), /Explain/);
      const cancellation = await exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Late cancellation due to guest illness", undefined, at, undefined, undefined, undefined, undefined, undefined, row.version);
      assert.equal(cancellation.status, "PENDING"); assert.equal((await saved(row.id)).capacityReservation!.status, "CONFIRMED");
      await assert.rejects(amendments.decide(row.id, proposal.id, admin.id, true, "Amendment must wait for pending cancellation"), /pending cancellation/);
      await exceptions.decide(row.id, admin.id, "WAIVE", "Admin waived the late cancellation fee", null, undefined, await reviewException(row.id));
      assert.equal((await saved(row.id)).exceptionStatus, "CANCELLED");
      assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } })).status, "INVALIDATED");
    });

    await t.test("legacy frozen-end completion with missing requirements closes the proposal without touching finance or capacity", async () => {
      const row = await confirmed(tour.id, null), proposal = await request(row), original = await snapshot(row.id);
      const at = row.serviceEndsAt!;
      await db.booking.update({ where: { id: row.id }, data: { documentCancellationEnabled: false } });
      assert.equal(await db.$transaction((tx) => completeBookingOperation(tx, row.id, at, null)), true);
      const value = await saved(row.id), closed = await db.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } });
      assert.equal(value.completionStatus, "COMPLETED"); assert.equal(value.readinessStatus, "NOT_READY");
      assert.ok(Array.isArray(value.missingRequirements) && value.missingRequirements.length >= 1);
      assert.equal(value.capacityReservation!.status, "CONFIRMED"); assert.equal(closed.status, "INVALIDATED"); assert.equal(closed.decidedById, null);
      assert.equal(await snapshot(row.id), original); assert.equal(await db.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
      assert.equal(await db.$transaction((tx) => completeBookingOperation(tx, row.id, at, null)), false);
      for (const actor of [admin, partner]) assert.equal(await db.notification.count({ where: { recipientUserId: actor.id, title: "Tour completed with missing details", deepLink: { contains: row.id } } }), 1);
      assert.equal((await lifecycle.list(null, 0, 200, true)).some((item) => item.id === row.id), false);
      await assert.rejects(amendments.decide(row.id, proposal.id, admin.id, true, "Completed proposal cannot be applied"), /no longer pending/);
    });

    await t.test("original snapshots, submitted proposals and final invalidations remain immutable", async () => {
      const row = await confirmed(), proposal = await request(row), original = await snapshot(row.id);
      await assert.rejects(db.bookingAmendment.update({ where: { id: proposal.id }, data: { proposedFields: { roomNumber: "999" } } }), /immutable/);
      await assert.rejects(db.bookingCommercialSnapshot.update({ where: { bookingId: row.id }, data: { settlementAmount: "0.00" } }), /immutable/i);
      await db.$transaction((tx) => completeBookingOperation(tx, row.id, row.serviceEndsAt!, null));
      await assert.rejects(db.bookingAmendment.update({ where: { id: proposal.id }, data: { decisionReason: "Rewrite a previously finalized amendment decision" } }), /immutable/);
      assert.equal(await snapshot(row.id), original);
    });

    await t.test("integrity diagnosis is enforced read-only and detects simulated legacy inconsistency", async () => {
      const row = await confirmed();
      await db.capacityReservation.update({ where: { bookingId: row.id }, data: { status: "RELEASED" } });
      const report = await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY"); return inspectBookingLifecycle(tx);
      }, { isolationLevel: "RepeatableRead", timeout: 15000 });
      assert.ok(report.findings.some((item) => item.bookingId === row.id && item.kind === "FUTURE_CONFIRMED_WITHOUT_CONFIRMED_CAPACITY"));
      await assert.rejects(db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY"); await tx.booking.update({ where: { id: row.id }, data: { notes: "Must never be written" } });
      }), /read.only/i);
      assert.equal((await saved(row.id)).notes, null);
      await assert.rejects(request(row), /capacity is inconsistent/);
    });
  } finally {
    await db.product.updateMany({ where: { id: { in: products } }, data: { status: "UNPUBLISHED" } });
    await db.productCategory.update({ where: { id: category.id }, data: { isActive: false } });
    await db.$disconnect();
  }
});
