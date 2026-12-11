import test from "node:test";
import assert from "node:assert/strict";
import { apiPermissions, normalizePermissions, permissionCatalog, presetPermissions, type AccessContext } from "@fourth-piramida/access";
import { requestAccess, scopeQuery } from "../../access-context.js";

test("private chat search is a viewing capability while message mutations require sending", () => {
  for (const side of ["platform", "partner"]) {
    assert.deepEqual(apiPermissions("POST", `/api/${side}/chat/conversations/id/search`), ["chat.view"]);
    assert.deepEqual(apiPermissions("POST", `/api/${side}/chat/conversations/id/messages/id/reaction`), ["chat.send"]);
    assert.deepEqual(apiPermissions("DELETE", `/api/${side}/chat/conversations/id/messages/id`), ["chat.send"]);
  }
});

test("collection confirmation and receiving-account reads require their financial capabilities", () => {
  assert.deepEqual(apiPermissions("GET", "/api/partner/bookings/submitted/test/collection-requests"), ["collections.view"]);
  assert.deepEqual(apiPermissions("POST", "/api/partner/bookings/submitted/test/collection-requests/test/approve"), ["collections.record"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/submitted/test/collection-requests/test/cancel"), ["collections.record"]);
  assert.deepEqual(apiPermissions("GET", "/api/partner/bookings/payment-instructions"), ["finance.view"]);
});

test("permission dependencies are complete and workspace boundaries fail closed", () => {
  assert.deepEqual(normalizePermissions(["bookings.edit"], "PARTNER"), ["bookings.edit", "bookings.view"]);
  assert.throws(() => normalizePermissions(["tours.publish"], "PARTNER"), /unavailable/);
  assert.throws(() => normalizePermissions(["wallet.view"], "PARTNER", "ASSIGNED"), /all workspace bookings/);
  assert.throws(() => normalizePermissions(["unknown.permission"], "PLATFORM"), /unavailable/);
  assert.equal(new Set(permissionCatalog.map(p => p.key)).size, permissionCatalog.length);
  for (const workspace of ["PLATFORM", "PARTNER"] as const) for (const preset of ["BOOKING", "FINANCE", "TOURS", "READ_ONLY"] as const) {
    const permissions = presetPermissions(preset, workspace);
    assert.deepEqual(normalizePermissions(permissions, workspace), permissions);
    assert.equal(permissions.some(p => /\.(approve|release|reverse|publish|export)$/.test(p)), false);
  }
});
test("sensitive API operations require their own capability and unknown APIs require owners", () => {
  assert.deepEqual(apiPermissions("GET", "/api/platform/bookings/drafts/123/documents"), ["bookings.documents", "bookings.approve", "bookings.review_documents"]);
  assert.deepEqual(apiPermissions("GET", "/api/platform/bookings/drafts/123/document-context"), ["bookings.documents", "bookings.approve", "bookings.review_documents"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/drafts/123/documents"), ["bookings.documents"]);
  assert.deepEqual(apiPermissions("GET", "/api/platform/bookings/drafts/123/documents/456"), ["bookings.documents"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/drafts/123/documents/456/review"), ["bookings.review_documents"]);
  assert.deepEqual(apiPermissions("GET", "/api/partner/bookings/drafts/123/documents"), ["bookings.documents"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/submitted/123/confirm"), ["bookings.approve"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/submitted/123/adjustment-preview"), ["bookings.approve"]);
  assert.deepEqual(apiPermissions("POST", "/api/partner/bookings/submitted/123/requirements/retry"), ["bookings.edit", "bookings.documents"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/submitted/123/requirements/retry"), ["readiness.edit"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/submitted/123/requirements/waive"), ["readiness.edit"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/wallet/accounts/self/actions/payout-transition", { action: "START" }), ["wallet.release"]);
  assert.deepEqual(apiPermissions("POST", "/api/partner/wallet/accounts/self/actions/top-up-decision", { decision: "WITHDRAW" }), ["wallet.topup"]);
  assert.deepEqual(apiPermissions("PATCH", "/api/partner/roles/123"), ["OWNER"]);
  assert.deepEqual(apiPermissions("GET", "/api/platform/bookings/restoration-requests"), ["OWNER"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/submitted/123/status-corrections"), ["OWNER"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/submitted/123/status-preview"), ["OWNER"]);
  assert.deepEqual(apiPermissions("GET", "/api/partner/bookings/submitted/123/status-context"), ["bookings.view"]);
  assert.deepEqual(apiPermissions("POST", "/api/partner/bookings/submitted/123/restoration-requests"), ["bookings.cancel"]);
  assert.deepEqual(apiPermissions("POST", "/api/partner/bookings/submitted/123/restoration-requests/456/withdraw"), ["bookings.cancel"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/bookings/submitted/123/restoration-requests/456/decision"), ["OWNER"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/partners/123/status"), ["partners.approve"]);
  assert.deepEqual(apiPermissions("GET", "/api/platform/partners/export"), ["partners.export"]);
  assert.deepEqual(apiPermissions("GET", "/api/platform/partners", { format: "csv" }), ["partners.export"]);
  assert.deepEqual(apiPermissions("PATCH", "/api/platform/partners/123"), ["partners.edit"]);
  assert.deepEqual(apiPermissions("GET", "/api/platform/partners/123"), ["partners.view"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/partners"), ["partners.create"]);
  assert.deepEqual(apiPermissions("POST", "/api/platform/unknown"), ["OWNER"]);
});
test("record predicates stay attached before pagination/counting and preserve unique IDs", () => {
  const access: AccessContext = { userId: "staff", applicationRole: "PARTNER_STAFF", workspace: "PARTNER", partnerCompanyId: "company", owner: false, role: null, permissions: ["bookings.view"], bookingScope: "ASSIGNED", accessExpiresAt: null, suspended: false, expired: false, mustChangePassword: false, emailVerified: true, mfaRequired: false };
  requestAccess.run(access, () => {
    const value = scopeQuery("Booking", "findUnique", { where: { id: "booking" }, take: 25 }) as { where: { id: string; AND: unknown[] }; take: number };
    assert.equal(value.where.id, "booking"); assert.equal(value.take, 25);
    assert.deepEqual(value.where.AND, [{ partnerCompanyId: "company", staffAssignments: { some: { userId: "staff" } } }]);
    assert.match(JSON.stringify(scopeQuery("BookingDocument", "findMany", {})), /staffAssignments/);
    assert.match(JSON.stringify(scopeQuery("Dispute", "count", {})), /booking/);
    assert.match(JSON.stringify(scopeQuery("BookingStatusCorrection", "findMany", {})), /staffAssignments/);
    assert.match(JSON.stringify(scopeQuery("BookingRestorationRequest", "findMany", {})), /staffAssignments/);
    assert.match(JSON.stringify(scopeQuery("BookingRestorationRequestEvent", "findMany", {})), /staffAssignments/);
    assert.match(JSON.stringify(scopeQuery("Notification", "count", {})), /requiredPermission/);
  });
  assert.deepEqual(scopeQuery("Booking", "findMany", { take: 5 }), { take: 5 });
});
