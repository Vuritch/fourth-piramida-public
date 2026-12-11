import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
test("profile completion requires a verified eligible user and concurrent submissions create one company", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_/);
  const { database } = await import("../../database.js");
  const { PartnerRegistrationService, PartnerProfileConflictError } = await import("./partner-registration.service.js");
  const service = new PartnerRegistrationService(async () => "unused");
  const users: string[] = [], companies: string[] = [];
  const tag = randomUUID();
  try {
    const eligible = await database.user.create({ data: { name: "Profile owner", email: `${tag}@example.invalid`, emailVerified: true } }); users.push(eligible.id);
    const unverified = await database.user.create({ data: { name: "Unverified", email: `unverified-${tag}@example.invalid` } }); users.push(unverified.id);
    const admin = await database.user.create({ data: { name: "Admin", email: `admin-${tag}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } }); users.push(admin.id);
    const complete = (user: typeof eligible) => service.completeProfile(user.id, user.email, user.name, { legalName: `Agency ${tag}` });
    await assert.rejects(complete(unverified), /Verify your email/);
    await assert.rejects(complete(admin), /administrators/);
    const results = await Promise.allSettled([complete(eligible), complete(eligible)]);
    assert.equal(results.filter((row) => row.status === "fulfilled").length, 1);
    assert.ok(results.some((row) => row.status === "rejected" && row.reason instanceof PartnerProfileConflictError));
    const linked = await database.user.findUniqueOrThrow({ where: { id: eligible.id } });
    assert.ok(linked.partnerCompanyId); companies.push(linked.partnerCompanyId);
    assert.equal(await database.partnerCompany.count({ where: { legalName: `Agency ${tag}` } }), 1);
    assert.equal(linked.role, "PARTNER_ADMIN");
    assert.equal((await database.user.findUniqueOrThrow({ where: { id: admin.id } })).role, "PLATFORM_ADMIN");
  } finally {
    await database.notification.deleteMany({ where: { sourceEntityId: { in: companies } } });
    await cleanupOwnedUsers(database, "deleteMany", { where: { id: { in: users } } });
    await database.partnerCompany.deleteMany({ where: { id: { in: companies } } });
    await database.$disconnect();
  }
});
