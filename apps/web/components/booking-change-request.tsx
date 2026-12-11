"use client";

import { AlertCircle, ArrowRight } from "lucide-react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { TooltipContent, TooltipProvider, TooltipRoot, TooltipTrigger } from "@/components/ui/tooltip";

export type BookingChangeRequest = Readonly<{ reason: string | null; affectedSections: readonly string[] }>;

export function changeRequestSection(code: string): number {
  return ["CONTEXT", "SERVICE"].includes(code) ? 0 : ["GUESTS", "PICKUP"].includes(code) ? 1 : 2;
}

export function BookingChangeRequestPanel({
  request,
  onOpenSection,
  canOpenSection,
  compact = false,
  onClick,
}: Readonly<{
  request: BookingChangeRequest;
  onOpenSection?: (section: number, code: string) => void;
  canOpenSection?: (section: number) => boolean;
  compact?: boolean;
  onClick?: () => void;
}>) {
  const translateUi = useT();
  const t = useT();
  const labels: Record<string, string> = {
    CONTEXT: t("Tour selection"),
    SERVICE: t("Date & participants"),
    GUESTS: t("Guest details"),
    PICKUP: t("Pickup"),
    OPTIONS: t("Extras"),
    DOCUMENTS: t("Documents"),
    COMMERCIAL: t("Payment"),
    NO_AVAILABILITY: t("No availability"),
  };

  if (compact) {
    // One line in the table; the full message and sections show in a tooltip on hover.
    const Component = onClick ? "button" : "div";
    const sections = request.affectedSections.map((code) => labels[code] ?? code);
    return (
      <TooltipProvider delayDuration={200}>
        <TooltipRoot>
          <TooltipTrigger asChild>
            <Component
              {...(onClick ? { type: "button", onClick } : {})}
              aria-label={request.reason ? translateUi("{value0}: {value1}", { value0: String(t("Requested updates")), value1: String(request.reason) }) : t("Requested updates")}
              className="group/cr flex w-full min-w-0 items-center rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-start transition-all hover:border-amber-500/50 hover:bg-amber-500/15 hover:shadow-2xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex w-full items-center justify-between gap-1">
                <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-bold text-amber-900 dark:text-amber-200">
                  <AlertCircle aria-hidden="true" className="size-3 shrink-0 text-amber-600 dark:text-amber-400" />
                  <T source="Requested updates" />
                </span>
                {onClick && (
                  <ArrowRight aria-hidden="true" className="size-3 shrink-0 text-amber-600/70 transition-transform group-hover/cr:translate-x-0.5 rtl:rotate-180" />
                )}
              </span>
            </Component>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs space-y-1.5 whitespace-normal text-start font-medium">
            <p className="font-bold"><T source="Requested updates" /></p>
            {request.reason && <p className="whitespace-pre-wrap break-words leading-relaxed">{request.reason}</p>}
            {sections.length > 0 && (
              <p className="flex flex-wrap gap-1">
                {request.affectedSections.map((code) => (
                  <span key={code} className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-900 dark:text-amber-200">{labels[code] ?? code}</span>
                ))}
              </p>
            )}
          </TooltipContent>
        </TooltipRoot>
      </TooltipProvider>
    );
  }

  return (
    <div
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs shadow-2xs backdrop-blur-xs"
      data-change-request
    >
      {/* Left: Icon + Label + Reason Note */}
      <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200 shrink-0 text-[11px]">
          <AlertCircle aria-hidden="true" className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <T source="Requested updates" />:
        </span>
        <p className="font-semibold text-foreground break-words max-h-20 overflow-y-auto text-xs sm:text-sm leading-snug">
          {request.reason || t("Open this booking to review the requested updates.")}
        </p>
      </div>

      {/* Right: Quick jump pills */}
      {request.affectedSections.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 shrink-0" aria-label={t("Sections to update")}>
          {request.affectedSections.map((code) =>
            onOpenSection && code !== "NO_AVAILABILITY" ? (
              <Button
                key={code}
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 gap-1.5 text-xs font-semibold border-amber-500/40 bg-background hover:bg-amber-500/15 hover:border-amber-500/60 text-foreground cursor-pointer shadow-2xs transition-all active:scale-95"
                disabled={canOpenSection && !canOpenSection(changeRequestSection(code))}
                onClick={() => onOpenSection(changeRequestSection(code), code)}
              >
                <span>{labels[code] ?? code}</span>
                <ArrowRight aria-hidden="true" className="size-3 text-amber-600 dark:text-amber-400" />
              </Button>
            ) : (
              <span key={code} className="inline-flex items-center rounded-md border border-amber-500/30 bg-background/80 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {labels[code] ?? code}
              </span>
            ),
          )}
        </div>
      )}
    </div>
  );
}
