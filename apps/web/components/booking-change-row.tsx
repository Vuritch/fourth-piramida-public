"use client";
import { ArrowRight } from "lucide-react";
import { T, useT } from "./localization-provider";

export function BookingChangeRow({
  label,
  before,
  after,
  afterLabel = "Requested",
  hasBefore = true,
  delta,
  testId,
}: Readonly<{
  label: string;
  before?: string;
  after: string;
  afterLabel?: string;
  hasBefore?: boolean;
  delta?: string | undefined;
  testId?: string;
}>) {
  const t = useT();
  return (
    <div
      data-testid={testId}
      className="min-w-0 rounded-xl border border-border/70 bg-card hover:border-primary/40 transition-all p-3 shadow-2xs space-y-2"
    >
      <dt className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-foreground tracking-tight">{t(label)}</span>
        {delta && (
          <span
            className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold tabular-nums text-emerald-700 dark:text-emerald-300"
            data-change-delta
          >
            {delta}
          </span>
        )}
      </dt>
      <dd className={`grid min-w-0 items-center gap-2 ${hasBefore ? "grid-cols-[1fr_auto_1fr]" : "grid-cols-1"}`}>
        {hasBefore && (
          <>
            <div className="min-w-0 rounded-lg bg-muted/40 px-2.5 py-1.5 border border-border/40">
              <p className="mb-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground leading-none">
                <T source="Before" />
              </p>
              <p
                data-change-before
                className="whitespace-pre-wrap break-words text-xs text-muted-foreground line-through leading-snug [overflow-wrap:anywhere]"
                dir="auto"
              >
                {before}
              </p>
            </div>
            <ArrowRight className="size-3.5 text-muted-foreground/60 shrink-0 rtl:rotate-180" aria-hidden="true" />
          </>
        )}
        <div className="min-w-0 rounded-lg border border-emerald-500/30 bg-emerald-500/10 dark:bg-emerald-950/25 px-2.5 py-1.5">
          <p className="mb-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 leading-none">
            <T source={afterLabel} />
          </p>
          <p
            data-change-after
            className="whitespace-pre-wrap break-words text-xs font-bold text-emerald-900 dark:text-emerald-100 leading-snug [overflow-wrap:anywhere]"
            dir="auto"
          >
            {after}
          </p>
        </div>
      </dd>
    </div>
  );
}
