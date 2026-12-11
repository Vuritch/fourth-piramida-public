import { financialRequestHash } from "./financial-request.js";
import { permittedRecipients } from "../access/notification-access.js";
import { database } from "../../database.js";

export class BusinessMessageNotFoundError extends Error {
  constructor() { super("The related business record was not found."); this.name = "BusinessMessageNotFoundError"; }
}
export class BusinessMessageConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BusinessMessageConflictError"; }
}

export type MessageTarget = Readonly<{ bookingId: string | null; statementId: string | null;
  disputeId?: string | null }>;

async function notifyMessageCreated(
  message: { id: string; body: string; visibility: "SHARED" | "INTERNAL"; createdByUserId: string },
  target: MessageTarget,
  db: any = database
) {
  const isInternal = message.visibility === "INTERNAL";

  const sender = await db.user.findUnique({
    where: { id: message.createdByUserId },
    select: { id: true, name: true, role: true, partnerCompanyId: true, partnerCompany: { select: { legalName: true } } },
  });
  if (!sender) return;

  let targetPartnerCompanyId: string | null = null;
  let contextRef = "operational conversation";
  let adminDeepLink = "/bookings";
  let partnerDeepLink = "/partner/bookings";

  if (target.bookingId) {
    const booking = await db.booking.findUnique({
      where: { id: target.bookingId },
      select: { partnerCompanyId: true, officialReference: true, partnerReference: true },
    });
    if (booking) {
      targetPartnerCompanyId = booking.partnerCompanyId;
      contextRef = booking.officialReference ? `booking ${booking.officialReference}` : (booking.partnerReference ? `booking ${booking.partnerReference}` : "booking");
      adminDeepLink = `/bookings?messageBookingId=${target.bookingId}&messageId=${message.id}`;
      partnerDeepLink = `/partner/bookings?messageBookingId=${target.bookingId}&messageId=${message.id}`;
    }
  } else if (target.statementId) {
    const statement = await db.partnerStatement.findUnique({
      where: { id: target.statementId },
      select: { partnerCompanyId: true, currencyCode: true },
    });
    if (statement) {
      targetPartnerCompanyId = statement.partnerCompanyId;
      contextRef = `${statement.currencyCode} statement`;
      adminDeepLink = `/statements?statementId=${target.statementId}&messageId=${message.id}`;
      partnerDeepLink = `/partner/statements?statementId=${target.statementId}&messageId=${message.id}`;
    }
  } else if (target.disputeId) {
    const dispute = await db.dispute.findUnique({
      where: { id: target.disputeId },
      select: { partnerCompanyId: true, subject: true },
    });
    if (dispute) {
      targetPartnerCompanyId = dispute.partnerCompanyId;
      contextRef = dispute.subject ? `dispute "${dispute.subject.slice(0, 40)}"` : "dispute";
      adminDeepLink = `/disputes?id=${target.disputeId}&messageId=${message.id}`;
      partnerDeepLink = `/partner/disputes?id=${target.disputeId}&messageId=${message.id}`;
    }
  }

  const isSenderAdmin = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(sender.role ?? "");
  let candidateUsers: { id: string }[] = [];
  let title = "";
  let deepLink = "";

  if (isInternal) {
    // Internal notes are staff-only: notify all platform users who have permission on this target
    const platformUsers = await db.user.findMany({
      where: { role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } },
      select: { id: true },
    });
    const permission = target.statementId ? "statements.view" : target.disputeId ? "disputes.view" : "bookings.view";
    const bookingScopeId = target.bookingId ?? (target.disputeId ? (await db.dispute.findUnique({ where: { id: target.disputeId }, select: { bookingId: true } }))?.bookingId : null);
    candidateUsers = await permittedRecipients(db, platformUsers, permission, bookingScopeId);
    title = `New internal note on ${contextRef}`;
    deepLink = adminDeepLink;
  } else if (isSenderAdmin) {
    if (!targetPartnerCompanyId) return;
    candidateUsers = await permittedRecipients(db, await db.user.findMany({
      where: {
        partnerCompanyId: targetPartnerCompanyId,
        role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] },
      },
      select: { id: true },
    }), target.statementId ? "statements.view" : target.disputeId ? "disputes.view" : "bookings.view", target.bookingId ?? (target.disputeId ? (await db.dispute.findUnique({ where: { id: target.disputeId }, select: { bookingId: true } }))?.bookingId : null));
    title = `New message from Fourth Piramida on ${contextRef}`;
    deepLink = partnerDeepLink;
  } else {
    candidateUsers = await permittedRecipients(db, await db.user.findMany({
      where: { role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } },
      select: { id: true },
    }), target.statementId ? "statements.view" : target.disputeId ? "disputes.view" : "bookings.view", target.bookingId ?? (target.disputeId ? (await db.dispute.findUnique({ where: { id: target.disputeId }, select: { bookingId: true } }))?.bookingId : null));
    const partnerName = sender.partnerCompany?.legalName ?? "Partner";
    title = `New message from ${partnerName} on ${contextRef}`;
    deepLink = adminDeepLink;
  }

  if (!candidateUsers.length) return;

  const disabled = new Set(
    (
      await db.notificationPreference.findMany({
        where: {
          userId: { in: candidateUsers.map((u) => u.id) },
          category: "MESSAGE",
          enabled: false,
        },
        select: { userId: true },
      })
    ).map((p: { userId: string }) => p.userId)
  );

  const recipients = candidateUsers.filter((u) => u.id !== sender.id && !disabled.has(u.id));
  if (!recipients.length) return;

  const snippet = message.body.length > 150 ? `${message.body.slice(0, 150)}…` : message.body;
  const noticeBody = isInternal ? `[Internal] ${sender.name}: ${snippet}` : `${sender.name}: ${snippet}`;

  const permission = target.statementId ? "statements.view" : target.disputeId ? "disputes.view" : "bookings.view";

  await db.notification.createMany({
    data: recipients.map((r) => ({
      recipientUserId: r.id,
      category: "MESSAGE",
      priority: "NORMAL",
      title: title.slice(0, 200),
      body: noticeBody.slice(0, 1000),
      deepLink,
      sourceEntityType: "BUSINESS_MESSAGE",
      sourceEntityId: message.id,
      requiredPermission: permission,
      bookingId: target.bookingId ?? null,
    })),
    skipDuplicates: true,
  });
}

