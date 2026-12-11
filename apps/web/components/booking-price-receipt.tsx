"use client";
import { useEffect, useRef, useState } from "react";
import { Clock, Coins, FileSpreadsheet, ReceiptText } from "lucide-react";
import { cn } from "@/lib/utils";
import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { T, useT } from "./localization-provider";
import { Button } from "./ui/button";

type Receipt = {
  bookingId: string;
  version: number;
  source: "FROZEN" | "CURRENT_QUOTE";
  currency: string;
  lines: { kind: "BASE" | "ADDON"; code: string; label: string; chargeUnit?: string; pricingUnit?: string; quantity: number; activeQuantity?: number; consumed?: boolean; unitAmount: string; amount: string }[];
  discountAmount: string;
  adjustmentAmount: string;
  roundingAmount: string;
  acceptedTotal: string;
  releasedAmount: string;
  exceptionFeeAmount: string;
  total: string;
  expectedCollection: { amount: string; currency: string } | null;
  collection?: {
    mode: string;
    currency: string;
    expectedAmount: string;
    collectedAmount: string;
    remainingAmount: string;
    isFullyCollected: boolean;
    hasActualCollection: boolean;
    hasExpectedCollection: boolean;
    pendingRequest?: { amount: string; currencyCode: string } | null;
  } | null;
};

export type ReceiptCancellationContext = {
  isPartiallyCancelled: boolean;
  isFullyCancelled: boolean;
  isCompleted: boolean;
  activeAdults: number;
  activeChildren: number;
  activeInfants: number;
  cancelledAdults: number;
  cancelledChildren: number;
  cancelledInfants: number;
};

const money = (value: unknown, signed = false) => typeof value === "string" && (signed ? /^-?\d+\.\d{2}$/ : /^\d+\.\d{2}$/).test(value);
const travelerLabels: Record<string, string> = { ADULT: "Adults", CHILD: "Children", INFANT: "Infants" };

