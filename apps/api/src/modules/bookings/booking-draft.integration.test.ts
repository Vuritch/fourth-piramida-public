import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { rm } from "node:fs/promises";
import { resolve, sep } from "node:path";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const schemaName = testDatabaseUrl ? new URL(testDatabaseUrl).searchParams.get("schema") : null;
const isolatedSchema = Boolean(schemaName && /^fp_test_[a-z0-9_]+$/.test(schemaName));

test("booking drafts use real tenant sessions, optimistic versions, and unified official references", {
  skip: !isolatedSchema,
}, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;
  const storageParent = resolve(process.cwd(), ".local");
  const storageRoot = resolve(storageParent, `booking-documents-${randomUUID()}`);
  if (!storageRoot.startsWith(`${storageParent}${sep}`)) throw new Error("Unsafe test document storage path.");
  process.env["DOCUMENT_LOCAL_DIR"] = storageRoot;
  const { database } = await import("../../database.js");
  const { auth } = await import("../../auth.js");
  const { createApp } = await import("../../app.js");
  const suffix = randomUUID().replaceAll("-", "");
  const password = "test-only-password-12345";
  const passwordHash = await (await auth.$context).password.hash(password);
  const server = createServer(createApp());
  const partnerIds: string[] = [];
  const userIds: string[] = [];
  let productId: string | undefined;
  let categoryId: string | undefined;

  try {
    const partnerA = await database.partnerCompany.create({ data: { legalName: `Draft A ${suffix}`, status: "ACTIVE" } });
    const partnerB = await database.partnerCompany.create({ data: { legalName: `Draft B ${suffix}`, status: "ACTIVE" } });
    partnerIds.push(partnerA.id, partnerB.id);
    async function makeUser(role: "PARTNER_ADMIN" | "PLATFORM_ADMIN", companyId: string | null, prefix: string) {
      const user = await database.user.create({
        data: { name: `${prefix} draft user`, email: `${prefix}-${suffix}@example.invalid`, role,
          emailVerified: true, partnerCompanyId: companyId },
      });
      userIds.push(user.id);
      await database.account.create({
        data: { accountId: user.id, providerId: "credential", userId: user.id, password: passwordHash },
      });
      return user;
    }
    const userA = await makeUser("PARTNER_ADMIN", partnerA.id, "a");
    const userB = await makeUser("PARTNER_ADMIN", partnerB.id, "b");
    const platformUser = await makeUser("PLATFORM_ADMIN", null, "platform");
    const category = await database.productCategory.create({
      data: { code: `DRAFT_${suffix.toUpperCase()}`, name: "Booking draft test" },
    });
    categoryId = category.id;
    const product = await database.product.create({
      data: { code: `DRAFT_${suffix.toUpperCase()}`, name: "Draft product", categoryId,
        serviceLocation: "Cairo", bookingUnit: "PER_GROUP", status: "DRAFT" },
    });
    productId = product.id;
    await database.productAvailabilityPolicy.create({
      data: { productId, serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00",
        capacityMode: "UNLIMITED", defaultCapacity: null },
    });
    await database.productDateOverride.create({
      data: { productId, serviceDate: new Date("2099-11-01T00:00:00Z"), state: "OPEN", capacityLimit: 10 },
    });
    await database.productOperatingSeason.create({
      data: { productId, startDate: new Date("2099-01-01T00:00:00Z"),
        endDate: new Date("2099-12-31T00:00:00Z"), weekdays: [0, 1, 2, 3, 4, 5, 6] },
    });

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function signIn(email: string): Promise<string> {
      const response = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
        method: "POST", headers: { "content-type": "application/json", origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000" },
        body: JSON.stringify({ email, password }),
      });
      assert.equal(response.status, 200, await response.text());
      const cookie = response.headers.getSetCookie().find((item) => item.includes("session_token"));
      assert.ok(cookie);
      return cookie.split(";", 1)[0] ?? "";
    }
    const cookieA = await signIn(userA.email);
    const cookieB = await signIn(userB.email);
    const platformCookie = await signIn(platformUser.email);

    const documentRules = [
      { code: "PASSPORT", title: "Passport image", scope: "PASSENGER", isRequired: true,
        allowMultiple: false, allowedMimeTypes: ["image/jpeg", "image/png"], maxSizeBytes: 5242880,
        visibility: "PARTNER_AND_PLATFORM", isActive: true, sortOrder: 0 },
      { code: "INTERNAL_FORM", title: "Internal form", scope: "BOOKING", isRequired: false,
        allowMultiple: true, allowedMimeTypes: ["application/pdf"], maxSizeBytes: 10485760,
        visibility: "PLATFORM_ONLY", isActive: true, sortOrder: 1 },
    ];
    const configureDocuments = await fetch(`${baseUrl}/api/platform/catalog/products/${productId}/document-requirements`, {
      method: "PUT", headers: { cookie: platformCookie, "content-type": "application/json" },
      body: JSON.stringify(documentRules),
    });
    assert.equal(configureDocuments.status, 200, await configureDocuments.text());
    await database.product.update({ where: { id: productId }, data: { status: "PUBLISHED" } });
    const configurePassengerFields = await fetch(`${baseUrl}/api/platform/catalog/products/${productId}/passenger-fields`, {
      method: "PUT", headers: { cookie: platformCookie, "content-type": "application/json" },
      body: JSON.stringify({ passengerNameMode: "OPTIONAL", nationalityMode: "OPTIONAL",
        birthDateMode: "DISABLED", identityNumberMode: "DISABLED", identityExpiryMode: "DISABLED",
        reason: "Collect optional name and nationality for dispatch" }),
    });
    assert.equal(configurePassengerFields.status, 200, await configurePassengerFields.text());
    const policyHistory = await fetch(`${baseUrl}/api/platform/catalog/products/${productId}/passenger-fields`,
      { headers: { cookie: platformCookie } });
    assert.equal((await policyHistory.json() as { data: { history: unknown[] } }).data.history.length, 1);
    const passengerPolicy = await fetch(`${baseUrl}/api/partner/bookings/products/${productId}/passenger-fields`,
      { headers: { cookie: cookieA } });
    assert.equal(passengerPolicy.status, 200);
    assert.equal((await passengerPolicy.json() as { data: { passengerNameMode: string } }).data.passengerNameMode, "OPTIONAL");
    const bookingAgeBands = await fetch(`${baseUrl}/api/partner/bookings/products/${productId}/age-bands`,
      { headers: { cookie: cookieA } });
    assert.equal(bookingAgeBands.status, 200);
    assert.deepEqual((await bookingAgeBands.json() as { data: unknown[] }).data, []);
    const forbiddenPolicyEdit = await fetch(`${baseUrl}/api/platform/catalog/products/${productId}/passenger-fields`, {
      method: "PUT", headers: { cookie: cookieA, "content-type": "application/json" }, body: JSON.stringify({}) });
    assert.equal(forbiddenPolicyEdit.status, 403);
    const publishedDocumentEdit = await fetch(`${baseUrl}/api/platform/catalog/products/${productId}/document-requirements`, {
      method: "PUT", headers: { cookie: platformCookie, "content-type": "application/json" },
      body: JSON.stringify(documentRules),
    });
    assert.equal(publishedDocumentEdit.status, 200, await publishedDocumentEdit.text());
    const partnerDocuments = await fetch(`${baseUrl}/api/partner/bookings/products/${productId}/document-requirements`, { headers: { cookie: cookieA } });
    assert.equal(partnerDocuments.status, 200);
    assert.deepEqual((await partnerDocuments.json() as { data: readonly { code: string }[] }).data.map((item) => item.code), ["PASSPORT"]);
    const platformDocuments = await fetch(`${baseUrl}/api/platform/bookings/products/${productId}/document-requirements`, { headers: { cookie: platformCookie } });
    assert.deepEqual((await platformDocuments.json() as { data: readonly { code: string }[] }).data.map((item) => item.code), ["PASSPORT", "INTERNAL_FORM"]);
    const forbiddenAdminDrafts = await fetch(`${baseUrl}/api/platform/bookings/drafts`, { headers: { cookie: cookieA } });
    assert.equal(forbiddenAdminDrafts.status, 403);
    const partnerCurrencies = await fetch(`${baseUrl}/api/partner/bookings/settlement-currencies`, { headers: { cookie: cookieA } });
    assert.equal(partnerCurrencies.status, 200);
    assert.deepEqual((await partnerCurrencies.json() as { data: readonly { code: string }[] }).data.map((item) => item.code), ["USD"]);
    const partnerWindow = await fetch(`${baseUrl}/api/partner/bookings/products/${productId}/window?date=2099-11-01`, { headers: { cookie: cookieA } });
    assert.equal(partnerWindow.status, 200);
    const partnerWindowBody = (await partnerWindow.json() as { data: Record<string, unknown> }).data;
    assert.equal(partnerWindowBody["state"], "OPEN");
    assert.equal(partnerWindowBody["capacityState"], "AVAILABLE");
    assert.equal("capacityLimit" in partnerWindowBody, false);
    assert.equal("held" in partnerWindowBody, false);
    assert.equal(partnerWindowBody["remaining"], 10);
    const platformWindow = await fetch(`${baseUrl}/api/platform/bookings/products/${productId}/window?date=2099-11-01&partnerCompanyId=${partnerA.id}`, { headers: { cookie: platformCookie } });
    assert.equal(platformWindow.status, 200);
    assert.equal((await platformWindow.json() as { data: { capacityLimit: number } }).data.capacityLimit, 10);
    const fields = {
      productId, serviceDate: "2099-11-01", departureLocalTime: null,
      adultCount: 2, childCount: 1, infantCount: 0,
      passengers: [{ ordinal: 0, name: "Test guest", nationality: "EG", birthDate: null,
        identityNumber: null, identityExpiry: null }],
      leadGuestName: "Test guest", leadGuestPhone: "+201000000000", leadGuestEmail: null,
      partnerReference: "EXT-123", notes: null,
      customerCurrencyCode: "EUR", customerSellingAmount: "140.00",
      settlementCurrencyCode: "USD",
      pickupHotelName: "Manually typed hotel", roomNumber: null,
    };
    const create = await fetch(`${baseUrl}/api/partner/bookings/drafts`, {
      method: "POST", headers: { cookie: cookieA, "content-type": "application/json" },
      body: JSON.stringify(fields),
    });
    assert.equal(create.status, 201, create.ok ? undefined : await create.text());
    const created = (await create.json() as { data: { id: string; version: number; partnerCompanyId: string; officialReference: string | null } }).data;
    assert.equal(created.partnerCompanyId, partnerA.id);
    assert.match(created.officialReference ?? "", /^FP-\d{4}-[1-9]\d*$/);
    assert.equal(created.version, 0);
    const creationAudit=await database.administrativeAuditEvent.findFirstOrThrow({where:{entityId:created.id,action:'BOOKING_CREATED'}});
    assert.equal(creationAudit.actorId, userIds.find(id=>id===creationAudit.actorId));
    assert.equal(JSON.parse(creationAudit.detail!).after.adultCount,2);
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: created.id } })).passengers instanceof Array, true);
    const ownPassengerRead = await fetch(`${baseUrl}/api/partner/bookings/drafts/${created.id}`, { headers: { cookie: cookieA } });
    const savedSlots = (await ownPassengerRead.json() as { data: { passengers: { name: string; identityNumber: string | null }[] } }).data.passengers;
    assert.equal(savedSlots[0]?.name, "Test guest"); assert.equal(savedSlots[0]?.identityNumber, null);
    const simple = await database.booking.findUniqueOrThrow({ where: { id: created.id } });
    assert.equal(simple.customerSellingAmount, null); assert.equal(simple.declaredPartnerCollectionAmount, null); assert.equal(simple.leadGuestEmail, null); assert.equal(simple.requestedCapacityUnits, 1);
    const editPolicyWithDetails = await fetch(`${baseUrl}/api/platform/catalog/products/${productId}/passenger-fields`, {
      method: "PUT", headers: { cookie: platformCookie, "content-type": "application/json" },
      body: JSON.stringify({ passengerNameMode: "REQUIRED", nationalityMode: "OPTIONAL",
        birthDateMode: "DISABLED", identityNumberMode: "DISABLED", identityExpiryMode: "DISABLED",
        reason: "Require names for all future passenger reservations" }),
    });
    assert.equal(editPolicyWithDetails.status, 200);
    assert.equal((await database.booking.findUnique({ where: { id: created.id } }))?.approvalStatus, "DRAFT");
    assert.equal((await database.booking.findUnique({ where: { id: created.id } }))?.pickupHotelName, "Manually typed hotel");
    const existingBooking = await database.booking.create({ data: {
      partnerCompanyId: partnerA.id, productId, serviceDate: new Date("2099-11-01T00:00:00Z"),
      adultCount: 2, childCount: 1, leadGuestName: "Test guest", partnerReference: "EXT-123",
      approvalStatus: "SUBMITTED", createdByUserId: platformUser.id, updatedByUserId: platformUser.id,
    } });
    const duplicateCheck = await fetch(`${baseUrl}/api/partner/bookings/drafts/${created.id}/duplicate-check`, { headers: { cookie: cookieA } });
    assert.equal(duplicateCheck.status, 200);
    assert.deepEqual((await duplicateCheck.json() as { data: readonly { bookingId: string }[] }).data.map((item) => item.bookingId), [existingBooking.id]);
    const duplicateProductId = productId;
    assert.ok(duplicateProductId);
    await database.booking.createMany({ data: Array.from({ length: 501 }, (_, index) => ({
      partnerCompanyId: partnerA.id, productId: duplicateProductId, serviceDate: new Date("2099-11-01T00:00:00Z"),
      adultCount: 2, childCount: 1, leadGuestName: `Different guest ${index}`, partnerReference: `DIFFERENT-${index}`,
      approvalStatus: "SUBMITTED" as const, createdByUserId: platformUser.id, updatedByUserId: platformUser.id,
    })) });
    const olderDuplicate = await fetch(`${baseUrl}/api/partner/bookings/drafts/${created.id}/duplicate-check`, { headers: { cookie: cookieA } });
    assert.equal(olderDuplicate.status, 200);
    assert.deepEqual((await olderDuplicate.json() as { data: { bookingId: string }[] }).data.map((item) => item.bookingId), [existingBooking.id]);
    await database.booking.deleteMany({ where: { partnerCompanyId: partnerA.id, productId: duplicateProductId,
      partnerReference: { startsWith: "DIFFERENT-" }, createdByUserId: platformUser.id } });
    const otherTenantDuplicateCheck = await fetch(`${baseUrl}/api/partner/bookings/drafts/${created.id}/duplicate-check`, { headers: { cookie: cookieB } });
    assert.equal(otherTenantDuplicateCheck.status, 404);
    const otherList = await fetch(`${baseUrl}/api/partner/bookings/drafts?partnerCompanyId=${partnerA.id}`, { headers: { cookie: cookieB } });
    assert.equal(otherList.status, 200);
    assert.deepEqual((await otherList.json() as { data: unknown[] }).data, []);
    const otherRead = await fetch(`${baseUrl}/api/partner/bookings/drafts/${created.id}`, { headers: { cookie: cookieB } });
    assert.equal(otherRead.status, 404);
    const forgedCreate = await fetch(`${baseUrl}/api/partner/bookings/drafts`, {
      method: "POST", headers: { cookie: cookieA, "content-type": "application/json" },
      body: JSON.stringify({ ...fields, partnerCompanyId: partnerB.id }),
    });
    assert.equal(forgedCreate.status, 400);

    const retiredHotels = await fetch(`${baseUrl}/api/partner/hotel-suggestions`, { headers: { cookie: cookieA } });
    assert.equal(retiredHotels.status, 404);

    const stale = await fetch(`${baseUrl}/api/partner/bookings/drafts/${created.id}`, {
      method: "PATCH", headers: { cookie: cookieA, "content-type": "application/json" },
      body: JSON.stringify({ ...fields, version: 3, notes: "Stale edit" }),
    });
    assert.equal(stale.status, 409);
    const saved = await fetch(`${baseUrl}/api/partner/bookings/drafts/${created.id}`, {
      method: "PATCH", headers: { cookie: cookieA, "content-type": "application/json" },
      body: JSON.stringify({ ...fields, version: 0, notes: "Manual save" }),
    });
    assert.equal(saved.status, 200, saved.ok ? undefined : await saved.text());
    assert.equal((await saved.json() as { data: { version: number; notes: string } }).data.version, 1);
    const platformList = await fetch(`${baseUrl}/api/platform/bookings/drafts?partnerCompanyId=${partnerA.id}`, { headers: { cookie: platformCookie } });
    assert.equal((await platformList.json() as { data: unknown[] }).data.length, 1);
    const platformCreate = await fetch(`${baseUrl}/api/platform/bookings/drafts`, {
      method: "POST", headers: { cookie: platformCookie, "content-type": "application/json" },
      body: JSON.stringify({ ...fields, partnerCompanyId: partnerB.id }),
    });
    assert.equal(platformCreate.status, 201, platformCreate.ok ? undefined : await platformCreate.text());
    const createdByPlatform = (await platformCreate.json() as { data: { id: string; partnerCompanyId: string } }).data;
    assert.equal(createdByPlatform.partnerCompanyId, partnerB.id);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwDC0JALoev0GybL49AAAAAElFTkSuQmCC", "base64");
    const documentPath = `${baseUrl}/api/partner/bookings/drafts/${createdByPlatform.id}/documents`;
    const beforeDocuments = await fetch(`${baseUrl}/api/partner/bookings/drafts/${createdByPlatform.id}/document-check`, { headers: { cookie: cookieB } });
    assert.equal((await beforeDocuments.json() as { data: { missingRequired: unknown[] } }).data.missingRequired.length, 3);
    const uploadHeaders = { cookie: cookieB, "content-type": "image/png", "x-document-code": "PASSPORT",
      "x-passenger-ordinal": "0", "x-file-name": encodeURIComponent("passport.png") };
    const uploadDocument = await fetch(documentPath, { method: "POST", headers: uploadHeaders, body: png });
    assert.equal(uploadDocument.status, 201, uploadDocument.ok ? undefined : await uploadDocument.text());
    const uploadedDocumentId = (await uploadDocument.json() as { data: { id: string } }).data.id;
    const afterOneDocument = await fetch(`${baseUrl}/api/partner/bookings/drafts/${createdByPlatform.id}/document-check`, { headers: { cookie: cookieB } });
    assert.equal((await afterOneDocument.json() as { data: { missingRequired: unknown[] } }).data.missingRequired.length, 2);
    const changeProductWithDocument = await fetch(`${baseUrl}/api/partner/bookings/drafts/${createdByPlatform.id}`, {
      method: "PATCH", headers: { cookie: cookieB, "content-type": "application/json" },
      body: JSON.stringify({ ...fields, version: 0, productId: null }),
    });
    assert.equal(changeProductWithDocument.status, 409);
    const shrinkPassengersWithDocument = await fetch(`${baseUrl}/api/partner/bookings/drafts/${createdByPlatform.id}`, {
      method: "PATCH", headers: { cookie: cookieB, "content-type": "application/json" },
      body: JSON.stringify({ ...fields, version: 0, adultCount: 0, childCount: 0, infantCount: 0 }),
    });
    assert.equal(shrinkPassengersWithDocument.status, 409);
    const repeatedDocument = await fetch(documentPath, { method: "POST", headers: uploadHeaders, body: png });
    assert.equal(repeatedDocument.status, 409);
    const forgedType = await fetch(documentPath, { method: "POST", headers: { ...uploadHeaders, "content-type": "image/jpeg" }, body: png });
    assert.equal(forgedType.status, 409);
    const otherTenantDocuments = await fetch(documentPath, { headers: { cookie: cookieA } });
    assert.equal(otherTenantDocuments.status, 404);
    const ownDocuments = await fetch(documentPath, { headers: { cookie: cookieB } });
    assert.equal((await ownDocuments.json() as { data: unknown[] }).data.length, 1);
    const documentDownload = await fetch(`${documentPath}/${uploadedDocumentId}`, { headers: { cookie: cookieB } });
    assert.equal(documentDownload.status, 200);
    assert.equal(documentDownload.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await documentDownload.arrayBuffer()), png);
    const otherTenantDownload = await fetch(`${documentPath}/${uploadedDocumentId}`, { headers: { cookie: cookieA } });
    assert.equal(otherTenantDownload.status, 404);
    const removeDocument = await fetch(`${documentPath}/${uploadedDocumentId}`, { method: "DELETE", headers: { cookie: cookieB } });
    assert.equal(removeDocument.status, 204);
    assert.equal((await fetch(documentPath, { headers: { cookie: cookieB } }).then((response) => response.json()) as { data: unknown[] }).data.length, 0);
    const deleted = await fetch(`${baseUrl}/api/partner/bookings/drafts/${created.id}`, {
      method: "DELETE", headers: { cookie: cookieA },
    });
    assert.equal(deleted.status, 204);
    assert.equal(await database.booking.findUnique({ where: { id: created.id } }), null);
    const ownSearch = await fetch(`${baseUrl}/api/partner/search?q=EXT-123&partnerCompanyId=${partnerB.id}`,
      { headers: { cookie: cookieA } });
    assert.equal(ownSearch.status, 200);
    const ownSearchRows = (await ownSearch.json() as { data: readonly { kind: string; id: string }[] }).data;
    assert.deepEqual(ownSearchRows.filter((row) => row.kind === "BOOKING").map((row) => row.id), [existingBooking.id]);
    const otherSearch = await fetch(`${baseUrl}/api/partner/search?q=EXT-123`, { headers: { cookie: cookieB } });
    assert.equal((await otherSearch.json() as { data: readonly { kind: string; id: string }[] }).data
      .filter((row) => row.kind === "BOOKING")[0]?.id, createdByPlatform.id);
    const platformSearch = await fetch(`${baseUrl}/api/platform/search?q=EXT-123`, { headers: { cookie: platformCookie } });
    assert.equal((await platformSearch.json() as { data: readonly { kind: string }[] }).data
      .filter((row) => row.kind === "BOOKING").length, 2);
    const reportQuery = "?from=2099-11-01&to=2099-11-01";
    const partnerReport = await fetch(`${baseUrl}/api/partner/reports/summary${reportQuery}`, { headers: { cookie: cookieA } });
    assert.equal(partnerReport.status, 200);
    const partnerReportData = (await partnerReport.json() as { data: { bookingStates: readonly { count: number }[] } }).data;
    assert.equal(partnerReportData.bookingStates.reduce((sum, row) => sum + row.count, 0), 1);
    const forgedReport = await fetch(`${baseUrl}/api/partner/reports/summary${reportQuery}&partnerCompanyId=${partnerB.id}`,
      { headers: { cookie: cookieA } });
    assert.equal(forgedReport.status, 400);
    const platformReport = await fetch(`${baseUrl}/api/platform/reports/summary${reportQuery}&partnerCompanyId=${partnerB.id}`,
      { headers: { cookie: platformCookie } });
    assert.equal(platformReport.status, 200);
    assert.equal((await platformReport.json() as { data: { bookingStates: readonly { count: number }[] } }).data.bookingStates
      .reduce((sum, row) => sum + row.count, 0), 1);
    const csvReport = await fetch(`${baseUrl}/api/partner/reports/summary${reportQuery}&format=csv`,
      { headers: { cookie: cookieA } });
    assert.equal(csvReport.status, 200);
    assert.match(csvReport.headers.get("content-type") ?? "", /text\/csv/);
    assert.match(await csvReport.text(), /booking_status/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await database.bookingDocument.deleteMany({ where: { booking: { partnerCompanyId: { in: partnerIds } } } });
    await database.booking.deleteMany({ where: { partnerCompanyId: { in: partnerIds } } });
    if (productId && schemaName) {
      await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."product_passenger_policy_events" DISABLE TRIGGER "product_passenger_policy_events_immutable"`);
      try { await database.productPassengerPolicyEvent.deleteMany({ where: { productId } }); }
      finally { await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."product_passenger_policy_events" ENABLE TRIGGER "product_passenger_policy_events_immutable"`); }
      await database.product.delete({ where: { id: productId } });
    }
    if (categoryId) await database.productCategory.delete({ where: { id: categoryId } });
    await database.session.deleteMany({ where: { userId: { in: userIds } } });
    await database.account.deleteMany({ where: { userId: { in: userIds } } });
    // Only this disposable fixture's events are removed so its test identities can be torn down.
    // Production audit guards are unchanged and restored even if fixture cleanup fails.
    await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."administrative_audit_events" DISABLE TRIGGER "administrative_audit_events_immutable_guard"`);
    try {await database.administrativeAuditEvent.deleteMany({where:{OR:[{actorId:{in:userIds}},{partnerCompanyId:{in:partnerIds}}]}});}
    finally {await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."administrative_audit_events" ENABLE TRIGGER "administrative_audit_events_immutable_guard"`);}
    await cleanupOwnedUsers(database, "deleteMany", { where: { id: { in: userIds } } });
    await database.partnerCompany.deleteMany({ where: { id: { in: partnerIds } } });
    await database.$disconnect();
    await rm(storageRoot, { recursive: true, force: true });
    delete process.env["DOCUMENT_LOCAL_DIR"];
  }
});
