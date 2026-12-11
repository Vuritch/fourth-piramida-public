"use client";

import type { ReactNode } from "react";
import { CheckCircle2, HelpCircle, Receipt, Tag, Wallet, RotateCcw } from "lucide-react";
import { T, useT } from "@/components/localization-provider";
import { AppTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type CancellationFinancialStripProps = {
  mode?: "CANCELLATION" | "RESTORATION" | undefined;
  tourAmount: number | string;
  feeAmount: number | string;
  refundAmount?: number | string | null | undefined;
  currency: string;
  policyFee?: number | string | null | undefined;
  feeCustomInfo?: ReactNode | undefined;
  isPending?: boolean | undefined;
  className?: string | undefined;
  tourTitle?: ReactNode | undefined;
  tourSubtitle?: ReactNode | undefined;
  refundSubtitle?: ReactNode | undefined;
  refundTitle?: ReactNode | undefined;
  fundingSource?: "WALLET" | "COMMERCIAL_CREDIT" | string | null | undefined;
  hasRecordedRefund?: boolean | undefined;
  isPartial?: boolean | undefined;
  fpCollectedAmount?: number | string | null | undefined;
  originalBookingTotal?: number | string | null | undefined;
  tourTooltip?: string | undefined;
  simplifiedWhenZeroFee?: boolean | undefined;
};

export function CancellationFinancialStrip({
  mode = "CANCELLATION",
  tourAmount,
  feeAmount,
  refundAmount,
  currency,
  policyFee,
  feeCustomInfo,
  isPending = false,
  className,
  tourTitle,
  tourSubtitle,
  refundSubtitle,
  refundTitle,
  fundingSource,
  hasRecordedRefund = true,
  isPartial = false,
  fpCollectedAmount,
  originalBookingTotal,
  tourTooltip,
  simplifiedWhenZeroFee = true,
}: CancellationFinancialStripProps) {
  const t = useT();

  const numTour = typeof tourAmount === "number" ? tourAmount : Number(tourAmount) || 0;
  const numFee = typeof feeAmount === "number" ? feeAmount : Number(feeAmount) || 0;
  const numPolicyFee = policyFee != null ? (typeof policyFee === "number" ? policyFee : Number(policyFee) || 0) : null;
  const numRefund =
    refundAmount != null
      ? typeof refundAmount === "number"
        ? refundAmount
        : Number(refundAmount) || 0
      : Math.max(0, numTour - numFee);

  const numFpCollected = fpCollectedAmount != null ? (typeof fpCollectedAmount === "number" ? fpCollectedAmount : Number(fpCollectedAmount) || 0) : 0;
  const numOrigTotal = originalBookingTotal != null ? (typeof originalBookingTotal === "number" ? originalBookingTotal : Number(originalBookingTotal) || 0) : 0;

  const effectiveCancelledCommitment = !isPartial && numOrigTotal > 0 ? numOrigTotal : numTour;
  const adjustedTotalAfterReduction =
    numOrigTotal > 0
      ? (isPartial ? Math.max(0, numOrigTotal - numTour + numFee) : numFee)
      : 0;
  const netBookingDiff = numOrigTotal > 0 ? adjustedTotalAfterReduction - numOrigTotal : numFee - numTour;

  const excessFpCredit = isPartial
    ? (numOrigTotal > 0 ? Math.max(0, numFpCollected - adjustedTotalAfterReduction) : (numFpCollected >= numTour ? numRefund : 0))
    : Math.max(0, numFpCollected - numFee);
  const hasExcessFpCollection = numFpCollected > 0 && excessFpCredit > 0.005;

  const isFeeModified = numPolicyFee != null && Math.abs(numFee - numPolicyFee) > 0.01;

  if (mode === "RESTORATION") {
    const netDue = Math.max(0, numTour - numFee);
    return (
      <div className={cn("rounded-xl border border-border/70 bg-card p-3 sm:p-3.5 shadow-2xs", className)}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
          {/* Restored Tour Value */}
          <div className="flex-1 min-w-0 space-y-0.5">
            <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider flex items-center gap-1.5">
              <Receipt className="size-3 text-muted-foreground/70" />
              <T source="Tour Value" />
            </span>
            <bdi dir="ltr" className="text-sm sm:text-base font-bold font-mono text-foreground block truncate">
              {numTour.toFixed(2)} {currency}
            </bdi>
            <span className="text-[10px] text-muted-foreground block truncate">
              <T source="Restored booking total" />
            </span>
          </div>

          <div className="hidden sm:flex size-6 items-center justify-center rounded-full bg-muted/60 text-muted-foreground font-bold text-xs shrink-0 select-none">
            −
          </div>

          {/* Fee Credited */}
          <div className="flex-1 min-w-0 space-y-0.5 sm:px-1">
            <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold uppercase tracking-wider flex items-center gap-1.5">
              <RotateCcw className="size-3 text-emerald-600 dark:text-emerald-400" />
              <T source="Prior Fee Credited" />
            </span>
            <bdi dir="ltr" className="text-sm sm:text-base font-bold font-mono text-emerald-700 dark:text-emerald-300 block truncate">
              −{numFee.toFixed(2)} {currency}
            </bdi>
            <span className="text-[10px] text-muted-foreground block truncate">
              <T source="Prior cancellation fee returned" />
            </span>
          </div>

          <div className="hidden sm:flex size-6 items-center justify-center rounded-full bg-primary/10 text-primary font-bold text-xs shrink-0 select-none">
            =
          </div>

          {/* Net Due from Wallet / Net Added to Balance */}
          <div className="flex-1 min-w-0 space-y-0.5 rounded-lg bg-background p-2 sm:p-2.5 border border-primary/30 shadow-2xs">
            <span className="text-[10px] text-primary font-bold uppercase tracking-wider flex items-center gap-1.5">
              {fundingSource === "WALLET" ? (
                <>
                  <Wallet className="size-3 text-primary" />
                  <T source="Net Due from Wallet" />
                </>
              ) : (
                <>
                  <Receipt className="size-3 text-primary" />
                  <T source="Net Added to B2B Balance" />
                </>
              )}
            </span>
            <bdi dir="ltr" className="text-sm sm:text-base font-extrabold font-mono text-foreground block truncate">
              {netDue.toFixed(2)} {currency}
            </bdi>
            <span className="text-[10px] text-muted-foreground block truncate">
              {fundingSource === "WALLET" ? (
                <T source="Due from wallet balance" />
              ) : (
                <T source="Added to commercial billing ledger" />
              )}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // Clean Before -> Diff -> New Total layout when original booking total is known (no duplicate numbers)
  if (!isPending && numOrigTotal > 0) {
    const isZeroFee = Math.abs(numFee) < 0.005;
    return (
      <div className={cn("rounded-xl border border-border/70 bg-card p-3 sm:p-3.5 shadow-2xs space-y-2.5", className)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            {isZeroFee ? (
              <>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  <T source={isFeeModified ? "Fee Waived" : "Free Cancellation"} />
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {isFeeModified && numPolicyFee != null ? (
                    <T source="No penalty fee (Standard policy: {amount})" values={{ amount: `${numPolicyFee.toFixed(2)} ${currency}` }} />
                  ) : (
                    <T source="No penalty fee applied" />
                  )}
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] font-bold">
                  <Tag className="size-3 shrink-0" />
                  <T source="Cancellation Fee" />: <bdi dir="ltr">+{numFee.toFixed(2)} {currency}</bdi>
                </span>
                {isFeeModified && numPolicyFee != null && (
                  <span className="text-[11px] text-muted-foreground">
                    <T source="Custom fee (Standard policy: {amount})" values={{ amount: `${numPolicyFee.toFixed(2)} ${currency}` }} />
                  </span>
                )}
              </>
            )}
          </div>
          {tourTooltip && (
            <AppTooltip content={tourTooltip}>
              <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground/80 hover:text-foreground cursor-help">
                <HelpCircle className="size-3.5" />
                <T source="How it's calculated" />
              </span>
            </AppTooltip>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5">
          {/* 1. Old Total */}
          <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2 space-y-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
              <T source="Old Total" />
            </span>
            <bdi dir="ltr" className="text-sm font-bold font-mono text-muted-foreground line-through block">
              {numOrigTotal.toFixed(2)} {currency}
            </bdi>
            <span className="text-[10px] text-muted-foreground block">
              <T source="Original Booking Price" />
            </span>
          </div>

          {/* 2. Diff */}
          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] dark:bg-emerald-500/[0.1] px-3 py-2 space-y-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 block">
              <T source="Diff (Change)" />
            </span>
            <bdi dir="ltr" className="text-sm font-extrabold font-mono text-emerald-700 dark:text-emerald-300 block">
              {netBookingDiff < -0.005 ? `−${Math.abs(netBookingDiff).toFixed(2)}` : netBookingDiff > 0.005 ? `+${netBookingDiff.toFixed(2)}` : "0.00"} {currency}
            </bdi>
            <span className="text-[10px] text-muted-foreground block leading-snug">
              {!isZeroFee ? (
                <>
                  <bdi dir="ltr" className="font-mono">−{effectiveCancelledCommitment.toFixed(2)}</bdi>{" "}
                  <T source={isPartial ? "cancelled share" : "cancelled"} />{" "}
                  + <bdi dir="ltr" className="font-mono">{numFee.toFixed(2)}</bdi> <T source="fee" />
                </>
              ) : (
                <T source={isPartial ? "Cancelled Guests' Price" : "Full booking cancelled"} />
              )}
            </span>
          </div>

          {/* 3. New Total */}
          <div className="rounded-lg border border-border/80 bg-background px-3 py-2 space-y-0.5 shadow-2xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-foreground/80 block">
              <T source="New Total" />
            </span>
            <bdi dir="ltr" className="text-sm sm:text-base font-black font-mono text-foreground block">
              {adjustedTotalAfterReduction.toFixed(2)} {currency}
            </bdi>
            <span className="text-[10px] text-muted-foreground block">
              {isPartial ? (
                <T source="Remaining active total" />
              ) : isZeroFee ? (
                <T source="No balance due" />
              ) : (
                <T source="Cancellation fee only" />
              )}
            </span>
          </div>
        </div>
        {hasExcessFpCollection && (
          <div className="text-[10.5px] font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-500/[0.06] border border-emerald-500/20 rounded-lg px-2.5 py-1.5">
            <T source="Excess FP collection (+{amount}) credited at settlement" values={{ amount: `${excessFpCredit.toFixed(2)} ${currency}` }} />
          </div>
        )}
      </div>
    );
  }

  // Fallback simplified zero-fee view (when originalBookingTotal is omitted)
  if (simplifiedWhenZeroFee && !isPending && Math.abs(numFee) < 0.005) {
    return (
      <div className={cn("rounded-xl border border-border/70 bg-card p-3 sm:p-3.5 shadow-2xs", className)}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                <CheckCircle2 className="size-3.5 shrink-0" />
                <T source={isFeeModified ? "Fee Waived" : "Free Cancellation"} />
              </span>
              <span className="text-[11px] text-muted-foreground font-medium">
                {isFeeModified && numPolicyFee != null ? (
                  <T source="No penalty fee (Standard policy: {amount})" values={{ amount: `${numPolicyFee.toFixed(2)} ${currency}` }} />
                ) : (
                  <T source="No penalty fee applied" />
                )}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>{tourTitle ?? <T source={isPartial ? "Cancelled Guests' Price" : "Original Booking Price"} />}:</span>
              <bdi dir="ltr" className="font-mono font-semibold text-foreground">{numTour.toFixed(2)} {currency}</bdi>
              {tourTooltip && (
                <AppTooltip content={tourTooltip}>
                  <span className="inline-flex items-center text-muted-foreground/75 hover:text-foreground cursor-help">
                    <HelpCircle className="size-3.5" />
                  </span>
                </AppTooltip>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-emerald-500/[0.06] dark:bg-emerald-500/[0.12] px-3.5 py-2.5 border border-emerald-500/20 shrink-0 sm:min-w-[215px]">
            {isPartial ? (
              <div className="space-y-0.5">
                <span className="text-[10px] text-emerald-800 dark:text-emerald-300 font-bold uppercase tracking-wider flex items-center gap-1.5">
                  <Wallet className="size-3 text-emerald-600 dark:text-emerald-400" />
                  {refundTitle ?? <T source="Booking Price Reduction" />}
                </span>
                <bdi dir="ltr" className="text-base font-extrabold font-mono text-emerald-700 dark:text-emerald-300 block">
                  −{numRefund.toFixed(2)} {currency}
                </bdi>
                <span className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80 block">
                  {refundSubtitle ?? <T source="Deducted from booking total" />}
                </span>
                {hasExcessFpCollection && (
                  <span className="text-[10px] font-semibold text-emerald-800 dark:text-emerald-200 block pt-0.5">
                    <T source="Excess FP collection (+{amount}) credited at settlement" values={{ amount: `${excessFpCredit.toFixed(2)} ${currency}` }} />
                  </span>
                )}
              </div>
            ) : hasRecordedRefund || numFpCollected > 0 ? (
              <div className="space-y-0.5">
                <span className="text-[10px] text-emerald-800 dark:text-emerald-300 font-bold uppercase tracking-wider flex items-center gap-1.5">
                  <Wallet className="size-3 text-emerald-600 dark:text-emerald-400" />
                  {refundTitle ?? <T source="FP Collection Credited" />}
                </span>
                <bdi dir="ltr" className="text-base font-extrabold font-mono text-emerald-700 dark:text-emerald-300 block">
                  {(numFpCollected > 0 ? Math.min(numFpCollected, numTour || numFpCollected) : numRefund).toFixed(2)} {currency}
                </bdi>
                <span className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80 block">
                  {refundSubtitle ?? <T source="Credited to partner ledger (no tour charge)" />}
                </span>
              </div>
            ) : (
              <div className="space-y-0.5">
                <span className="text-[10px] text-emerald-800 dark:text-emerald-300 font-bold uppercase tracking-wider flex items-center gap-1.5">
                  <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                  {refundTitle ?? <T source="Booking Commitment Released" />}
                </span>
                <bdi dir="ltr" className="text-base font-extrabold font-mono text-emerald-700 dark:text-emerald-300 block">
                  0.00 {currency}
                </bdi>
                <span className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80 block">
                  {refundSubtitle ?? <T source="No tour charge · No cash owed" />}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("rounded-xl border border-border/70 bg-card p-3 sm:p-3.5 shadow-2xs", className)}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div className="flex-1 min-w-0 space-y-0.5">
          <span className="sr-only"><T source="Total canceled tour value" /></span>
          <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider flex items-center gap-1.5">
            <Receipt className="size-3 text-muted-foreground/70" />
            {tourTitle ?? <T source={isPartial ? "Cancelled Guests' Price" : "Original Booking Price"} />}
            {tourTooltip && (
              <AppTooltip content={tourTooltip}>
                <span className="inline-flex items-center text-muted-foreground/75 hover:text-foreground cursor-help">
                  <HelpCircle className="size-3" />
                </span>
              </AppTooltip>
            )}
          </span>
          <bdi dir="ltr" className="text-sm sm:text-base font-bold font-mono text-foreground block truncate">
            {numTour.toFixed(2)} {currency}
          </bdi>
          <span className="text-[10px] text-muted-foreground block truncate">
            {tourSubtitle ?? <T source={isPartial ? "Cancelled travelers' fare" : "Pre-cancellation booking price"} />}
          </span>
        </div>

        <div className="hidden sm:flex size-6 items-center justify-center rounded-full bg-muted/60 text-muted-foreground font-bold text-xs shrink-0 select-none">
          −
        </div>

        <div className="flex-1 min-w-0 space-y-0.5 sm:px-1">
          <span className="sr-only"><T source="Calculated cancellation fee" /></span>
          <span className="text-[10px] text-rose-700 dark:text-rose-400 font-semibold uppercase tracking-wider flex items-center gap-1.5">
            <Tag className="size-3 text-rose-500/70" />
            <T source="Cancellation Fee" />
          </span>
          <bdi dir="ltr" className="text-sm sm:text-base font-bold font-mono text-rose-700 dark:text-rose-300 block truncate">
            {numFee.toFixed(2)} {currency}
          </bdi>
          <span className="text-[10px] text-muted-foreground block truncate">
            {feeCustomInfo ? (
              feeCustomInfo
            ) : isFeeModified && numPolicyFee != null ? (
              <T source="Custom fee (Standard policy: {amount})" values={{ amount: `${numPolicyFee.toFixed(2)} ${currency}` }} />
            ) : isPending ? (
              <T source="Estimated (Awaiting decision)" />
            ) : (
              <T source="Standard policy fee" />
            )}
          </span>
        </div>

        <div className="hidden sm:flex size-6 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-bold text-xs shrink-0 select-none">
          =
        </div>

        <div className="flex-1 min-w-0 space-y-0.5 rounded-lg bg-emerald-500/[0.06] dark:bg-emerald-500/[0.12] p-2 sm:p-2.5 border border-emerald-500/20">
          <span className="text-[10px] text-emerald-800 dark:text-emerald-300 font-semibold uppercase tracking-wider flex items-center gap-1.5">
            <Wallet className="size-3 text-emerald-600 dark:text-emerald-400" />
            {refundTitle ?? (isPartial ? <T source="Net B2B Reduction" /> : hasRecordedRefund ? <T source="FP Collection Credited" /> : <T source="Net Price Released" />)}
          </span>
          <bdi dir="ltr" className="text-sm sm:text-base font-bold font-mono text-emerald-700 dark:text-emerald-300 block truncate">
            {isPartial ? `−${numRefund.toFixed(2)}` : numRefund.toFixed(2)} {currency}
          </bdi>
          <span className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80 block truncate">
            {refundSubtitle ?? (isPartial ? <T source="Deducted from booking total" /> : hasRecordedRefund ? <T source="Credited to partner ledger" /> : <T source="Reduced after cancellation fee" />)}
          </span>
        </div>
      </div>
    </div>
  );
}
