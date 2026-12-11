"use client";

import React, {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ToastType = "success" | "error" | "warning" | "info";

export type ToastAction = {
  label: string;
  onClick?: (() => void) | undefined;
  href?: string | undefined;
  variant?: "outline" | "default" | "destructive" | "ghost" | undefined;
};

export type ToastOptions = {
  id?: string | undefined;
  title?: ReactNode | undefined;
  message?: ReactNode | undefined;
  type?: ToastType | undefined;
  duration?: number | undefined; // Duration in ms, default 5000
  action?: ToastAction | undefined;
  secondaryAction?: ToastAction | undefined;
};

export type ToastRecord = {
  id: string;
  type: ToastType;
  title?: ReactNode | undefined;
  message: ReactNode;
  duration: number;
  action?: ToastAction | undefined;
  secondaryAction?: ToastAction | undefined;
  createdAt: number;
};

const EMPTY_TOASTS: readonly ToastRecord[] = [];
let toasts: readonly ToastRecord[] = EMPTY_TOASTS;
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

export const toast = {
  show(options: ToastOptions | ReactNode, type: ToastType = "info"): string {
    const id =
      typeof options === "object" && options !== null && "id" in options && options.id
        ? options.id
        : `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const opts: ToastOptions =
      typeof options === "object" && options !== null && ("message" in options || "title" in options)
        ? (options as ToastOptions)
        : { message: options as ReactNode, type };

    const resolvedMessage = opts.message ?? "";
    const resolvedTitle = opts.title;
    const resolvedType = opts.type ?? type;

    // Prevent duplicate stacked toasts with identical message and type
    const existingIndex = toasts.findIndex(
      (t) =>
        t.id === id ||
        (t.type === resolvedType &&
          typeof t.message === "string" &&
          typeof resolvedMessage === "string" &&
          t.message === resolvedMessage &&
          String(t.title ?? "") === String(resolvedTitle ?? ""))
    );

    const actualId = existingIndex !== -1 ? toasts[existingIndex]!.id : id;

    const newToast: ToastRecord = {
      id: actualId,
      type: resolvedType,
      message: resolvedMessage,
      duration: opts.duration ?? 5000,
      createdAt: Date.now(),
      ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
      ...(opts.action !== undefined ? { action: opts.action } : {}),
      ...(opts.secondaryAction !== undefined ? { secondaryAction: opts.secondaryAction } : {}),
    };

    // Replace existing if matched, otherwise add to front (max 5)
    toasts = [newToast, ...toasts.filter((t) => t.id !== actualId)].slice(0, 5);
    emitChange();
    return actualId;
  },

  success(message: ReactNode, options?: Omit<ToastOptions, "message" | "type">): string {
    return toast.show({ ...options, message, type: "success" }, "success");
  },

  error(message: ReactNode, options?: Omit<ToastOptions, "message" | "type">): string {
    return toast.show({ ...options, message, type: "error" }, "error");
  },

  warning(message: ReactNode, options?: Omit<ToastOptions, "message" | "type">): string {
    return toast.show({ ...options, message, type: "warning" }, "warning");
  },

  info(message: ReactNode, options?: Omit<ToastOptions, "message" | "type">): string {
    return toast.show({ ...options, message, type: "info" }, "info");
  },

  dismiss(id?: string): void {
    if (id) {
      toasts = toasts.filter((t) => t.id !== id);
    } else {
      toasts = EMPTY_TOASTS;
    }
    emitChange();
  },
};

if (typeof window !== "undefined") {
  window.addEventListener("fp-toast", (event: Event) => {
    const custom = event as CustomEvent<ToastOptions>;
    if (custom.detail) {
      toast.show(custom.detail);
    }
  });
}

const toastStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot() {
    return toasts;
  },
  getServerSnapshot() {
    return EMPTY_TOASTS;
  },
};

export function useToast() {
  return {
    toast,
    dismiss: toast.dismiss,
  };
}

function ToastCard({ item }: { item: ToastRecord }) {
  const translateUi = useT();
  const [paused, setPaused] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const handleDismiss = useCallback(() => {
    setIsClosing(true);
    setTimeout(() => {
      toast.dismiss(item.id);
    }, 150);
  }, [item.id]);

  useEffect(() => {
    if (item.duration <= 0 || paused || isClosing) return;

    const timer = setTimeout(() => {
      handleDismiss();
    }, item.duration);

    return () => clearTimeout(timer);
  }, [item.duration, paused, isClosing, handleDismiss]);

  return (
    <div
      role={item.type === "error" ? "alert" : "status"}
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={cn(
        "pointer-events-auto w-full rounded-xl border p-3.5 sm:p-4 transition-all duration-200 relative overflow-hidden group shadow-lg shadow-black/5 dark:shadow-black/30 backdrop-blur-xl bg-background/95 dark:bg-card/95 border-border/80",
        isClosing
          ? "opacity-0 translate-y-1 scale-[0.98]"
          : "motion-safe:animate-in motion-safe:slide-in-from-top-3 motion-safe:fade-in-0 duration-200",
        item.type === "success" && "border-s-4 border-s-emerald-600 dark:border-s-emerald-500",
        item.type === "error" && "border-s-4 border-s-rose-600 dark:border-s-rose-500",
        item.type === "warning" && "border-s-4 border-s-amber-600 dark:border-s-amber-500",
        item.type === "info" && "border-s-4 border-s-sky-600 dark:border-s-sky-500"
      )}
    >
      <div className="flex items-start gap-3">
        {/* Formal Precision Icon Container */}
        <div
          className={cn(
            "size-8 rounded-lg grid place-items-center shrink-0 mt-0.5 border text-current",
            item.type === "success" &&
              "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 border-emerald-200/60 dark:border-emerald-800/60",
            item.type === "error" &&
              "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400 border-rose-200/60 dark:border-rose-800/60",
            item.type === "warning" &&
              "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400 border-amber-200/60 dark:border-amber-800/60",
            item.type === "info" &&
              "bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400 border-sky-200/60 dark:border-sky-800/60"
          )}
        >
          {item.type === "success" && <CheckCircle2 className="size-4" strokeWidth={2.2} />}
          {item.type === "error" && <AlertCircle className="size-4" strokeWidth={2.2} />}
          {item.type === "warning" && <AlertTriangle className="size-4" strokeWidth={2.2} />}
          {item.type === "info" && <Info className="size-4" strokeWidth={2.2} />}
        </div>

        {/* Content Hierarchy */}
        <div className="min-w-0 flex-1 pt-0.5">
          {item.title && (
            <h4 className="font-semibold text-sm text-foreground tracking-tight leading-snug">
              {typeof item.title === "string" ? <T source={item.title} /> : item.title}
            </h4>
          )}

          <div
            className={cn(
              "text-xs leading-relaxed break-words",
              item.title ? "text-muted-foreground mt-0.5 font-normal" : "text-foreground font-medium text-sm"
            )}
          >
            {typeof item.message === "string" ? <T source={item.message} /> : item.message}
          </div>

          {/* Action Buttons */}
          {(item.action || item.secondaryAction) && (
            <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
              {item.secondaryAction && (
                <Button
                  type="button"
                  size="sm"
                  variant={item.secondaryAction.variant ?? "ghost"}
                  onClick={() => {
                    item.secondaryAction?.onClick?.();
                    handleDismiss();
                  }}
                  className="h-7 px-2.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <span>{typeof item.secondaryAction.label === "string" ? <T source={item.secondaryAction.label} /> : item.secondaryAction.label}</span>
                </Button>
              )}
              {item.action && (
                item.action.href ? (
                  <Button
                    asChild
                    size="sm"
                    variant={item.action.variant ?? "outline"}
                    className="h-7 px-2.5 text-xs font-semibold rounded-lg border-border/80"
                  >
                    <Link href={item.action.href} onClick={handleDismiss}>
                      <span>{typeof item.action.label === "string" ? <T source={item.action.label} /> : item.action.label}</span>
                      <ArrowUpRight className="size-3" />
                    </Link>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant={item.action.variant ?? "outline"}
                    onClick={() => {
                      item.action?.onClick?.();
                      handleDismiss();
                    }}
                    className="h-7 px-2.5 text-xs font-semibold rounded-lg border-border/80"
                  >
                    <span>{typeof item.action.label === "string" ? <T source={item.action.label} /> : item.action.label}</span>
                    <ArrowRight className="size-3 rtl:rotate-180" />
                  </Button>
                )
              )}
            </div>
          )}
        </div>

        {/* Minimalist Dismiss Button */}
        <button
          type="button"
          onClick={handleDismiss}
          aria-label={translateUi("Dismiss notification")}
          className="size-6 rounded-md hover:bg-muted text-muted-foreground/60 hover:text-foreground grid place-items-center shrink-0 transition-colors -me-1 -mt-0.5 cursor-pointer"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ToastViewport() {
  const translateUi = useT();
  const items = useSyncExternalStore(
    toastStore.subscribe,
    toastStore.getSnapshot,
    toastStore.getServerSnapshot
  );

  if (items.length === 0) return null;

  return (
    <div
      aria-label={translateUi("Notifications")}
      className="fixed top-20 end-4 sm:end-6 lg:end-8 z-[9999] flex flex-col gap-2.5 w-[calc(100%-2rem)] sm:w-[380px] max-w-[400px] pointer-events-none"
    >
      {items.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ToastViewport />
    </>
  );
}
