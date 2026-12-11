"use client";
import { useT } from "@/components/localization-provider";


import type { ComponentProps, ReactNode } from "react";

import { X } from "lucide-react";
import { Dialog } from "radix-ui";

import { cn } from "@/lib/utils";

const Sheet = Dialog.Root;
const SheetTrigger = Dialog.Trigger;
const SheetClose = Dialog.Close;

function SheetContent({
  className,
  overlayClassName,
  children,
  side = "start",
  closeLabel,
  ...props
}: ComponentProps<typeof Dialog.Content> & {
  side?: "start" | "end";
  closeLabel?: string;
  overlayClassName?: string;
  children: ReactNode;
}) {
  const translateUi = useT();
  return (
    <Dialog.Portal>
      <Dialog.Overlay className={cn("fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0", overlayClassName)} />
      <Dialog.Content
        data-slot="sheet-content"
        data-lenis-prevent=""
        className={cn(
          "fixed inset-y-0 z-50 flex w-[min(88vw,20rem)] flex-col border-border bg-background shadow-2xl outline-none data-[state=closed]:animate-out data-[state=open]:animate-in",
          side === "start"
            ? "start-0 border-e data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left rtl:data-[state=closed]:slide-out-to-right rtl:data-[state=open]:slide-in-from-right"
            : "end-0 border-s data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right rtl:data-[state=closed]:slide-out-to-left rtl:data-[state=open]:slide-in-from-left",
          className,
        )}
        {...props}
      >
        {children}
        <Dialog.Close
          className="absolute end-4 top-4 inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={translateUi(closeLabel ?? "Close navigation")}
        >
          <X className="size-4" aria-hidden="true" />
        </Dialog.Close>
      </Dialog.Content>
    </Dialog.Portal>
  );
}

function SheetTitle(props: ComponentProps<typeof Dialog.Title>) {
  return <Dialog.Title data-slot="sheet-title" {...props} />;
}

function SheetDescription(props: ComponentProps<typeof Dialog.Description>) {
  return <Dialog.Description data-slot="sheet-description" {...props} />;
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
};
