import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("company profile optimistic edits prevent stale writes and retain immutable profile fields", async () => {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("An isolated test schema is required.");
  process.env["DATABASE_URL"] = url;
  const { database } = await import("../../database.js");
  const { PartnerCompanyContextService, PartnerCompanyProfileConflictError } = await import("./partner-company-context.service.js");
  const { PrismaPartnerCompanyContextRepository } = await import("./prisma-partner-company-context.repository.js");
  const company = await database.partnerCompany.create({ data: { legalName: `Profile fixture ${randomUUID()}`, status: "ACTIVE" } });
  const service = new PartnerCompanyContextService(new PrismaPartnerCompanyContextRepository());
  try {
    const expectedUpdatedAt = company.updatedAt.toISOString();
    const results = await Promise.allSettled(["First agency", "Second agency"].map(displayName => service.updateOwnProfile(company.id, { displayName, expectedUpdatedAt })));
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(results.filter(result => result.status === "rejected" && result.reason instanceof PartnerCompanyProfileConflictError).length, 1);
    const saved = await database.partnerCompany.findUniqueOrThrow({ where: { id: company.id } });
    assert.equal(saved.legalName, company.legalName); assert.equal(saved.status, company.status);
    assert.ok(["First agency", "Second agency"].includes(saved.displayName!));
    await assert.rejects(service.updateOwnProfile(company.id, { city: "Stale city", expectedUpdatedAt }), PartnerCompanyProfileConflictError);
    assert.deepEqual(await database.partnerCompany.findUniqueOrThrow({ where: { id: company.id } }), saved);
    const retry = await service.updateOwnProfile(company.id, { city: "Reviewed city", expectedUpdatedAt: saved.updatedAt.toISOString() });
    assert.equal(retry.city, "Reviewed city");
  } finally { await database.partnerCompany.delete({ where: { id: company.id } }); await database.$disconnect(); }
});
