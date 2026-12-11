import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { normalizePermissions, type AccessContext, type BookingScope, type Workspace } from "@fourth-piramida/access";
import { database, databaseSchemaSql } from "../../database.js";
import { auth } from "../../auth.js";
import { env } from "../../env.js";
import { mailDeliveryConfigured } from "../../mail.js";
import { prepareLocalizedTransactionalEmail } from "../localization/localized-email.js";
import { recordAudit } from "../audit/audit-recording.js";
import { AccessError, assertBookingAccess, assertOwner } from "./access.service.js";

export type TeamScope = { workspace: Workspace; partnerCompanyId: string | null };
export async function teamScope(access: AccessContext, selectedPartner?: string): Promise<TeamScope> {
  assertOwner(access);
  const partnerCompanyId = access.workspace === "PARTNER" ? access.partnerCompanyId : selectedPartner ?? null;
  if (partnerCompanyId && !await database.partnerCompany.findUnique({ where: { id: partnerCompanyId }, select: { id: true } })) throw new AccessError("PARTNER_NOT_FOUND", "Partner company was not found.", 404);
  return { workspace: partnerCompanyId ? "PARTNER" : "PLATFORM", partnerCompanyId };
}
export type RoleInput = { name: string; description: string; permissions: string[]; bookingScope: BookingScope; expectedVersion?: number | undefined };
export async function scopedRole(scope: TeamScope, id: string) {
  const role = await database.accessRole.findFirst({ where: { id, ...scope, archivedAt: null } });
  if (!role) throw new AccessError("ROLE_NOT_FOUND", "Role was not found in this workspace.", 404);
  return role;
}
export function rolePermissions(input: RoleInput, scope: TeamScope) {
  try { return normalizePermissions(input.permissions, scope.workspace, input.bookingScope); }
  catch (error) { throw new AccessError("INVALID_PERMISSIONS", error instanceof Error ? error.message : "Invalid permissions.", 400); }
}
export async function previewRole(scope: TeamScope, input: RoleInput, id?: string) {
  const current = id ? await scopedRole(scope, id) : null, permissions = rolePermissions(input, scope);
  if (current && input.expectedVersion !== current.version) throw new AccessError("STALE_ROLE", "This role changed. Reload it and review your changes again.", 409);
  const [affectedUsers, affectedInvitations] = current ? await Promise.all([
    database.user.count({ where: { accessRoleId: current.id } }),
    database.staffInvitation.count({ where: { accessRoleId: current.id, status: "PENDING", expiresAt: { gt: new Date() } } }),
  ]) : [0, 0];
  return { permissions, dependenciesAdded: permissions.filter(p => !input.permissions.includes(p)),
    added: permissions.filter(p => !current?.permissions.includes(p)), removed: current?.permissions.filter(p => !permissions.includes(p)) ?? [],
    previousBookingScope: current?.bookingScope ?? null, bookingScope: input.bookingScope, affectedUsers, affectedInvitations, version: current?.version ?? null };
}
export async function saveRole(access: AccessContext, scope: TeamScope, input: RoleInput, id?: string) {
  const preview = await previewRole(scope, input, id);
  return database.$transaction(async tx => {
    const before = id ? await tx.accessRole.findFirst({ where: { id, ...scope, archivedAt: null } }) : null;
    const data = { name: input.name, description: input.description, permissions: preview.permissions, bookingScope: input.bookingScope };
    let role;
    if (id) {
      const result = await tx.accessRole.updateMany({ where: { id, ...scope, archivedAt: null, version: input.expectedVersion! }, data: { ...data, version: { increment: 1 } } });
      if (result.count !== 1) throw new AccessError("STALE_ROLE", "This role changed. Reload it and review your changes again.", 409);
      role = await tx.accessRole.findUniqueOrThrow({ where: { id } });
      await tx.session.deleteMany({ where: { user: { accessRoleId: id } } });
    } else role = await tx.accessRole.create({ data: { ...scope, ...data } });
    await recordAudit(tx, { category: "SECURITY", entityType: "ACCESS_ROLE", entityId: role.id, actorId: access.userId, partnerCompanyId: scope.partnerCompanyId, action: before ? "ROLE_UPDATED" : "ROLE_CREATED", before, after: role });
    return role;
  });
}
export async function archiveRole(access: AccessContext, scope: TeamScope, id: string, expectedVersion: number) {
  await scopedRole(scope, id);
  return database.$transaction(async tx => {
    // Lock the role before checking users/invitations; creation takes the same lock.
    await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.access_roles WHERE id=$1::uuid FOR UPDATE`, id);
    const [users, invitations] = await Promise.all([tx.user.count({ where: { accessRoleId: id } }), tx.staffInvitation.count({ where: { accessRoleId: id, status: "PENDING", expiresAt: { gt: new Date() } } })]);
    if (users || invitations) throw new AccessError("ROLE_IN_USE", "Reassign this role's users and pending invitations before deleting it.", 409);
    const result = await tx.accessRole.updateMany({ where: { id, ...scope, version: expectedVersion, archivedAt: null }, data: { archivedAt: new Date(), version: { increment: 1 } } });
    if (!result.count) throw new AccessError("STALE_ROLE", "This role changed. Reload it before deleting.", 409);
    await recordAudit(tx, { category: "SECURITY", entityType: "ACCESS_ROLE", entityId: id, actorId: access.userId, partnerCompanyId: scope.partnerCompanyId, action: "ROLE_DELETED", after: { archived: true } });
    return { id };
  });
}
export type StaffInput = { name: string; email: string; accessRoleId: string; accessExpiresAt: string | null; temporaryPassword?: string | undefined };
async function assertAcceptingStaff(scope: TeamScope) {
  if (!scope.partnerCompanyId) return;
  const company = await database.partnerCompany.findUnique({ where: { id: scope.partnerCompanyId }, select: { status: true } });
  if (!company || ["SUSPENDED", "REJECTED", "ARCHIVED"].includes(company.status)) throw new AccessError("PARTNER_RESTRICTED", "This partner company cannot currently accept new staff.");
}
async function verificationEmail(email: string) {
  if (!mailDeliveryConfigured()) return false;
  try { await auth.api.sendVerificationEmail({ body: { email, callbackURL: new URL("/login?verified=1", env.WEB_ORIGIN).toString() } }); return true; }
  catch { return false; }
}
export async function createStaff(access: AccessContext, scope: TeamScope, input: StaffInput) {
  await assertAcceptingStaff(scope); await scopedRole(scope, input.accessRoleId);
  if (!input.temporaryPassword) throw new AccessError("PASSWORD_REQUIRED", "Enter a temporary password.", 400);
  const password = await hashPassword(input.temporaryPassword);
  const user = await database.$transaction(async tx => {
    await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))::text", "staff-email", input.email);
    if (await tx.staffInvitation.findFirst({ where: { email: input.email, status: "PENDING", expiresAt: { gt: new Date() } }, select: { id: true } })) throw new AccessError("INVITATION_PENDING", "A pending invitation already exists for this email. Revoke it before creating an account.", 409);
    await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.access_roles WHERE id=$1::uuid AND archived_at IS NULL FOR SHARE`, input.accessRoleId);
    const role = await tx.accessRole.findFirst({ where: { id: input.accessRoleId, ...scope, archivedAt: null } });
    if (!role) throw new AccessError("ROLE_NOT_FOUND", "This role is no longer available.", 409);
    const created = await tx.user.create({ data: { name: input.name, email: input.email, role: scope.workspace === "PLATFORM" ? "PLATFORM_STAFF" : "PARTNER_STAFF", partnerCompanyId: scope.partnerCompanyId, accessRoleId: role.id,
      accessExpiresAt: input.accessExpiresAt ? new Date(input.accessExpiresAt) : null, mustChangePassword: true, accounts: { create: { accountId: input.email, providerId: "credential", password } } }, select: { id: true, name: true, email: true } });
    // Better Auth credentials identify the account by user ID.
    await tx.account.updateMany({ where: { userId: created.id, providerId: "credential" }, data: { accountId: created.id } });
    await recordAudit(tx, { category: "SECURITY", entityType: "USER", entityId: created.id, actorId: access.userId, partnerCompanyId: scope.partnerCompanyId, action: "STAFF_CREATED", after: { name: created.name, email: created.email, accessRoleId: role.id, accessExpiresAt: input.accessExpiresAt } });
    return created;
  });
  return { ...user, verificationEmailSent: await verificationEmail(user.email) };
}
export async function updateStaff(access: AccessContext, scope: TeamScope, id: string, input: StaffInput & { suspended: boolean }) {
  await scopedRole(scope, input.accessRoleId);
  const updated = await database.$transaction(async tx => {
    // Match role deletion's lock so reassignment cannot race an unused-role check.
    await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.access_roles WHERE id=$1::uuid FOR SHARE`, input.accessRoleId);
    const before = await tx.user.findFirst({ where: { id, partnerCompanyId: scope.partnerCompanyId, role: scope.workspace === "PLATFORM" ? "PLATFORM_STAFF" : "PARTNER_STAFF" } });
    if (!before) throw new AccessError("STAFF_NOT_FOUND", "Staff account was not found.", 404);
    const role = await tx.accessRole.findFirst({ where: { id: input.accessRoleId, ...scope, archivedAt: null } });
    if (!role) throw new AccessError("ROLE_NOT_FOUND", "This role is no longer available.", 409);
    const data = { name: input.name, email: input.email, accessRoleId: input.accessRoleId, accessExpiresAt: input.accessExpiresAt ? new Date(input.accessExpiresAt) : null,
      suspendedAt: input.suspended ? before.suspendedAt ?? new Date() : null, ...(input.email !== before.email ? { emailVerified: false } : {}) };
    const user = await tx.user.update({ where: { id }, data, select: { id: true, name: true, email: true } });
    await tx.session.deleteMany({ where: { userId: id } });
    await recordAudit(tx, { category: "SECURITY", entityType: "USER", entityId: id, actorId: access.userId, partnerCompanyId: scope.partnerCompanyId, action: "STAFF_UPDATED", before: { name: before.name, email: before.email, accessRoleId: before.accessRoleId, suspendedAt: before.suspendedAt, accessExpiresAt: before.accessExpiresAt }, after: data });
    return { ...user, emailChanged: input.email !== before.email };
  });
  return { ...updated, verificationEmailSent: updated.emailChanged ? await verificationEmail(updated.email) : null };
}
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export async function inviteStaff(access: AccessContext, scope: TeamScope, input: StaffInput, resendId?: string) {
  await assertAcceptingStaff(scope); const role = await scopedRole(scope, input.accessRoleId);
  const token = randomBytes(32).toString("base64url"), expiresAt = new Date(Date.now() + 7 * 86400000), url = new URL(`/staff-invitation?token=${encodeURIComponent(token)}`, env.WEB_ORIGIN).toString();
  const mail = mailDeliveryConfigured() ? await prepareLocalizedTransactionalEmail(input.email, null, "Your Fourth Piramida staff invitation", "You have been invited to join the workspace as {role}. Set your password using this link: {url}", { role: role.name, url }, expiresAt, { classification: "SECURITY", ctaUrl: url, ctaLabel: "Accept Invitation", badge: "INVITATION", securityExpiresAt: expiresAt }) : null;
  const invitation = await database.$transaction(async tx => {
    await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))::text", "staff-email", input.email);
    await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.access_roles WHERE id=$1::uuid FOR SHARE`, role.id);
    if (!await tx.accessRole.findFirst({ where: { id: role.id, ...scope, archivedAt: null } })) throw new AccessError("ROLE_NOT_FOUND", "This role is no longer available.", 409);
    await tx.staffInvitation.updateMany({ where: { email: input.email, status: "PENDING", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED" } });
    if (await tx.user.findUnique({ where: { email: input.email }, select: { id: true } })) throw new AccessError("EMAIL_IN_USE", "An account already exists for this email address.", 409);
    if (resendId) {
      const prior = await tx.staffInvitation.updateMany({ where: { id: resendId, ...scope, status: { in: ["PENDING", "EXPIRED"] } }, data: { status: "REVOKED" } });
      if (!prior.count) throw new AccessError("INVITATION_UNAVAILABLE", "This invitation can no longer be resent.", 409);
    }
    const created = await tx.staffInvitation.create({ data: { ...scope, name: input.name, email: input.email, accessRoleId: role.id, tokenHash: tokenHash(token), expiresAt, accessExpiresAt: input.accessExpiresAt ? new Date(input.accessExpiresAt) : null, createdByUserId: access.userId }, select: { id: true, email: true, expiresAt: true } });
    if (mail) await tx.outboundMail.create({ data: mail });
    await recordAudit(tx, { category: "SECURITY", entityType: "STAFF_INVITATION", entityId: created.id, actorId: access.userId, partnerCompanyId: scope.partnerCompanyId, action: resendId ? "STAFF_INVITATION_RESENT" : "STAFF_INVITED", after: { name: input.name, email: input.email, accessRoleId: role.id, accessExpiresAt: input.accessExpiresAt } });
    return created;
  });
  return { ...invitation, invitationUrl: url, emailQueued: Boolean(mail) };
}
export async function inspectStaffInvitation(token: string) {
  const invitation = await database.staffInvitation.findUnique({ where: { tokenHash: tokenHash(token) }, include: { accessRole: true } });
  if (!invitation || invitation.status !== "PENDING" || invitation.expiresAt <= new Date() || invitation.accessExpiresAt && invitation.accessExpiresAt <= new Date() || invitation.accessRole.archivedAt) throw new AccessError("INVITATION_UNAVAILABLE", "This invitation is invalid, expired, or already used.", 410);
  await assertAcceptingStaff({ workspace: invitation.workspace as Workspace, partnerCompanyId: invitation.partnerCompanyId });
  return invitation;
}
export async function acceptStaffInvitation(token: string, password: string) {
  const inspected = await inspectStaffInvitation(token), passwordHash = await hashPassword(password);
  const user = await database.$transaction(async tx => {
    const now = new Date();
    const claim = await tx.staffInvitation.updateMany({ where: { id: inspected.id, status: "PENDING", expiresAt: { gt: now }, OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: now } }] }, data: { status: "ACCEPTED", acceptedAt: now } });
    if (claim.count !== 1) throw new AccessError("INVITATION_UNAVAILABLE", "This invitation is no longer available.", 410);
    const role = await tx.accessRole.findFirst({ where: { id: inspected.accessRoleId, archivedAt: null } });
    if (!role) throw new AccessError("INVITATION_UNAVAILABLE", "This invitation is no longer available.", 410);
    if (inspected.partnerCompanyId && !await tx.partnerCompany.findFirst({ where: { id: inspected.partnerCompanyId, status: { in: ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "ACTIVE"] } } })) throw new AccessError("PARTNER_RESTRICTED", "This partner company cannot currently accept new staff.");
    const created = await tx.user.create({ data: { email: inspected.email, name: inspected.name, role: inspected.workspace === "PLATFORM" ? "PLATFORM_STAFF" : "PARTNER_STAFF", partnerCompanyId: inspected.partnerCompanyId, accessRoleId: role.id, accessExpiresAt: inspected.accessExpiresAt }, select: { id: true, email: true, name: true } });
    await tx.account.create({ data: { userId: created.id, accountId: created.id, providerId: "credential", password: passwordHash } });
    await recordAudit(tx, { category: "SECURITY", entityType: "USER", entityId: created.id, actorId: created.id, partnerCompanyId: inspected.partnerCompanyId, action: "STAFF_INVITATION_ACCEPTED", after: { accessRoleId: role.id, accessExpiresAt: inspected.accessExpiresAt } });
    return created;
  });
  return { ...user, verificationEmailSent: await verificationEmail(user.email) };
}
export async function replaceBookingAssignments(access: AccessContext, bookingId: string, userIds: string[]) {
  assertOwner(access); const booking = await assertBookingAccess(access, bookingId);
  return database.$transaction(async tx => {
    await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.bookings WHERE id=$1::uuid FOR UPDATE`, bookingId);
    const eligible = await tx.user.findMany({ where: { id: { in: userIds }, OR: access.workspace === "PARTNER" ? [{ role: "PARTNER_STAFF", partnerCompanyId: booking.partnerCompanyId }] : [{ role: "PLATFORM_STAFF" }, { role: "PARTNER_STAFF", partnerCompanyId: booking.partnerCompanyId }] }, select: { id: true } });
    if (eligible.length !== userIds.length) throw new AccessError("INVALID_ASSIGNEE", "Choose staff from the booking's platform or partner workspace.", 400);
    const managed = access.workspace === "PARTNER" ? { user: { partnerCompanyId: access.partnerCompanyId, role: "PARTNER_STAFF" } } : {};
    const before = await tx.bookingStaffAssignment.findMany({ where: { bookingId, ...managed }, select: { userId: true } });
    await tx.bookingStaffAssignment.deleteMany({ where: { bookingId, ...managed } });
    await tx.bookingStaffAssignment.createMany({ data: userIds.map(userId => ({ bookingId, userId, assignedByUserId: access.userId })), skipDuplicates: true });
    await recordAudit(tx, { category: "SECURITY", entityType: "BOOKING", entityId: bookingId, actorId: access.userId, partnerCompanyId: booking.partnerCompanyId, action: "STAFF_ASSIGNMENTS_UPDATED", before, after: userIds.map(userId => ({ userId })) });
    return { bookingId, userIds };
  });
}
