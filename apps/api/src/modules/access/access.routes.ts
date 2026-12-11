import { Router, type Request, type Response, type NextFunction } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { fromNodeHeaders } from "better-auth/node";
import { permissionCatalog, presetPermissions, rolePresets, type AccessContext } from "@fourth-piramida/access";
import { database, databaseSchemaSql } from "../../database.js";
import { auth } from "../../auth.js";
import { env } from "../../env.js";
import { requireAuthenticated } from "../../authorization.js";
import { requestRateLimit } from "../../request-rate-limit.js";
import { recordAudit } from "../audit/audit-recording.js";
import { sendLocalizedTransactionalEmail } from "../localization/localized-email.js";
import { AccessError, assertActive, assertBookingAccess, assertOwner, resolveAccess } from "./access.service.js";
import { acceptStaffInvitation, archiveRole, createStaff, inspectStaffInvitation, inviteStaff, previewRole, replaceBookingAssignments, saveRole, teamScope, updateStaff } from "./access-management.service.js";

const id = z.uuid(), expiry = z.iso.datetime({ offset: true }).nullable().default(null);
const roleSchema = z.object({ name: z.string().trim().min(2).max(100), description: z.string().trim().max(500).default(""), permissions: z.array(z.string().max(100)).max(200), bookingScope: z.enum(["ALL", "ASSIGNED"]).default("ALL"), expectedVersion: z.number().int().positive().optional() }).strict();
const staffSchema = z.object({ name: z.string().trim().min(2).max(200), email: z.email().trim().toLowerCase().max(320), accessRoleId: id, accessExpiresAt: expiry });
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value); if (!parsed.success) throw new AccessError("VALIDATION_ERROR", parsed.error.issues.map(p => `${p.path.join(".")}: ${p.message}`).join("; "), 400); return parsed.data;
}
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => { void fn(req, res).catch(next); };
async function context(res: Response) {
  const userId = res.locals["authSession"]?.user?.id as string | undefined;
  const access = res.locals["accessContext"] as AccessContext | undefined ?? (userId ? await resolveAccess(userId) : null);
  if (!access) throw new AccessError("UNAUTHENTICATED", "Sign in to continue.", 401);
  return access;
}
function futureExpiry(value: string | null) { if (value && Date.parse(value) <= Date.now()) throw new AccessError("INVALID_EXPIRY", "Choose an access expiry in the future.", 400); }
export const accessContextRoutes = Router();
accessContextRoutes.use(requireAuthenticated);
accessContextRoutes.get("/", wrap(async (_req, res) => { const access = await context(res); res.setHeader("cache-control", "private, no-store"); res.json({ data: access }); }));
export const staffPasswordRoutes = Router();
staffPasswordRoutes.use(requireAuthenticated, requestRateLimit("staff-password", 10, 3600));
staffPasswordRoutes.post("/", wrap(async (req, res) => {
  const access = await context(res); assertActive(access, true);
  const body = parse(z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(12).max(128) }).strict().refine(p => p.currentPassword !== p.newPassword, "Choose a password different from your temporary password."), req.body);
  await auth.api.changePassword({ headers: fromNodeHeaders(req.headers), body: { ...body, revokeOtherSessions: true } });
  await database.$transaction(async tx => { await tx.user.update({ where: { id: access.userId }, data: { mustChangePassword: false } }); await tx.session.deleteMany({ where: { userId: access.userId } }); await recordAudit(tx, { category: "SECURITY", entityType: "USER", entityId: access.userId, actorId: access.userId, partnerCompanyId: access.partnerCompanyId, action: "STAFF_PASSWORD_CHANGED", after: { mustChangePassword: false } }); });
  res.json({ data: { signInRequired: true } });
}));
export function managementRoutes(workspace: "PLATFORM" | "PARTNER") {
  const router = Router();
  router.use((req, _res, next) => { if (!/^\/(roles|users|staff-invitations|permission-catalog)(\/|$)/.test(req.path)) next("router"); else next(); });
  router.use(requireAuthenticated);
  router.use((req, res, next) => { void context(res).then(access => { assertOwner(access); if (access.workspace !== workspace) throw new AccessError("FORBIDDEN", "This page belongs to another workspace."); next(); }).catch(next); });
  const scope = async (req: Request, res: Response) => teamScope(await context(res), req.query["partnerCompanyId"] === undefined ? undefined : parse(id, req.query["partnerCompanyId"]));
  router.get("/permission-catalog", wrap(async (req, res) => {
    const selected = await scope(req, res);
    res.json({ data: { workspace: selected.workspace, permissions: permissionCatalog.filter(p => p.workspaces.includes(selected.workspace)), presets: rolePresets.map(key => ({ key, permissions: presetPermissions(key, selected.workspace) })) } });
  }));
  router.get("/roles", wrap(async (req, res) => { const selected = await scope(req, res); const roles = await database.accessRole.findMany({ where: { ...selected, archivedAt: null }, orderBy: { name: "asc" }, include: { _count: { select: { users: true, invitations: { where: { status: "PENDING", expiresAt: { gt: new Date() } } } } } } }); res.json({ data: roles }); }));
  router.post("/roles/preview", wrap(async (req, res) => { const { roleId, ...body } = parse(roleSchema.extend({ roleId: id.optional() }), req.body); res.json({ data: await previewRole(await scope(req, res), body, roleId) }); }));
  router.post("/roles", wrap(async (req, res) => { res.status(201).json({ data: await saveRole(await context(res), await scope(req, res), parse(roleSchema, req.body)) }); }));
  router.patch("/roles/:id", wrap(async (req, res) => { res.json({ data: await saveRole(await context(res), await scope(req, res), parse(roleSchema.required({ expectedVersion: true }), req.body), parse(id, req.params["id"])) }); }));
  router.post("/roles/:id/duplicate", wrap(async (req, res) => {
    const selected = await scope(req, res), roleId = parse(id, req.params["id"]), body = parse(z.object({ name: z.string().trim().min(2).max(100) }).strict(), req.body);
    const role = await database.accessRole.findFirst({ where: { id: roleId, ...selected, archivedAt: null } });
    if (!role) throw new AccessError("ROLE_NOT_FOUND", "Role was not found.", 404);
    res.status(201).json({ data: await saveRole(await context(res), selected, { ...role, name: body.name, bookingScope: role.bookingScope === "ASSIGNED" ? "ASSIGNED" : "ALL" }) });
  }));
  router.delete("/roles/:id", wrap(async (req, res) => { const body = parse(z.object({ expectedVersion: z.number().int().positive() }).strict(), req.body); res.json({ data: await archiveRole(await context(res), await scope(req, res), parse(id, req.params["id"]), body.expectedVersion) }); }));
  router.get("/users", wrap(async (req, res) => {
    const selected = await scope(req, res), query = parse(z.object({ search: z.string().trim().max(100).default(""), roleId: id.optional(), status: z.enum(["ALL", "ACTIVE", "PENDING", "SUSPENDED", "EXPIRED", "EXPIRING"]).default("ALL"), cursor: id.optional(), limit: z.coerce.number().int().min(1).max(100).default(25), partnerCompanyId: id.optional() }), req.query);
    const now = new Date(), active = { suspendedAt: null, OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: now } }] };
    const where = { partnerCompanyId: selected.partnerCompanyId, role: { in: selected.workspace === "PLATFORM" ? ["PLATFORM_ADMIN", "PLATFORM_STAFF"] : ["PARTNER_ADMIN", "PARTNER_STAFF"] },
      ...(query.roleId ? { accessRoleId: query.roleId } : {}), AND: [
        ...(query.search ? [{ OR: [{ name: { contains: query.search, mode: "insensitive" as const } }, { email: { contains: query.search, mode: "insensitive" as const } }, ...(id.safeParse(query.search).success ? [{ id: query.search }] : [])] }] : []),
        ...(query.status === "SUSPENDED" ? [{ suspendedAt: { not: null } }] : query.status === "EXPIRED" ? [{ accessExpiresAt: { lte: now }, suspendedAt: null }] : query.status === "EXPIRING" ? [{ ...active, accessExpiresAt: { gt: now, lte: new Date(now.getTime() + 7 * 86400000) } }] : query.status === "PENDING" ? [{ ...active, AND: [{ OR: [{ emailVerified: false }, { mustChangePassword: true }] }] }] : query.status === "ACTIVE" ? [{ ...active, emailVerified: true, mustChangePassword: false }] : []),
      ] };
    const [rows, total] = await Promise.all([database.user.findMany({ where: { ...where, ...(query.cursor ? { id: { lt: query.cursor } } : {}) }, select: { id: true, name: true, email: true, role: true, emailVerified: true, mustChangePassword: true, suspendedAt: true, accessExpiresAt: true, createdAt: true, accessRole: { select: { id: true, name: true } } }, orderBy: { id: "desc" }, take: query.limit + 1 }), database.user.count({ where })]);
    const items = rows.slice(0, query.limit); res.json({ data: { items, total, nextCursor: rows.length > query.limit ? items.at(-1)?.id ?? null : null } });
  }));
  router.post("/users", wrap(async (req, res) => { const body = parse(staffSchema.extend({ temporaryPassword: z.string().min(12).max(128) }).strict(), req.body); futureExpiry(body.accessExpiresAt); res.status(201).json({ data: await createStaff(await context(res), await scope(req, res), body) }); }));
  router.patch("/users/:id", wrap(async (req, res) => { const body = parse(staffSchema.extend({ suspended: z.boolean() }).strict(), req.body); res.json({ data: await updateStaff(await context(res), await scope(req, res), parse(id, req.params["id"]), body) }); }));
  router.post("/users/:id/reset-password", requestRateLimit("staff-reset", 10, 3600), wrap(async (req, res) => {
    const selected = await scope(req, res), userId = parse(id, req.params["id"]), access = await context(res);
    const user = await database.user.findFirst({
      where: {
        id: userId,
        partnerCompanyId: selected.partnerCompanyId,
        role: selected.workspace === "PLATFORM"
          ? { in: ["PLATFORM_STAFF", "PLATFORM_ADMIN"] }
          : { in: ["PARTNER_STAFF", "PARTNER_ADMIN"] },
      },
      select: { id: true, name: true, email: true },
    });
    if (!user) throw new AccessError("STAFF_NOT_FOUND", "Staff account was not found.", 404);

    const token = crypto.randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await database.$transaction(async (tx) => {
      await tx.verification.deleteMany({
        where: {
          value: user.id,
          identifier: { startsWith: "reset-password:" },
        },
      });

      await tx.verification.create({
        data: {
          identifier: `reset-password:${token}`,
          value: user.id,
          expiresAt,
        },
      });

      await tx.session.deleteMany({ where: { userId: user.id } });

      // SE-01: Password reset link generation does NOT lift suspension, auto-verify email, or clear password requirements
      await recordAudit(tx, {
        category: "SECURITY",
        entityType: "USER",
        entityId: user.id,
        actorId: access.userId,
        partnerCompanyId: selected.partnerCompanyId,
        action: "STAFF_PASSWORD_RESET_GENERATED",
        after: { sessionsRevoked: true },
      });
    });

    const resetUrl = `${env.WEB_ORIGIN}/reset-password?token=${token}`;

    try {
      await sendLocalizedTransactionalEmail(
        user.email,
        user.id,
        "Reset your Fourth Piramida password",
        "Your account administrator generated a link to reset your password. It expires in one hour.\n\n{url}\n\nIf you did not expect this, please contact your administrator.",
        { url: resetUrl },
        { ctaUrl: resetUrl, ctaLabel: "Reset Password", badge: "SECURITY", classification: "SECURITY" },
      );
    } catch {
      // Best-effort email delivery
    }

    res.json({
      data: {
        resetUrl,
        email: user.email,
        name: user.name,
        expiresAt: expiresAt.toISOString(),
      },
    });
  }));
  router.get("/staff-invitations", wrap(async (req, res) => {
    const selected = await scope(req, res), query = parse(z.object({ cursor: id.optional(), limit: z.coerce.number().int().min(1).max(100).default(25), search: z.string().trim().max(100).default(""), status: z.enum(["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"]).optional(), partnerCompanyId: id.optional() }), req.query);
    await database.staffInvitation.updateMany({ where: { ...selected, status: "PENDING", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED" } });
    const found = await database.staffInvitation.findMany({ where: { ...selected, ...(query.status ? { status: query.status } : {}), ...(query.cursor ? { id: { lt: query.cursor } } : {}), ...(query.search ? { OR: [{ name: { contains: query.search, mode: "insensitive" as const } }, { email: { contains: query.search, mode: "insensitive" as const } }] } : {}) }, select: { id: true, name: true, email: true, status: true, expiresAt: true, accessExpiresAt: true, accessRole: { select: { id: true, name: true } }, createdAt: true }, orderBy: { id: "desc" }, take: query.limit + 1 });
    const items = found.slice(0, query.limit); res.json({ data: { items, nextCursor: found.length > query.limit ? items.at(-1)?.id ?? null : null } });
  }));
  router.post("/staff-invitations", requestRateLimit("staff-invitation", 30, 3600), wrap(async (req, res) => { const body = parse(staffSchema.strict(), req.body); futureExpiry(body.accessExpiresAt); res.status(201).json({ data: await inviteStaff(await context(res), await scope(req, res), body) }); }));
  router.post("/staff-invitations/:id/:action", requestRateLimit("staff-invitation-action", 30, 3600), wrap(async (req, res) => {
    const selected = await scope(req, res), invitationId = parse(id, req.params["id"]), action = parse(z.enum(["resend", "revoke", "reassign"]), req.params["action"]), access = await context(res);
    const invitation = await database.staffInvitation.findFirst({ where: { id: invitationId, ...selected } });
    if (!invitation) throw new AccessError("INVITATION_NOT_FOUND", "Invitation was not found.", 404);
    if (action === "resend") { futureExpiry(invitation.accessExpiresAt?.toISOString() ?? null); res.json({ data: await inviteStaff(access, selected, { ...invitation, accessExpiresAt: invitation.accessExpiresAt?.toISOString() ?? null }, invitationId) }); return; }
    const roleId = action === "reassign" ? parse(z.object({ accessRoleId: id }).strict(), req.body).accessRoleId : null;
    if (roleId && !await database.accessRole.findFirst({ where: { id: roleId, ...selected, archivedAt: null } })) throw new AccessError("ROLE_NOT_FOUND", "Role was not found.", 404);
    await database.$transaction(async tx => {
      if (roleId) {
        await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.access_roles WHERE id=$1::uuid FOR SHARE`, roleId);
        if (!await tx.accessRole.findFirst({ where: { id: roleId, ...selected, archivedAt: null } })) throw new AccessError("ROLE_NOT_FOUND", "This role is no longer available.", 409);
      }
      const result = await tx.staffInvitation.updateMany({ where: { id: invitationId, ...selected, status: "PENDING" }, data: roleId ? { accessRoleId: roleId } : { status: "REVOKED" } });
      if (!result.count) throw new AccessError("INVITATION_UNAVAILABLE", "Only pending invitations can be changed.", 409);
      await recordAudit(tx, { category: "SECURITY", entityType: "STAFF_INVITATION", entityId: invitationId, actorId: access.userId, partnerCompanyId: selected.partnerCompanyId, action: roleId ? "STAFF_INVITATION_REASSIGNED" : "STAFF_INVITATION_REVOKED", after: roleId ? { accessRoleId: roleId } : { status: "REVOKED" } });
    });
    res.json({ data: { id: invitationId } });
  }));
  router.use((error: unknown, _req: Request, _res: Response, next: NextFunction) => { if (error && typeof error === "object" && "code" in error && error.code === "P2002") next(new AccessError("DUPLICATE_RECORD", "That email address or role name is already in use.", 409)); else next(error); });
  return router;
}
export const publicStaffInvitationRoutes = Router();
publicStaffInvitationRoutes.use(requestRateLimit("staff-invitation-public", 30, 3600));
publicStaffInvitationRoutes.get("/", wrap(async (req, res) => { const invitation = await inspectStaffInvitation(parse(z.string().min(32).max(100), req.query["token"])); res.setHeader("cache-control", "no-store"); res.json({ data: { name: invitation.name, email: invitation.email, roleName: invitation.accessRole.name, workspace: invitation.workspace, accessExpiresAt: invitation.accessExpiresAt, bookingScope: invitation.accessRole.bookingScope } }); }));
publicStaffInvitationRoutes.post("/accept", wrap(async (req, res) => { const body = parse(z.object({ token: z.string().min(32).max(100), password: z.string().min(12).max(128) }).strict(), req.body); res.status(201).json({ data: await acceptStaffInvitation(body.token, body.password) }); }));
publicStaffInvitationRoutes.use((error: unknown, _req: Request, _res: Response, next: NextFunction) => { if (error && typeof error === "object" && "code" in error && error.code === "P2002") next(new AccessError("EMAIL_IN_USE", "An account already exists for this email address.", 409)); else next(error); });
export function bookingAssignmentRoutes(workspace: "PLATFORM" | "PARTNER") {
  const router = Router(); router.use(requireAuthenticated);
  router.use((req, res, next) => { if (!/^\/[0-9a-f-]{36}\/staff-assignments\/?$/i.test(req.path)) { next("router"); return; } void context(res).then(access => { assertOwner(access); if (access.workspace !== workspace) throw new AccessError("FORBIDDEN", "This page belongs to another workspace."); next(); }).catch(next); });
  router.get("/:bookingId/staff-assignments", wrap(async (req, res) => {
    const access = await context(res); assertOwner(access); const bookingId = parse(id, req.params["bookingId"]), booking = await assertBookingAccess(access, bookingId);
    const users = await database.user.findMany({ where: { OR: access.workspace === "PARTNER" ? [{ role: "PARTNER_STAFF", partnerCompanyId: booking.partnerCompanyId }] : [{ role: "PLATFORM_STAFF" }, { role: "PARTNER_STAFF", partnerCompanyId: booking.partnerCompanyId }] }, select: { id: true, name: true, email: true, role: true, suspendedAt: true, accessExpiresAt: true, bookingStaffAssignments: { where: { bookingId }, select: { bookingId: true } } }, orderBy: { name: "asc" } });
    res.json({ data: users.map(({ bookingStaffAssignments, ...user }) => ({ ...user, assigned: bookingStaffAssignments.length > 0 })) });
  }));
  router.put("/:bookingId/staff-assignments", wrap(async (req, res) => { const body = parse(z.object({ userIds: z.array(id).max(200).refine(ids => new Set(ids).size === ids.length, "Choose each user once.") }).strict(), req.body); res.json({ data: await replaceBookingAssignments(await context(res), parse(id, req.params["bookingId"]), body.userIds) }); }));
  return router;
}
