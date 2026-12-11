"use client";
import { useT } from "@/components/localization-provider";


import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ThemeToggle({ className }: Readonly<{ className?: string }> = {}) {
  const translateUi = useT();
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={translateUi("Toggle color theme")}
      onClick={() => setTheme(isDark ? "light" : "dark")}
      className={cn(
        "relative size-9 shrink-0 rounded-xl transition-all duration-200 cursor-pointer active:scale-95",
        "border border-[#d4af37]/40 bg-background/90 text-foreground shadow-2xs hover:border-[#d4af37] hover:bg-[#d4af37]/10",
        "dark:border-white/20 dark:bg-[#0c1427]/90 dark:text-[#f3d982] dark:hover:border-[#d4af37]/80 dark:hover:bg-[#16213b] dark:shadow-[0_0_12px_rgba(212,175,55,0.15)]",
        "focus-visible:ring-2 focus-visible:ring-primary/40",
        className
      )}
    >
      <Sun
        className="size-4 scale-100 rotate-0 text-[#8a6d1f] transition-all duration-300 dark:scale-0 dark:-rotate-90"
        aria-hidden="true"
      />
      <Moon
        className="absolute size-4 scale-0 rotate-90 text-[#f3d982] drop-shadow-[0_0_8px_rgba(243,217,130,0.5)] transition-all duration-300 dark:scale-100 dark:rotate-0"
        aria-hidden="true"
      />
    </Button>
  );
}
