import assert from "node:assert/strict";
import test from "node:test";
import { notifyPartnerProfileUpdated, notifyPartnerStatusChanged } from "./partner-notifications.js";

test("notifyPartnerProfileUpdated creates HIGH priority MESSAGE notifications for partner users", async () => {
  const notificationsCreated: Array<{
    recipientUserId: string;
    category: string;
    priority: string;
    title: string;
    body: string;
    deepLink: string;
    sourceEntityType: string;
    sourceEntityId: string;
  }> = [];

  const mockTx = {
    user: {
      findMany: async () => [
        { id: "user-1", role: "PARTNER_ADMIN", email: "admin@partner.com" },
        { id: "user-2", role: "PARTNER_OPERATOR", email: "ops@partner.com" },
      ],
    },
    notificationPreference: {
      findMany: async () => [],
    },
    notification: {
      createManyAndReturn: async ({ data }: { data: typeof notificationsCreated }) => {
        notificationsCreated.push(...data);
        return data.map((d) => ({ recipientUserId: d.recipientUserId, body: d.body }));
      },
    },
    outboundMail: {
      create: async () => ({ id: "mail-1" }),
    },
  } as unknown as Parameters<typeof notifyPartnerProfileUpdated>[0];

  await notifyPartnerProfileUpdated(mockTx, "partner-123", "audit-456", ["legalName", "city"]);

  assert.equal(notificationsCreated.length, 2);
  assert.equal(notificationsCreated[0]?.recipientUserId, "user-1");
  assert.equal(notificationsCreated[1]?.recipientUserId, "user-2");
  assert.equal(notificationsCreated[0]?.category, "MESSAGE");
  assert.equal(notificationsCreated[0]?.priority, "HIGH");
  assert.equal(notificationsCreated[0]?.title, "Company profile updated");
  assert.equal(notificationsCreated[0]?.deepLink, "/partner/settings?tab=profile");
  assert.ok(notificationsCreated[0]?.body.includes("Legal name, City"));
  assert.equal(notificationsCreated[0]?.sourceEntityType, "partner_company");
  assert.equal(notificationsCreated[0]?.sourceEntityId, "audit-456");
});

test("notifyPartnerProfileUpdated honors muted notification preferences", async () => {
  const notificationsCreated: Array<{
    recipientUserId: string;
    category: string;
  }> = [];

  const mockTx = {
    user: {
      findMany: async () => [
        { id: "user-1", role: "PARTNER_ADMIN", email: "admin@partner.com" },
        { id: "user-2", role: "PARTNER_OPERATOR", email: "ops@partner.com" },
      ],
    },
    notificationPreference: {
      findMany: async () => [{ userId: "user-2" }],
    },
    notification: {
      createManyAndReturn: async ({ data }: { data: typeof notificationsCreated }) => {
        notificationsCreated.push(...data);
        return data.map((d) => ({ recipientUserId: d.recipientUserId }));
      },
    },
    outboundMail: {
      create: async () => ({ id: "mail-1" }),
    },
  } as unknown as Parameters<typeof notifyPartnerProfileUpdated>[0];

  await notifyPartnerProfileUpdated(mockTx, "partner-123", "audit-456", ["city"]);

  assert.equal(notificationsCreated.length, 1);
  assert.equal(notificationsCreated[0]?.recipientUserId, "user-1");
});

test("notifyPartnerStatusChanged creates notification for partner status transitions", async () => {
  const notificationsCreated: Array<{
    recipientUserId: string;
    title: string;
    body: string;
  }> = [];

  const mockTx = {
    user: {
      findMany: async () => [
        { id: "user-1", role: "PARTNER_ADMIN", email: "admin@partner.com" },
      ],
    },
    notificationPreference: {
      findMany: async () => [],
    },
    notification: {
      createManyAndReturn: async ({ data }: { data: typeof notificationsCreated }) => {
        notificationsCreated.push(...data);
        return data.map((d) => ({ recipientUserId: d.recipientUserId, body: d.body }));
      },
    },
    outboundMail: {
      create: async () => ({ id: "mail-1" }),
    },
  } as unknown as Parameters<typeof notifyPartnerStatusChanged>[0];

  await notifyPartnerStatusChanged(mockTx, "partner-123", "audit-789", "PENDING_REVIEW", "ACTIVE", "Approved by executive team");

  assert.equal(notificationsCreated.length, 1);
  assert.equal(notificationsCreated[0]?.title, "Partner status updated");
  assert.ok(notificationsCreated[0]?.body.includes("PENDING_REVIEW to ACTIVE"));
  assert.ok(notificationsCreated[0]?.body.includes("Approved by executive team"));
});
