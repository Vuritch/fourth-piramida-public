"use client";
import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/workspace-shell";
import {
  Bell,
  MessageCircle,
  CalendarCheck2,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  PackageOpen,
  Settings,
  ShieldAlert,
  Users,
  WalletCards,
} from "lucide-react";
export const partnerNavigationSections = [
  {
    title: "Agency Workspace",
    items: [
      {
        href: "/partner",
        label: "Overview",
        icon: LayoutDashboard,
      },
    ],
  },
  {
    title: "Bookings & Catalog",
    items: [
      {
        href: "/partner/products",
        label: "Tour Catalog",
        icon: PackageOpen,
      },
      {
        href: "/partner/bookings",
        label: "Bookings",
        icon: CalendarCheck2,
      },
    ],
  },
  {
    title: "Financial Settlements",
    items: [
      { href: "/partner/wallet", label: "Wallet", icon: WalletCards },
      {
        href: "/partner/finance",
        label: "Financial Ledger",
        icon: WalletCards,
      },
      {
        href: "/partner/statements",
        label: "Statements",
        icon: FileSpreadsheet,
      },
      {
        href: "/partner/disputes",
        label: "Disputes",
        icon: ShieldAlert,
      },
    ],
  },
  {
    title: "Operations & Settings",
    items: [
      { href: "/partner/chat", label: "Chat", icon: MessageCircle },
      { href: "/partner/team", label: "Users & Roles", icon: Users },
      {
        href: "/partner/notifications",
        label: "Notifications",
        icon: Bell,
      },
      {
        href: "/partner/reports",
        label: "Reports",
        icon: FileText,
      },
      {
        href: "/partner/settings",
        label: "Settings",
        icon: Settings,
      },
    ],
  },
] as const;
export type PartnerAppShellUser = Readonly<{
  id: string;
  name: string;
  email: string;
  role: "PARTNER_ADMIN" | "PARTNER_STAFF";
}>;
export function PartnerAppShell({ children, user, chatEnabled = true }: Readonly<{ children: ReactNode; user: PartnerAppShellUser; chatEnabled?: boolean }>) {
  return <WorkspaceShell sections={partnerNavigationSections} user={user} chatEnabled={chatEnabled}>{children}</WorkspaceShell>;
}
