"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Compass,
  FileText,
  History,
  Home,
  PackageOpen,
  ShieldAlert,
  User,
  WalletCards,
} from "lucide-react";

import { BrandLogo } from "@/components/brand-logo";
import { LanguageSwitcher, T, useT } from "@/components/localization-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { ProfileDialog } from "@/components/profile-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type NotFoundUser = Readonly<{
  name: string;
  email: string;
  role: "PLATFORM_ADMIN" | "PARTNER_ADMIN" | "PLATFORM_STAFF" | "PARTNER_STAFF" | null;
}> | null;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return (parts[0]![0] || "U").toUpperCase();
  return ((parts[0]![0] || "") + (parts[parts.length - 1]![0] || "")).toUpperCase();
}

export function NotFoundView({
  user,
}: Readonly<{
  user?: NotFoundUser;
}>) {
  const translateUi = useT();
  const router = useRouter();

  const isPartner = ["PARTNER_ADMIN", "PARTNER_STAFF"].includes(user?.role ?? "");
  const isPlatform = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(user?.role ?? "");

  const dashboardHref = isPartner ? "/partner" : "/";
  const portalName = isPartner ? "Partner Workspace" : "Operations Platform";

  const initials = useMemo(() => (user?.name ? getInitials(user.name) : "U"), [user?.name]);
  const firstName = useMemo(() => user?.name?.trim().split(/\s+/)[0] || "", [user?.name]);

  const quickLinks = useMemo(() => {
    if (isPartner) {
      return [
        { href: "/partner/bookings", label: "Reservations Desk", icon: CalendarDays },
        { href: "/partner/products", label: "Explore Tours", icon: PackageOpen },
        { href: "/partner/finance", label: "Finance & Balances", icon: WalletCards },
        { href: "/partner/statements", label: "Periodic Statements", icon: FileText },
        { href: "/partner/disputes", label: "Disputes", icon: ShieldAlert },
      ];
    }

    if (isPlatform) {
      return [
        { href: "/bookings", label: "Reservations Desk", icon: CalendarDays },
        { href: "/products", label: "Tours & Experiences", icon: PackageOpen },
        { href: "/approvals", label: "Approval Queue", icon: ClipboardCheck },
        { href: "/finance", label: "Finance & Balances", icon: WalletCards },
        { href: "/audit", label: "Audit Center", icon: History },
      ];
    }

    return [
      { href: "/login", label: "Sign in", icon: User },
      { href: "/register", label: "Partner Registration", icon: Building2 },
    ];
  }, [isPartner, isPlatform]);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 w-full border-b border-border/80 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
        <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full">
          {/* Left: Brand Logo & Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo href={dashboardHref} portalName={portalName} size="md" />

            <div className="hidden sm:flex items-center gap-1.5 text-xs ms-2 text-muted-foreground border-s border-border/60 ps-3">
              <span><T source={portalName} /></span>
              <ChevronRight className="size-3 text-muted-foreground/60 rtl:rotate-180" />
              <span className="font-semibold text-foreground"><T source={"404 Not Found"} /></span>
            </div>
          </div>

          {/* Right: Language Switcher, Theme Toggle, Interactive Profile Dropdown */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <LanguageSwitcher compact />

            <ThemeToggle />

            {user && user.role && (["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(user.role ?? "") || ["PARTNER_ADMIN", "PARTNER_STAFF"].includes(user.role ?? "")) ? (
              <ProfileDialog
                user={{
                  name: user.name,
                  email: user.email,
                  role: user.role,
                }}
                trigger={(openProfile, isOpen) => (
                  <button
                    type="button"
                    onClick={openProfile}
                    aria-label={translateUi("Profile")}
                    aria-expanded={isOpen}
                    className={cn(
                      "group relative inline-flex h-9 items-center gap-2 rounded-xl border border-border/70 bg-card/60 p-1 pe-2.5 text-xs transition-all hover:bg-muted hover:border-border active:scale-95 focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer shadow-none",
                      isOpen && "border-primary/60 bg-muted/90 ring-2 ring-primary/20"
                    )}
                    title={translateUi("{value0} ({value1})", {
                      value0: String(user.name),
                      value1: String(isPartner ? translateUi("Partner Admin") : translateUi("Platform Admin")),
                    })}
                  >
                    <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary text-xs font-bold ring-1 ring-primary/25">
                      {initials}
                    </div>
                    <span className="hidden min-[380px]:inline-block truncate max-w-[120px] font-semibold text-xs text-foreground tracking-tight">
                      {firstName}
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-3 text-muted-foreground transition-transform duration-200 group-hover:text-foreground shrink-0",
                        isOpen && "rotate-180"
                      )}
                    />
                  </button>
                )}
              />
            ) : (
              <Button asChild variant="outline" size="sm" className="h-9 px-3 text-xs font-semibold rounded-xl">
                <Link href="/login"><T source={"Sign in"} /></Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Main 404 Hero Viewport */}
      <main className="relative flex-1 flex flex-col items-center justify-center px-4 py-16 sm:px-6 lg:px-8 overflow-hidden">
        {/* Subtle Ambient Golden Glow Behind 404 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 size-96 rounded-full bg-gradient-to-tr from-[#d4af37]/15 via-[#8a6d1f]/10 to-transparent blur-3xl opacity-75 dark:from-[#d4af37]/20 dark:via-[#8a6d1f]/15"
        />

        <div className="relative z-10 w-full max-w-3xl text-center space-y-6">
          {/* Animated Status Pill */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#d4af37]/10 text-[#8a6d1f] border border-[#d4af37]/30 shadow-2xs dark:text-[#d4af37] dark:bg-[#d4af37]/15">
            <Compass className="size-4 animate-spin [animation-duration:14s] text-[#d4af37]" />
            <span><T source={"Error 404"} /></span>
            <span className="size-1 rounded-full bg-[#d4af37]" />
            <span><T source={"Route Unresolved"} /></span>
          </div>

          {/* Big Modern 404 Title */}
          <div className="relative">
            <h1 className="text-8xl sm:text-9xl font-black tracking-tight select-none bg-gradient-to-b from-foreground via-foreground/90 to-[#8a6d1f]/50 bg-clip-text text-transparent dark:to-[#d4af37]/40">
              404
            </h1>
            <p className="text-2xl sm:text-3xl font-black uppercase tracking-tight text-foreground mt-2">
              <T source={"Page not found"} />
            </p>
            <span aria-hidden="true" className="mt-3 block h-1 w-14 rounded-full bg-[#d4af37] mx-auto" />
          </div>

          {/* Descriptive Help Text */}
          <p className="text-sm sm:text-base text-muted-foreground max-w-lg mx-auto leading-relaxed">
            <T source={"The requested reservation, product catalog, or operations page does not exist or may have been moved."} />
          </p>

          {/* Primary Action Buttons */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              asChild
              size="lg"
              className="fp-primary-action h-11 px-6 rounded-full font-bold gap-2 shadow-md transition-all hover:bg-[#c29d2b] active:scale-[0.99] cursor-pointer"
            >
              <Link href={dashboardHref}>
                <Home className="size-4" />
                <span><T source={"Back to Dashboard"} /></span>
              </Link>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => router.back()}
              className="h-11 px-5 rounded-full font-semibold gap-2 border-border/80 hover:bg-muted hover:border-border cursor-pointer transition-all active:scale-[0.99]"
            >
              <ArrowLeft className="size-4 rtl:rotate-180" />
              <span><T source={"Go Back"} /></span>
            </Button>
          </div>

          {/* Operations Shortcuts Section */}
          <div className="mt-12 pt-8 border-t border-border/70 text-start">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#8a6d1f] dark:text-[#d4af37] mb-4 text-center">
              <T source={"Popular Operations Desks"} />
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {quickLinks.map((link) => {
                const Icon = link.icon;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="flex items-center gap-3 p-3.5 rounded-2xl border border-border/70 bg-card/80 hover:bg-card hover:border-[#d4af37]/60 hover:shadow-md hover:-translate-y-0.5 transition-all group"
                  >
                    <span className="grid size-9 place-items-center rounded-xl bg-muted/80 text-muted-foreground group-hover:bg-[#d4af37]/15 group-hover:text-[#8a6d1f] dark:group-hover:text-[#d4af37] transition-colors shrink-0">
                      <Icon className="size-4" />
                    </span>
                    <span className="text-xs font-semibold text-foreground group-hover:text-[#8a6d1f] dark:group-hover:text-[#d4af37] transition-colors">
                      <T source={link.label} />
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
