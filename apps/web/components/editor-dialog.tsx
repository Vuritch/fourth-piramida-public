"use client";

import { AlertTriangle, ChevronDown, Lock, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { T, useT } from "@/components/localization-provider";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DialogRoot, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  DialogBody, DialogFooter,
} from "@/components/ui/dialog";

/** A bounded editor with focus trapping, scrollable content and persistent actions. */
export function EditorDialog({ title, description, children, footer, footerClassName, navigation, subNavigation, banner, resetKey, onClose, busy = false,
  dirty = false, closeOnBackdrop = false, wide = false, compact = false, descriptionVisuallyHidden = false, bodyFocusable = false, contentClassName, overlayClassName, plain = false, headerAction, closePosition = "end", onCloseAutoFocus }: Readonly<{
  title: ReactNode; description: ReactNode; children: ReactNode; footer?: ReactNode | ((requestClose: () => void) => ReactNode);
  footerClassName?: string | undefined;
  navigation?: ReactNode; subNavigation?: ReactNode; banner?: ReactNode; resetKey?: string | number;
  onClose: () => void; busy?: boolean; dirty?: boolean; closeOnBackdrop?: boolean; wide?: boolean; compact?: boolean; descriptionVisuallyHidden?: boolean; bodyFocusable?: boolean; contentClassName?: string;
  plain?: boolean; headerAction?: ReactNode; closePosition?: "start" | "end";
  overlayClassName?: string;
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
}>) {
  const t = useT();
  const [discardOpen, setDiscardOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [resetKey]);
  function requestClose() {
    if (busy) return;
    if (dirty) setDiscardOpen(true);
    else onClose();
  }
  return <>
    <DialogRoot open onOpenChange={(open) => { if (!open) requestClose(); }}>
      <DialogContent aria-modal="true" plain={plain} className={cn(compact ? "max-w-xl" : wide ? "max-w-5xl" : "max-w-3xl", contentClassName)} overlayClassName={overlayClassName ?? ""} showClose={false}
        onCloseAutoFocus={onCloseAutoFocus}
        onOverlayClick={closeOnBackdrop ? (event) => {
          if (event.target === event.currentTarget && event.button === 0 && !event.ctrlKey) requestClose();
        } : undefined}
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => { event.preventDefault(); requestClose(); }}>
        <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-3 sm:px-6 sm:py-3.5 pe-4! sm:pe-6! flex flex-row items-start justify-between gap-2.5 sm:gap-3">
          {closePosition === "start" && (
            <button
              type="button"
              onClick={requestClose}
              disabled={busy}
              className="inline-flex size-8 sm:size-9 shrink-0 items-center justify-center rounded-xl border border-border/80 bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground hover:border-[#d4af37]/60 active:scale-95 transition-all cursor-pointer dark:bg-white/5 dark:border-white/10 dark:text-white/80 dark:hover:bg-white/10"
              aria-label={t("Close dialog")}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}

          <div className="min-w-0 flex-1 pt-0.5">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className={cn(descriptionVisuallyHidden ? "sr-only" : "sr-only sm:not-sr-only sm:block sm:mt-0.5 sm:text-xs sm:text-muted-foreground sm:line-clamp-none")}>{description}</DialogDescription>
          </div>

          <div className="shrink-0 flex items-center gap-1.5 sm:gap-2.5">
            {headerAction}
            {closePosition !== "start" && (
              <button
                type="button"
                onClick={requestClose}
                disabled={busy}
                className="inline-flex size-8 sm:size-9 shrink-0 items-center justify-center rounded-xl border border-border/80 bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground hover:border-[#d4af37]/60 active:scale-95 transition-all cursor-pointer dark:bg-white/5 dark:border-white/10 dark:text-white/80 dark:hover:bg-white/10"
                aria-label={t("Close dialog")}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </DialogHeader>
        {banner && <div className="shrink-0 px-4 py-2 sm:px-6">{banner}</div>}
        {navigation && (
          <div data-slot="dialog-navigation" className="shrink-0 border-b border-border bg-background/95 px-4 py-2 sm:px-6 sm:py-2.5 z-20">
            {navigation}
          </div>
        )}
        {subNavigation && (
          <div data-slot="dialog-subnavigation" className="shrink-0 border-b border-border bg-muted/20 px-4 py-2 sm:px-6 sm:py-2 z-20">
            {subNavigation}
          </div>
        )}
        <DialogBody ref={bodyRef} tabIndex={bodyFocusable ? 0 : undefined} className="space-y-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">{children}</DialogBody>
        {footer && <DialogFooter className={cn("sm:justify-end sm:[&>span:first-child]:me-auto shrink-0 border-t border-border bg-background", footerClassName)}>{typeof footer === "function" ? footer(requestClose) : footer}</DialogFooter>}
      </DialogContent>
    </DialogRoot>
    <DialogRoot open={discardOpen} onOpenChange={setDiscardOpen}>
      <DialogContent
        plain
        className="max-w-md border border-border/80 bg-card p-6 shadow-2xl rounded-2xl overflow-hidden"
      >
        <div className="flex items-start gap-4">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 pe-4">
            <DialogTitle className="text-lg font-bold tracking-tight text-foreground">
              <T source="Close this form?" />
            </DialogTitle>
            <DialogDescription className="mt-1.5 text-xs sm:text-sm leading-relaxed text-muted-foreground">
              <T source="Check that you have saved your changes before closing. Unsaved information will be lost." />
            </DialogDescription>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={() => setDiscardOpen(false)}
            className="h-10 rounded-xl px-4.5 font-semibold text-xs sm:text-sm border-border bg-background hover:bg-muted text-foreground transition-all cursor-pointer"
          >
            {t("Keep editing")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              setDiscardOpen(false);
              onClose();
            }}
            className="h-10 rounded-xl px-5 font-bold text-xs sm:text-sm shadow-xs bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white transition-all cursor-pointer"
          >
            {t("Close form")}
          </Button>
        </div>
      </DialogContent>
    </DialogRoot>
  </>;
}

/** Labels arrive translated; panels stay mounted after opening to preserve typed values. */
export function EditorSection({ title, summary, open, onOpenChange, disabled = false, lockedReason, summaryWhenClosed = false,
  children, number }: Readonly<{
  title: string; summary?: ReactNode; open: boolean; onOpenChange: (open: boolean) => void;
  disabled?: boolean; lockedReason?: string; summaryWhenClosed?: boolean; children: ReactNode; number?: number;
}>) {
  const id = useId();
  const [visited, setVisited] = useState(open);
  const sectionRef = useRef<HTMLElement>(null);
  const wasOpenRef = useRef(open);

  useEffect(() => {
    if (open) setVisited(true);
    if (open && !wasOpenRef.current && sectionRef.current) {
      const timer = setTimeout(() => {
        const section = sectionRef.current;
        if (!section) return;
        const scrollContainer = section.closest<HTMLElement>('[data-slot="dialog-body"]') ?? section.closest<HTMLElement>('.overflow-y-auto');
        if (scrollContainer) {
          const activeEl = document.activeElement;
          if (activeEl && section.contains(activeEl) && activeEl.tagName !== "BUTTON") {
            return;
          }
          const sectionRect = section.getBoundingClientRect();
          const containerRect = scrollContainer.getBoundingClientRect();
          if (sectionRect.top >= containerRect.top - 20 && sectionRect.top <= containerRect.bottom - 40) {
            return;
          }
          const targetScrollTop = scrollContainer.scrollTop + (sectionRect.top - containerRect.top) - 12;
          scrollContainer.scrollTo({ top: Math.max(0, targetScrollTop), behavior: "smooth" });
        }
      }, 70);
      return () => clearTimeout(timer);
    }
    wasOpenRef.current = open;
  }, [open]);

  return <section ref={sectionRef} className={`rounded-2xl border transition-colors ${open ? "border-[#d4af37]/50 bg-white shadow-sm dark:border-[#d4af37]/40 dark:bg-white/5" : "overflow-hidden border-[#e5e0d2] bg-white/70 dark:border-white/10 dark:bg-white/[0.03]"}`}>
    <h3>
      <button type="button" id={`${id}-trigger`} aria-expanded={open} aria-controls={open || visited ? `${id}-panel` : undefined}
        disabled={disabled} onClick={() => { setVisited(true); onOpenChange(!open); }}
        className="flex w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-start transition-colors hover:bg-[#f8f6f0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d4af37] disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-white/5">
        {number !== undefined && <span className={`grid size-8 shrink-0 place-items-center rounded-full border text-sm font-black ${open ? "border-[#0b1329] bg-[#0b1329] text-white shadow-xs dark:border-[#d4af37] dark:bg-[#d4af37] dark:text-[#0b1329]" : "border-[#0b1329]/20 bg-[#0b1329]/8 text-[#0b1329]/60 dark:border-[#d4af37]/40 dark:bg-white/5 dark:text-[#d4af37]"}`}>{number}</span>}
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-black uppercase tracking-[0.06em] text-[#0b1329] dark:text-white">{title}</span>
          {((!summaryWhenClosed || !open) && summary || disabled && lockedReason) && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{disabled && lockedReason ? lockedReason : summary}</span>}
        </span>
        {disabled ? <Lock className="size-4 shrink-0 text-[#8a6d1f] dark:text-[#d4af37]" aria-hidden="true" /> : <ChevronDown className={`size-4 shrink-0 text-[#8a6d1f] transition-transform dark:text-[#d4af37] ${open ? "rotate-180" : ""}`} aria-hidden="true" />}
      </button>
    </h3>
    {(open || visited) && <div id={`${id}-panel`} role="region" aria-labelledby={`${id}-trigger`} hidden={!open}
      className="border-t border-[#e5e0d2] px-4 py-5 sm:px-5 dark:border-white/10 [&_h3]:text-base [&_[data-slot=card]]:border-0 [&_[data-slot=card]]:shadow-none [&_[data-slot=card]]:py-0 [&_[data-slot=card-content]]:px-0">
      {children}
    </div>}
  </section>;
}
