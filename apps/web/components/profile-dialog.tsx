"use client";

import { useAccess } from "@/components/access-provider";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { ArrowRight, Check, ChevronDown, Globe, LoaderCircle, LogOut, Moon, ShieldCheck, Sun, User, X } from "lucide-react";
import { T, useT, useLocalization } from "@/components/localization-provider";
import { useTheme } from "next-themes";
import { ThemeToggle } from "@/components/theme-toggle";
import { authClient } from "@/lib/auth-client";
import { AuthLoadingOverlay } from "@/components/auth-loading-overlay";
import { cn } from "@/lib/utils";

type ProfileUser = Readonly<{ name: string; email: string; role: "PLATFORM_ADMIN" | "PARTNER_ADMIN" | "PLATFORM_STAFF" | "PARTNER_STAFF" }>;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return (parts[0]![0] || "U").toUpperCase();
  return ((parts[0]![0] || "") + (parts[parts.length - 1]![0] || "")).toUpperCase();
}

export function ProfileDialog({
  user,
  trigger,
  isSigningOut = false,
  onSignOut,
}: Readonly<{
  user: ProfileUser;
  trigger: (open: () => void, isOpen: boolean) => ReactNode;
  isSigningOut?: boolean;
  onSignOut?: () => void;
}>) {
  const t = useT(), router = useRouter();
  const [open, setOpen] = useState(false);
  const [localBusy, setLocalBusy] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const langRef = useRef<HTMLDivElement>(null);
  const busy = isSigningOut || localBusy;

  const access = useAccess();
  const { locale, defaultLocale, languages, setLocale } = useLocalization();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const activeCode = locale === "und" ? (defaultLocale === "und" ? "en" : defaultLocale) : locale;
  const displayLanguages = languages.length > 0
    ? languages
    : [
        { code: "en", name: "English", nativeName: "English", direction: "LTR" as const, isDefault: true },
        { code: "ar", name: "Arabic", nativeName: "العربية", direction: "RTL" as const, isDefault: false },
        { code: "de", name: "German", nativeName: "Deutsch", direction: "LTR" as const, isDefault: false },
        { code: "pl", name: "Polish", nativeName: "Polski", direction: "LTR" as const, isDefault: false },
      ];

  const settingsHref = ["PARTNER_ADMIN", "PARTNER_STAFF"].includes(user.role) ? "/partner/settings" : "/settings";

  // Reset language menu when profile dialog closes
  useEffect(() => {
    if (!open) {
      setLangOpen(false);
    }
  }, [open]);

  // Click outside and escape handler for custom language dropdown
  useEffect(() => {
    if (!langOpen) return;
    function handleOutside(e: MouseEvent | TouchEvent) {
      if (langRef.current && !langRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setLangOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [langOpen]);

  async function handleLanguageChange(code: string) {
    if (code === locale) return;
    try {
      await setLocale(code);
    } catch {
      // ignore
    }
  }

  async function handleSignOut() {
    if (busy) return;
    setOpen(false);
    if (onSignOut) {
      onSignOut();
      return;
    }
    setLocalBusy(true);
    try {
      await authClient.signOut();
      router.replace("/login");
      router.refresh();
    } catch {
      setLocalBusy(false);
    }
  }

  function handleGoToProfile() {
    setOpen(false);
    router.push(settingsHref);
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{trigger(() => setOpen(!open), open)}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label={t("Profile")}
          className="z-50 w-64 rounded-2xl border border-border/80 bg-popover p-0 text-popover-foreground shadow-2xl backdrop-blur-md transition-all duration-200 motion-safe:animate-in motion-safe:fade-in-50 motion-safe:zoom-in-95"
        >
          {/* Header with User Info */}
          <div className="relative border-b border-border/60 bg-muted/30 p-3 pe-8 rounded-t-2xl">
            <div className="flex items-center gap-2.5">
              <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary font-bold text-xs border border-primary/25">
                {getInitials(user.name)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-foreground leading-tight">
                  {user.name}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {user.email}
                </p>
                <div className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-primary">
                  <ShieldCheck className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {access?.role?.name ?? t(["PARTNER_ADMIN", "PARTNER_STAFF"].includes(user.role) ? "Partner Admin" : "Platform Admin")}
                  </span>
                </div>
              </div>
            </div>
            <Popover.Close asChild>
              <button
                type="button"
                aria-label={t("Close")}
                className="absolute end-2 top-2 grid size-6 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </Popover.Close>
          </div>

          {/* Clean Action List */}
          <div className="p-1.5 space-y-0.5">
            {/* Profile Link */}
            <button
              type="button"
              onClick={handleGoToProfile}
              className="w-full flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-foreground hover:bg-muted/70 transition-colors cursor-pointer group"
            >
              <div className="flex items-center gap-2.5">
                <User className="size-4 text-muted-foreground group-hover:text-foreground transition-colors" aria-hidden="true" />
                <span><T source="Profile" /></span>
              </div>
              <ArrowRight className="size-3.5 text-muted-foreground group-hover:translate-x-0.5 transition-transform rtl:rotate-180" />
            </button>

            {/* Mobile-only Quick Controls: Theme & Language (hidden on desktop/tablet where they appear directly in the navbar) */}
            <div className="sm:hidden space-y-0.5 border-t border-border/50 pt-0.5">
              {/* Theme Row */}
              <div className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs text-foreground hover:bg-muted/40 transition-colors">
                <div className="flex items-center gap-2.5 min-w-0">
                  {isDark ? (
                    <Moon className="size-4 text-[#f3d982] shrink-0" aria-hidden="true" />
                  ) : (
                    <Sun className="size-4 text-[#8a6d1f] shrink-0" aria-hidden="true" />
                  )}
                  <span className="font-medium truncate"><T source="Theme" /></span>
                </div>
                <ThemeToggle className="size-7 rounded-lg" />
              </div>

              {/* Modern Custom Language Selector */}
              <div className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs text-foreground hover:bg-muted/40 transition-colors">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Globe className="size-4 text-primary shrink-0" aria-hidden="true" />
                  <span className="font-medium truncate"><T source="Language" /></span>
                </div>

                {/* Custom Modern Dropdown Menu */}
                <div ref={langRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setLangOpen((prev) => !prev)}
                    aria-expanded={langOpen}
                    aria-haspopup="listbox"
                    aria-label={t("Select language")}
                    className={cn(
                      "inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-all cursor-pointer select-none",
                      langOpen
                        ? "border-[#d4af37] bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#f3d982] ring-1 ring-[#d4af37]/30"
                        : "border-border/70 bg-card text-foreground hover:border-[#d4af37]/60 hover:bg-[#d4af37]/10"
                    )}
                  >
                    <span>{activeCode.toUpperCase()}</span>
                    <ChevronDown
                      className={cn(
                        "size-3 text-muted-foreground transition-transform duration-200",
                        langOpen && "rotate-180 text-foreground"
                      )}
                      aria-hidden="true"
                    />
                  </button>

                  {langOpen && (
                    <div
                      role="listbox"
                      aria-label={t("Language options")}
                      className="absolute end-0 top-full mt-1.5 z-50 min-w-[5.5rem] rounded-xl border border-border/80 bg-popover/98 p-1 shadow-2xl backdrop-blur-md animate-in fade-in-0 zoom-in-95 duration-150 ring-1 ring-black/5 dark:ring-white/10"
                    >
                      {displayLanguages.map((lang) => {
                        const code = lang.code.toUpperCase();
                        const isActive = lang.code === activeCode;
                        return (
                          <button
                            key={lang.code}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            onClick={() => {
                              void handleLanguageChange(lang.code);
                              setLangOpen(false);
                            }}
                            className={cn(
                              "w-full flex items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer text-start",
                              isActive
                                ? "bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#f3d982] font-black"
                                : "text-foreground hover:bg-muted/70"
                            )}
                          >
                            <span>{code}</span>
                            {isActive && (
                              <Check className="size-3 text-[#8a6d1f] dark:text-[#f3d982] shrink-0" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Sign Out Button */}
          <div className="border-t border-border/60 p-1.5 rounded-b-2xl">
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={busy}
              className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/15 transition-colors cursor-pointer disabled:opacity-50"
            >
              {busy ? (
                <LoaderCircle className="size-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <LogOut className="size-4 shrink-0" aria-hidden="true" />
              )}
              <span><T source="Sign out" /></span>
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
      <AuthLoadingOverlay open={busy} mode="signing-out" />
    </Popover.Root>
  );
}
