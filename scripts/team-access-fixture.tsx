import { createRoot } from "react-dom/client";
import { TeamWorkspace } from "@/components/team-workspace";
import { AccessProvider } from "@/components/access-provider";
import { PartnerAppShell } from "@/components/partner-app-shell";
import { AppShell } from "@/components/app-shell";
import { ConfirmationProvider } from "@/components/confirmation-provider";
import { LocalizationProvider } from "@/components/localization-provider";
import { ToastProvider } from "@/components/ui/toast";
import { normalizePermissions, type AccessContext } from "@fourth-piramida/access";
import { uiCatalog } from "@fourth-piramida/localization/catalog";
import { uiMessageId } from "@fourth-piramida/localization";
const params = new URLSearchParams(location.search), partner = params.get("mode") !== "platform", staff = params.get("staff") === "1", rtl = params.get("rtl") === "1";
const ids = { owner: "11111111-1111-4111-8111-111111111111", staff: "22222222-2222-4222-8222-222222222222", role: "33333333-3333-4333-8333-333333333333", partner: "44444444-4444-4444-8444-444444444444", invitation: "55555555-5555-4555-8555-555555555555" };
const workspace = partner ? "PARTNER" : "PLATFORM";
const access: AccessContext = { userId: staff ? ids.staff : ids.owner, workspace, applicationRole: partner ? staff ? "PARTNER_STAFF" : "PARTNER_ADMIN" : staff ? "PLATFORM_STAFF" : "PLATFORM_ADMIN", partnerCompanyId: partner ? ids.partner : null, owner: !staff, role: staff ? { id: ids.role, name: "Booking specialist", version: 1 } : null, permissions: ["overview.view", "bookings.view"], bookingScope: staff ? "ASSIGNED" : "ALL", accessExpiresAt: null, suspended: false, expired: false, mustChangePassword: false, emailVerified: true, mfaRequired: false };
const initialRole = { id: ids.role, name: "Reservations team", description: "Booking operations", permissions: ["bookings.view", "bookings.edit"], bookingScope: "ALL", version: 1, _count: { users: 1, invitations: 1 } };
const state = { access, roles: [initialRole], users: [{ id: ids.owner, name: "Agency Owner", email: "owner@example.invalid", role: partner ? "PARTNER_ADMIN" : "PLATFORM_ADMIN", accessRole: null, suspendedAt: null, accessExpiresAt: null, emailVerified: true, mustChangePassword: false }, { id: ids.staff, name: "Mona Reservations", email: "mona@example.invalid", role: partner ? "PARTNER_STAFF" : "PLATFORM_STAFF", accessRole: { id: ids.role, name: initialRole.name }, suspendedAt: null, accessExpiresAt: "2099-12-01T08:00:00Z", emailVerified: true, mustChangePassword: false }], invitations: [{ id: ids.invitation, name: "Pending colleague", email: "pending@example.invalid", status: "PENDING", expiresAt: "2099-12-01T08:00:00Z", accessExpiresAt: null, accessRole: { id: ids.role, name: initialRole.name } }], fail: false, failSave: false, requests: [] as { path: string; method: string; body: Record<string, unknown> }[] };
Object.assign(window, { teamFixture: state });
if (params.has("emptyRoles")) state.roles = [];
const presetDelay = Number(params.get("presetDelay") ?? 0);
window.fetch = async (input, init) => {
  const url = new URL(String(input), location.origin); if (url.origin !== location.origin) throw Error("External fixture requests blocked.");
  const path = url.pathname, method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : {};
  state.requests.push({ path: path + url.search, method, body });
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  if (path === "/api/access-context") return json({ data: state.access });
  if (state.fail && method === "GET" && /\/(roles|users|staff-invitations)$/.test(path)) return json({ message: "Team temporarily unavailable." }, 503);
  if (state.failSave && method !== "GET") return json({ message: "Save temporarily unavailable." }, 503);
  if (path.endsWith("/partners/lookup")) return json({ data: { items: [{ id: ids.partner, legalName: "Cairo Agency", displayName: null }], nextCursor: null } });
  if (path.endsWith("/roles/preview")) {
    const permissions = normalizePermissions(body.permissions, workspace, body.bookingScope);
    const current = state.roles.find(r => r.id === body.roleId);
    return json({ data: { permissions, dependenciesAdded: permissions.filter(p => !body.permissions.includes(p)), added: permissions.filter(p => !current?.permissions.includes(p)), removed: current?.permissions.filter(p => !permissions.includes(p)) ?? [], affectedUsers: current ? 1 : 0, affectedInvitations: current ? 1 : 0, previousBookingScope: current?.bookingScope ?? null, bookingScope: body.bookingScope, version: current?.version ?? null } });
  }
  if (/\/roles(?:\/[0-9a-f-]+)?$/.test(path)) {
    if (method === "GET") return json({ data: state.roles });
    if (method === "POST" && presetDelay) await new Promise(resolve => setTimeout(resolve, presetDelay));
    if (method === "DELETE") { state.roles = state.roles.filter(r => !path.endsWith(r.id)); return json({ data: {} }); }
    const existing = state.roles.find(r => path.endsWith(r.id));
    if (existing) Object.assign(existing, body, { version: existing.version + 1 });
    else state.roles.push({ ...body, id: crypto.randomUUID(), version: 1, _count: { users: 0, invitations: 0 } });
    return json({ data: existing ?? state.roles.at(-1) }, method === "POST" ? 201 : 200);
  }
  if (/\/users(?:\/[0-9a-f-]+)?$/.test(path)) {
    if (method === "GET") { const term = url.searchParams.get("search")?.toLowerCase() ?? ""; const items = state.users.filter(u => `${u.name} ${u.email}`.toLowerCase().includes(term)); return json({ data: { items, total: items.length, nextCursor: null } }); }
    const role = state.roles.find(r => r.id === body.accessRoleId)!;
    const user = state.users.find(u => path.endsWith(u.id));
    const values = { ...body, accessRole: { id: role.id, name: role.name }, suspendedAt: body.suspended ? new Date().toISOString() : null };
    if (user) Object.assign(user, values); else state.users.push({ ...values, id: crypto.randomUUID(), role: partner ? "PARTNER_STAFF" : "PLATFORM_STAFF", emailVerified: false, mustChangePassword: true });
    return json({ data: { id: user?.id ?? state.users.at(-1)!.id, verificationEmailSent: true } }, user ? 200 : 201);
  }
  if (path.endsWith("/staff-invitations")) {
    if (method === "GET") return json({ data: { items: state.invitations, nextCursor: null } });
    const role = state.roles.find(r => r.id === body.accessRoleId)!;
    state.invitations.push({ ...body, id: crypto.randomUUID(), status: "PENDING", expiresAt: "2099-12-01T08:00:00Z", accessRole: { id: role.id, name: role.name } });
    return json({ data: { invitationUrl: location.origin + "/staff-invitation?token=fixture-invitation", emailQueued: true } }, 201);
  }
  if (/\/staff-invitations\//.test(path)) return json({ data: {} });
  return json({ data: [] });
};
const locale = rtl ? "ar" : "en", messages = rtl ? Object.fromEntries(uiCatalog.map(item => [uiMessageId(item.source), "عربي " + item.source])) : {};
document.documentElement.lang = locale; document.documentElement.dir = rtl ? "rtl" : "ltr"; if (params.get("dark") === "1") document.documentElement.classList.add("dark");
const user = { id: access.userId, name: staff ? "Booking specialist" : "Agency Owner", email: staff ? "mona@example.invalid" : "owner@example.invalid", role: access.applicationRole };
const content = staff ? partner ? <PartnerAppShell user={{ ...user, role: "PARTNER_STAFF" }}><p>Assigned booking workspace</p></PartnerAppShell> : <AppShell user={{ ...user, role: "PLATFORM_STAFF" }}><p>Assigned booking workspace</p></AppShell> : <TeamWorkspace mode={partner ? "partner" : "platform"} />;
createRoot(document.getElementById("root")!).render(<LocalizationProvider initialLocale={locale} initialDirection={rtl ? "RTL" : "LTR"} initialBootstrap={{ locale, defaultLocale: "en", direction: rtl ? "RTL" : "LTR", messages, templates: [], languages: [{ code: locale, name: locale, nativeName: locale, direction: rtl ? "RTL" : "LTR", isDefault: true }] }}><ToastProvider><ConfirmationProvider><AccessProvider initialAccess={access}>{content}</AccessProvider></ConfirmationProvider></ToastProvider></LocalizationProvider>);
