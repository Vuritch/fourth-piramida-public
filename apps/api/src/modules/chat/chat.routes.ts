import { sendPrivateFile } from "../../storage/private-preview.js";
import { Router, raw, type Request, type Response, type NextFunction } from "express";
import * as z from "zod";
import { requireRole, type RequestSession } from "../../authorization.js";
import { requestRateLimit } from "../../request-rate-limit.js";
import { bufferedDocumentTransfer } from "../../buffered-document-transfer.js";
import { createChatAttachmentStorage } from "../bookings/booking-document-storage.js";
import { chatAccess, ChatError, ChatService } from "./chat.service.js";

const service = new ChatService(createChatAttachmentStorage());
const uuid = z.uuid();
function invalid(): never { throw new ChatError("CHAT_INVALID", "The chat request is invalid.", 400); }
function id(request: Request) { const value = uuid.safeParse(request.params["conversationId"]); return value.success ? value.data : invalid(); }
function route(work: (request: Request, response: Response) => Promise<unknown>) {
  return (request: Request, response: Response, next: NextFunction) => { void work(request, response).then(data => { if (!response.headersSent) response.json({ data }); }).catch(error => next(error instanceof z.ZodError ? new ChatError("CHAT_INVALID", "The chat request is invalid.", 400) : error)); };
}
function router(partner: boolean) {
  const router = Router();
  router.use(requireRole(partner ? "PARTNER_ADMIN" : "PLATFORM_ADMIN"));
  router.use((_request, response, next) => { response.setHeader("cache-control", "private, no-store"); next(); });
  const access = (response: Response, send = false) => chatAccess((response.locals["authSession"] as NonNullable<RequestSession>).user.id, send);
  router.get("/unread", route(async (_req, res) => service.unread(await access(res))));
  router.get("/partners", route(async (req, res) => {
    const q = z.object({ search: z.string().trim().max(100).default("") }).parse(req.query);
    return service.partners(await access(res), q.search);
  }));
  router.get("/conversations", route(async (req, res) => {
    const q = z.object({ search: z.string().trim().max(100).default(""), unread: z.enum(["true", "false"]).default("false"), cursor: uuid.optional() }).parse(req.query);
    return service.inbox(await access(res), q.search, q.unread === "true", q.cursor);
  }));
  router.post("/conversations", route(async (req, res) => {
    const body = z.object({ partnerCompanyId: uuid.optional() }).strict().parse(req.body);
    // Opening the company's empty conversation is also available to read-only members.
    return service.start(await access(res), body.partnerCompanyId);
  }));
  router.get("/conversations/:conversationId/messages", route(async (req, res) => {
    const q = z.object({ before: z.coerce.number().int().positive().optional(), after: z.coerce.number().int().nonnegative().optional(), focusId: uuid.optional() }).parse(req.query);
    if ([q.before, q.after, q.focusId].filter(v => v !== undefined).length > 1) invalid();
    return service.messages(await access(res), id(req), q);
  }));
  router.get("/conversations/:conversationId/status", route(async (req, res) => service.status(await access(res), id(req))));
  router.get("/conversations/:conversationId/changes", route(async (req, res) => {
    const q = z.object({ after: z.coerce.number().int().nonnegative().default(0) }).parse(req.query);
    return service.changes(await access(res), id(req), q.after);
  }));
  router.post("/conversations/:conversationId/search", requestRateLimit("chat-search", 120, 60), route(async (req, res) => {
    const body = z.object({ query: z.string().trim().min(1).max(200), before: z.number().int().positive().optional() }).strict().parse(req.body);
    return service.search(await access(res), id(req), body.query, body.before);
  }));
  router.post("/conversations/:conversationId/messages/:messageId/reaction", requestRateLimit("chat-reaction", 120, 60), route(async (req, res) => {
    const body = z.object({ emoji: z.enum(["👍", "❤️", "😂", "😮", "😢", "🙏"]).nullable() }).strict().parse(req.body);
    return service.react(await access(res, true), id(req), uuid.parse(req.params["messageId"]), body.emoji);
  }));
  router.post("/conversations/:conversationId/messages", requestRateLimit("chat-message", 120, 60), route(async (req, res) => {
    const body = z.object({ requestId: uuid, body: z.string().trim().min(1).max(5000), replyToId: uuid.optional() }).strict().parse(req.body);
    res.status(201); return service.send(await access(res, true), id(req), body.requestId, body.body, undefined, body.replyToId);
  }));
  router.delete("/conversations/:conversationId/messages/:messageId", route(async (req, res) => {
    return service.deleteMessage(await access(res, true), id(req), uuid.parse(req.params["messageId"]));
  }));
  router.post("/conversations/:conversationId/read", route(async (req, res) => {
    const body = z.object({ sequence: z.number().int().nonnegative() }).strict().parse(req.body);
    return service.read(await access(res), id(req), body.sequence);
  }));
  router.post("/presence", requestRateLimit("chat-presence", 120, 60), route(async (req, res) => {
    const body = z.object({ tabId: uuid, visible: z.boolean(), conversationId: uuid.optional(), typing: z.boolean().default(false) }).strict().parse(req.body);
    return service.presence(await access(res), body.tabId, body.visible, body.conversationId, body.typing);
  }));
  router.post("/conversations/:conversationId/attachments", requestRateLimit("chat-upload", 60, 3600), bufferedDocumentTransfer(route(async (req, res) => {
    const requestId = uuid.parse(req.headers["x-upload-request-id"]);
    const rawReply = req.headers["x-reply-to-id"];
    const replyToId = rawReply === undefined ? undefined : uuid.parse(rawReply);
    let fileName: string; try { fileName = decodeURIComponent(String(req.headers["x-file-name"] ?? "")); } catch { return invalid(); }
    if (!Buffer.isBuffer(req.body) || typeof req.headers["content-type"] !== "string") return invalid();
    res.status(201); return service.send(await access(res, true), id(req), requestId, "", { bytes: req.body, fileName, mimeType: req.headers["content-type"] }, replyToId);
  }), raw({ type: "*/*", limit: "5mb" })));
  router.get("/conversations/:conversationId/attachments/:attachmentId", bufferedDocumentTransfer(route(async (req, res) => {
    const { file, bytes } = await service.attachment(await access(res), id(req), uuid.parse(req.params["attachmentId"]));
    await sendPrivateFile(req, res, bytes, file.mimeType, file.fileName);
  })));
  return router;
}
export const platformChatRoutes = router(false);
export const partnerChatRoutes = router(true);
