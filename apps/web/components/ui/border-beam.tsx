"use client";

import { cn } from "@/lib/utils";

export interface BorderBeamProps {
  size?: number | undefined;
  duration?: number | undefined;
  borderWidth?: number | undefined;
  colorFrom?: string | undefined;
  colorTo?: string | undefined;
  className?: string | undefined;
}

/**
 * 21st.dev / React Bits inspired Luxury Border Beam.
 * Circulates a smooth ray of light around any card or container's perimeter.
 * Completely pure CSS, hardware-accelerated, disabled on prefers-reduced-motion.
 */
export function BorderBeam({
  size = 250,
  duration = 8,
  borderWidth = 1.5,
  colorFrom = "#d4af37",
  colorTo = "transparent",
  className,
}: BorderBeamProps) {
  return (
    <div
      aria-hidden="true"
      style={
        {
          "--size": `${size}px`,
          "--duration": `${duration}s`,
          "--border-width": `${borderWidth}px`,
          "--color-from": colorFrom,
          "--color-to": colorTo,
        } as React.CSSProperties
      }
      className={cn(
        "pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)] motion-reduce:hidden",
        className
      )}
    >
      <div
        className="absolute aspect-square w-[var(--size)] bg-gradient-to-l from-[var(--color-from)] to-[var(--color-to)] [offset-anchor:calc(var(--size)/2)_calc(var(--size)/2)] [offset-path:rect(0_auto_auto_0_round_inherit)] animate-border-beam"
      />
    </div>
  );
}
