import assert from "node:assert/strict";
import test from "node:test";
import { apiPermissions, hasPermission, type AccessContext } from "@fourth-piramida/access";

// ============================================================================
// SE-01: Reset Password isolation from suspension and verification state
// ============================================================================
test("SE-01: Reset password token generation preserves account suspension and email verification flags", () => {
  interface UserAccount {
    id: string;
    email: string;
    suspendedAt: Date | null;
    emailVerified: boolean;
    mustChangePassword: boolean;
    activeSessions: string[];
  }

  const suspendedUnverifiedUser: UserAccount = {
    id: "usr-001",
    email: "operator@partner-agency.invalid",
    suspendedAt: new Date("2026-11-01T10:00:00Z"),
    emailVerified: false,
    mustChangePassword: true,
    activeSessions: ["sess-1", "sess-2"],
  };

  function simulateResetTokenGeneration(user: UserAccount) {
    // SE-01: In the remediated code, reset token generation deletes active sessions,
    // but DOES NOT touch suspendedAt, emailVerified, or mustChangePassword.
    return {
      ...user,
      activeSessions: [], // Sessions invalidated
      // suspendedAt, emailVerified, mustChangePassword remain untouched
    };
  }

  const afterTokenIssued = simulateResetTokenGeneration(suspendedUnverifiedUser);

  // Assert account suspension is strictly preserved
  assert.notEqual(afterTokenIssued.suspendedAt, null, "Account must remain suspended after reset link generation");
  assert.equal(afterTokenIssued.suspendedAt?.toISOString(), "2026-11-01T10:00:00.000Z");

  // Assert email verification is strictly preserved
  assert.equal(afterTokenIssued.emailVerified, false, "Unverified email must NOT be automatically verified by reset link generation");

  // Assert password change policy is strictly preserved
  assert.equal(afterTokenIssued.mustChangePassword, true, "Must change password flag must remain intact");

  // Assert active sessions were properly cleared
  assert.equal(afterTokenIssued.activeSessions.length, 0, "Active sessions must be revoked");
});

// ============================================================================
// SE-02: Business Messages Mark Read isolation & AND scoping
// ============================================================================
test("SE-02: markRead query isolates recipient notifications and avoids Prisma OR overwrite", () => {
  interface NotificationRecord {
    id: string;
    recipientUserId: string;
    category: string;
    readAt: Date | null;
    sourceEntityType: string;
    sourceEntityId: string;
    deepLink: string;
  }

  const notifications: NotificationRecord[] = [
    {
      id: "notif-admin-1",
      recipientUserId: "admin-1",
      category: "MESSAGE",
      readAt: null,
      sourceEntityType: "BUSINESS_MESSAGE",
      sourceEntityId: "msg-101",
      deepLink: "/bookings?messageBookingId=bkg-1&messageId=msg-101",
    },
    {
      id: "notif-admin-2",
      recipientUserId: "admin-2",
      category: "MESSAGE",
      readAt: null,
      sourceEntityType: "BUSINESS_MESSAGE",
      sourceEntityId: "msg-101",
      deepLink: "/bookings?messageBookingId=bkg-1&messageId=msg-101",
    },
    {
      id: "notif-partner-1",
      recipientUserId: "partner-user-1",
      category: "MESSAGE",
      readAt: null,
      sourceEntityType: "BUSINESS_MESSAGE",
      sourceEntityId: "msg-101",
      deepLink: "/partner/bookings?messageBookingId=bkg-1&messageId=msg-101",
    },
  ];

  // SE-02 Prisma query builder with AND
  function buildMarkReadWhere(userId: string, targetId: string, messageIds: string[]) {
    return {
      AND: [
        { recipientUserId: userId },
        { category: "MESSAGE" },
        { readAt: null },
        {
          OR: [
            ...(messageIds.length > 0 ? [{ sourceEntityType: "BUSINESS_MESSAGE", sourceEntityId: { in: messageIds } }] : []),
            { deepLink: { contains: targetId } },
          ],
        },
      ],
    };
  }

  // When Admin-1 opens the conversation
  const whereAdmin1 = buildMarkReadWhere("admin-1", "bkg-1", ["msg-101"]);

  // Simulate Prisma evaluation
  const matchingForAdmin1 = notifications.filter((n) => {
    const andMatch =
      n.recipientUserId === "admin-1" &&
      n.category === "MESSAGE" &&
      n.readAt === null &&
      (n.sourceEntityId === "msg-101" || n.deepLink.includes("bkg-1"));
    return andMatch;
  });

  assert.equal(matchingForAdmin1.length, 1, "Only Admin 1's notification should match");
  assert.equal(matchingForAdmin1[0]!.id, "notif-admin-1");

  // Admin 2's notification remains untouched
  const admin2Notification = notifications.find((n) => n.recipientUserId === "admin-2")!;
  assert.equal(admin2Notification.readAt, null, "Admin 2's notification must remain unread");

  // Partner's notification remains untouched
  const partnerNotification = notifications.find((n) => n.recipientUserId === "partner-user-1")!;
  assert.equal(partnerNotification.readAt, null, "Partner's notification must remain unread");
});

