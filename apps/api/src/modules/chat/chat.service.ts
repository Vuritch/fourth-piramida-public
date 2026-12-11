import { isReadableUpload } from "../../storage/private-preview.js";
import { createHash, randomUUID } from "node:crypto";
import { hasPermission, type AccessContext } from "@fourth-piramida/access";
import type { Prisma } from "@fourth-piramida/database";
import { database, databaseSchemaSql } from "../../database.js";
import { env } from "../../env.js";
import { resolveAccess, resolveAccesses, AccessError } from "../access/access.service.js";
import { chatAllowed, chatChannel } from "./chat-live.js";
import { identifyDocumentMimeType, type BookingDocumentStorage } from "../bookings/booking-document-storage.js";

const includeMessage = {
  reactions: { select: { userId: true, emoji: true } },
  sender: { select: { id: true, name: true } },
  attachment: { select: { id: true, fileName: true, mimeType: true, byteSize: true } },
  replyTo: {
    select: {
      id: true,
      sequence: true,
      body: true,
      deletedAt: true,
      senderSide: true,
      senderId: true,
      sender: { select: { id: true, name: true } },
      attachment: { select: { id: true, fileName: true, mimeType: true } },
    },
  },
} as const;
type LoadedMessage = Prisma.ChatMessageGetPayload<{ include: typeof includeMessage }>;
function canDeleteMessage(
  access: AccessContext,
  message: { senderId: string; senderSide: string },
): boolean {
  if (!hasPermission(access, "chat.send")) return false;
  if (message.senderId === access.userId) return true;
  return access.owner && (access.workspace === "PLATFORM" || message.senderSide === "PARTNER");
}
function messageView(m: LoadedMessage, access: AccessContext) {
  return { ...m, isDeleted: Boolean(m.deletedAt), body: m.deletedAt ? "" : m.body,
    attachment: m.deletedAt ? null : m.attachment, reactions: m.deletedAt ? [] : m.reactions,
    canDelete: !m.deletedAt && canDeleteMessage(access, m),
    replyTo: m.replyTo ? { ...m.replyTo, isDeleted: Boolean(m.replyTo.deletedAt),
      body: m.replyTo.deletedAt ? "" : m.replyTo.body, attachment: m.replyTo.deletedAt ? null : m.replyTo.attachment } : null };
}
const schema = new URL(env.DATABASE_URL).searchParams.get("schema") ?? "public";
type Tx = Parameters<Parameters<typeof database.$transaction>[0]>[0];
export class ChatError extends AccessError {}
const missing = () => new ChatError("CHAT_NOT_FOUND", "This conversation is unavailable.", 404);
async function signal(tx: Tx, companyId: string | null, kind: "message" | "read" | "presence" = "message") {
  await tx.$executeRaw`SELECT pg_notify(${chatChannel}, ${JSON.stringify({ schema, companyId, kind })})`;
}
export async function chatAccess(userId: string, send = false): Promise<AccessContext> {
  const access = await resolveAccess(userId);
  if (!chatAllowed(access) || send && !hasPermission(access, "chat.send")) throw new ChatError("CHAT_FORBIDDEN", "Your account does not have access to this chat.");
  if (access.workspace === "PARTNER") {
    const company = access.partnerCompanyId && await database.partnerCompany.findUnique({ where: { id: access.partnerCompanyId }, select: { status: true } });
    if (!company || company.status !== "ACTIVE") throw new ChatError("CHAT_RESTRICTED", "Chat is available to active partners only.");
  }
  return access;
}
async function conversation(access: AccessContext, id: string, tx: Pick<Tx, "chatConversation"> = database) {
  const found = await tx.chatConversation.findFirst({ where: { id, partnerCompany: { status: "ACTIVE" }, ...(access.workspace === "PARTNER" ? { partnerCompanyId: access.partnerCompanyId! } : {}) } });
  if (!found) throw missing(); return found;
}
async function audience(companyId: string) {
  const users = await database.user.findMany({ where: { OR: [{ role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } }, { partnerCompanyId: companyId, role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] } }] }, select: { id: true } });
  const accesses = await resolveAccesses(users.map(u => u.id));
  return users.filter(u => chatAllowed(accesses.get(u.id))).map(u => ({ ...u, workspace: accesses.get(u.id)!.workspace }));
}

