import type { RequestHandler } from "express";
import { apiPermissions, hasPermission, isStaff } from "@fourth-piramida/access";
import { resolveRequestSession } from "../../authorization.js";
import { database } from "../../database.js";
import { requestAccess } from "../../access-context.js";
import { AccessError, assertActive, assertBookingAccess, resolveAccess } from "./access.service.js";

export const accessGateway: RequestHandler = async (request, response, next) => {
  try {
    const path = request.path.toLowerCase();
    if (!/^\/api\/(platform|partner\/|notifications|access-context|staff-password)/.test(path)) return next();
    const session = await resolveRequestSession(request);
    if (!session) return next();
    const access = await resolveAccess(session.user.id);
    if (!access) { if (isStaff(session.user.role)) throw new AccessError("ROLE_UNAVAILABLE", "Your staff role is unavailable. Contact your workspace owner."); return next(); }
    response.locals["authSession"] = session;
    response.locals["accessContext"] = access;
    const setup = path === "/api/access-context" || path === "/api/staff-password";
    if (path !== "/api/access-context") assertActive(access, setup);
    if (!access.owner && !setup) {
      if (/^\/api\/platform\//.test(path) && access.workspace !== "PLATFORM" || /^\/api\/partner\//.test(path) && access.workspace !== "PARTNER") throw new AccessError("FORBIDDEN", "This page belongs to another workspace.");
      if (access.partnerCompanyId && !["/api/partner/access", "/api/partner/me"].includes(path)) {
        const company = await database.partnerCompany.findUnique({ where: { id: access.partnerCompanyId }, select: { status: true } });
        if (company?.status !== "ACTIVE") throw new AccessError("PARTNER_RESTRICTED", "This partner workspace is not currently active.");
      }
      const body = request.body && typeof request.body === "object" ? request.body as Record<string, unknown> : {};
      const target = { ...body, ...request.query };
      const needed = apiPermissions(request.method, path, target);
      if (needed.length && !needed.some(p => hasPermission(access, p))) throw new AccessError("PERMISSION_REQUIRED", `Required permission: ${needed.join(" or ")}. Your workspace owner can update your role.`);
      if (access.bookingScope === "ASSIGNED" && needed.length && needed.every(p => /^(finance|wallet|statements|financial_reports)\./.test(p)) && !/\/funding\/|\/booking-(?:policy|context)$/.test(path)) throw new AccessError("ASSIGNED_SCOPE_REQUIRED", "This section requires access to all workspace bookings.");
      const candidate = path.match(/\/bookings\/(?:submitted\/|drafts\/)?([0-9a-f-]{36})(?:\/|$)/i)?.[1]
        ?? path.match(/\/wallet\/funding\/([0-9a-f-]{36})/i)?.[1]
        ?? (typeof target["bookingId"] === "string" ? target["bookingId"] : undefined);
      if (candidate) await assertBookingAccess(access, candidate);
      if (access.bookingScope === "ASSIGNED" && /\/messages$/.test(path) && !candidate) {
        const disputeId = target["disputeId"];
        const dispute = typeof disputeId === "string" ? await database.dispute.findUnique({ where: { id: disputeId }, select: { bookingId: true } }) : null;
        if (!dispute?.bookingId) throw new AccessError("NOT_FOUND", "The requested record is unavailable.", 404);
        await assertBookingAccess(access, dispute.bookingId);
      }
    }
    requestAccess.run(access, next);
  } catch (error) { next(error); }
};
