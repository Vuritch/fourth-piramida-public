import assert from "node:assert/strict";
import test from "node:test";

import {
  PartnerCompanyService,
  PartnerCompanyTransitionError,
} from "./partner.service.js";
import type {
  PartnerCompanyRecord,
  PartnerCompanyRepository,
  PartnerCompanyStatus,
} from "./partner.repository.js";
import { requestAccess } from "../../access-context.js";
import { AccessError } from "../access/access.service.js";
import type { AccessContext } from "@fourth-piramida/access";

function createMockRepository(initialStatus: PartnerCompanyStatus = "DRAFT"): {
  repository: PartnerCompanyRepository;
  lastUpdatedStatus: PartnerCompanyStatus | null;
  lastArchivedAt: Date | null | undefined;
} {
  const currentRecord: { -readonly [K in keyof PartnerCompanyRecord]: PartnerCompanyRecord[K] } = {
    id: "019318b2-5b92-7000-8000-000000000001",
    legalName: "Test Travel Agency Ltd",
    displayName: "Test Travel Agency",
    country: "Egypt",
    city: "Cairo",
    businessType: "Tour Operator",
    website: "https://example.com",
    contactName: "Omar Admin",
    contactEmail: "admin@example.com",
    contactPhone: "+201000000000",
    preferredSettlementCurrency: "USD",
    scheduledSettlementCurrency: null,
    scheduledSettlementCurrencyEffectiveAt: null,
    estimatedMonthlyVolume: "100+",
    applicationNotes: null,
    status: initialStatus,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    archivedAt: initialStatus === "ARCHIVED" ? new Date("2026-01-01T00:00:00Z") : null,
  };

  const state = {
    lastUpdatedStatus: null as PartnerCompanyStatus | null,
    lastArchivedAt: undefined as Date | null | undefined,
  };

  const repository: PartnerCompanyRepository = {
    async listRecords() { return [currentRecord]; },
    async listFiltered() { return [currentRecord]; },
    async pageRecords() {
      return {
        items: [currentRecord],
        total: 1,
        nextCursor: null,
        stats: { total: 1, active: 1, pending: 0, changesRequested: 0, drafts: 0, inactive: 0, archived: 0 },
      };
    },
    async findById(id: string) {
      if (id === currentRecord.id) return currentRecord;
      return null;
    },
    async createDraft() { return currentRecord; },
    async updateProfile() { return currentRecord; },
    async updateStatus(id, status, archivedAt) {
      state.lastUpdatedStatus = status;
      state.lastArchivedAt = archivedAt;
      currentRecord.status = status;
      currentRecord.archivedAt = archivedAt;
      currentRecord.updatedAt = new Date();
      return { ...currentRecord };
    },
  };

  return { repository, ...state, get lastUpdatedStatus() { return state.lastUpdatedStatus; }, get lastArchivedAt() { return state.lastArchivedAt; } };
}

test("Admin can change partner status freely between any valid statuses (DRAFT -> ACTIVE directly)", async () => {
  const mock = createMockRepository("DRAFT");
  const service = new PartnerCompanyService(mock.repository);

  const updated = await service.changeStatus(
    "019318b2-5b92-7000-8000-000000000001",
    "ACTIVE",
    { actorId: "admin-1", requestId: null, reason: "Direct activation per admin review" },
  );

  assert.equal(updated.status, "ACTIVE");
  assert.equal(mock.lastUpdatedStatus, "ACTIVE");
  assert.equal(mock.lastArchivedAt, null);
});

