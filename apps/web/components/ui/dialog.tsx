"use client";
import { useT } from "@/components/localization-provider";


import type { ComponentProps, ReactNode } from "react";

import { X } from "lucide-react";
import { Dialog } from "radix-ui";

import { cn } from "@/lib/utils";

const DialogRoot = Dialog.Root;
const DialogTrigger = Dialog.Trigger;
const DialogClose = Dialog.Close;

function DialogContent({
  className,
  children,
  showClose = true,
  closePosition = "end",
  overlayClassName,
  onOverlayClick,
  plain = false,
  ...props
}: ComponentProps<typeof Dialog.Content> & {
  children: ReactNode;
  showClose?: boolean;
  closePosition?: "start" | "end";
  overlayClassName?: string;
  onOverlayClick?: ComponentProps<typeof Dialog.Overlay>["onClick"];
  /** Skip the navy & gold popup style (for popups with their own design, like quick search). */
  plain?: boolean;
}) {
  const translateUi = useT();
  return (
    <Dialog.Portal>
      <Dialog.Overlay data-slot="dialog-overlay" onClick={onOverlayClick} className={cn("fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0", onOverlayClick && "touch-manipulation", overlayClassName)} />
      <Dialog.Content
        data-slot="dialog-content"
        data-lenis-prevent=""
        className={cn(
          !plain && "fp-themed-dialog",
          "fixed left-1/2 top-1/2 z-50 w-[calc(100%-1.5rem)] sm:w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 max-h-[min(90vh,calc(100dvh-2rem))] flex flex-col overflow-hidden overflow-clip rounded-2xl border border-border bg-background p-0 shadow-2xl outline-none data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 [&>form]:flex [&>form]:flex-col [&>form]:flex-1 [&>form]:min-h-0 [&>form]:overflow-hidden",
          className,
        )}
        onScroll={(e) => {
          if (e.currentTarget.scrollTop !== 0) e.currentTarget.scrollTop = 0;
          if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
        }}
        {...props}
      >
        {children}
        {showClose && (
          <Dialog.Close
            className={cn(
              "absolute top-4 inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring z-10 cursor-pointer",
              closePosition === "start" ? "start-4" : "end-4"
            )}
            aria-label={translateUi("Close dialog")}
          >
            <X className="size-4" aria-hidden="true" />
          </Dialog.Close>
        )}
      </Dialog.Content>
    </Dialog.Portal>
  );
}

function DialogHeader({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("border-b border-border px-5 py-4 sm:px-6 sm:py-5 shrink-0", className)}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: ComponentProps<typeof Dialog.Title>) {
  return (
    <Dialog.Title
      data-slot="dialog-title"
      className={cn("text-lg font-semibold tracking-tight", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof Dialog.Description>) {
  return (
    <Dialog.Description
      data-slot="dialog-description"
      className={cn("mt-1 text-xs sm:text-sm leading-5 sm:leading-6 text-muted-foreground", className)}
      {...props}
    />
  );
}

function DialogBody({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      data-lenis-prevent=""
      className={cn("px-5 py-4 sm:px-6 sm:py-5 overflow-y-auto flex-1 min-h-0 overscroll-contain", className)}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 border-t border-border px-5 py-3.5 sm:px-6 sm:py-4 sm:flex-row sm:justify-end shrink-0 bg-muted/20",
        className,
      )}
      {...props}
    />
  );
}

export {
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
};
