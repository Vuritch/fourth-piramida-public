import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { requireRole } from "../../authorization.js";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { mutationContext } from "../../mutation-context.js";
import { sendLocalizedTransactionalEmail } from "../localization/localized-email.js";
import { AccessError } from "../access/access.service.js";

export const partnerOperatorRoutes = Router({ mergeParams: true });
partnerOperatorRoutes.use(requireRole("PLATFORM_ADMIN"));

const routeParams = z.object({ partnerId: z.uuid(), operatorId: z.uuid().optional() });

partnerOperatorRoutes.get("/team", async (request, response, next) => {
  const params = routeParams.safeParse(request.params);
  const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), search: z.string().trim().max(100).default(""), cursor: z.string().regex(/^(operator|invitation):[0-9a-f-]{36}$/).optional() }).safeParse(request.query);
  if (!params.success || !query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  const cursorParts = query.data.cursor?.split(":");
  if (cursorParts && !z.uuid().safeParse(cursorParts[1]).success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  const partnerCompanyId = params.data.partnerId, contains = { contains: query.data.search, mode: "insensitive" as const };
  const filter = query.data.search ? { OR: [{ name: contains }, { email: contains }] } : {};
  const operatorWhere = { partnerCompanyId, role: "PARTNER_ADMIN" as const };
  const invitationWhere = { partnerCompanyId, OR: [ { status: { not: "ACCEPTED" as const } }, { acceptedByUserId: null },
    { acceptedBy: { is: { OR: [{ partnerCompanyId: { not: partnerCompanyId } }, { partnerCompanyId: null }, { role: { not: "PARTNER_ADMIN" as const } }, { role: null }] } } } ] };
  const invitationSelect = { id: true, partnerCompanyId: true, email: true, name: true, status: true, expiresAt: true,
    createdByUserId: true, acceptedByUserId: true, acceptedAt: true, revokedAt: true, createdAt: true, updatedAt: true } as const;
  try {
    if (!await database.partnerCompany.findUnique({ where: { id: partnerCompanyId }, select: { id: true } })) { response.sendStatus(404); return; }
    await database.partnerInvitation.updateMany({ where: { partnerCompanyId, status: "PENDING", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED" } });
    const [operators, invitations, operatorTotal, invitationTotal, operatorCount, pendingCount] = await Promise.all([
      cursorParts?.[0] === "invitation" ? Promise.resolve([]) : database.user.findMany({ where: { AND: [operatorWhere, filter, ...(cursorParts ? [{ id: { lt: cursorParts[1]! } }] : [])] }, select: { id: true, name: true, email: true, createdAt: true,
        acceptedPartnerInvitations: { where: { partnerCompanyId, status: "ACCEPTED" }, select: invitationSelect, take: 1, orderBy: { createdAt: "desc" } } }, orderBy: { id: "desc" }, take: query.data.limit + 1 }),
      database.partnerInvitation.findMany({ where: { AND: [invitationWhere, filter, ...(cursorParts?.[0] === "invitation" ? [{ id: { lt: cursorParts[1]! } }] : [])] }, select: invitationSelect, orderBy: { id: "desc" }, take: query.data.limit + 1 }),
      database.user.count({ where: { AND: [operatorWhere, filter] } }), database.partnerInvitation.count({ where: { AND: [invitationWhere, filter] } }),
      database.user.count({ where: operatorWhere }), database.partnerInvitation.count({ where: { partnerCompanyId, status: "PENDING" } }),
    ]);
    const found = [ ...operators.map(({ acceptedPartnerInvitations, ...operator }) => ({ id: `operator:${operator.id}`, name: operator.name, email: operator.email, operator, invitation: acceptedPartnerInvitations[0] ?? null })),
      ...invitations.map((invitation) => ({ id: `invitation:${invitation.id}`, name: invitation.name, email: invitation.email, operator: null, invitation })) ];
    const items = found.slice(0, query.data.limit);
    response.json({ data: { items, total: operatorTotal + invitationTotal, operatorCount, pendingCount, nextCursor: found.length > query.data.limit ? items.at(-1)?.id ?? null : null } });
  } catch (error) { next(error); }
});

partnerOperatorRoutes.get("/", async (request, response, next) => {
  const params = routeParams.safeParse(request.params);
  if (!params.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid partner id." });
    return;
  }
  try {
    const company = await database.partnerCompany.findUnique({ where: { id: params.data.partnerId }, select: { id: true } });
    if (!company) {
      response.status(404).json({ error: "PARTNER_NOT_FOUND", message: "Partner company was not found." });
      return;
    }
    const operators = await database.user.findMany({
      where: { partnerCompanyId: company.id, role: "PARTNER_ADMIN" },
      select: { id: true, name: true, email: true, createdAt: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    response.json({ data: operators });
  } catch (error) { next(error); }
});

partnerOperatorRoutes.post("/:operatorId/reset-password", async (request, response, next) => {
  const params = routeParams.required().safeParse(request.params);
  if (!params.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid partner or operator id." });
    return;
  }
  const context = mutationContext(response);
  try {
    const operator = await database.user.findFirst({
      where: {
        id: params.data.operatorId,
        partnerCompanyId: params.data.partnerId,
      },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!operator) {
      response.status(404).json({ error: "OPERATOR_NOT_FOUND", message: "Operator was not found in this company." });
      return;
    }

    const token = crypto.randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await database.$transaction(async (tx) => {
      await tx.verification.deleteMany({
        where: {
          value: operator.id,
          identifier: { startsWith: "reset-password:" },
        },
      });

      await tx.verification.create({
        data: {
          identifier: `reset-password:${token}`,
          value: operator.id,
          expiresAt,
        },
      });

      await tx.session.deleteMany({ where: { userId: operator.id } });

      // SE-01: Password reset link generation does NOT lift suspension, auto-verify email, or clear password requirements
      await tx.administrativeAuditEvent.create({
        data: {
          actorId: context.actorId,
          requestId: context.requestId,
          partnerCompanyId: params.data.partnerId,
          category: "SECURITY",
          entityType: "PARTNER_OPERATOR",
          entityId: operator.id,
          action: "PARTNER_OPERATOR_PASSWORD_RESET_GENERATED",
          detail: `Admin generated password reset link for ${operator.email}. Active sessions revoked.`,
        },
      });
    });

    const resetUrl = `${env.WEB_ORIGIN}/reset-password?token=${token}`;

    try {
      await sendLocalizedTransactionalEmail(
        operator.email,
        operator.id,
        "Reset your Fourth Piramida password",
        "Your account administrator generated a link to reset your password. It expires in one hour.\n\n{url}\n\nIf you did not expect this, please contact your administrator.",
        { url: resetUrl },
        { ctaUrl: resetUrl, ctaLabel: "Reset Password", badge: "SECURITY", classification: "SECURITY" },
      );
    } catch {
      // Best-effort email delivery
    }

    response.json({
      data: {
        operatorId: operator.id,
        name: operator.name,
        email: operator.email,
        token,
        resetUrl,
        expiresAt: expiresAt.toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
});

partnerOperatorRoutes.delete("/:operatorId", async (request, response, next) => {
  const params = routeParams.required().safeParse(request.params);
  if (!params.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid partner or operator id." });
    return;
  }
  const context = mutationContext(response);
  try {
    const removed = await database.$transaction(async (tx) => {
      const operator = await tx.user.findFirst({
        where: { id: params.data.operatorId, partnerCompanyId: params.data.partnerId, role: "PARTNER_ADMIN" },
        select: { id: true, email: true },
      });
      if (!operator) return false;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"workspace-owner:" + params.data.partnerId},0))::text`;
      const remainingOwners = await tx.user.count({ where: { partnerCompanyId: params.data.partnerId, role: "PARTNER_ADMIN", id: { not: operator.id }, suspendedAt: null, OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: new Date() } }] } });
      if (!remainingOwners) throw new AccessError("LAST_OWNER", "The last active Partner Admin cannot be removed. Add another Partner Admin first.", 409);
      // Keep the identity used by historical bookings and financial/audit records.
      const changed = await tx.user.updateMany({
        where: { id: operator.id, partnerCompanyId: params.data.partnerId, role: "PARTNER_ADMIN" },
        data: { partnerCompanyId: null, role: null },
      });
      if (changed.count !== 1) return false;
      await tx.session.deleteMany({ where: { userId: operator.id } });
      await tx.partnerInvitation.updateMany({
        where: { partnerCompanyId: params.data.partnerId, email: operator.email, status: "PENDING" },
        data: { status: "REVOKED", revokedAt: new Date() },
      });
      await tx.administrativeAuditEvent.create({ data: {
        actorId: context.actorId, requestId: context.requestId, partnerCompanyId: params.data.partnerId,
        category: "SECURITY", entityType: "PARTNER_OPERATOR", entityId: operator.id,
        action: "PARTNER_OPERATOR_REMOVED", detail: "Company membership removed and all sessions revoked.",
      } });
      return true;
    });
    if (!removed) {
      response.status(404).json({ error: "OPERATOR_NOT_FOUND", message: "Operator was not found in this company." });
      return;
    }
    response.json({ data: { id: params.data.operatorId, removed: true } });
  } catch (error) { next(error); }
});