test("Admin can change partner status from ACTIVE to SUSPENDED, and reactivate from SUSPENDED to ACTIVE", async () => {
  const mock = createMockRepository("ACTIVE");
  const service = new PartnerCompanyService(mock.repository);

  // Suspend
  const suspended = await service.changeStatus(
    "019318b2-5b92-7000-8000-000000000001",
    "SUSPENDED",
    { actorId: "admin-1", requestId: null, reason: "Temporary suspension for audit" },
  );
  assert.equal(suspended.status, "SUSPENDED");
  assert.equal(mock.lastUpdatedStatus, "SUSPENDED");

  // Reactivate
  const reactivated = await service.changeStatus(
    "019318b2-5b92-7000-8000-000000000001",
    "ACTIVE",
    { actorId: "admin-1", requestId: null, reason: "Audit completed, reactivating" },
  );
  assert.equal(reactivated.status, "ACTIVE");
  assert.equal(mock.lastUpdatedStatus, "ACTIVE");
});

test("Archiving partner records timestamp, and unarchiving clears archivedAt timestamp", async () => {
  const mockActive = createMockRepository("ACTIVE");
  const serviceActive = new PartnerCompanyService(mockActive.repository);

  const archived = await serviceActive.changeStatus(
    "019318b2-5b92-7000-8000-000000000001",
    "ARCHIVED",
    { actorId: "admin-1", requestId: null, reason: "Agency ceased operations" },
  );
  assert.equal(archived.status, "ARCHIVED");
  assert.ok(mockActive.lastArchivedAt instanceof Date);

  // Unarchive / revive
  const mockArchived = createMockRepository("ARCHIVED");
  const serviceArchived = new PartnerCompanyService(mockArchived.repository);

  const revived = await serviceArchived.changeStatus(
    "019318b2-5b92-7000-8000-000000000001",
    "ACTIVE",
    { actorId: "admin-1", requestId: null, reason: "Reopening partner agreement" },
  );
  assert.equal(revived.status, "ACTIVE");
  assert.equal(mockArchived.lastArchivedAt, null);
});

test("Same status transition returns current view immediately without calling repository", async () => {
  const mock = createMockRepository("ACTIVE");
  const service = new PartnerCompanyService(mock.repository);

  const unchanged = await service.changeStatus(
    "019318b2-5b92-7000-8000-000000000001",
    "ACTIVE",
  );
  assert.equal(unchanged.status, "ACTIVE");
  assert.equal(mock.lastUpdatedStatus, null);
});

test("Invalid status transition throws PartnerCompanyTransitionError", async () => {
  const mock = createMockRepository("ACTIVE");
  const service = new PartnerCompanyService(mock.repository);

  await assert.rejects(
    async () => {
      await service.changeStatus(
        "019318b2-5b92-7000-8000-000000000001",
        "NON_EXISTENT_STATUS" as PartnerCompanyStatus,
      );
    },
    (err: unknown) => err instanceof PartnerCompanyTransitionError,
  );
});

test("changeStatus enforces partners.approve capability when access store is populated", async () => {
  const mock = createMockRepository("PENDING_REVIEW");
  const service = new PartnerCompanyService(mock.repository);

  const baseAccess: AccessContext = {
    userId: "staff-1",
    applicationRole: "PLATFORM_STAFF",
    workspace: "PLATFORM",
    partnerCompanyId: null,
    owner: false,
    role: { id: "role-1", name: "Staff", version: 1 },
    permissions: ["partners.view", "partners.edit"],
    bookingScope: "ALL",
    accessExpiresAt: null,
    suspended: false,
    expired: false,
    mustChangePassword: false,
    emailVerified: true,
    mfaRequired: false,
  };

  // Missing partners.approve
  await requestAccess.run(baseAccess, async () => {
    await assert.rejects(
      async () => {
        await service.changeStatus(
          "019318b2-5b92-7000-8000-000000000001",
          "ACTIVE",
        );
      },
      (err: unknown) => err instanceof AccessError,
    );
  });

  // With partners.approve
  await requestAccess.run(
    { ...baseAccess, permissions: ["partners.view", "partners.approve"] },
    async () => {
      const result = await service.changeStatus(
        "019318b2-5b92-7000-8000-000000000001",
        "ACTIVE",
      );
      assert.equal(result.status, "ACTIVE");
    },
  );
});
