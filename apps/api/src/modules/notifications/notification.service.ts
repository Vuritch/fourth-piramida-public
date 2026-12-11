import { database, databaseSchemaSql } from "../../database.js";
import { recordAudit } from "../audit/audit-recording.js";
import { retryDatabaseTransaction } from "../../operational-error.js";

export const notificationCategories = ["BOOKING", "PICKUP", "STATEMENT", "FINANCE", "WALLET", "EXCEPTION", "HOTEL", "MESSAGE", "DISPUTE", "CHAT"] as const;
export type NotificationCategory = typeof notificationCategories[number];

export class NotificationNotFoundError extends Error {
  constructor() { super("The notification was not found."); this.name = "NotificationNotFoundError"; }
}

export class NotificationService {
  unreadCount(userId: string) {
    return database.notification.count({ where: { recipientUserId: userId, readAt: null, archivedAt: null, category: { not: "CHAT" } } });
  }

  async list(userId: string, input: Readonly<{ unreadOnly: boolean; archived: boolean;
    category: NotificationCategory | null; cursor?: string; limit?: number; search?: string }>) {
    const where = { recipientUserId: userId, archivedAt: input.archived ? { not: null } : null,
      ...(input.unreadOnly ? { readAt: null } : {}),
      category: input.category ? input.category : { not: "CHAT" as const },
      ...(input.search ? { OR: [
        { title: { contains: input.search, mode: "insensitive" as const } },
        { body: { contains: input.search, mode: "insensitive" as const } },
        { category: { contains: input.search, mode: "insensitive" as const } },
      ] } : {}) };
    const limit = input.limit ?? 100;
    const [found, unreadCount, total, highCount] = await Promise.all([
      database.notification.findMany({ where, select: { id: true, category: true, priority: true,
        title: true, body: true, deepLink: true, readAt: true, archivedAt: true, createdAt: true,
        sourceEntityType: true, sourceEntityId: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1,
        ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}) }),
      this.unreadCount(userId),
      limit <= 8 ? Promise.resolve(null) : database.notification.count({ where }),
      limit <= 8 ? Promise.resolve(null) : database.notification.count({ where: { ...where, priority: "HIGH" } }),
    ]);
    const page = found.slice(0, limit);
    // Resolve entity links with query parameters for direct navigation while retaining tenant security checks
    const bookingEventIds = page.filter((r) => r.sourceEntityType === "BOOKING_LIFECYCLE_EVENT" && !r.deepLink.includes("?")).map((r) => r.sourceEntityId);
    const pickupEventIds = page.filter((r) => r.sourceEntityType === "PICKUP_ASSIGNMENT_EVENT" && !r.deepLink.includes("?")).map((r) => r.sourceEntityId);
    const exceptionIds = page.filter((r) => (r.sourceEntityType === "EXCEPTION_REQUEST" || r.sourceEntityType === "EXCEPTION_DECISION") && !r.deepLink.includes("?")).map((r) => r.sourceEntityId);
    const disputeEventIds = page.filter((r) => r.sourceEntityType === "DISPUTE_EVENT" && !r.deepLink.includes("?")).map((r) => r.sourceEntityId);
    const statementEventIds = page.filter((r) => r.sourceEntityType === "STATEMENT_EVENT" && !r.deepLink.includes("?")).map((r) => r.sourceEntityId);
    const messageIds = page.filter((r) => r.sourceEntityType === "BUSINESS_MESSAGE" && !r.deepLink.includes("?")).map((r) => r.sourceEntityId);

    const needsResolution = bookingEventIds.length || pickupEventIds.length || exceptionIds.length ||
      disputeEventIds.length || statementEventIds.length || messageIds.length ||
      page.some((r) => ["BOOKING", "DISPUTE", "STATEMENT", "partner_statement", "BOOKING_FINANCIAL_REVIEW", "PARTNER_MONEY_TRANSFER", "PAYMENT_REMINDER", "PARTNER_COMPANY", "partner_company"].includes(r.sourceEntityType));

    const [recipient, bookingEvents, pickupEvents, exceptions, disputeEvents, statementEvents, messages] = needsResolution ? await Promise.all([
      database.user.findUnique({ where: { id: userId }, select: { role: true, partnerCompanyId: true } }),
      bookingEventIds.length ? database.bookingLifecycleEvent.findMany({ where: { id: { in: bookingEventIds } },
        select: { id: true, bookingId: true, booking: { select: { partnerCompanyId: true } } } }) : Promise.resolve([]),
      pickupEventIds.length ? database.bookingPickupAssignmentEvent.findMany({ where: { id: { in: pickupEventIds } },
        select: { id: true, bookingId: true, booking: { select: { partnerCompanyId: true } } } }) : Promise.resolve([]),
      exceptionIds.length ? database.bookingExceptionCase.findMany({ where: { id: { in: exceptionIds } },
        select: { id: true, bookingId: true, booking: { select: { partnerCompanyId: true } } } }) : Promise.resolve([]),
      disputeEventIds.length ? database.disputeEvent.findMany({ where: { id: { in: disputeEventIds } },
        select: { id: true, disputeId: true, dispute: { select: { partnerCompanyId: true } } } }) : Promise.resolve([]),
      statementEventIds.length ? database.partnerStatementEvent.findMany({ where: { id: { in: statementEventIds } },
        select: { id: true, statementId: true, statement: { select: { partnerCompanyId: true } } } }) : Promise.resolve([]),
      messageIds.length ? database.businessMessage.findMany({ where: { id: { in: messageIds } },
        select: { id: true, bookingId: true, statementId: true, disputeId: true } }) : Promise.resolve([]),
    ]) : [null, [], [], [], [], [], []];