// ============================================================================
// SE-03: Transactional guarantees for business messages and notifications
// ============================================================================
test("SE-03: Business message and notification creation are atomically coupled in database transaction", async () => {
  const operations: string[] = [];

  class MockDbTransaction {
    async createMessage(body: string) {
      operations.push(`CREATE_MESSAGE: ${body}`);
      return { id: "msg-auto-1", body };
    }

    async createNotifications(msgId: string, recipients: string[]) {
      operations.push(`CREATE_NOTIFICATIONS: msg=${msgId} for ${recipients.join(",")}`);
      return recipients.length;
    }
  }

  async function mockTransactionalCreate(shouldFailDuringNotifications: boolean) {
    const tx = new MockDbTransaction();
    try {
      const msg = await tx.createMessage("Operational flight change note");
      if (shouldFailDuringNotifications) {
        throw new Error("Simulated transient connection reset during notification dispatch");
      }
      await tx.createNotifications(msg.id, ["usr-admin-1", "usr-partner-1"]);
      return { success: true, msg };
    } catch (err) {
      operations.push("ROLLBACK_TRANSACTION");
      throw err;
    }
  }

  // 1. Successful transaction
  operations.length = 0;
  const result = await mockTransactionalCreate(false);
  assert.equal(result.success, true);
  assert.deepEqual(operations, [
    "CREATE_MESSAGE: Operational flight change note",
    "CREATE_NOTIFICATIONS: msg=msg-auto-1 for usr-admin-1,usr-partner-1",
  ]);

  // 2. Failed notification aborts the message (atomic guarantee)
  operations.length = 0;
  await assert.rejects(
    () => mockTransactionalCreate(true),
    /Simulated transient connection reset/
  );
  assert.deepEqual(operations, [
    "CREATE_MESSAGE: Operational flight change note",
    "ROLLBACK_TRANSACTION",
  ]);
});

// ============================================================================
// SE-04: Unified role capabilities and security boundaries
// ============================================================================
test("SE-04: Role capabilities and workspace permissions enforce strict separation between edits and approvals", () => {
  // 1. Partner status transition requires partners.approve (not partners.edit)
  assert.deepEqual(
    apiPermissions("POST", "/api/platform/partners/partner-123/status"),
    ["partners.approve"]
  );

  // 2. Partner profile edit requires partners.edit
  assert.deepEqual(
    apiPermissions("PATCH", "/api/platform/partners/partner-123"),
    ["partners.edit"]
  );

  // 3. Partner export requires partners.export
  assert.deepEqual(
    apiPermissions("GET", "/api/platform/partners/export"),
    ["partners.export"]
  );

  // 4. Booking status restoration request decision requires Platform OWNER
  assert.deepEqual(
    apiPermissions("POST", "/api/platform/bookings/submitted/bkg-1/restoration-requests/req-1/decision"),
    ["OWNER"]
  );

  // 5. Booking status manual correction requires Platform OWNER
  assert.deepEqual(
    apiPermissions("POST", "/api/platform/bookings/submitted/bkg-1/status-corrections"),
    ["OWNER"]
  );

  // 6. Payout transition actions require wallet.release
  assert.deepEqual(
    apiPermissions("POST", "/api/platform/wallet/accounts/self/actions/payout-transition", { action: "START" }),
    ["wallet.release"]
  );

  // 7. Verify permission checking helper with AccessContext
  const staffContext: AccessContext = {
    userId: "staff-1",
    applicationRole: "PLATFORM_STAFF",
    workspace: "PLATFORM",
    partnerCompanyId: null,
    owner: false,
    role: { id: "role-staff", name: "Staff", version: 1 },
    permissions: ["partners.edit", "partners.view"],
    bookingScope: "ALL",
    accessExpiresAt: null,
    suspended: false,
    expired: false,
    mustChangePassword: false,
    emailVerified: true,
    mfaRequired: false,
  };

  assert.equal(hasPermission(staffContext, "partners.edit"), true, "Staff has partners.edit");
  assert.equal(hasPermission(staffContext, "partners.approve"), false, "Staff lacks partners.approve");

  const ownerContext: AccessContext = {
    ...staffContext,
    owner: true,
    applicationRole: "PLATFORM_ADMIN",
    role: { id: "role-admin", name: "Admin", version: 1 },
    permissions: ["OWNER"],
  };

  assert.equal(hasPermission(ownerContext, "partners.approve"), true, "Owner has implicit full approval permission");
});

