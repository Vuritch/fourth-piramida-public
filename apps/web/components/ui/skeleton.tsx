import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export function Skeleton({
  className,
  shimmer = false,
  ...props
}: HTMLAttributes<HTMLDivElement> & { shimmer?: boolean }) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl bg-muted/65 dark:bg-muted/40",
        shimmer && "fp-skeleton-shimmer",
        className
      )}
      data-slot="skeleton"
      aria-hidden="true"
      {...props}
    />
  );
}