export class BusinessMessageService {
  private async authorize(target: MessageTarget, partnerCompanyId: string | null) {
    if ([target.bookingId, target.statementId, target.disputeId].filter(Boolean).length !== 1) {
      throw new BusinessMessageConflictError("Choose one booking, statement, or dispute.");
    }
    if (target.bookingId) {
      const booking = await database.booking.findFirst({ where: { id: target.bookingId,
        ...(partnerCompanyId ? { partnerCompanyId } : {}) }, select: { id: true } });
      if (!booking) throw new BusinessMessageNotFoundError();
    } else if (target.statementId) {
      const statement = await database.partnerStatement.findFirst({ where: { id: target.statementId!,
        ...(partnerCompanyId ? { partnerCompanyId,
          status: { notIn: ["PREPARED", "VOIDED"] as const } } : {}) },
        select: { id: true } });
      if (!statement) throw new BusinessMessageNotFoundError();
    } else {
      const dispute = await database.dispute.findFirst({ where: { id: target.disputeId!,
        ...(partnerCompanyId ? { partnerCompanyId } : {}) }, select: { id: true } });
      if (!dispute) throw new BusinessMessageNotFoundError();
    }
  }

  async list(target: MessageTarget, partnerCompanyId: string | null) {
    await this.authorize(target, partnerCompanyId);
    const rows = await database.businessMessage.findMany({ where: {
      ...(target.bookingId ? { bookingId: target.bookingId } :
        target.statementId ? { statementId: target.statementId } : { disputeId: target.disputeId! }),
      ...(partnerCompanyId ? { visibility: "SHARED" } : {}),
    }, select: { id: true, body: true, visibility: true, createdAt: true,
      createdBy: { select: { name: true, role: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200 });
    return rows.reverse();
  }

  async page(target: MessageTarget, partnerCompanyId: string | null, cursor: string | null, limit = 50, focusId: string | null = null) {
    await this.authorize(target, partnerCompanyId);
    const scopeWhere = { ...(target.bookingId ? { bookingId: target.bookingId } : target.statementId ? { statementId: target.statementId } : { disputeId: target.disputeId! }), ...(partnerCompanyId ? { visibility: "SHARED" as const } : {}) };
    const focus = focusId ? await database.businessMessage.findFirst({ where: { id: focusId, ...scopeWhere }, select: { id: true, createdAt: true } }) : null;
    if (focusId && !focus) throw new BusinessMessageNotFoundError();
    const rows = await database.businessMessage.findMany({ where: {
      ...(focus ? { OR: [{ createdAt: { lt: focus.createdAt } }, { createdAt: focus.createdAt, id: { lte: focus.id } }] } : {}),
      ...(target.bookingId ? { bookingId: target.bookingId } :
        target.statementId ? { statementId: target.statementId } : { disputeId: target.disputeId! }),
      ...(partnerCompanyId ? { visibility: "SHARED" as const } : {}),
    }, select: { id: true, body: true, visibility: true, createdAt: true,
      createdBy: { select: { name: true, role: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    const items = rows.slice(0, limit);
    const nextCursor = rows.length > limit ? items[items.length - 1]?.id ?? null : null;
    return { items: items.reverse(), nextCursor };
  }

  async markRead(target: MessageTarget, userId: string, partnerCompanyId: string | null = null) {
    if (!target.bookingId && !target.statementId && !target.disputeId) return;
    try {
      // SE-02: Authorize target before mutating read state
      await this.authorize(target, partnerCompanyId);

      const msgs = await database.businessMessage.findMany({
        where: {
          ...(target.bookingId ? { bookingId: target.bookingId } : {}),
          ...(target.statementId ? { statementId: target.statementId } : {}),
          ...(target.disputeId ? { disputeId: target.disputeId } : {}),
          ...(partnerCompanyId ? { visibility: "SHARED" } : {}),
        },
        select: { id: true },
      });
      const messageIds = msgs.map((m) => m.id);
      const targetId = target.bookingId ?? target.statementId ?? target.disputeId ?? "";

      // SE-02: Use AND with explicit recipientUserId to prevent Prisma OR object key overwriting
      await database.notification.updateMany({
        where: {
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
        },
        data: { readAt: new Date() },
      });
    } catch {
      // Ignore background errors
    }
  }

  async create(target: MessageTarget, partnerCompanyId: string | null,
    visibility: "SHARED" | "INTERNAL", body: string, actorId: string, requestId?: string) {
    if (partnerCompanyId && visibility !== "SHARED") {
      throw new BusinessMessageConflictError("Partner messages must be shared.");
    }
    const message = body.trim();
    if (!message || message.length > 5000) throw new BusinessMessageConflictError("Write a message of up to 5000 characters.");
    await this.authorize(target, partnerCompanyId);
    const requestHash = requestId ? financialRequestHash(requestId, [target.bookingId,target.statementId,target.disputeId ?? null,visibility,message,actorId]) : null;
    const select = { id: true, body: true, visibility: true, createdAt: true, createdBy: { select: { name: true, role: true } } } as const;
    const previous = requestId ? await database.businessMessage.findUnique({ where: { createdByUserId_requestId: { createdByUserId: actorId, requestId } } }) : null;
    if(previous) { if(previous.requestHash !== requestHash) throw new BusinessMessageConflictError("This operation belongs to another message."); return database.businessMessage.findUniqueOrThrow({ where:{id:previous.id},select }); }

    // SE-03: Execute message creation and notification generation inside the same database transaction
    return await database.$transaction(async (tx) => {
      let row;
      try {
        row = await tx.businessMessage.create({
          data: {
            requestId: requestId ?? null,
            requestHash,
            bookingId: target.bookingId,
            statementId: target.statementId,
            disputeId: target.disputeId ?? null,
            visibility,
            body: message,
            createdByUserId: actorId,
          },
          select,
        });
      } catch (error) {
        if (requestId && (error as { code?: string }).code === "P2002") {
          const saved = await tx.businessMessage.findUnique({
            where: { createdByUserId_requestId: { createdByUserId: actorId, requestId } },
          });
          if (saved?.requestHash === requestHash) {
            return tx.businessMessage.findUniqueOrThrow({ where: { id: saved.id }, select });
          }
        }
        throw error;
      }

      await notifyMessageCreated(
        { id: row.id, body: message, visibility, createdByUserId: actorId },
        target,
        tx
      );

      return row;
    });
  }
}
