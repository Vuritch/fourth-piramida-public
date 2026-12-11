"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AlertDialog } from "radix-ui";
import { ShieldQuestion } from "lucide-react";
import { useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Request = { message: string; title?: string; confirmLabel?: string; destructive?: boolean };
const ConfirmationContext = createContext<{ confirm: (request: Request, owner: string) => Promise<boolean>; cancel: (owner: string) => void }>({ confirm: () => Promise.resolve(false), cancel: () => {} });

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const [request, setRequest] = useState<Request | null>(null);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);
  const activeOwner = useRef<string | null>(null);
  const focusBefore = useRef<HTMLElement | null>(null);
  const settle = useCallback((confirmed: boolean) => {
    resolver.current?.(confirmed); resolver.current = null; activeOwner.current = null; setRequest(null);
  }, []);
  useEffect(() => () => { resolver.current?.(false); resolver.current = null; }, []);
  useEffect(() => { settle(false); }, [pathname, settle]);
  const cancel = useCallback((owner: string) => { if (activeOwner.current === owner) settle(false); }, [settle]);
  const confirm = useCallback((next: Request, owner: string) => {
    if (resolver.current) return Promise.resolve(false);
    activeOwner.current = owner;
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const menuTriggerId = focused?.closest('[role="menu"]')?.getAttribute("aria-labelledby");
    focusBefore.current = menuTriggerId ? document.getElementById(menuTriggerId) : focused;
    setRequest(next);
    return new Promise<boolean>((resolve) => { resolver.current = resolve; });
  }, []);
  return <ConfirmationContext.Provider value={{ confirm, cancel }}>{children}
    <AlertDialog.Root open={!!request} onOpenChange={(open) => { if (!open) settle(false); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[90] bg-black/50 backdrop-blur-sm motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0" />
        <AlertDialog.Content onCloseAutoFocus={(event) => { event.preventDefault(); focusBefore.current?.focus(); }}
          data-lenis-prevent=""
          className="fixed left-1/2 top-1/2 z-[90] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border/80 bg-card p-6 shadow-2xl dark:border-border/60 outline-none motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:zoom-in-95 motion-safe:data-[state=open]:fade-in-0 duration-200 overflow-hidden">
          <div className="relative">
            <div className={cn("mb-4 flex size-11 items-center justify-center rounded-2xl border text-current", request?.destructive ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/25" : "bg-[#d4af37]/15 text-[#856313] border-[#d4af37]/30 dark:bg-[#d4af37]/20 dark:text-[#e6c55a]")}>
              <ShieldQuestion className="size-5" aria-hidden="true" />
            </div>
            <AlertDialog.Title className="text-lg font-bold tracking-tight text-foreground">{request?.title ?? t("Please confirm")}</AlertDialog.Title>
            <AlertDialog.Description className="mt-1.5 text-xs sm:text-sm leading-relaxed text-muted-foreground">{request ? t(request.message) : null}</AlertDialog.Description>
            <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <AlertDialog.Cancel asChild><Button variant="outline" className="h-10 rounded-xl px-4.5 font-semibold text-xs sm:text-sm border-border bg-background hover:bg-muted text-foreground transition-all cursor-pointer" onClick={() => settle(false)}>{t("Cancel")}</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild><Button variant={request?.destructive ? "destructive" : "default"} className={cn("h-10 rounded-xl px-5 font-bold text-xs sm:text-sm shadow-xs transition-all cursor-pointer", request?.destructive ? "bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white" : "fp-primary-action hover:bg-primary/90")} onClick={() => settle(true)}>{request?.confirmLabel ?? t("Continue")}</Button></AlertDialog.Action>
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  </ConfirmationContext.Provider>;
}

export function useConfirm() {
  const { confirm, cancel } = useContext(ConfirmationContext), owner = useId();
  useEffect(() => () => cancel(owner), [cancel, owner]);
  return useCallback((request: Request) => confirm(request, owner), [confirm, owner]);
}
