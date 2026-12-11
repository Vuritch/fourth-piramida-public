import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));

test("independent disputes enforce tenant scope, one active case, evidence visibility, and audited decisions",
  { skip: !isolated }, async () => {
    if (!testUrl || !schema) throw new Error("An isolated TEST_DATABASE_URL is required.");
    process.env["DATABASE_URL"] = testUrl;
    const { database } = await import("../../database.js");
    const { DisputeService, DisputeNotFoundError } = await import("./dispute.service.js");
    const { BusinessMessageService } = await import("./business-message.service.js");
    const suffix = randomUUID().replaceAll("-", "");
    const files = new Map<string, Buffer>();
    const service = new DisputeService({
      async put(key, bytes) { files.set(key, bytes); },
      async get(key) { const bytes = files.get(key); if (!bytes) throw new Error("Missing test attachment"); return bytes; },
      async remove(key) { files.delete(key); },
    });
    const messages = new BusinessMessageService();
    let partnerId: string | undefined;
    let otherPartnerId: string | undefined;
    let platformId: string | undefined;
    let partnerUserId: string | undefined;
    let bookingId: string | undefined;
    const disputeIds: string[] = [];
    try {
      partnerId = (await database.partnerCompany.create({ data: {
        legalName: `Dispute ${suffix}`, status: "ACTIVE" } })).id;
      otherPartnerId = (await database.partnerCompany.create({ data: {
        legalName: `Other dispute ${suffix}`, status: "ACTIVE" } })).id;
      platformId = (await database.user.create({ data: { name: "Dispute platform",
        email: `dispute-platform-${suffix}@example.invalid`, role: "PLATFORM_ADMIN",
        emailVerified: true } })).id;
      partnerUserId = (await database.user.create({ data: { name: "Dispute Partner",
        email: `dispute-partner-${suffix}@example.invalid`, role: "PARTNER_ADMIN",
        partnerCompanyId: partnerId, emailVerified: true } })).id;
      bookingId = (await database.booking.create({ data: { partnerCompanyId: partnerId,
        approvalStatus: "CONFIRMED", createdByUserId: partnerUserId,
        updatedByUserId: partnerUserId } })).id;
      await assert.rejects(service.open({ targetType: "BOOKING", targetId: bookingId,
        subject: "Wrong tenant", reason: "Another company may not dispute this booking",
        actorId: partnerUserId, scopePartnerCompanyId: otherPartnerId }), DisputeNotFoundError);
      const opened = await service.open({ targetType: "BOOKING", targetId: bookingId,
        subject: "Collection amount mismatch", reason: "The booking collection amount needs a review",
        actorId: partnerUserId, scopePartnerCompanyId: partnerId });
      disputeIds.push(opened.id);
      assert.equal(opened.status, "OPEN");
      await assert.rejects(service.open({ targetType: "BOOKING", targetId: bookingId,
        subject: "Duplicate case", reason: "A second active case should be blocked",
        actorId: partnerUserId, scopePartnerCompanyId: partnerId }), /active dispute/);
      await assert.rejects(service.detail(opened.id, otherPartnerId), DisputeNotFoundError);
      assert.equal((await service.list(partnerId)).length, 1);
      assert.equal((await service.list(otherPartnerId)).length, 0);
      const bytes = Buffer.from("%PDF-1.7\ndispute evidence");
      const shared = await service.uploadAttachment({ disputeId: opened.id, scopePartnerCompanyId: partnerId,
        visibility: "SHARED", fileName: "shared.pdf", declaredMimeType: "application/pdf",
        bytes, actorId: partnerUserId });
      const internal = await service.uploadAttachment({ disputeId: opened.id, scopePartnerCompanyId: null,
        visibility: "INTERNAL", fileName: "internal.pdf", declaredMimeType: "application/pdf",
        bytes, actorId: platformId });
      await assert.rejects(service.uploadAttachment({ disputeId: opened.id,
        scopePartnerCompanyId: partnerId, visibility: "INTERNAL", fileName: "bad.pdf",
        declaredMimeType: "application/pdf", bytes, actorId: partnerUserId }), /must be shared/);
      assert.deepEqual((await service.detail(opened.id, partnerId)).attachments.map((item) => item.id), [shared.id]);
      assert.equal((await service.detail(opened.id, null)).attachments.length, 2);
      assert.deepEqual((await service.downloadAttachment(opened.id, shared.id, partnerId)).bytes, bytes);
      await assert.rejects(service.downloadAttachment(opened.id, internal.id, partnerId), DisputeNotFoundError);
      await assert.rejects(service.downloadAttachment(opened.id, shared.id, otherPartnerId), DisputeNotFoundError);
      const target = { bookingId: null, statementId: null, disputeId: opened.id };
      await messages.create(target, null, "INTERNAL", "Internal — Partner cannot see this", platformId);
      await messages.create(target, partnerId, "SHARED", "Please explain the extra amount", partnerUserId);
      assert.equal((await messages.list(target, partnerId)).length, 1);
      assert.equal((await messages.list(target, null)).length, 2);
      await assert.rejects(messages.list(target, otherPartnerId), /not found/);
      await service.transition(opened.id, null, "REVIEW", platformId,
        "Finance team is reviewing the evidence");
      await service.transition(opened.id, null, "REQUEST_PARTNER", platformId,
        "Please provide the payment receipt reference");
      await assert.rejects(service.transition(opened.id, partnerId, "RESOLVE", partnerUserId,
        "Partner cannot decide this case"), /not available/);
      await service.transition(opened.id, partnerId, "RESPOND", partnerUserId,
        "The receipt reference is on the attached proof");
      await service.transition(opened.id, null, "RESOLVE", platformId,
        "The Partner evidence matches the confirmed collection");
      assert.equal((await service.detail(opened.id, partnerId)).status, "RESOLVED");
      assert.equal((await service.detail(opened.id, partnerId)).events.length, 5);
      await assert.rejects(service.uploadAttachment({ disputeId: opened.id,
        scopePartnerCompanyId: partnerId, visibility: "SHARED", fileName: "late.pdf",
        declaredMimeType: "application/pdf", bytes, actorId: partnerUserId }), /only while the dispute is open/);
      const reopened = await service.open({ targetType: "BOOKING", targetId: bookingId,
        subject: "New booking issue", reason: "A new issue arose after the first case closed",
        actorId: partnerUserId, scopePartnerCompanyId: partnerId });
      disputeIds.push(reopened.id);
      assert.equal(reopened.status, "OPEN");

      // DS-02: Attempting to reopen the earlier resolved dispute while an active dispute exists must reject with conflict
      await assert.rejects(
        service.transition(opened.id, null, "REOPEN", platformId, "Attempting to reopen earlier closed case"),
        /An active dispute already exists for this record/
      );
      await assert.rejects(database.disputeEvent.update({ where: {
        id: (await service.detail(opened.id, null)).events[0]!.id }, data: { note: "Tampered" } }));
      assert.ok(await database.notification.count({ where: { recipientUserId: platformId,
        category: "DISPUTE" } }));
      assert.ok(await database.notification.count({ where: { recipientUserId: partnerUserId,
        category: "DISPUTE" } }));
    } finally {
      for (const [table, trigger] of [
        ["business_messages", "business_messages_immutable_guard"],
        ["dispute_events", "dispute_events_immutable_guard"],
        ["dispute_attachments", "dispute_attachments_immutable_guard"],
      ] as const) await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."${table}" DISABLE TRIGGER "${trigger}"`);
      try {
        await database.businessMessage.deleteMany({ where: { disputeId: { in: disputeIds } } });
        await database.disputeAttachment.deleteMany({ where: { disputeId: { in: disputeIds } } });
        await database.disputeEvent.deleteMany({ where: { disputeId: { in: disputeIds } } });
        await database.dispute.deleteMany({ where: { id: { in: disputeIds } } });
      } finally {
        for (const [table, trigger] of [
          ["business_messages", "business_messages_immutable_guard"],
          ["dispute_events", "dispute_events_immutable_guard"],
          ["dispute_attachments", "dispute_attachments_immutable_guard"],
        ] as const) await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."${table}" ENABLE TRIGGER "${trigger}"`);
      }
      if (bookingId) await database.booking.delete({ where: { id: bookingId } });
      if (platformId || partnerUserId) await database.notification.deleteMany({ where: {
        recipientUserId: { in: [platformId, partnerUserId].filter((id): id is string => Boolean(id)) } } });
      if (partnerUserId) await cleanupOwnedUsers(database, "delete", { where: { id: partnerUserId } });
      if (platformId) await cleanupOwnedUsers(database, "delete", { where: { id: platformId } });
      if (partnerId) await database.partnerCompany.delete({ where: { id: partnerId } });
      if (otherPartnerId) await database.partnerCompany.delete({ where: { id: otherPartnerId } });
      await database.$disconnect();
    }
  });