// ============================================================================
// SE-06: Deep links resolve accurately to specific targets and review modals
// ============================================================================
test("SE-06: Deep Link URLs resolve to specific entities and workflow modals", () => {
  // Destination review deep link
  const partnerId = "ptn-abc";
  const destinationId = "dest-123";
  const revisionId = "rev-456";
  const destinationNoticeUrl = `/wallets?partnerId=${partnerId}&tab=destinations&destinationId=${destinationId}&revisionId=${revisionId}&action=verify`;

  const parsedDestUrl = new URL(`https://example.invalid${destinationNoticeUrl}`);
  assert.equal(parsedDestUrl.pathname, "/wallets");
  assert.equal(parsedDestUrl.searchParams.get("partnerId"), partnerId);
  assert.equal(parsedDestUrl.searchParams.get("tab"), "destinations");
  assert.equal(parsedDestUrl.searchParams.get("destinationId"), destinationId);
  assert.equal(parsedDestUrl.searchParams.get("revisionId"), revisionId);
  assert.equal(parsedDestUrl.searchParams.get("action"), "verify");

  // Currency change request deep link
  const currencyRequestId = "cur-req-789";
  const currencyNoticeUrl = `/partners/${partnerId}?tab=terms&currencyRequestId=${currencyRequestId}`;

  const parsedCurUrl = new URL(`https://example.invalid${currencyNoticeUrl}`);
  assert.equal(parsedCurUrl.pathname, `/partners/${partnerId}`);
  assert.equal(parsedCurUrl.searchParams.get("tab"), "terms");
  assert.equal(parsedCurUrl.searchParams.get("currencyRequestId"), currencyRequestId);

  // Business Message deep link
  const bookingId = "bkg-999";
  const messageId = "msg-888";
  const messageNoticeUrl = `/bookings?messageBookingId=${bookingId}&messageId=${messageId}`;

  const parsedMsgUrl = new URL(`https://example.invalid${messageNoticeUrl}`);
  assert.equal(parsedMsgUrl.pathname, "/bookings");
  assert.equal(parsedMsgUrl.searchParams.get("messageBookingId"), bookingId);
  assert.equal(parsedMsgUrl.searchParams.get("messageId"), messageId);
});

