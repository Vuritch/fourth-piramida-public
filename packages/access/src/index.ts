export * from "./finance-period.js";
export type Workspace = "PLATFORM" | "PARTNER";
export { searchKinds, searchPermissions, workspaceSearchPages, type SearchKind, type SearchResult } from "./search.js";
export { apiPermissions, walletActionCapabilities } from "./policy.js";
export type ApplicationRole = "PLATFORM_ADMIN" | "PARTNER_ADMIN" | "PLATFORM_STAFF" | "PARTNER_STAFF";
export type BookingScope = "ALL" | "ASSIGNED";
export type PermissionDefinition = Readonly<{ key: string; label: string; group: string; workspaces: readonly Workspace[]; requires: readonly string[]; companyWide: boolean }>;
const both: readonly Workspace[] = ["PLATFORM", "PARTNER"];
function section(group: string, key: string, actions: readonly string[], workspaces = both, companyWide = false): PermissionDefinition[] {
  return actions.map(action => ({ key: `${key}.${action}`, label: `${action.charAt(0).toUpperCase()}${action.slice(1).replaceAll("_", " ")}`, group, workspaces,
    requires: action === "view" ? [] : [`${key}.view`], companyWide }));
}
const extraDependencies: Record<string, string[]> = { "financial_reports.view": ["reports.view"], "collections.view": ["bookings.view"], "approvals.approve": ["bookings.approve"], "bookings.approve": ["approvals.view"], "approvals.view": ["bookings.view"], "pickups.view": ["bookings.view"], "readiness.view": ["bookings.view"] };
export const permissionCatalog: readonly PermissionDefinition[] = [
  ...section("Chat", "chat", ["view", "send"], both, true),
  ...section("Overview", "overview", ["view"]),
  ...section("Bookings", "bookings", ["view", "create", "edit", "submit", "cancel", "documents", "export", "messages", "identities"]),
  ...section("Booking decisions", "bookings", ["approve", "complete", "correct", "review_documents", "exceptions"], ["PLATFORM"]),
  ...section("Approvals", "approvals", ["view", "approve"], ["PLATFORM"]),
  ...section("Booking pickup", "pickups", ["view", "edit"], ["PLATFORM"]),
  ...section("Readiness", "readiness", ["view", "edit"], ["PLATFORM"]),
  ...section("Tours", "tours", ["view"]),
  ...section("Tours", "tours", ["create", "edit", "publish", "availability", "pricing", "export"], ["PLATFORM"]),
  ...section("Guides", "guides", ["view", "create", "edit"], ["PLATFORM"]),
  ...section("Booking tags", "tags", ["view", "edit"], ["PLATFORM"]),
  ...section("Partners", "partners", ["view", "create", "edit", "approve", "export"], ["PLATFORM"], true),
  ...section("Partner groups", "partner_groups", ["view", "create", "edit", "export"], ["PLATFORM"], true),
  ...section("Financial ledger", "finance", ["view", "record", "adjust", "reverse", "export"], both, true),
  ...section("Booking collections", "collections", ["view", "record", "receipts"]),
  ...section("Booking collections", "collections", ["reverse", "convert"], ["PLATFORM"]),
  ...section("Wallet", "wallet", ["view", "topup", "payout", "destinations"], both, true),
  ...section("Wallet administration", "wallet", ["approve", "release", "reverse", "configure"], ["PLATFORM"], true),
  ...section("Statements", "statements", ["view", "respond", "export"], both, true),
  ...section("Statements", "statements", ["prepare", "issue", "resolve"], ["PLATFORM"], true),
  ...section("Disputes", "disputes", ["view", "create", "edit"]),
  ...section("Disputes", "disputes", ["resolve"], ["PLATFORM"]),
  ...section("Booking reports", "reports", ["view", "export"]),
  ...section("Financial reports", "financial_reports", ["view", "export"], both, true),
  ...section("Audit logs", "audit", ["view", "export"], ["PLATFORM"], true),
  ...section("Email center", "email", ["view", "edit"], ["PLATFORM"], true),
  ...section("Company settings", "settings", ["view", "edit"], ["PARTNER"], true),
  ...section("Financial settings", "financial_settings", ["view", "edit"], ["PLATFORM"], true),
  ...section("Languages", "languages", ["view", "edit", "publish", "export"], ["PLATFORM"], true),
  ...section("System operations", "operations", ["view", "edit"], ["PLATFORM"], true),
].map(permission => ({ ...permission, requires: [...new Set([...permission.requires, ...(extraDependencies[permission.key] ?? [])])] }));
export const isStaff = (role: string | null | undefined) => role === "PLATFORM_STAFF" || role === "PARTNER_STAFF";
export const isOwner = (role: string | null | undefined) => role === "PLATFORM_ADMIN" || role === "PARTNER_ADMIN";
export const isPlatform = (role: string | null | undefined) => role === "PLATFORM_ADMIN" || role === "PLATFORM_STAFF";
export const isPartner = (role: string | null | undefined) => role === "PARTNER_ADMIN" || role === "PARTNER_STAFF";
export function normalizePermissions(keys: readonly string[], workspace: Workspace, bookingScope: BookingScope = "ALL") {
  const available = new Map(permissionCatalog.filter(p => p.workspaces.includes(workspace)).map(p => [p.key, p]));
  const result = new Set<string>();
  function add(key: string) {
    const p = available.get(key);
    if (!p) throw new Error(`Permission is unavailable in this workspace: ${key}`);
    if (bookingScope === "ASSIGNED" && p.companyWide) throw new Error(`${p.group} requires access to all workspace bookings.`);
    if (result.has(key)) return;
    result.add(key); p.requires.forEach(add);
  }
  keys.forEach(add);
  return [...result].sort();
}
export const rolePresets = ["BOOKING", "FINANCE", "TOURS", "READ_ONLY"] as const;
export type RolePreset = typeof rolePresets[number];
export function presetPermissions(preset: RolePreset, workspace: Workspace): string[] {
  const keys = preset === "BOOKING" ? ["overview.view", "tours.view", "bookings.view", "bookings.create", "bookings.edit", "bookings.submit", "bookings.cancel", "bookings.documents", "bookings.messages"]
    : preset === "FINANCE" ? ["overview.view", "finance.view", "collections.record", "collections.receipts", "statements.view", workspace === "PLATFORM" ? "statements.prepare" : "statements.respond", "financial_reports.view"]
    : preset === "TOURS" ? ["overview.view", "tours.view", ...(workspace === "PLATFORM" ? ["tours.create", "tours.edit", "tours.availability", "guides.view"] : [])]
    : permissionCatalog.filter(p => p.workspaces.includes(workspace) && p.key.endsWith(".view") && !["chat", "audit", "email", "operations", "financial_settings", "languages"].some(k => p.key.startsWith(`${k}.`))).map(p => p.key);
  return normalizePermissions(keys, workspace);
}
export type AccessContext = Readonly<{
  userId: string; applicationRole: ApplicationRole; workspace: Workspace; partnerCompanyId: string | null; owner: boolean;
  role: { id: string; name: string; version: number } | null; permissions: readonly string[]; bookingScope: BookingScope;
  accessExpiresAt: string | null; suspended: boolean; expired: boolean; mustChangePassword: boolean; emailVerified: boolean; mfaRequired: boolean;
}>;
export function hasPermission(access: Pick<AccessContext, "owner" | "permissions">, permission: string) { return access.owner || access.permissions.includes(permission); }
export function pagePermission(pathname: string): string | "OWNER" | null {
  const path = pathname.replace(/^\/partner(?=\/|$)/, "") || "/";
  if (path === "/team") return "OWNER";
  const section = path.split("/")[1];
  if (section === "chat") return "chat.view";
  const pages: Record<string, string> = { "": "overview.view", bookings: "bookings.view", approvals: "approvals.view", pickups: "bookings.view", readiness: "readiness.view", products: "tours.view", guides: "guides.view", "booking-tags": "tags.view", partners: "partners.view", "partner-groups": "partner_groups.view", finance: "finance.view", wallets: "wallet.view", wallet: "wallet.view", statements: "statements.view", disputes: "disputes.view", reports: "reports.view", audit: "audit.view", "email-center": "email.view" };
  // Personal security, language and device settings are available to every account.
  if (section === "settings" || section === "notifications" || section === "search") return null;
  return pages[section ?? ""] ?? "OWNER";
}
export * from "./partner-booking-dates.js";

export * from "./statement-balance.js";
export * from "./statement-kpi.js";
export * from "./statement-projection.js";
