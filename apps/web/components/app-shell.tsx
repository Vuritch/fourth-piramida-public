"use client";
import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/workspace-shell";
import {
  BarChart3,
  Bell,
  MessageCircle,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileText,
  History,
  LayoutDashboard,
  Mail,
  PackageOpen,
  Settings,
  ShieldAlert,
  Users,
  WalletCards,
} from "lucide-react";
export const navigationSections = [
  {
    title: "Command Center",
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard },
      { href: "/approvals", label: "Approval Queue", icon: ClipboardCheck },
    ],
  },
  {
    title: "Commercial & Catalog",
    items: [
      { href: "/products", label: "Tour Catalog", icon: PackageOpen },
      { href: "/bookings", label: "Bookings", icon: CalendarDays },
      { href: "/partners", label: "Partners", icon: Building2 },
      { href: "/partner-groups", label: "Partner Groups", icon: Users },
    ],
  },
  {
    title: "Finance & Accounting",
    items: [
      { href: "/finance", label: "Financial Ledger", icon: WalletCards },
      { href: "/wallets", label: "Partner Wallets", icon: WalletCards },
      { href: "/statements", label: "Statements", icon: FileText },
      { href: "/disputes", label: "Disputes", icon: ShieldAlert },
    ],
  },
  {
    title: "Platform Governance",
    items: [
      { href: "/team", label: "Users & Roles", icon: Users },
      { href: "/chat", label: "Chat", icon: MessageCircle },
      { href: "/notifications", label: "Notifications", icon: Bell },
      { href: "/email-center", label: "Email Center", icon: Mail },
      { href: "/reports", label: "Reports", icon: BarChart3 },
      { href: "/audit", label: "Audit Logs", icon: History },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
] as const;
export type AppShellUser = Readonly<{
  id: string;
  name: string;
  email: string;
  role: "PLATFORM_ADMIN" | "PLATFORM_STAFF";
}>;
export function AppShell({ children, user }: Readonly<{ children: ReactNode; user: AppShellUser }>) {
  return <WorkspaceShell sections={navigationSections} user={user}>{children}</WorkspaceShell>;
}
