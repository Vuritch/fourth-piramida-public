"use client";

import { BrandLogo } from "@/components/brand-logo";
import { LanguageSwitcher, useT } from "@/components/localization-provider";
import { ThemeToggle } from "@/components/theme-toggle";

export function AuthNavbar() {
  const t = useT();

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/70 bg-card/90 backdrop-blur-md transition-colors duration-200">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand Logo */}
        <div className="flex items-center gap-3 sm:gap-6">
          <BrandLogo
            href="/explore"
            size="sm"
            variant="default"
            showStatus={false}
            portalName={t("Partner Network")}
          />
        </div>

        {/* Right Actions: Language Switcher & Theme Toggle */}
        <div className="flex items-center gap-2 sm:gap-3">
          <LanguageSwitcher compact />
          <div className="h-4 w-px bg-border/70 mx-0.5" aria-hidden="true" />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
