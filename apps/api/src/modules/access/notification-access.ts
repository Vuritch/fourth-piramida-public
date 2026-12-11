import type { database } from "../../database.js";
/** Audience selection and preferences never grant a capability or booking assignment. */
export async function permittedRecipients<T extends { id: string }>(reader: Pick<typeof database, "user">, candidates: readonly T[], permission: string | { platform: string; partner: string }, bookingId?: string | null): Promise<T[]> {
  if (!candidates.length) return [];
  const now = new Date(), permissionFor = (workspace: "platform" | "partner") => typeof permission === "string" ? permission : permission[workspace];
  const staff = (role: string, capability: string) => ({ role, emailVerified: true, mustChangePassword: false, accessRole: { archivedAt: null, permissions: { has: capability } }, OR: [{ accessRole: { bookingScope: "ALL" } }, ...(bookingId ? [{ bookingStaffAssignments: { some: { bookingId } } }] : [])] });
  const users = await reader.user.findMany({ where: { id: { in: candidates.map(u => u.id) }, suspendedAt: null,
    OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: now } }],
    AND: [{ OR: [{ role: { in: ["PLATFORM_ADMIN", "PARTNER_ADMIN"] } }, staff("PLATFORM_STAFF", permissionFor("platform")), staff("PARTNER_STAFF", permissionFor("partner"))] }] }, select: { id: true } });
  const allowed = new Set(users.map(u => u.id)); return candidates.filter(u => allowed.has(u.id));
}