    const isAdmin = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(recipient?.role ?? "");
    const partnerId = recipient?.partnerCompanyId;
    const canAccessPartner = (cId?: string | null) => isAdmin || (Boolean(partnerId) && partnerId === cId);

    const bookingEventsMap = new Map(bookingEvents.map((e) => [e.id, e]));
    const pickupEventsMap = new Map(pickupEvents.map((e) => [e.id, e]));
    const exceptionsMap = new Map(exceptions.map((e) => [e.id, e]));
    const disputeEventsMap = new Map(disputeEvents.map((e) => [e.id, e]));
    const statementEventsMap = new Map(statementEvents.map((e) => [e.id, e]));
    const messagesMap = new Map(messages.map((e) => [e.id, e]));

    const rows = page.map(({ sourceEntityType, sourceEntityId, ...row }) => {
      if (row.category === "MESSAGE" && row.deepLink.includes("bookingId=")) {
        return { ...row, deepLink: row.deepLink.replace(/([?&])bookingId=([^&#]+)/, "$1messageBookingId=$2") };
      }
      if (row.deepLink.includes("?")) {
        let link = row.deepLink;
        if (isAdmin && link.includes("action=cancellation") && link.startsWith("/bookings")) {
          link = link.replace("/bookings", "/approvals").replace("action=cancellation", "tab=CANCELLATIONS");
        }
        return { ...row, deepLink: link };
      }

      let resolvedLink = row.deepLink;

      if (sourceEntityType === "BOOKING_LIFECYCLE_EVENT") {
        const event = bookingEventsMap.get(sourceEntityId);
        if (event && canAccessPartner(event.booking.partnerCompanyId)) {
          if (row.deepLink === "/approvals") {
            resolvedLink = isAdmin ? `/approvals?bookingId=${event.bookingId}` : `/partner/bookings?bookingId=${event.bookingId}`;
          } else {
            resolvedLink = isAdmin ? `/bookings?bookingId=${event.bookingId}` : `/partner/bookings?bookingId=${event.bookingId}`;
          }
        }
      } else if (sourceEntityType === "BOOKING") {
        resolvedLink = isAdmin ? `/bookings?bookingId=${sourceEntityId}` : `/partner/bookings?bookingId=${sourceEntityId}`;
      } else if (sourceEntityType === "PICKUP_ASSIGNMENT_EVENT") {
        const event = pickupEventsMap.get(sourceEntityId);
        if (event && canAccessPartner(event.booking.partnerCompanyId)) {
          resolvedLink = isAdmin ? `/bookings?bookingId=${event.bookingId}` : `/partner/bookings?bookingId=${event.bookingId}`;
        }
      } else if (sourceEntityType === "EXCEPTION_REQUEST" || sourceEntityType === "EXCEPTION_DECISION") {
        const exc = exceptionsMap.get(sourceEntityId);
        if (exc && canAccessPartner(exc.booking.partnerCompanyId)) {
          resolvedLink = isAdmin ? `/approvals?tab=CANCELLATIONS&bookingId=${exc.bookingId}` : `/partner/bookings?bookingId=${exc.bookingId}`;
        }
      } else if (sourceEntityType === "BOOKING_FINANCIAL_REVIEW") {
        if (isAdmin) resolvedLink = `/finance?tab=reviews&bookingId=${sourceEntityId}`;
      } else if ((sourceEntityType === "DISPUTE" || sourceEntityType === "dispute")) {
        resolvedLink = isAdmin ? `/disputes?id=${sourceEntityId}` : `/partner/disputes?id=${sourceEntityId}`;
      } else if (sourceEntityType === "DISPUTE_EVENT") {
        const event = disputeEventsMap.get(sourceEntityId);
        if (event && canAccessPartner(event.dispute.partnerCompanyId)) {
          resolvedLink = isAdmin ? `/disputes?id=${event.disputeId}` : `/partner/disputes?id=${event.disputeId}`;
        }
      } else if (sourceEntityType === "STATEMENT" || sourceEntityType === "partner_statement") {
        resolvedLink = isAdmin ? `/statements?statementId=${sourceEntityId}` : `/partner/statements?statementId=${sourceEntityId}`;
      } else if (sourceEntityType === "STATEMENT_EVENT") {
        const event = statementEventsMap.get(sourceEntityId);
        if (event && canAccessPartner(event.statement.partnerCompanyId)) {
          resolvedLink = isAdmin ? `/statements?statementId=${event.statementId}` : `/partner/statements?statementId=${event.statementId}`;
        }
      } else if (sourceEntityType === "PARTNER_MONEY_TRANSFER") {
        resolvedLink = "/partner/finance?tab=transfers";
      } else if (sourceEntityType === "PAYMENT_REMINDER") {
        resolvedLink = "/partner/finance?tab=balances";
      } else if (sourceEntityType === "BUSINESS_MESSAGE") {
        const msg = messagesMap.get(sourceEntityId);
        if (msg) {
          if (msg.bookingId) {
            resolvedLink = isAdmin ? `/bookings?messageBookingId=${msg.bookingId}` : `/partner/bookings?messageBookingId=${msg.bookingId}`;
          } else if (msg.statementId) {
            resolvedLink = isAdmin ? `/statements?statementId=${msg.statementId}` : `/partner/statements?statementId=${msg.statementId}`;
          } else if (msg.disputeId) {
            resolvedLink = isAdmin ? `/disputes?id=${msg.disputeId}` : `/partner/disputes?id=${msg.disputeId}`;
          }
        }
      } else if (sourceEntityType === "PARTNER_COMPANY" || sourceEntityType === "partner_company") {
        if (row.deepLink === "/statements") {
          resolvedLink = `/statements?partnerId=${sourceEntityId}`;
        } else if (isAdmin) {
          resolvedLink = `/partners/${sourceEntityId}`;
        }
      }

      return { ...row, deepLink: resolvedLink };
    });
    return { rows, unreadCount, ...(total !== null ? { total } : {}),
      ...(highCount !== null ? { highCount } : {}),
      nextCursor: found.length > limit ? rows[rows.length - 1]?.id ?? null : null };
  }

  async markRead(userId: string, notificationId: string) {
    const changed = await database.notification.updateMany({ where: { id: notificationId,
      recipientUserId: userId, archivedAt: null, readAt: null }, data: { readAt: new Date() } });
    if (!changed.count && !await database.notification.findFirst({ where: { id: notificationId,
      recipientUserId: userId, archivedAt: null }, select: { id: true } })) throw new NotificationNotFoundError();
    return { id: notificationId, read: true };
  }

  async markAllRead(userId: string) {
    const changed = await database.notification.updateMany({ where: { recipientUserId: userId,
      archivedAt: null, readAt: null, category: { not: "CHAT" } }, data: { readAt: new Date() } });
    return { count: changed.count };
  }

  async archive(userId: string, notificationId: string) {
    const changed = await database.notification.updateMany({ where: { id: notificationId,
      recipientUserId: userId, archivedAt: null }, data: { archivedAt: new Date() } });
    if (!changed.count && !await database.notification.findFirst({ where: { id: notificationId,
      recipientUserId: userId }, select: { id: true } })) throw new NotificationNotFoundError();
    return { id: notificationId, archived: true };
  }

  async preferences(userId: string) {
    const rows = await database.notificationPreference.findMany({ where: { userId },
      select: { category: true, enabled: true } });
    return notificationCategories.map((category) => ({ category,
      enabled: rows.find((row) => row.category === category)?.enabled ?? true }));
  }

  setPreference(userId: string, category: NotificationCategory, enabled: boolean) {
    return this.setStoredPreference(userId, category, enabled);
  }

  async emailPreferences(userId: string) {
    const rows = await database.notificationPreference.findMany({
      where: {
        userId,
        category: { startsWith: "EMAIL_" },
      },
      select: { category: true, enabled: true },
    });
    return notificationCategories.filter(category => category !== "CHAT").map((category) => {
      const emailCategoryKey = `EMAIL_${category}`;
      const found = rows.find((row) => row.category === emailCategoryKey);
      return {
        category,
        enabled: found?.enabled ?? true,
      };
    });
  }

  async setEmailPreference(userId: string, category: NotificationCategory, enabled: boolean) {
    const after = await this.setStoredPreference(userId, `EMAIL_${category}`, enabled);
    return { category, enabled: after.enabled };
  }

  private setStoredPreference(userId: string, category: string, enabled: boolean) {
    return retryDatabaseTransaction(() => database.$transaction(async (tx) => {
      // Serialize writes to the same preference, including its first insert. Read Committed
      // lets the read after the lock see the previous writer's committed preference.
      const lockKey = `${databaseSchemaSql}:notification-preference:${userId}:${category}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      const where = { userId_category: { userId, category } };
      const before = await tx.notificationPreference.findUnique({
        where,
        select: { category: true, enabled: true },
      });
      if (before?.enabled === enabled) return before;
      const after = await tx.notificationPreference.upsert({
        where,
        create: { userId, category, enabled },
        update: { enabled },
        select: { category: true, enabled: true },
      });
      await recordAudit(tx, {
        category: "SETTINGS",
        entityType: "USER",
        entityId: userId,
        actorId: userId,
        action: "NOTIFICATION_PREFERENCE_CHANGED",
        before: { category, enabled: before?.enabled ?? true },
        after,
      });
      return after;
    }, { isolationLevel: "ReadCommitted" }));
  }
}
