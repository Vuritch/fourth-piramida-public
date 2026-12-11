import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const isolated = /^fp_test_[a-z0-9_]+$/.test(testUrl ? new URL(testUrl).searchParams.get("schema") ?? "" : "");
test("confirmed documents save directly, notify both roles, retain legacy review history, and lock when the tour time slot starts",
  { skip: !isolated }, async () => {
    process.env["DATABASE_URL"] = testUrl!;
    const { database } = await import("../../database.js");
    const { BookingDocumentService, BookingDocumentConflictError, BookingDocumentNotFoundError } = await import("./booking-document.service.js");
    const files = new Map<string, Buffer>();
    const service = new BookingDocumentService({ put: async (key, bytes) => { files.set(key, bytes); },
      get: async (key) => { const bytes = files.get(key); if (!bytes) throw new Error("Missing file"); return bytes; },
      remove: async (key) => { files.delete(key); } });
    const suffix = randomUUID().replaceAll("-", "");
    const partner = await database.partnerCompany.create({ data: { legalName: `Document review ${suffix}`, status: "ACTIVE" } });
    const admin = await database.user.create({ data: { name: "Document admin", email: `doc-admin-${suffix}@example.invalid`, role: "PLATFORM_ADMIN" } });
    const operator = await database.user.create({ data: { name: "Document partner", email: `doc-partner-${suffix}@example.invalid`,
      role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
    const category = await database.productCategory.create({ data: { code: `DOC_${suffix.toUpperCase()}`, name: "Document tests" } });
    const product = await database.product.create({ data: { code: `DOC_${suffix.toUpperCase()}`, name: "Document tour", categoryId: category.id,
      bookingUnit: "PER_PERSON", serviceLocation: "Cairo", durationMinutes: 120, status: "PUBLISHED" } });
    const requirement = await database.productDocumentRequirement.create({ data: { productId: product.id, code: "PASSPORT",
      title: "Passport", scope: "BOOKING", isRequired: true, visibility: "PARTNER_AND_PLATFORM", allowMultiple: false,
      allowedMimeTypes: ["image/png"], maxSizeBytes: 100000 } });
    const booking = await database.booking.create({ data: { partnerCompanyId: partner.id, productId: product.id,
      officialReference: `DOC-${suffix}`, approvalStatus: "CONFIRMED", adultCount: 1,
      serviceStartsAt: new Date(Date.now() + 3 * 86400000), createdByUserId: operator.id, updatedByUserId: operator.id } });
    const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwDC0JALoev0GybL49AAAAAElFTkSuQmCC", "base64");
    const upload = () => service.upload({ bookingId: booking.id, scopePartnerCompanyId: partner.id,
      code: "PASSPORT", passengerOrdinal: null, fileName: "passport.png", declaredMimeType: "image/png", bytes, actorId: operator.id });
    try {
      await assert.rejects(service.context(booking.id, randomUUID()), BookingDocumentNotFoundError);
      assert.equal((await service.context(booking.id, partner.id)).canEdit, true);
      const document = await upload();
      assert.equal(document.reviewStatus, "APPROVED");
      assert.equal((await service.missingRequired(booking.id, partner.id)).length, 0);
      for (const recipientUserId of [admin.id, operator.id]) assert.equal(await database.notification.count({ where: { recipientUserId, title: "New document uploaded" } }), 1);
      await service.checkDownload(booking.id, document.id, partner.id);
      assert.equal((await service.download(booking.id, document.id, partner.id)).bytes, bytes);
      await assert.rejects(upload(), BookingDocumentConflictError);
      assert.equal(files.size, 1, "failed duplicate upload removes only its uncommitted blob");
      await service.remove(booking.id, document.id, partner.id, operator.id);
      assert.equal((await service.list(booking.id, partner.id)).length, 0);
      assert.equal((await service.missingRequired(booking.id, partner.id)).length, 1);
      await assert.rejects(service.download(booking.id, document.id, partner.id), BookingDocumentNotFoundError);
      await assert.rejects(service.checkDownload(booking.id, document.id, partner.id), BookingDocumentNotFoundError);
      const legacy = await upload();
      await database.bookingDocument.update({ where: { id: legacy.id }, data: { reviewStatus: "PENDING" } });
      await service.review(booking.id, legacy.id, admin.id, "APPROVE_UPLOAD", "Review an upload pending before the final rules");
      assert.equal((await service.missingRequired(booking.id, partner.id)).length, 0);
      await service.remove(booking.id, legacy.id, partner.id, operator.id);
      const replacement = await upload();
      assert.equal(replacement.reviewStatus, "APPROVED");
      await database.booking.update({ where: { id: booking.id }, data: { serviceStartsAt: new Date(Date.now() - 1000) } });
      assert.equal((await service.context(booking.id, partner.id)).canEdit, false);
      await assert.rejects(upload(), /stop when the tour time slot starts/);
      await assert.rejects(service.remove(booking.id, replacement.id, partner.id, operator.id), /stop when the tour time slot starts/);
      await assert.rejects(service.review(booking.id, replacement.id, admin.id, "APPROVE_UPLOAD", "Too late to approve this passport"), /stop when the tour time slot starts/);
      assert.equal((await database.bookingDocument.findUniqueOrThrow({ where: { id: replacement.id } })).reviewStatus, "APPROVED");
      assert.equal(await database.ledgerEntry.count({ where: { bookingId: booking.id } }), 0);
    } finally {
      await database.bookingDocument.deleteMany({ where: { bookingId: booking.id } });
      await database.booking.delete({ where: { id: booking.id } });
      await database.productDocumentRequirement.delete({ where: { id: requirement.id } });
      await database.product.delete({ where: { id: product.id } });
      await database.productCategory.delete({ where: { id: category.id } });
      await cleanupOwnedUsers(database, "deleteMany", { where: { id: { in: [admin.id, operator.id] } } });
      await database.partnerCompany.delete({ where: { id: partner.id } });
      await database.$disconnect();
    }
  });
