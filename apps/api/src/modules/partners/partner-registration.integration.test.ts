import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const schemaName = testDatabaseUrl ? new URL(testDatabaseUrl).searchParams.get("schema") : null;
const isolatedSchema = schemaName !== null && /^fp_test_[A-Za-z0-9_]+$/.test(schemaName);

test("self-registration creates an unverified Partner account pending review", { skip: !isolatedSchema }, async () => {
  if (!testDatabaseUrl) throw new Error("An isolated TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;
  const { database } = await import("../../database.js");
  const { PartnerRegistrationService, PartnerRegistrationEmailInUseError } =
    await import("./partner-registration.service.js");
  const service = new PartnerRegistrationService(async () => "test-hash");
  const email = `register-${randomUUID()}@example.invalid`;
  let partnerId: string | undefined;
  let userId: string | undefined;
  try {
    const created = await service.register({ legalName: "Registration test agency",
      displayName: "Registration test", contactName: "Agency owner", contactEmail: email,
      country: "Egypt", city: "Cairo", businessType: "Tour operator",
      website: "https://example.invalid", contactPhone: "+201234567890",
      settlementCurrency: "USD", estimatedMonthlyVolume: "25 bookings",
      notes: "Specialist in Nile tours", password: "a-strong-test-password" });
    partnerId = created.id;
    assert.equal(created.status, "PENDING_REVIEW");
    const profile = await database.partnerCompany.findUniqueOrThrow({ where: { id: partnerId } });
    assert.equal(profile.country, "Egypt");
    assert.equal(profile.city, "Cairo");
    assert.equal(profile.businessType, "Tour operator");
    assert.equal(profile.website, "https://example.invalid");
    assert.equal(profile.contactName, "Agency owner");
    assert.equal(profile.contactEmail, email);
    assert.equal(profile.contactPhone, "+201234567890");
    assert.equal(profile.preferredSettlementCurrency, "USD");
    assert.equal(profile.estimatedMonthlyVolume, "25 bookings");
    assert.equal(profile.applicationNotes, "Specialist in Nile tours");
    const user = await database.user.findUniqueOrThrow({ where: { email } });
    userId = user.id;
    assert.equal(user.emailVerified, false);
    assert.equal(user.partnerCompanyId, partnerId);
    assert.equal(user.role, "PARTNER_ADMIN");
    assert.ok(await database.account.findFirst({ where: { userId, providerId: "credential" } }));
    await assert.rejects(service.register({ legalName: "Second agency",
      displayName: null, contactName: "Someone else", contactEmail: email,
      password: "another-test-password" }), PartnerRegistrationEmailInUseError);
  } finally {
    if (userId) {
      await database.account.deleteMany({ where: { userId } });
      await cleanupOwnedUsers(database, "delete", { where: { id: userId } });
    }
    if (partnerId) {
      await database.notification.deleteMany({ where: { sourceEntityType: "partner_company", sourceEntityId: partnerId } });
      await database.partnerCompany.delete({ where: { id: partnerId } });
    }
    await database.$disconnect();
  }
});
