"use client";

import type { ComponentProps, ReactElement, ReactNode } from "react";
import { Tooltip } from "radix-ui";

import { cn } from "@/lib/utils";

export const TooltipProvider = Tooltip.Provider;
export function TooltipRoot({
  children,
  ...props
}: ComponentProps<typeof Tooltip.Root>) {
  return (
    <Tooltip.Root {...props}>
      {children}
    </Tooltip.Root>
  );
}
export const TooltipTrigger = Tooltip.Trigger;

export function TooltipContent({
  className,
  side = "top",
  sideOffset = 6,
  children,
  ...props
}: ComponentProps<typeof Tooltip.Content> & {
  children: ReactNode;
}) {
  return (
    <Tooltip.Portal>
      <Tooltip.Content
        side={side}
        sideOffset={sideOffset}
        className={cn(
          "z-50 max-w-xs whitespace-normal break-words rounded-xl border border-border/80 bg-popover/95 px-3 py-1.5 text-xs font-medium leading-snug text-popover-foreground shadow-lg backdrop-blur-sm animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-1.5 data-[side=left]:slide-in-from-right-1.5 data-[side=right]:slide-in-from-left-1.5 data-[side=top]:slide-in-from-bottom-1.5",
          className,
        )}
        {...props}
      >
        {children}
        <Tooltip.Arrow className="fill-popover stroke-border/80" />
      </Tooltip.Content>
    </Tooltip.Portal>
  );
}

/** Lightweight modern hover tooltip that skips rendering if content is empty. */
export function AppTooltip({
  content,
  children,
  side = "top",
  sideOffset = 6,
  className,
  disabled = false,
  hoverOnly = false,
}: {
  content?: ReactNode;
  children: ReactElement;
  side?: "top" | "right" | "bottom" | "left" | undefined;
  sideOffset?: number | undefined;
  className?: string | undefined;
  disabled?: boolean | undefined;
  hoverOnly?: boolean | undefined;
}) {
  if (disabled || content == null || content === "") return children;
  return (
    <Tooltip.Root {...(hoverOnly ? { disableHoverableContent: true } : {})}>
      <Tooltip.Trigger asChild onFocus={hoverOnly ? event => event.preventDefault() : undefined}>{children}</Tooltip.Trigger>
      <TooltipContent side={side} sideOffset={sideOffset} {...(className ? { className } : {})}>
        {content}
      </TooltipContent>
    </Tooltip.Root>
  );
}
