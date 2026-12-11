import { Router, type NextFunction, type Request, type Response } from "express";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";
import { NotificationNotFoundError, NotificationService, notificationCategories } from "./notification.service.js";
import { openNotificationStream } from "./notification-stream.js";

const service = new NotificationService();
const categorySchema = z.enum(notificationCategories);
const uuid = z.uuid();

function userId(response: Response): string {
  return (response.locals["authSession"] as NonNullable<RequestSession>).user.id;
}
function invalid(response: Response): void {
  response.status(400).json({ error: "VALIDATION_ERROR", message: "The notification request is invalid." });
}
async function send(operation: Promise<unknown>, response: Response, next: NextFunction) {
  try { response.json({ data: await operation }); }
  catch (error) {
    if (error instanceof NotificationNotFoundError) response.status(404).json({ error: "NOTIFICATION_NOT_FOUND", message: error.message });
    else next(error);
  }
}

export const notificationRoutes = Router();
notificationRoutes.use(requireRole("PLATFORM_ADMIN", "PARTNER_ADMIN"));
notificationRoutes.get("/stream", (request, response, next) => { void openNotificationStream(request, response).catch(next); });
notificationRoutes.get("/", (request: Request, response: Response, next: NextFunction) => {
  const query = z.object({ unreadOnly: z.enum(["true", "false"]).optional(),
    archived: z.enum(["true", "false"]).optional(), category: categorySchema.optional(),
    cursor: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional() })
    .safeParse(request.query);
  if (!query.success) return invalid(response);
  return send(service.list(userId(response), { unreadOnly: query.data.unreadOnly === "true",
    archived: query.data.archived === "true", category: query.data.category ?? null,
    ...(query.data.cursor ? { cursor: query.data.cursor } : {}),
    ...(query.data.limit ? { limit: query.data.limit } : {}),
    ...(query.data.search ? { search: query.data.search } : {}) }), response, next);
});
notificationRoutes.get("/preferences", (_request: Request, response: Response, next: NextFunction) =>
  send(service.preferences(userId(response)), response, next));
notificationRoutes.put("/preferences/:category", (request: Request, response: Response, next: NextFunction) => {
  const category = categorySchema.safeParse(request.params["category"]);
  const body = z.object({ enabled: z.boolean() }).strict().safeParse(request.body);
  if (!category.success || !body.success) return invalid(response);
  return send(service.setPreference(userId(response), category.data, body.data.enabled), response, next);
});
notificationRoutes.get("/email-preferences", (_request: Request, response: Response, next: NextFunction) =>
  send(service.emailPreferences(userId(response)), response, next));
notificationRoutes.put("/email-preferences/:category", (request: Request, response: Response, next: NextFunction) => {
  const category = categorySchema.safeParse(request.params["category"]);
  const body = z.object({ enabled: z.boolean() }).strict().safeParse(request.body);
  if (!category.success || !body.success) return invalid(response);
  return send(service.setEmailPreference(userId(response), category.data, body.data.enabled), response, next);
});
notificationRoutes.post("/read-all", (_request: Request, response: Response, next: NextFunction) =>
  send(service.markAllRead(userId(response)), response, next));
notificationRoutes.post("/:notificationId/read", (request: Request, response: Response, next: NextFunction) => {
  const id = uuid.safeParse(request.params["notificationId"]);
  if (!id.success) return invalid(response);
  return send(service.markRead(userId(response), id.data), response, next);
});
notificationRoutes.post("/:notificationId/archive", (request: Request, response: Response, next: NextFunction) => {
  const id = uuid.safeParse(request.params["notificationId"]);
  if (!id.success) return invalid(response);
  return send(service.archive(userId(response), id.data), response, next);
});
