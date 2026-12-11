"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { hasPermission } from "@fourth-piramida/access";
import { useAccess } from "@/components/access-provider";
import { T, useT, useLocalization } from "@/components/localization-provider";
export function StaffHome({ children }: { children: ReactNode }) {
  const { locale: interfaceLocale } = useLocalization();
  const access = useAccess(), t = useT();
  if (!access || access.owner) return children;
  const partner = access.workspace === "PARTNER", prefix = partner ? "/partner" : "";
  const links = [["Bookings", "/bookings", "bookings.view"], ["Tour Catalog", "/products", "tours.view"], ["Approval Queue", "/approvals", "approvals.view"], ["Financial Ledger", "/finance", "finance.view"], ["Wallet", partner ? "/wallet" : "/wallets", "wallet.view"], ["Statements", "/statements", "statements.view"], ["Reports", "/reports", "reports.view"], ["Disputes", "/disputes", "disputes.view"]];
  return <div className="space-y-6"><section className="rounded-2xl border bg-gradient-to-br from-primary/10 via-card to-card p-6"><ShieldCheck className="mb-4 size-9 text-primary" /><h1 className="text-2xl font-bold"><T source="Your workspace" /></h1><p className="mt-2 text-muted-foreground">{access.role?.name}</p><p className="mt-4 text-sm">{access.bookingScope === "ASSIGNED" ? t("You can work with bookings assigned to you and their related data.") : t("Open a section below to start working with your team.")}</p>{access.accessExpiresAt && <p className="mt-2 text-xs text-muted-foreground"><T source="Access expires" />: {uiDateTimeFormat(interfaceLocale === "und" ? "en" : interfaceLocale, { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" }).format(new Date(access.accessExpiresAt))} <T source="(Africa/Cairo)" /></p>}</section><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{links.filter(([, , permission]) => hasPermission(access, permission!)).map(([label, path]) => <Link key={path} href={`${prefix}${path}`} className="flex items-center justify-between rounded-2xl border bg-card p-5 font-semibold transition-colors hover:border-primary/50 hover:bg-primary/5">{t(label!)}<ArrowUpRight className="size-5 text-primary rtl:-rotate-90" /></Link>)}</div><p className="text-xs text-muted-foreground"><T source="Your workspace owner can update your role or booking assignments." /></p></div>;
}