export function BookingPriceReceipt({
  base,
  bookingId,
  refreshKey,
  cancellationContext,
}: {
  base: string;
  bookingId: string;
  refreshKey: number;
  cancellationContext?: ReceiptCancellationContext | undefined;
}) {
  const t = useT(), [value, setValue] = useState<Receipt | null>(null), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const lastBookingIdRef = useRef(bookingId);
  useEffect(() => {
    const isDifferentBooking = lastBookingIdRef.current !== bookingId;
    lastBookingIdRef.current = bookingId;
    if (isDifferentBooking) {
      setValue(null);
    }
    setError("");
    const controller = new AbortController();
    void fetch(`${base}/submitted/${encodeURIComponent(bookingId)}/price-breakdown`, { cache: "no-store", signal: controller.signal })
      .then(readApiData<Receipt>).then(data => {
        if (!data || data.bookingId !== bookingId || !Number.isInteger(data.version) || !["FROZEN", "CURRENT_QUOTE"].includes(data.source) || !/^[A-Z]{3}$/.test(data.currency) ||
          !Array.isArray(data.lines) || data.lines.some(row => !row || !["BASE", "ADDON"].includes(row.kind) || typeof row.code !== "string" || typeof row.label !== "string" ||
            !Number.isInteger(row.quantity) || row.quantity < 1 || typeof row.unitAmount !== "string" || !/^\d+\.\d{2,10}$/.test(row.unitAmount) || !money(row.amount)) ||
          ![data.discountAmount, data.acceptedTotal, data.releasedAmount, data.exceptionFeeAmount, data.total].every(item => money(item)) ||
          !money(data.adjustmentAmount, true) || !money(data.roundingAmount, true) ||
          data.expectedCollection !== null && (!data.expectedCollection || !money(data.expectedCollection.amount) || !/^[A-Z]{3}$/.test(data.expectedCollection.currency)))
          throw new Error("Unable to verify the price breakdown. Please reload.");
        if (!controller.signal.aborted) setValue(data);
      }).catch(cause => { if (!controller.signal.aborted) setError(requestErrorMessage(cause, "Unable to load the price breakdown.")); });
    return () => controller.abort();
  }, [base, bookingId, refreshKey, retry]);

  const isFullyCancelled = Boolean(cancellationContext?.isFullyCancelled);
  const isPartiallyCancelled = Boolean(cancellationContext?.isPartiallyCancelled) && !isFullyCancelled;
  const totalCancelledGuests =
    (cancellationContext?.cancelledAdults ?? 0) +
    (cancellationContext?.cancelledChildren ?? 0) +
    (cancellationContext?.cancelledInfants ?? 0);

  return <section data-testid="booking-price-receipt" className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
    <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
      <h4 className="flex items-center gap-2 text-sm font-semibold"><ReceiptText className="size-4 text-primary" /><T source="Price breakdown" /></h4>
      {value && (
        <span className="text-[11px] text-muted-foreground">
          {t(
            isFullyCancelled || isPartiallyCancelled || value.releasedAmount !== "0.00"
              ? "Original booking breakdown"
              : value.source === "FROZEN"
              ? "Agreed booking price"
              : "Current quote"
          )}
        </span>
      )}
    </div>
    {error ? <div role="alert" className="space-y-2 p-4 text-sm text-red-700 dark:text-red-300"><p>{t(error)}</p><Button variant="outline" size="sm" onClick={() => setRetry(count => count + 1)}><T source="Reload price breakdown" /></Button></div> : !value ? <p role="status" className="p-4 text-xs text-muted-foreground"><T source="Loading price breakdown…" /></p> : <>
      <dl className="space-y-3 p-4 text-xs">
        {value.lines.map((row, index) => {
          const codeUpper = row.code.toUpperCase();
          let activeCountForRow: number | null = row.activeQuantity !== undefined ? row.activeQuantity : null;
          let cancelledCountForRow = row.activeQuantity !== undefined ? Math.max(0, row.quantity - row.activeQuantity) : 0;
          if (activeCountForRow === null && row.kind === "BASE" && cancellationContext) {
            if (codeUpper === "ADULT") {
              activeCountForRow = cancellationContext.activeAdults;
              cancelledCountForRow = cancellationContext.cancelledAdults;
            } else if (codeUpper === "CHILD") {
              activeCountForRow = cancellationContext.activeChildren;
              cancelledCountForRow = cancellationContext.cancelledChildren;
            } else if (codeUpper === "INFANT") {
              activeCountForRow = cancellationContext.activeInfants;
              cancelledCountForRow = cancellationContext.cancelledInfants;
            }
          }
          const isConsumed = Boolean(row.consumed);
          const hasPartialRowReduction =
            isPartiallyCancelled &&
            cancelledCountForRow > 0 &&
            activeCountForRow !== null &&
            activeCountForRow > 0 &&
            row.quantity > 0;
          const activeRowAmount = hasPartialRowReduction
            ? ((Math.round((Math.round(Number(row.amount) * 100) * activeCountForRow!) / row.quantity)) / 100).toFixed(2)
            : null;
          const mutedCancelled = (isFullyCancelled && !isConsumed) || (isPartiallyCancelled && activeCountForRow === 0 && cancelledCountForRow > 0);

          return <div key={`${row.code}:${index}`} className={cn("flex items-start justify-between gap-4", mutedCancelled && "opacity-60")}>
            <dt className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className={cn("font-medium break-words", mutedCancelled && "line-through")}>
                  {t(row.kind === "BASE" ? travelerLabels[row.code] ?? row.label : row.label)}
                  {row.pricingUnit === "PER_PASSENGER" && row.chargeUnit ? <T source={"· {value0}"} values={{ value0: (t(travelerLabels[row.chargeUnit] ?? row.chargeUnit)) }} /> : ""}
                </p>
                {isFullyCancelled ? (
                  isConsumed ? (
                    <span className="inline-flex items-center rounded bg-muted border border-border/60 px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground">
                      <T source="Consumed" />
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded bg-rose-500/10 border border-rose-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                      <T source="Cancelled" />
                    </span>
                  )
                ) : isPartiallyCancelled && cancelledCountForRow > 0 && activeCountForRow !== null ? (
                  activeCountForRow === 0 ? (
                    <span className="inline-flex items-center rounded bg-rose-500/10 border border-rose-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                      <T source="Cancelled" />
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded bg-amber-500/10 border border-amber-500/25 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                      <T source="{active} active · {cancelled} cancelled" values={{ active: activeCountForRow, cancelled: cancelledCountForRow }} />
                    </span>
                  )
                ) : isPartiallyCancelled && row.kind === "ADDON" ? (
                  isConsumed ? (
                    <span className="inline-flex items-center rounded bg-muted border border-border/60 px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground">
                      <T source="Consumed" />
                    </span>
                  ) : row.pricingUnit === "PER_BOOKING" ? (
                    <span className="inline-flex items-center rounded bg-muted/70 border border-border/60 px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground">
                      <T source="Retained · Per booking" />
                    </span>
                  ) : row.pricingUnit === "PER_UNIT" ? (
                    <span className="inline-flex items-center rounded bg-muted/70 border border-border/60 px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground">
                      <T source="Retained · Per unit" />
                    </span>
                  ) : null
                ) : null}
              </div>
              <p className={cn("mt-0.5 text-[11px] text-muted-foreground", mutedCancelled && "line-through")}>
                <span dir="ltr">{row.quantity} × {row.unitAmount} {value.currency}</span>
              </p>
            </dt>
            <dd className="shrink-0 text-end tabular-nums">
              <span dir="ltr" className={cn("font-medium block", mutedCancelled ? "line-through text-muted-foreground" : hasPartialRowReduction ? "text-muted-foreground text-[11px]" : "")}>
                {row.amount} {value.currency}
              </span>
              {activeRowAmount !== null && activeCountForRow !== null && (
                <span className="block mt-0.5 text-[11px] font-semibold text-foreground">
                  <T source="Active ({count})" values={{ count: activeCountForRow }} />: <bdi dir="ltr">{activeRowAmount} {value.currency}</bdi>
                </span>
              )}
            </dd>
          </div>;
        })}
        {value.discountAmount !== "0.00" && <div className="flex justify-between gap-4 text-emerald-700 dark:text-emerald-300"><dt><T source="Promotion discount" /></dt><dd dir="ltr" className="tabular-nums">−{value.discountAmount} {value.currency}</dd></div>}
        {value.adjustmentAmount !== "0.00" && <div className="flex justify-between gap-4"><dt><T source="Approved price adjustment" /></dt><dd dir="ltr" className="tabular-nums">{value.adjustmentAmount} {value.currency}</dd></div>}
        {value.roundingAmount !== "0.00" && <div className="flex justify-between gap-4 text-muted-foreground"><dt><T source="Currency rounding" /></dt><dd dir="ltr" className="tabular-nums">{value.roundingAmount} {value.currency}</dd></div>}
      </dl>

      {/* Uninterrupted Price Math: Old Price − Cancellation + Fee = New Total */}
      <div className="border-t border-dashed border-border bg-muted/30 px-4 py-3.5 space-y-2">
        {(value.releasedAmount !== "0.00" || value.exceptionFeeAmount !== "0.00") && (
          <div className="space-y-1.5 text-xs pb-2 border-b border-border/60">
            <div className="flex justify-between gap-4 text-muted-foreground">
              <span><T source="Old Total (Original Price)" /></span>
              <span dir="ltr" className="tabular-nums font-mono">{value.acceptedTotal} {value.currency}</span>
            </div>
            {value.releasedAmount !== "0.00" && (
              <div className="flex justify-between gap-4 text-emerald-700 dark:text-emerald-300">
                <span>
                  {isFullyCancelled ? (
                    <T source="Cancelled Booking Total" />
                  ) : totalCancelledGuests > 0 ? (
                    <T source="Booking Price Reduction ({count} cancelled)" values={{ count: totalCancelledGuests }} />
                  ) : (
                    <T source="Booking Price Reduction" />
                  )}
                </span>
                <span dir="ltr" className="tabular-nums font-mono font-semibold">−{value.releasedAmount} {value.currency}</span>
              </div>
            )}
            {value.exceptionFeeAmount !== "0.00" && (
              <div className="flex justify-between gap-4 text-rose-700 dark:text-rose-300 font-medium">
                <span><T source="Cancellation Fee" /></span>
                <span dir="ltr" className="tabular-nums font-mono">+{value.exceptionFeeAmount} {value.currency}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold">
              <T source={
                isFullyCancelled
                  ? "Final Cancellation Charge"
                  : value.releasedAmount !== "0.00" || value.exceptionFeeAmount !== "0.00"
                  ? "New Total (After Cancellation)"
                  : value.source === "FROZEN"
                  ? "Booking total"
                  : "Estimated booking total"
              } />
            </p>
            {(value.releasedAmount !== "0.00" || value.exceptionFeeAmount !== "0.00") && (() => {
              const netDiff = (Number(value.total) || 0) - (Number(value.acceptedTotal) || 0);
              if (Math.abs(netDiff) < 0.005) return null;
              return (
                <span className="inline-flex items-center rounded bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.2 text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                  <T source="Diff" />: {netDiff < 0 ? `−${Math.abs(netDiff).toFixed(2)}` : `+${netDiff.toFixed(2)}`} {value.currency}
                </span>
              );
            })()}
          </div>
          <p dir="ltr" data-testid="booking-receipt-total" className="text-xl font-bold tracking-tight tabular-nums">
            {value.total} <span className="text-xs font-medium text-muted-foreground">{value.currency}</span>
          </p>
        </div>
      </div>

      {/* Single Unified Payment & Statement Settlement Bar */}
      {(() => {
        const col = value.collection ?? (value.expectedCollection ? {
          mode: "FOURTH_PIRAMIDA",
          currency: value.expectedCollection.currency,
          expectedAmount: value.expectedCollection.amount,
          collectedAmount: "0.00",
          remainingAmount: value.expectedCollection.amount,
          isFullyCollected: false,
          hasActualCollection: false,
          hasExpectedCollection: true,
          pendingRequest: null,
        } : null);

        const showSettlementLine =
          value.source === "FROZEN" &&
          (isFullyCancelled || isPartiallyCancelled || value.releasedAmount !== "0.00" || Boolean(cancellationContext?.isCompleted));

        const hasCollectionBlock = Boolean(
          col && (col.hasExpectedCollection || col.hasActualCollection || col.pendingRequest || (col.mode === "PARTNER" && Number(col.expectedAmount) > 0))
        );

        if (!hasCollectionBlock && !showSettlementLine) {
          return null;
        }

        const fpSameCurrency = col && col.mode === "FOURTH_PIRAMIDA" && col.currency === value.currency;
        const fpCollected = fpSameCurrency ? Number(col.collectedAmount) || 0 : 0;
        const totalNum = Number(value.total) || 0;
        const netImpact = totalNum - fpCollected;

        return (
          <div className={cn(
            "border-t border-border/70 px-4 py-3 space-y-2.5 text-xs transition-colors",
            col?.isFullyCollected
              ? "bg-emerald-500/[0.05] dark:bg-emerald-500/[0.08]"
              : col?.hasActualCollection || col?.pendingRequest
              ? "bg-amber-500/[0.05] dark:bg-amber-500/[0.08]"
              : "bg-card"
          )}>
            {hasCollectionBlock && col && (
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <div className={cn(
                    "grid size-6 place-items-center rounded-md shrink-0",
                    col.isFullyCollected
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      : col.hasActualCollection || col.pendingRequest
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                      : "bg-muted text-muted-foreground"
                  )}>
                    {col.isFullyCollected || col.hasActualCollection || col.pendingRequest ? (
                      <Coins className={cn("size-3.5", col.pendingRequest && "animate-pulse")} />
                    ) : col.mode === "PARTNER" ? (
                      <ReceiptText className="size-3.5" />
                    ) : (
                      <Clock className="size-3.5 text-amber-600 dark:text-amber-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <span className="font-semibold text-foreground block">
                      {col.mode === "PARTNER" ? (
                        <T source="Direct Partner Collection" />
                      ) : (
                        <T source="Paid by Guests (FP Collected)" />
                      )}
                    </span>
                    <span className="text-[10.5px] text-muted-foreground block">
                      {col.mode === "PARTNER" ? (
                        <T source="Collected directly by Partner; not collected on tour" />
                      ) : (
                        <T source="Collected on behalf of Partner; applied on Statement" />
                      )}
                    </span>
                  </div>
                </div>

                <div className="shrink-0">
                  {col.isFullyCollected ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                      <span>{col.collectedAmount} {col.currency}</span>
                      <span className="font-sans font-medium text-[10px]">· <T source="Settled" /></span>
                    </span>
                  ) : col.pendingRequest ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-500/40 animate-pulse">
                      <span>+{col.pendingRequest.amount} {col.pendingRequest.currencyCode}</span>
                      <span className="font-sans font-semibold text-[10px]">· <T source="Awaiting Partner Approval" /></span>
                    </span>
                  ) : col.hasActualCollection ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                      <span>{col.collectedAmount} {col.currency}</span>
                      <span className="font-sans font-medium text-[10px]">· <T source="Partially Collected" /></span>
                    </span>
                  ) : col.hasExpectedCollection ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                      <span>{col.expectedAmount} {col.currency}</span>
                      <span className="font-sans font-medium text-[10px]">· <T source="To Collect on Tour" /></span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-semibold bg-muted text-muted-foreground border border-border/80">
                      <span>0.00</span>
                      <span className="font-sans font-medium text-[10px]">· <T source="No cash collection" /></span>
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Show Collected / Remaining split ONLY when collection is still pending or partial */}
            {col && col.mode === "FOURTH_PIRAMIDA" && !col.isFullyCollected && (col.hasActualCollection || col.hasExpectedCollection) && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-border/50 bg-background/70 px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-muted-foreground"><T source="Collected so far" /></span>
                    <span dir="ltr" className="font-mono font-bold text-foreground">{col.collectedAmount} {col.currency}</span>
                  </div>
                  <div className="rounded-lg border border-border/50 bg-background/70 px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-muted-foreground"><T source="Remaining to Collect" /></span>
                    <span dir="ltr" className="font-mono font-bold text-amber-700 dark:text-amber-400">{col.remainingAmount} {col.currency}</span>
                  </div>
                </div>
                {col.hasActualCollection && Number(col.expectedAmount) > 0 && (() => {
                  const pct = Math.min(100, Math.max(0, Math.round((Number(col.collectedAmount) / Number(col.expectedAmount)) * 100)));
                  return (
                    <div className="h-1.5 w-full bg-muted/70 rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Concise 1-line Statement Settlement Result */}
            {showSettlementLine && (!col || col.mode !== "FOURTH_PIRAMIDA" || col.currency === value.currency) && (
              <div className="flex items-center justify-between gap-4 border-t border-border/50 pt-2 text-[11px]">
                <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                  <FileSpreadsheet className="size-3.5 text-primary shrink-0" />
                  {netImpact < -0.005 ? (
                    <T source="Statement Net (Credited in Partner favor)" />
                  ) : netImpact > 0.005 ? (
                    <T source="Statement Net (Due to FP)" />
                  ) : (
                    <T source="Statement Net" />
                  )}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    "font-mono font-bold",
                    netImpact < -0.005
                      ? "text-emerald-700 dark:text-emerald-300"
                      : netImpact > 0.005
                      ? "text-amber-700 dark:text-amber-300"
                      : "text-foreground"
                  )}
                >
                  {netImpact < -0.005
                    ? `+${Math.abs(netImpact).toFixed(2)} ${value.currency}`
                    : netImpact > 0.005
                    ? `+${netImpact.toFixed(2)} ${value.currency}`
                    : `0.00 ${value.currency} (${t("Settled")})`}
                </span>
              </div>
            )}
          </div>
        );
      })()}
    </>}
  </section>;
}