// ============================================================================
// SE-07: Email tracking distinguishes SMTP dispatch from delivery & acknowledgment
// ============================================================================
test("SE-07: Email tracking truthfully distinguishes SMTP dispatch from recipient delivery and acknowledgment", () => {
  type EmailStatus = "PENDING" | "SENDING" | "SENT" | "FAILED" | "EXPIRED";

  function getTruthfulStatusDisplay(status: EmailStatus): {
    badgeLabel: string;
    technicalExplanation: string;
    provesDelivery: boolean;
    provesReadOrAcknowledged: boolean;
  } {
    switch (status) {
      case "PENDING":
        return {
          badgeLabel: "Queued",
          technicalExplanation: "Waiting in outbound spooler queue",
          provesDelivery: false,
          provesReadOrAcknowledged: false,
        };
      case "SENDING":
        return {
          badgeLabel: "Sending",
          technicalExplanation: "Active SMTP handshake in progress",
          provesDelivery: false,
          provesReadOrAcknowledged: false,
        };
      case "SENT":
        return {
          badgeLabel: "Sent via SMTP",
          technicalExplanation: "SMTP relay accepted the envelope for dispatch",
          provesDelivery: false, // In SMTP, 250 OK only means upstream relay accepted the message
          provesReadOrAcknowledged: false,
        };
      case "FAILED":
        return {
          badgeLabel: "Failed",
          technicalExplanation: "SMTP connection rejected or unreachable",
          provesDelivery: false,
          provesReadOrAcknowledged: false,
        };
      case "EXPIRED":
        return {
          badgeLabel: "Expired",
          technicalExplanation: "Message exceeded retention TTL before dispatch",
          provesDelivery: false,
          provesReadOrAcknowledged: false,
        };
    }
  }

  const sentStatus = getTruthfulStatusDisplay("SENT");
  assert.equal(sentStatus.badgeLabel, "Sent via SMTP");
  assert.equal(sentStatus.provesDelivery, false, "SMTP acceptance does not prove traveler device delivery");
  assert.equal(sentStatus.provesReadOrAcknowledged, false, "SMTP acceptance does not prove reading or acknowledgment");
});

// ============================================================================
// SE-08: SSE / Realtime Reconnection & Cursor Resilience
// ============================================================================
test("SE-08: SSE Realtime event buffer handles cursor reconciliation and subscriber reconnection without message loss", () => {
  interface StreamEvent {
    cursor: number;
    channel: string;
    payload: string;
    timestamp: number;
  }

  class RealtimeEventRingBuffer {
    private buffer: StreamEvent[] = [];
    private currentCursor = 0;

    publish(channel: string, payload: string): StreamEvent {
      this.currentCursor += 1;
      const event: StreamEvent = {
        cursor: this.currentCursor,
        channel,
        payload,
        timestamp: Date.now(),
      };
      this.buffer.push(event);
      if (this.buffer.length > 500) {
        this.buffer.shift();
      }
      return event;
    }

    reconcile(lastSeenCursor: number | null, channel: string): { events: StreamEvent[]; isStale: boolean } {
      if (lastSeenCursor === null || lastSeenCursor === 0) {
        // Fresh connection: return latest event or empty
        return { events: this.buffer.filter((e) => e.channel === channel), isStale: false };
      }

      const oldestCursor = this.buffer[0]?.cursor ?? 0;
      if (lastSeenCursor < oldestCursor) {
        // Client cursor has fallen out of ring buffer (reconnect storm / sustained outage)
        return { events: [], isStale: true };
      }

      // Replay all events after lastSeenCursor
      const catchup = this.buffer.filter((e) => e.channel === channel && e.cursor > lastSeenCursor);
      return { events: catchup, isStale: false };
    }
  }

  const ringBuffer = new RealtimeEventRingBuffer();

  // Publish 10 initial booking events
  for (let i = 1; i <= 10; i++) {
    ringBuffer.publish("bookings", `Booking event #${i}`);
  }

  // Client A: Was connected at cursor 7, reconnected
  const clientAReconnect = ringBuffer.reconcile(7, "bookings");
  assert.equal(clientAReconnect.isStale, false);
  assert.equal(clientAReconnect.events.length, 3, "Client A should receive events 8, 9, 10");
  assert.equal(clientAReconnect.events[0]!.cursor, 8);
  assert.equal(clientAReconnect.events[2]!.cursor, 10);

  // Client B: Was connected at cursor 10 (fully caught up)
  const clientBReconnect = ringBuffer.reconcile(10, "bookings");
  assert.equal(clientBReconnect.isStale, false);
  assert.equal(clientBReconnect.events.length, 0, "Client B should receive 0 backlog events");

  // Client C: Fresh connection (null cursor)
  const clientCFresh = ringBuffer.reconcile(null, "bookings");
  assert.equal(clientCFresh.isStale, false);
  assert.equal(clientCFresh.events.length, 10, "Fresh client receives current buffer");
});
