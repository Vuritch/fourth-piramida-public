"use client";

import type { ComponentProps, ReactNode } from "react";
import { DropdownMenu } from "radix-ui";
import { cn } from "@/lib/utils";
import { useLocalization } from "@/components/localization-provider";
import { useAccess, useCan } from "@/components/access-provider";
import { AppTooltip } from "@/components/ui/tooltip";

export function ActionMenu({ trigger, triggerTooltip, children, heading, className }: Readonly<{ trigger: ReactNode; triggerTooltip?: ReactNode; children: ReactNode; heading?: ReactNode; className?: string }>) {
  const { direction } = useLocalization();
  return <DropdownMenu.Root dir={direction === "RTL" ? "rtl" : "ltr"}>
    <AppTooltip content={triggerTooltip}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
    </AppTooltip>
    <DropdownMenu.Portal>
      <DropdownMenu.Content align="end" sideOffset={6} collisionPadding={12}
        className={cn("z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border border-border/80 bg-popover/95 backdrop-blur-md p-1.5 text-popover-foreground shadow-2xl motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95", className)}>
        {heading && <DropdownMenu.Label data-menu-heading className="px-3 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-[0.15em] text-[#8a6d1f] dark:text-[#d4af37]">{heading}</DropdownMenu.Label>}
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}

export function ActionMenuItem({ className, permission, ownerOnly, ...props }: ComponentProps<typeof DropdownMenu.Item> & { permission?: string | undefined; ownerOnly?: boolean | undefined }) {
  const can = useCan(permission ?? ""), access = useAccess();
  if (permission && !can || ownerOnly && access && !access.owner) return null;
  return <DropdownMenu.Item {...props}
    className={cn("flex min-h-9.5 cursor-pointer select-none items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium outline-none transition-colors data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982] data-[disabled]:pointer-events-none data-[disabled]:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0", className)} />;
}

export function ActionMenuSeparator() {
  return <DropdownMenu.Separator className="my-1 h-px bg-border/60" />;
}
