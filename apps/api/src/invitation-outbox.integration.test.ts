import { cleanupOwnedUsers } from "./test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("invitation, encrypted mail, and audit commit together or all roll back", async () => {
  const schema = new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema");
  assert.match(schema ?? "", /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("./database.js");
  const { sealData, openData } = await import("./sealed-data.js");
  const { PrismaPartnerInvitationRepository } = await import("./modules/partners/prisma-partner-invitation.repository.js");
  const { PartnerInvitationService } = await import("./modules/partners/partner-invitation.service.js");
  const partner = await database.partnerCompany.create({ data: { legalName: `Invitation ${randomUUID()}`, status: "ACTIVE" } });
  const actor = await database.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: "Invitation fixture", role: "PLATFORM_ADMIN" } });
  const mailIds: string[] = [];
  try {
    const repository = new PrismaPartnerInvitationRepository();
    const service = new PartnerInvitationService(repository);
    const recipient = `${randomUUID()}@example.invalid`;
    const created = await service.create(partner.id, { email: recipient, name: "Demo recipient", createdByUserId: actor.id,
      prepareMail: async (token, email, expiresAt) => ({
        envelope: sealData(JSON.stringify({ to: email, subject: "Invitation fixture", body: token }), "mail-outbox"), expiresAt,
      }),
    });
    const mail = await database.outboundMail.findFirstOrThrow({ where: { expiresAt: new Date(new Date(created.invitation.expiresAt).getTime() - 300000) } });
    mailIds.push(mail.id);
    assert.equal(mail.status, "PENDING");
    assert.equal(mail.envelope!.includes(recipient), false);
    assert.equal(mail.envelope!.includes(created.token), false);
    const envelope = JSON.parse(openData(mail.envelope!, "mail-outbox"));
    assert.equal(envelope.to, recipient); assert.equal(envelope.body, created.token);
    const auditWhere = { partnerCompanyId: partner.id, action: "PARTNER_INVITATION_CREATED" };
    assert.equal(await database.administrativeAuditEvent.count({ where: auditWhere }), 1);
    const rejectedRecipient = `${randomUUID()}@example.invalid`;
    await assert.rejects(repository.create({ partnerCompanyId: partner.id, email: rejectedRecipient, name: "Rollback fixture",
      tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 600000), createdByUserId: actor.id }, {
      envelope: sealData("rollback fixture", "mail-outbox"), expiresAt: new Date(Number.NaN),
    }));
    assert.equal(await database.partnerInvitation.count({ where: { email: rejectedRecipient } }), 0);
    assert.equal(await database.administrativeAuditEvent.count({ where: auditWhere }), 1);
  } finally {
    await database.outboundMail.deleteMany({ where: { id: { in: mailIds } } });
    await database.partnerInvitation.deleteMany({ where: { partnerCompanyId: partner.id } });
    await database.notification.deleteMany({ where: { recipientUserId: actor.id } });
    await cleanupOwnedUsers(database, "delete", { where: { id: actor.id } });
    await database.partnerCompany.delete({ where: { id: partner.id } });
    await database.$disconnect();
  }
});
