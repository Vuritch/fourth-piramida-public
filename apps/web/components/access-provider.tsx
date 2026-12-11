"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { hasPermission, pagePermission, permissionCatalog, type AccessContext } from "@fourth-piramida/access";
import { apiFetch } from "@/lib/api-fetch";
import { T, useT } from "@/components/localization-provider";

const Access = createContext<AccessContext | null>(null);
export const useAccess = () => useContext(Access);
export function useCan(permission: string) { const access = useAccess(); return !access || hasPermission(access, permission); }
export function Can({ permission, permissions, ownerOnly, children }: { permission?: string; permissions?: readonly string[]; ownerOnly?: boolean; children: ReactNode }) { const allowed = useCan(permission ?? ""), access = useAccess(); return permission && !allowed || permissions && access && !permissions.some(key => hasPermission(access, key)) || ownerOnly && access && !access.owner ? null : children; }
export function AccessProvider({ initialAccess, children }: { initialAccess: AccessContext; children: ReactNode }) {
  const [access, setAccess] = useState(initialAccess);
  useEffect(() => { setAccess(initialAccess); }, [initialAccess]);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => { void apiFetch<AccessContext>("/api/access-context", { signal: controller.signal }).then(setAccess).catch(() => {}); };
    const timer = setInterval(refresh, 30000); window.addEventListener("focus", refresh);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);
  return <Access.Provider value={access}>{children}</Access.Provider>;
}
export function WorkspaceAccessBoundary({ children }: { children: ReactNode }) {
  const access = useAccess(), path = usePathname(), t = useT();
  const permission = pagePermission(path);
  const unavailable = access && (access.suspended || access.expired || permission === "OWNER" && !access.owner || permission && permission !== "OWNER" && !hasPermission(access, permission));
  if (!unavailable) return children;
  return <section className="mx-auto max-w-xl rounded-2xl border bg-card p-8 text-center shadow-sm" role="alert"><ShieldAlert className="mx-auto mb-4 size-10 text-primary" /><h1 className="text-xl font-bold"><T source="Access is limited" /></h1><p className="mt-3 text-sm text-muted-foreground">{access?.suspended ? t("This account is suspended. Contact your workspace owner.") : access?.expired ? t("Your staff access has expired. Contact your workspace owner.") : t("Your role does not include this page. Your workspace owner can update your access.")}</p>{permission && <p className="mt-3 rounded-lg bg-muted p-3 text-sm"><T source="Required permission" />: {permission === "OWNER" ? t("Workspace owner") : (() => { const definition = permissionCatalog.find(p => p.key === permission); return definition ? `${t(definition.group)}: ${t(definition.label)}` : permission; })()}</p>}<Link className="mt-5 inline-flex rounded-lg border px-4 py-2 text-sm font-semibold" href={access?.workspace === "PARTNER" ? "/partner/notifications" : "/notifications"}><T source="Open notifications" /></Link></section>;
}
