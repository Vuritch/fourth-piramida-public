import { database } from "../../database.js";
import { env } from "../../env.js";
import { hasPermission, isOwner, isPlatform, isStaff, permissionCatalog, type AccessContext, type ApplicationRole } from "@fourth-piramida/access";

export class AccessError extends Error {
  constructor(readonly code: string, message: string, readonly status = 403) { super(message); this.name = "AccessError"; }
}
type AccessUser = {
  id: string; role: string | null; partnerCompanyId: string | null;
  accessExpiresAt: Date | null; suspendedAt: Date | null;
  mustChangePassword: boolean; emailVerified: boolean; twoFactorEnabled: boolean;
  accessRole: { id: string; name: string; version: number; permissions: string[]; bookingScope: string;
    archivedAt: Date | null; workspace: string; partnerCompanyId: string | null } | null;
};
function accessFromUser(user: AccessUser, now: Date): AccessContext | null {
  if (!isOwner(user.role) && !isStaff(user.role)) return null;
  const workspace = isPlatform(user.role) ? "PLATFORM" : "PARTNER", role = user.accessRole;
  if (isStaff(user.role) && (!role || role.archivedAt || role.workspace !== workspace || role.partnerCompanyId !== user.partnerCompanyId)) return null;
  return { userId: user.id, applicationRole: user.role as ApplicationRole, workspace, partnerCompanyId: user.partnerCompanyId, owner: isOwner(user.role),
    role: role ? { id: role.id, name: role.name, version: role.version } : null,
    permissions: isOwner(user.role) ? permissionCatalog.filter(p => p.workspaces.includes(workspace)).map(p => p.key) : role?.permissions ?? [],
    bookingScope: role?.bookingScope === "ASSIGNED" ? "ASSIGNED" : "ALL", accessExpiresAt: user.accessExpiresAt?.toISOString() ?? null,
    suspended: Boolean(user.suspendedAt), expired: Boolean(user.accessExpiresAt && user.accessExpiresAt <= now),
    mustChangePassword: user.mustChangePassword, emailVerified: user.emailVerified,
    mfaRequired: workspace === "PLATFORM" && env.REQUIRE_PLATFORM_MFA === "true" && !user.twoFactorEnabled };
}
const accessUserSelect = { id: true, role: true, partnerCompanyId: true, accessExpiresAt: true, suspendedAt: true,
  mustChangePassword: true, emailVerified: true, twoFactorEnabled: true, accessRole: true } as const;
export async function resolveAccess(userId: string): Promise<AccessContext | null> {
  const user = await database.user.findUnique({ where: { id: userId }, select: accessUserSelect });
  return user ? accessFromUser(user, new Date()) : null;
}
/** One batched authorization read for a fan-out pass; callers must group sockets by recipient. */
export async function resolveAccesses(userIds: readonly string[]): Promise<Map<string, AccessContext | null>> {
  if (!userIds.length) return new Map();
  const users = await database.user.findMany({ where: { id: { in: [...userIds] } }, select: accessUserSelect });
  const now = new Date(), result = new Map<string, AccessContext | null>();
  for (const id of userIds) result.set(id, null);
  for (const user of users) result.set(user.id, accessFromUser(user, now));
  return result;
}
export function assertActive(access: AccessContext, allowSetup = false) {
  if (access.suspended) throw new AccessError("ACCOUNT_SUSPENDED", "This account is suspended. Contact your workspace owner.");
  if (access.expired) throw new AccessError("ACCESS_EXPIRED", "Your staff access has expired. Contact your workspace owner.");
  if (!allowSetup && access.mustChangePassword) throw new AccessError("PASSWORD_CHANGE_REQUIRED", "Change your temporary password before opening the workspace.");
  if (!allowSetup && !access.emailVerified && !access.owner) throw new AccessError("EMAIL_VERIFICATION_REQUIRED", "Verify your email before opening the workspace.");
  if (!allowSetup && access.mfaRequired) throw new AccessError("MFA_REQUIRED", "Set up two-factor authentication before opening the Platform workspace.");
}
export function assertOwner(access: AccessContext) { assertActive(access); if (!access.owner) throw new AccessError("OWNER_REQUIRED", "Only your workspace owner can manage users, roles, and assignments."); }
export async function assertBookingAccess(access: AccessContext, bookingId: string) {
  const booking = await database.booking.findFirst({ where: { id: bookingId,
    ...(access.partnerCompanyId ? { partnerCompanyId: access.partnerCompanyId } : {}),
    ...(!access.owner && access.bookingScope === "ASSIGNED" ? { staffAssignments: { some: { userId: access.userId } } } : {}) }, select: { id: true, partnerCompanyId: true } });
  if (!booking) throw new AccessError("NOT_FOUND", "The requested record is unavailable.", 404);
  return booking;
}
export async function actorHasPermission(actorId: string, permission: string) {
  const access = await resolveAccess(actorId); if (!access) return false;
  try { assertActive(access); return hasPermission(access, permission); } catch { return false; }
}
