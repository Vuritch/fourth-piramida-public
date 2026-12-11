import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));

test("confirmed amendments preserve sealed identities and retired rules remain usable by frozen bookings", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingAmendmentService, bookingAmendmentFields } = await import("./booking-amendment.service.js");
  const { protectBookingPassengers, normalizeBookingPassengers } = await import("./booking-passengers.js");
  const { ProductDocumentRequirementService } = await import("../catalog/product-document-requirements.service.js");
  const { BookingDocumentService } = await import("./booking-document.service.js");
  const { BookingRequirementsService } = await import("./booking-requirements.service.js");
  const tag = `PRESERVE_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const partner = await database.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const other = await database.partnerCompany.create({ data: { legalName: `${tag} other`, status: "ACTIVE" } });
  const admin = await database.user.create({ data: { name: "Preservation admin", email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const operator = await database.user.create({ data: { name: "Preservation partner", email: `${tag}-partner@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  const category = await database.productCategory.create({ data: { name: tag, code: tag } });
  const product = await database.product.create({ data: { code: tag, name: tag, categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_PERSON", durationMinutes: 120, status: "PUBLISHED",
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: null, weekdays: [0, 1, 2, 3, 4, 5, 6] } },
    basePrices: { create: [{ chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "50.00", createdByUserId: admin.id }] },
    ageBands: { create: { code: "CHILD", minAgeYears: 6, maxAgeYears: 11 } },
  } });
  const lifecycle = new BookingLifecycleService(), amendments = new BookingAmendmentService();
  const rules = new ProductDocumentRequirementService(), readiness = new BookingRequirementsService();
  const files = new Map<string, Buffer>();
  const documents = new BookingDocumentService({ put: async (key, bytes) => { files.set(key, bytes); },
    get: async (key) => files.get(key)!, remove: async (key) => { files.delete(key); } });
  async function confirmed(adultCount = 1, childCount = 0) {
    const serviceDate = new Date(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    const booking = await database.booking.create({ data: { productId: product.id, partnerCompanyId: partner.id,
      serviceDate, adultCount, childCount, businessRulesVersion: 2, approvalStatus: "SUBMITTED", pickupHotelName: "Fixture hotel", roomNumber: "405",
      passengers: childCount ? [{ ordinal: adultCount, ageYears: 8 }] : [], leadGuestName: "Fixture leader", leadGuestPhone: "+201000000000",
      settlementCurrencyCode: "USD", requestedCapacityUnits: 1, createdByUserId: operator.id, updatedByUserId: operator.id,
      capacityReservation: { create: { productId: product.id, serviceDate, capacityMode: "UNLIMITED", units: adultCount + childCount, status: "HELD" } },
    } });
    return (await lifecycle.confirm(booking.id, admin.id)).booking;
  }
  try {
    const booking = await confirmed(2, 1);
    const sealed = protectBookingPassengers([0, 1, 2].map((ordinal) => ({ ordinal, name: `Traveler ${ordinal}`, nationality: "EG",
      birthDate: ordinal === 2 ? "2018-01-01" : "1990-01-01", identityNumber: `FIXTURE-ID-${ordinal}`, identityExpiry: "2035-01-01",
      ...(ordinal === 2 ? { ageYears: 8 } : {}),
    })));
    await database.booking.update({ where: { id: booking.id }, data: { passengers: sealed } });
    const originalSnapshot = JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: booking.id } }));
    assert.equal(bookingAmendmentFields.safeParse({ passengers: [{ ordinal: 0, nationality: "CHANGED" }] }).success, false);
    await assert.rejects(amendments.apply(booking.id, booking.version, { passengers: [{ ordinal: 0, name: "Wrong tenant" }] }, operator.id, undefined, undefined, undefined, other.id), /not found/);
    const edit = { passengers: [{ ordinal: 0, name: "Corrected label" }, { ordinal: 2, ageYears: 9 }] };
    const preview = await amendments.preview(booking.id, partner.id, booking.version, edit);
    const proposed = await amendments.request(booking.id, partner.id, booking.version, edit, operator.id, "Correct the traveler label and age", preview.previewToken);
    const impact = await amendments.impact(booking.id, proposed.id);
    await amendments.decide(booking.id, proposed.id, admin.id, true, "Approve the reviewed traveler label and age", impact.previewToken);
    let saved = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
    const retained = saved.passengers as typeof sealed;
    assert.equal(retained[0]?.name, "Corrected label");
    for (const original of sealed) for (const field of ["nationality", "birthDate", "identityNumber", "identityExpiry"] as const) {
      assert.equal(retained[original.ordinal]?.[field], original[field]);
    }
    await assert.rejects(amendments.apply(booking.id, booking.version, { roomNumber: "Old version" }, operator.id, undefined, undefined, undefined, partner.id), /changed/);
    const roomRequest = await amendments.request(booking.id, partner.id, saved.version, { roomNumber: "901" }, operator.id, "Correct the assigned guest room");
    const roomImpact = await amendments.impact(booking.id, roomRequest.id);
    await amendments.decide(booking.id, roomRequest.id, admin.id, true, "Approve the reviewed guest room correction", roomImpact.previewToken);
    saved = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.deepEqual(saved.passengers, retained);
    await amendments.apply(booking.id, saved.version, { adultCount: 3 }, admin.id, "Add an adult while retaining the existing child");
    saved = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
    const normalized = normalizeBookingPassengers(saved.passengers);
    assert.equal(normalized.find((p) => p.ordinal === 3)?.identityNumber, "FIXTURE-ID-2");
    assert.equal(normalized.find((p) => p.ordinal === 3)?.ageYears, 9);
    assert.equal(normalized.find((p) => p.ordinal === 2)?.identityNumber, undefined);
    assert.equal(JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: booking.id } })), originalSnapshot);
    assert.equal(await database.ledgerEntry.count({ where: { bookingId: booking.id } }), 0);

    const definition = await database.productDocumentRequirement.create({ data: { productId: product.id, code: "PASSPORT", title: "Passport",
      scope: "BOOKING", isRequired: true, allowedMimeTypes: ["application/pdf"], maxSizeBytes: 100000 } });
    const uploadedBooking = await confirmed(), awaitingBooking = await confirmed();
    const frozen = JSON.stringify(await database.bookingCommercialSnapshot.findMany({ where: { bookingId: { in: [uploadedBooking.id, awaitingBooking.id] } }, orderBy: { bookingId: "asc" } }));
    const upload = (bookingId: string) => documents.upload({ bookingId, scopePartnerCompanyId: partner.id, actorId: operator.id,
      code: "PASSPORT", passengerOrdinal: null, fileName: "synthetic-passport.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.7\n") });
    const document = await upload(uploadedBooking.id);
    await rules.replace(product.id, []);
    assert.equal((await database.productDocumentRequirement.findUniqueOrThrow({ where: { id: definition.id } })).isActive, false);
    assert.equal((await database.bookingDocument.findUniqueOrThrow({ where: { id: document.id } })).requirementId, definition.id);
    assert.equal((await documents.context(awaitingBooking.id, partner.id)).requirements[0]?.code, "PASSPORT");
    assert.equal((await documents.missingRequired(awaitingBooking.id, partner.id))[0]?.code, "PASSPORT");
    assert.equal((await upload(awaitingBooking.id)).requirementId, definition.id);
    assert.equal((await readiness.contextInTransaction(database, awaitingBooking.id, partner.id)).missing.filter((item) => item.kind === "DOCUMENT").length, 0);
    assert.equal(JSON.stringify(await database.bookingCommercialSnapshot.findMany({ where: { bookingId: { in: [uploadedBooking.id, awaitingBooking.id] } }, orderBy: { bookingId: "asc" } })), frozen);
    await database.product.update({ where: { id: product.id }, data: { status: "PUBLISHED" } });
    const futureBooking = await confirmed();
    assert.equal((await documents.context(futureBooking.id, partner.id)).requirements.length, 0);
    const restored = await rules.replace(product.id, [{ code: "PASSPORT", title: "Future passport", scope: "BOOKING", isRequired: true,
      allowMultiple: false, allowedMimeTypes: ["application/pdf"], maxSizeBytes: 100000, visibility: "PARTNER_AND_PLATFORM", isActive: true, sortOrder: 0 }]);
    assert.equal(restored.find((item) => item.code === "PASSPORT")?.id, definition.id);
    assert.equal((await documents.context(awaitingBooking.id, partner.id)).requirements[0]?.title, "Passport");
  } finally {
    await database.product.update({ where: { id: product.id }, data: { status: "UNPUBLISHED" } });
    await database.$disconnect();
  }
});
