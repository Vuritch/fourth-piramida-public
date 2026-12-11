"use client";
import { useT } from "@/components/localization-provider";


import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type FormAlertVariant = "error" | "warning" | "success" | "info";

export interface FormAlertProps {
  variant?: FormAlertVariant | undefined;
  title?: ReactNode | undefined;
  message?: ReactNode | undefined;
  issues?: readonly string[] | undefined;
  action?: {
    label: ReactNode;
    onClick: () => void;
    icon?: ReactNode | undefined;
  } | undefined;
  onDismiss?: (() => void) | undefined;
  className?: string | undefined;
  children?: ReactNode | undefined;
}

export function FormAlert({
  variant = "error",
  title,
  message,
  issues,
  action,
  onDismiss,
  className,
  children,
}: Readonly<FormAlertProps>) {
  const translateUi = useT();
  if (!title && !message && !children) {
    return null;
  }

  const variantStyles = {
    error: {
      container: "border-destructive/30 bg-destructive/10 dark:bg-destructive/15 text-destructive",
      iconBox: "bg-destructive/15 text-destructive",
      Icon: AlertCircle,
      badge: "bg-destructive/15 text-destructive border-destructive/20",
    },
    warning: {
      container: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
      iconBox: "bg-amber-500/20 text-amber-600 dark:text-amber-400",
      Icon: AlertTriangle,
      badge: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25",
    },
    success: {
      container: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
      iconBox: "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400",
      Icon: CheckCircle2,
      badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
    },
    info: {
      container: "border-[#d4af37]/35 bg-[#d4af37]/10 text-[#0b1329] dark:text-[#f4f1e8]",
      iconBox: "bg-[#d4af37]/20 text-[#b8932a] dark:text-[#d4af37]",
      Icon: Info,
      badge: "bg-[#d4af37]/15 text-[#b8932a] dark:text-[#d4af37] border-[#d4af37]/25",
    },
  }[variant];

  const IconComponent = variantStyles.Icon;

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      aria-live={variant === "error" ? "assertive" : "polite"}
      className={cn(
        "relative flex w-full items-start gap-3 rounded-2xl border p-3.5 sm:p-4 text-xs shadow-xs backdrop-blur-xs",
        "animate-in fade-in-50 slide-in-from-top-1.5 duration-200",
        variantStyles.container,
        className,
      )}
    >
      <div
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-xl transition-transform",
          variantStyles.iconBox,
        )}
        aria-hidden="true"
      >
        <IconComponent className="size-4.5" />
      </div>

      <div className="flex-1 min-w-0 pt-0.5 space-y-1">
        {title ? (
          <p className="font-bold text-sm tracking-tight leading-snug">
            {typeof title === "string" ? translateUi(title) : title}
          </p>
        ) : null}

        {message ? (
          <div className="leading-relaxed opacity-95 break-words font-medium">
            {typeof message === "string" ? translateUi(message) : message}
          </div>
        ) : null}

        {issues && issues.length > 0 ? (
          <div className="pt-1.5 flex flex-wrap gap-1.5">
            {issues.map((issue) => (
              <span
                key={issue}
                className={cn(
                  "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-wide",
                  variantStyles.badge,
                )}
              >
                {issue}
              </span>
            ))}
          </div>
        ) : null}

        {action ? (
          <div className="pt-1.5">
            <button
              type="button"
              onClick={action.onClick}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-current/25 bg-background/50 hover:bg-background/80 text-xs font-bold transition shadow-2xs cursor-pointer"
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          </div>
        ) : null}

        {children}
      </div>

      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={translateUi("Dismiss message")}
          className="grid size-6 shrink-0 place-items-center rounded-lg opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-colors -me-1 -mt-1 cursor-pointer"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
