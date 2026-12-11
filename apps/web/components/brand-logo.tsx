"use client";
import { T, useT } from "@/components/localization-provider";


import Image from "next/image";
import Link from "next/link";

import { cn } from "@/lib/utils";

export type BrandLogoProps = Readonly<{
  href?: string | undefined;
  portalName?: string | undefined;
  size?: "sm" | "md" | "lg" | undefined;
  showStatus?: boolean | undefined;
  compact?: boolean | undefined;
  variant?: "default" | "on-dark" | undefined;
  className?: string | undefined;
  onClick?: ((e: React.MouseEvent<HTMLAnchorElement>) => void) | undefined;
}>;

export function BrandLogo({
  href,
  portalName = "Operations Platform",
  size = "md",
  showStatus = false,
  compact = false,
  variant = "default",
  className,
  onClick,
}: BrandLogoProps) {
  const translateUi = useT();
  const isDark = variant === "on-dark";
  const markSize = size === "lg" ? 64 : size === "sm" || compact ? 32 : 40;

  const content = (
    <div
      className={cn(
        "group flex items-center gap-3 transition-all duration-200 select-none",
        compact && "justify-center gap-0",
        className
      )}
    >
      {/* High-fidelity logo container with dark-mode glow and refined borders */}
      <div
        className={cn(
          "relative flex shrink-0 items-center justify-center rounded-xl transition-all duration-200",
          "border border-slate-200/80 bg-white shadow-xs",
          "dark:border-white/20 dark:bg-white/95 dark:shadow-[0_0_20px_rgba(255,255,255,0.08)]",
          isDark && "border-white/20 bg-white/95 shadow-[0_0_25px_rgba(255,255,255,0.12)]",
          "group-hover:scale-[1.02] group-hover:shadow-sm",
          size === "sm" && "p-0.5 rounded-lg",
          size === "md" && "p-1 rounded-xl",
          size === "lg" && "p-1.5 rounded-2xl"
        )}
      >
        <Image
          src="/brand/fourth-piramida-mark.png"
          alt={compact ? translateUi("Fourth Piramida") : ""}
          width={markSize}
          height={markSize}
          sizes={size === "lg" ? "(max-width: 639px) 56px, 64px" : `${markSize}px`}
          priority
          className={cn(
            "w-auto object-contain transition-transform",
            size === "sm" && "size-8",
            size === "md" && (compact ? "size-8" : "size-10"),
            size === "lg" && "size-14 sm:size-16"
          )}
        />
      </div>

      {!compact && portalName && (
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "font-bold tracking-tight transition-colors",
                isDark
                  ? "text-white group-hover:text-amber-300"
                  : "text-foreground group-hover:text-primary",
                size === "sm" && "text-xs",
                size === "md" && "text-sm",
                size === "lg" && "text-base"
              )}
            ><T source={"Fourth Piramida"} /></span>
            {showStatus && (
              <span
                className="size-1.5 shrink-0 rounded-full bg-emerald-400 animate-pulse"
                title={translateUi("System Operational")}
              />
            )}
          </div>
          <p
            className={cn(
              "truncate text-[10px] font-semibold uppercase tracking-wider",
              isDark ? "text-amber-300/80" : "text-muted-foreground"
            )}
          >
            {<T source={portalName} />}
          </p>
        </div>
      )}
    </div>
  );

  if (!href) return content;

  return (
    <Link
      href={href}
      {...(onClick ? { onClick } : {})}
      className={cn(
        "inline-block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        compact && "w-full flex justify-center"
      )}
    >
      {content}
    </Link>
  );
}