export class ChatService {
  constructor(private readonly storage: BookingDocumentStorage) {}

  async partners(access: AccessContext, search: string) {
    if (access.workspace !== "PLATFORM") throw missing();
    return database.partnerCompany.findMany({ where: { status: "ACTIVE", OR: [{ legalName: { contains: search, mode: "insensitive" } }, { displayName: { contains: search, mode: "insensitive" } }] }, select: { id: true, legalName: true, displayName: true }, orderBy: { legalName: "asc" }, take: 30 });
  }
  async start(access: AccessContext, companyId?: string) {
    const id = access.workspace === "PARTNER" ? access.partnerCompanyId! : companyId;
    if (!id || !await database.partnerCompany.findFirst({ where: { id, status: "ACTIVE" }, select: { id: true } })) throw missing();
    // Native ON CONFLICT handles simultaneous starts even when Prisma's scoped
    // upsert is implemented as a read followed by an insert.
    return database.$transaction(async tx => {
      const inserted = await tx.$executeRawUnsafe(`INSERT INTO ${databaseSchemaSql}.chat_conversations(partner_company_id)
        SELECT id FROM ${databaseSchemaSql}.partner_companies WHERE id=$1::uuid AND status='ACTIVE'
        ON CONFLICT(partner_company_id) DO NOTHING`, id);
      const result = await tx.chatConversation.findFirst({ where: { partnerCompanyId: id, partnerCompany: { status: "ACTIVE" } } });
      if (!result) throw missing();
      if (inserted) await signal(tx, id);
      return result;
    });
  }
  async inbox(access: AccessContext, search: string, unreadOnly: boolean, cursor?: string) {
    if (cursor) await conversation(access, cursor);
    const s = databaseSchemaSql;
    const from = `FROM ${s}.chat_conversations c JOIN ${s}.partner_companies p ON p.id=c.partner_company_id
      LEFT JOIN ${s}.chat_read_states r ON r.conversation_id=c.id AND r.user_id=$1::uuid
      CROSS JOIN LATERAL (SELECT count(*)::integer AS unread FROM ${s}.chat_messages m WHERE m.conversation_id=c.id AND m.sender_id<>$1::uuid AND m.sequence>COALESCE(r.sequence,0) AND m.deleted_at IS NULL) u
      WHERE p.status='ACTIVE' AND ($2::uuid IS NULL OR c.partner_company_id=$2::uuid)`;
    const scope = access.workspace === "PARTNER" ? access.partnerCompanyId : null;
    const [rows, totals] = await Promise.all([
      database.$queryRawUnsafe<{ id: string; partnerCompanyId: string; name: string; updatedAt: Date; unread: number }[]>(`SELECT c.id,c.partner_company_id AS "partnerCompanyId",COALESCE(NULLIF(p.display_name,''),p.legal_name) AS name,c.updated_at AS "updatedAt",u.unread ${from}
        AND ($3='' OR p.legal_name ILIKE '%'||$3||'%' OR p.display_name ILIKE '%'||$3||'%') AND (NOT $4 OR u.unread>0)
        AND ($5::uuid IS NULL OR (c.updated_at,c.id)<(SELECT updated_at,id FROM ${s}.chat_conversations WHERE id=$5::uuid))
        ORDER BY c.updated_at DESC,c.id DESC LIMIT 51`, access.userId, scope, search, unreadOnly, cursor ?? null),
      database.$queryRawUnsafe<{ total: number }[]>(`SELECT COALESCE(sum(u.unread),0)::integer AS total ${from}`, access.userId, scope),
    ]);
    const page = rows.slice(0, 50);
    // The unique (conversation_id, sequence) index bounds this to one preview
    // per page row. Prisma's distinct would materialize the entire history.
    const latest = page.length ? await database.$queryRawUnsafe<{ conversationId: string; body: string; createdAt: Date; deletedAt: Date | null; attachment: { fileName: string } | null }[]>(`
      SELECT p.id AS "conversationId",m.body,m.created_at AS "createdAt",m.deleted_at AS "deletedAt",
        CASE WHEN a.id IS NULL THEN NULL ELSE jsonb_build_object('fileName',a.file_name) END AS attachment
      FROM unnest($1::uuid[]) AS p(id)
      CROSS JOIN LATERAL (
        SELECT id,body,created_at,deleted_at FROM ${s}.chat_messages WHERE conversation_id=p.id ORDER BY sequence DESC LIMIT 1
      ) m LEFT JOIN ${s}.chat_attachments a ON a.message_id=m.id`, page.map(row => row.id)) : [];
    const previews = new Map(latest.map(message => [message.conversationId, message.deletedAt ? { ...message, body: "", attachment: null, isDeleted: true } : { ...message, isDeleted: false }]));
    return { items: page.map(row => ({ ...row, latest: previews.get(row.id) ?? null })), totalUnread: totals[0]?.total ?? 0, nextCursor: rows.length > 50 ? page.at(-1)!.id : null };
  }
  async unread(access: AccessContext) {
    const s = databaseSchemaSql;
    const rows = await database.$queryRawUnsafe<{ totalUnread: number }[]>(`
      SELECT count(*)::integer AS "totalUnread" FROM ${s}.chat_conversations c
      JOIN ${s}.partner_companies p ON p.id=c.partner_company_id AND p.status='ACTIVE'
      LEFT JOIN ${s}.chat_read_states r ON r.conversation_id=c.id AND r.user_id=$1::uuid
      JOIN ${s}.chat_messages m ON m.conversation_id=c.id AND m.sender_id<>$1::uuid AND m.sequence>COALESCE(r.sequence,0) AND m.deleted_at IS NULL
      WHERE ($2::uuid IS NULL OR c.partner_company_id=$2::uuid)`, access.userId, access.workspace === "PARTNER" ? access.partnerCompanyId : null);
    return { totalUnread: rows[0]?.totalUnread ?? 0 };
  }
  async messages(access: AccessContext, id: string, options: { before?: number | undefined; after?: number | undefined; focusId?: string | undefined }) {
    const found = await conversation(access, id);
    let focusSequence: number | undefined;
    if (options.focusId) {
      const focus = await database.chatMessage.findFirst({ where: { id: options.focusId, conversationId: id }, select: { sequence: true } });
      if (!focus) throw missing(); focusSequence = focus.sequence;
    }
    const ascending = options.after !== undefined || focusSequence !== undefined;
    const rows = await database.chatMessage.findMany({ where: { conversationId: id, ...(focusSequence !== undefined ? { sequence: { gte: Math.max(1, focusSequence - 25) } } : options.after !== undefined ? { sequence: { gt: options.after } } : options.before !== undefined ? { sequence: { lt: options.before } } : {}) }, include: includeMessage, orderBy: { sequence: ascending ? "asc" : "desc" }, take: 51 });
    const mapped = rows.map(m => messageView(m, access));
    const items = mapped.slice(0, 50); if (!ascending) items.reverse();
    return { items, latestSequence: found.sequence, hasOlder: (items[0]?.sequence ?? 1) > 1, hasNewer: (items.at(-1)?.sequence ?? 0) < found.sequence, ...await this.status(access, id), revision: found.revision };
  }
  async changes(access: AccessContext, id: string, after: number) {
    const found = await conversation(access, id);
    const rows = await database.chatMessage.findMany({ where: { conversationId: id, mutationRevision: { gt: after, lte: found.revision } },
      orderBy: { mutationRevision: "asc" }, take: 51, include: includeMessage });
    const items = rows.slice(0, 50);
    return { items: items.map(m => messageView(m, access)), hasMore: rows.length > 50,
      cursor: rows.length > 50 ? items.at(-1)!.mutationRevision : found.revision };
  }
  async search(access: AccessContext, id: string, query: string, before?: number) {
    await conversation(access, id);
    const rows = await database.chatMessage.findMany({ where: { conversationId: id, deletedAt: null,
      ...(before === undefined ? {} : { sequence: { lt: before } }),
      OR: [{ body: { contains: query, mode: "insensitive" } }, { attachment: { fileName: { contains: query, mode: "insensitive" } } }] },
      orderBy: { sequence: "desc" }, take: 26, include: includeMessage });
    const items = rows.slice(0, 25);
    return { items: items.map(m => messageView(m, access)), nextCursor: rows.length > 25 ? items.at(-1)!.sequence : null };
  }
  async status(access: AccessContext, id: string) {
    const found = await conversation(access, id);
    const oppositeReads = await database.chatReadState.findMany({ where: { conversationId: id, side: access.workspace === "PLATFORM" ? "PARTNER" : "PLATFORM" }, select: { userId: true, sequence: true } });
    const eligible = new Set((await audience(found.partnerCompanyId)).map(u => u.id));
    const seenThrough = Math.max(0, ...oppositeReads.map(r => r.sequence));
    const live = await database.chatPresence.findMany({ where: { expiresAt: { gt: new Date() }, userId: { in: [...eligible] } }, include: { user: { select: { id: true, name: true, role: true, partnerCompanyId: true } } } });
    const opposite = live.filter(p => (p.user.role?.startsWith("PLATFORM") ? "PLATFORM" : "PARTNER") !== access.workspace);
    const company = await database.partnerCompany.findUniqueOrThrow({ where: { id: found.partnerCompanyId }, select: { legalName: true, displayName: true } });
    return { seenThrough, revision: found.revision,
      name: company.displayName || company.legalName, online: opposite.length > 0,
      onlineUntil: opposite.length ? new Date(Math.max(...opposite.map(p => p.expiresAt.getTime()))) : null,
      typingUntil: opposite.some(p => p.conversationId === id && p.typingUntil && p.typingUntil > new Date()) ? new Date(Math.max(...opposite.filter(p => p.conversationId === id).map(p => p.typingUntil?.getTime() ?? 0))) : null,
      typing: [...new Map(opposite.filter(p => p.conversationId === id && p.typingUntil && p.typingUntil > new Date()).map(p => [p.user.id, p.user.name])).values()] };
  }
  async send(access: AccessContext, id: string, requestId: string, body: string, file?: { bytes: Buffer; fileName: string; mimeType: string }, replyToId?: string) {
    if (!chatAllowed(access) || !hasPermission(access, "chat.send")) throw new ChatError("CHAT_FORBIDDEN", "Your account cannot send messages.");
    await conversation(access, id);
    body = body.trim();
    if (body.length > 5000 || !body && !file) throw new ChatError("CHAT_INVALID", "Enter a message up to 5,000 characters.", 400);
    if (file) {
      if (!file.fileName.trim() || file.fileName.length > 255 || /[\x00-\x1f/\\]/.test(file.fileName) || !file.bytes.length || file.bytes.length > 5 * 1024 * 1024 || identifyDocumentMimeType(file.bytes) !== file.mimeType) throw new ChatError("CHAT_INVALID_FILE", "Upload a PDF, JPEG, PNG, or WebP file up to 5 MB.", 400);
      if (!await isReadableUpload(file.bytes, file.mimeType)) throw new ChatError("CHAT_INVALID_FILE", "The attachment image is damaged or exceeds the supported image dimensions.", 400);
    }
    const hash = createHash("sha256").update(JSON.stringify([body, file?.fileName ?? null, file?.mimeType ?? null, replyToId ?? null])).update(file?.bytes ?? Buffer.alloc(0)).digest("hex");
    const candidates = await audience((await conversation(access, id)).partnerCompanyId);
    let storedKey: string | null = null;
    try {
      return await database.$transaction(async tx => {
        // Serialize the per-conversation counter, retry identity, and message insertion.
        await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.chat_conversations WHERE id=$1::uuid FOR UPDATE`, id);
        const current = await conversation(access, id, tx);
        const prior = await tx.chatMessage.findUnique({ where: { conversationId_senderId_requestId: { conversationId: id, senderId: access.userId, requestId } }, include: includeMessage });
        if (prior) { if (prior.requestHash !== hash) throw new ChatError("CHAT_CONFLICT", "This send request belongs to a different message.", 409); return messageView(prior, access); }
        let validReplyToId: string | null = null;
        if (replyToId) {
          const target = await tx.chatMessage.findFirst({ where: { id: replyToId, conversationId: id, deletedAt: null }, select: { id: true } });
          if (target) validReplyToId = target.id;
        }
        // Store the attachment before publishing its message.
        if (file) { const key = `${randomUUID()}.blob`; await this.storage.put(key, file.bytes, { partnerCompanyId: current.partnerCompanyId }); storedKey = key; }
        const counter = await tx.chatConversation.update({ where: { id }, data: { sequence: { increment: 1 }, updatedAt: new Date() } });
        const message = await tx.chatMessage.create({ data: { conversationId: id, sequence: counter.sequence, senderId: access.userId, senderSide: access.workspace, requestId, requestHash: hash, body, replyToId: validReplyToId,
          ...(file ? { attachment: { create: { fileName: file.fileName, mimeType: file.mimeType, byteSize: file.bytes.length, storageKey: storedKey! } } } : {}) }, include: includeMessage });
        const disabled = await tx.notificationPreference.findMany({ where: { category: "CHAT", enabled: false, userId: { in: candidates.map(u => u.id) } }, select: { userId: true } });
        const excluded = new Set([access.userId, ...disabled.map(u => u.userId)]);
        const recipients = candidates.filter(u => !excluded.has(u.id));
        if (recipients.length) await tx.notification.createMany({ data: recipients.map(u => ({ recipientUserId: u.id, category: "CHAT", requiredPermission: "chat.view", title: "New chat message", body: body.slice(0, 150) || "New chat attachment", deepLink: `${u.workspace === "PARTNER" ? "/partner" : ""}/chat?conversationId=${id}&messageId=${message.id}`, sourceEntityType: "CHAT_MESSAGE", sourceEntityId: message.id })) });
        await signal(tx, current.partnerCompanyId); return messageView(message, access);
      }, { timeout: 60000 });
    } catch (error) { if (storedKey) await this.storage.remove(storedKey).catch(() => {}); throw error; }
  }
  async read(access: AccessContext, id: string, sequence: number) {
    const found = await conversation(access, id);
    if (sequence < 0 || sequence > found.sequence) throw new ChatError("CHAT_INVALID", "This read position is invalid.", 400);
    await database.$transaction(async tx => {
      const changed = await tx.$executeRawUnsafe(`INSERT INTO ${databaseSchemaSql}.chat_read_states (conversation_id,user_id,sequence,side)
        VALUES ($1::uuid,$2::uuid,$3::integer,$4) ON CONFLICT (conversation_id,user_id)
        DO UPDATE SET sequence=EXCLUDED.sequence WHERE chat_read_states.sequence<EXCLUDED.sequence`, id, access.userId, sequence, access.workspace);
      await tx.$executeRawUnsafe(`UPDATE ${databaseSchemaSql}.notifications n SET read_at=CURRENT_TIMESTAMP WHERE n.recipient_user_id=$1::uuid AND n.category='CHAT' AND n.source_entity_type='CHAT_MESSAGE' AND n.read_at IS NULL AND EXISTS(SELECT 1 FROM ${databaseSchemaSql}.chat_messages m WHERE m.id=n.source_entity_id AND m.conversation_id=$2::uuid AND m.sequence<=$3)`, access.userId, id, sequence);
      if (changed) await signal(tx, found.partnerCompanyId, "read");
    }); return { read: true };
  }
  async presence(access: AccessContext, tabId: string, visible: boolean, conversationId?: string, typing = false) {
    if (conversationId) await conversation(access, conversationId);
    if (typing && !hasPermission(access, "chat.send")) throw new ChatError("CHAT_FORBIDDEN", "Your account cannot send messages.");
    await database.$transaction(async tx => {
      if (!visible) await tx.chatPresence.deleteMany({ where: { userId: access.userId, tabId } });
      else await tx.chatPresence.upsert({ where: { userId_tabId: { userId: access.userId, tabId } }, create: { userId: access.userId, tabId, expiresAt: new Date(Date.now() + 60000), conversationId: conversationId ?? null, typingUntil: typing ? new Date(Date.now() + 5000) : null }, update: { expiresAt: new Date(Date.now() + 60000), conversationId: conversationId ?? null, typingUntil: typing ? new Date(Date.now() + 5000) : null } });
      await tx.chatPresence.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await signal(tx, access.workspace === "PARTNER" ? access.partnerCompanyId : null, "presence");
    }); return { ok: true };
  }
  async attachment(access: AccessContext, id: string, attachmentId: string) {
    await conversation(access, id);
    const file = await database.chatAttachment.findFirst({ where: { id: attachmentId, message: { conversationId: id, deletedAt: null } } });
    if (!file) throw missing(); return { file, bytes: await this.storage.get(file.storageKey) };
  }
  async deleteMessage(access: AccessContext, id: string, messageId: string) {
    if (!chatAllowed(access) || !hasPermission(access, "chat.send")) throw new ChatError("CHAT_FORBIDDEN", "Your account cannot delete messages.");
    const conv = await conversation(access, id);
    let storageKey: string | null = null;
    const result = await database.$transaction(async tx => {
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.chat_conversations WHERE id=$1::uuid FOR UPDATE`, id);
      await conversation(access, id, tx);
      const target = await tx.chatMessage.findFirst({
        where: { id: messageId, conversationId: id },
        include: { attachment: true },
      });
      if (!target) throw missing();
      if (!canDeleteMessage(access, target)) {
        throw new ChatError("CHAT_FORBIDDEN", "You do not have permission to delete this message.", 403);
      }
      if (target.deletedAt) {
        return { id: target.id, deleted: true, deletedAt: target.deletedAt };
      }
      if (target.attachment) {
        await tx.chatAttachment.delete({ where: { id: target.attachment.id } });
        storageKey = target.attachment.storageKey;
      }
      await tx.chatReaction.deleteMany({ where: { messageId: target.id } });
      // Moderation removes this message's notices for every recipient. The
      // request-scoped notification client otherwise only permits the actor's own.
      await tx.$executeRawUnsafe(`DELETE FROM ${databaseSchemaSql}.notifications WHERE category='CHAT'
        AND source_entity_type='CHAT_MESSAGE' AND source_entity_id=$1::uuid`, target.id);
      const now = new Date();
      const { revision } = await tx.chatConversation.update({ where: { id }, data: { revision: { increment: 1 } } });
      await tx.chatMessage.update({
        where: { id: target.id },
        data: {
          deletedAt: now,
          body: "",
          mutationRevision: revision,
        },
      });
      await signal(tx, conv.partnerCompanyId);
      return { id: target.id, deleted: true, deletedAt: now };
    });
    // The durable stored_uploads record remains until removal succeeds. Existing
    // storage maintenance retries orphan cleanup if this post-commit attempt fails.
    if (storageKey) await this.storage.remove(storageKey).catch(() => {});
    return result;
  }
  async react(access: AccessContext, id: string, messageId: string, emoji: string | null) {
    if (!chatAllowed(access) || !hasPermission(access, "chat.send")) throw new ChatError("CHAT_FORBIDDEN", "Your account cannot send reactions.");
    if (emoji !== null && !["👍", "❤️", "😂", "😮", "😢", "🙏"].includes(emoji)) throw new ChatError("CHAT_INVALID", "Choose a valid reaction.", 400);
    const conv = await conversation(access, id);
    return database.$transaction(async tx => {
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.chat_conversations WHERE id=$1::uuid FOR UPDATE`, id);
      await conversation(access, id, tx);
      const target = await tx.chatMessage.findFirst({ where: { id: messageId, conversationId: id, deletedAt: null } });
      if (!target) throw missing();
      if (emoji === null) await tx.chatReaction.deleteMany({ where: { messageId, userId: access.userId } });
      else await tx.$executeRawUnsafe(`INSERT INTO ${databaseSchemaSql}.chat_reactions (message_id,user_id,emoji) VALUES ($1::uuid,$2::uuid,$3)
        ON CONFLICT (message_id,user_id) DO UPDATE SET emoji=EXCLUDED.emoji`, messageId, access.userId, emoji);
      const { revision } = await tx.chatConversation.update({ where: { id }, data: { revision: { increment: 1 } } });
      const message = await tx.chatMessage.update({ where: { id: messageId }, data: { mutationRevision: revision }, include: includeMessage });
      await signal(tx, conv.partnerCompanyId);
      return messageView(message, access);
    });
  }
}
