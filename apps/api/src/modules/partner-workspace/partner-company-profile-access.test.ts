import assert from "node:assert/strict";
import test from "node:test";
import type { PartnerCompanyStatus } from "../partners/partner.repository.js";
import type { PartnerCompanyContextRepository } from "./partner-company-context.repository.js";
import { PartnerCompanyContextService } from "./partner-company-context.service.js";
import { PartnerCompanyWorkspaceBlockedError } from "./partner-company-access.service.js";

const id = "01995c4a-3e81-7000-8000-000000000001";
function fixture(status: PartnerCompanyStatus) {
  let current = status;
  const writes: string[] = [];
  const record = () => ({ id, legalName: "Own agency", displayName: null, status: current,
    createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-01") });
  const repository: PartnerCompanyContextRepository = {
    async findById(companyId) { assert.equal(companyId, id); return record(); },
    async updateProfile(companyId, input) { writes.push(companyId); return { ...record(), ...input, displayName: input.displayName ?? null }; },
  };
  return { service: new PartnerCompanyContextService(repository), repository, writes,
    setStatus(value: PartnerCompanyStatus) { current = value; } };
}

for (const status of ["SUSPENDED", "REJECTED", "ARCHIVED"] as const) {
  test(`${status} company profile remains readable but cannot be changed`, async () => {
    const state = fixture(status);
    assert.equal((await state.service.getOwnCompany(id)).status, status);
    await assert.rejects(state.service.updateOwnProfile(id, { displayName: "Forbidden edit" }),
      error => error instanceof PartnerCompanyWorkspaceBlockedError && error.status === status);
    assert.deepEqual(state.writes, []);
  });
}

for (const status of ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "ACTIVE"] as const) {
  test(`${status} company retains permitted onboarding/profile changes`, async () => {
    const state = fixture(status);
    assert.equal((await state.service.updateOwnProfile(id, { displayName: "Updated agency" })).displayName, "Updated agency");
    assert.deepEqual(state.writes, [id]);
  });
}

test("suspension after the initial profile read becomes a permission error", async () => {
  const state = fixture("ACTIVE");
  state.repository.updateProfile = async () => {
    state.setStatus("SUSPENDED");
    throw Object.assign(new Error("Conditional update did not match"), { code: "P2025" });
  };
  await assert.rejects(state.service.updateOwnProfile(id, { displayName: "Concurrent edit" }),
    error => error instanceof PartnerCompanyWorkspaceBlockedError && error.status === "SUSPENDED");
});

test("unrelated database failures are propagated rather than reported as successful edits", async () => {
  const state = fixture("ACTIVE"), failure = new Error("Database unavailable");
  state.repository.updateProfile = async () => { throw failure; };
  await assert.rejects(state.service.updateOwnProfile(id, { displayName: "Retry later" }), error => error === failure);
});
