"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, CheckCircle2, RefreshCw } from "lucide-react";
import { fetchApiResponse as fetch } from "@/lib/api-fetch";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ReviewQueueItem {
  id: string;
  partnerCompanyId: string;
  partnerName: string;
  status: string;
  createdAt?: string;
  amount?: string;
  currency?: string;
  reference?: string | null;
  destinationMasked?: string | null;
}

export function WalletReviewQueue({
  refreshKey,
  onSelect,
  onTopUpCount,
}: {
  refreshKey: number;
  onSelect: (partnerId: string, section: string, itemId?: string) => void;
  onTopUpCount: (total: number) => void;
}) {
  const t = useT();
  const params = useSearchParams();
  const [kind, setKind] = useState<"top-ups" | "payouts">("top-ups");
  const [items, setItems] = useState<ReviewQueueItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<{ topUps: number; payouts: number }>({ topUps: 0, payouts: 0 });
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);

  const queueParam = params.get("queue");
  useEffect(() => {
    if (queueParam === "top-ups" || queueParam === "payouts") {
      setKind(queueParam);
      const el = document.getElementById("wallet-review-queue");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [queueParam]);

  useEffect(() => {
    const handleSelectQueue = (e: Event) => {
      const custom = e as CustomEvent<"top-ups" | "payouts">;
      if (custom.detail === "top-ups" || custom.detail === "payouts") {
        setKind(custom.detail);
        const el = document.getElementById("wallet-review-queue");
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    window.addEventListener("wallet:select-queue", handleSelectQueue);
    return () => window.removeEventListener("wallet:select-queue", handleSelectQueue);
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const current = ++generation.current;
    setBusy(true);
    setFailed(false);
    setItems([]);
    setTotal(0);
    setCursor(null);

    void Promise.all([
      fetch(`/api/platform/wallet/review-queue?kind=top-ups`, { signal: abort.signal }),
      fetch(`/api/platform/wallet/review-queue?kind=payouts`, { signal: abort.signal }),
    ])
      .then(async ([topUpRes, payoutRes]) => {
        if (!topUpRes.ok || !payoutRes.ok) throw new Error("Review queue unavailable");
        const [topUps, payouts] = await Promise.all([topUpRes.json(), payoutRes.json()]);
        if (abort.signal.aborted || current !== generation.current) return;
        const tCount = topUps.data.total ?? topUps.data.items?.length ?? 0;
        const pCount = payouts.data.total ?? payouts.data.items?.length ?? 0;
        const selected = kind === "top-ups" ? topUps.data : payouts.data;
        setItems(selected.items ?? []);
        setTotal(selected.total ?? selected.items?.length ?? 0);
        setCursor(selected.nextCursor ?? null);
        setCounts({ topUps: tCount, payouts: pCount });
        onTopUpCount(tCount);
      })
      .catch(() => {
        if (!abort.signal.aborted && current === generation.current) setFailed(true);
      })
      .finally(() => { if (!abort.signal.aborted && current === generation.current) { setBusy(false); setLoaded(true); } });

    return () => { abort.abort(); generation.current++; };
  }, [kind, refreshKey, retry, onTopUpCount]);

  // Silent Smart-Sync for review queue items
  useEffect(() => {
    let syncing = false;
    const silentQueueSync = async () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      if (syncing) return;
      syncing = true;

      try {
        const [topUpRes, payoutRes] = await Promise.all([
          fetch('/api/platform/wallet/review-queue?kind=top-ups'),
          fetch('/api/platform/wallet/review-queue?kind=payouts'),
        ]);
        if (!topUpRes.ok || !payoutRes.ok) return;
        const [topUps, payouts] = await Promise.all([topUpRes.json(), payoutRes.json()]);
        const tCount = topUps.data?.total ?? topUps.data?.items?.length ?? 0;
        const pCount = payouts.data?.total ?? payouts.data?.items?.length ?? 0;
        const selected = kind === 'top-ups' ? topUps.data : payouts.data;
        const newItems = selected?.items ?? [];
        const newTotal = selected?.total ?? selected?.items?.length ?? 0;

        setCounts((prev) => (prev.topUps !== tCount || prev.payouts !== pCount ? { topUps: tCount, payouts: pCount } : prev));
        onTopUpCount(tCount);
        setTotal((prev) => (prev !== newTotal ? newTotal : prev));
        setItems((prev) => {
          const changed =
            prev.length !== newItems.length ||
            prev.some((item, i) => !newItems[i] || newItems[i].id !== item.id || newItems[i].status !== item.status);
          return changed ? newItems : prev;
        });
      } catch {
        // Silently ignore background polling blips
      } finally {
        syncing = false;
      }
    };

    const interval = setInterval(() => {
      void silentQueueSync();
    }, 12000);

    const handleFocus = () => {
      void silentQueueSync();
    };

    window.addEventListener('focus', handleFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [kind, onTopUpCount]);

    // Don't render anything until first load finishes (avoids layout shift/flash)
  if (!loaded && !queueParam) {
    return null;
  }

  // If there are zero items across both categories and no queue filter requested, hide completely
  if (counts.topUps === 0 && counts.payouts === 0 && items.length === 0 && !queueParam && !failed) {
    return null;
  }

  return (
    <section
      id="wallet-review-queue"
      className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.03] p-3.5 sm:p-4.5 shadow-2xs space-y-3 scroll-mt-6"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <span className="size-2 rounded-full bg-amber-500 animate-pulse shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-foreground tracking-tight">
            <T source="Verification & Approval Queue" />
          </h2>
          <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
            {total} {kind === "top-ups" ? t("deposits to verify") : t("withdrawals to process")}
          </span>
        </div>

        {/* Kind Toggle Pills */}
        <div className="inline-flex max-w-full flex-wrap rounded-xl bg-background/80 p-1 border border-border/70 text-xs">
          <button
            type="button"
            onClick={() => setKind("top-ups")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-all cursor-pointer text-xs",
              kind === "top-ups"
                ? "fp-selected-control shadow-2xs font-bold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <ArrowDownToLine className="size-3" />
            <span><T source="Deposit Proofs" /></span>
            {counts.topUps > 0 && (
              <span
                className={cn(
                  "ms-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-bold",
                  kind === "top-ups"
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                )}
              >
                {counts.topUps}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setKind("payouts")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-all cursor-pointer text-xs",
              kind === "payouts"
                ? "fp-selected-control shadow-2xs font-bold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <ArrowUpFromLine className="size-3" />
            <span><T source="Withdrawals" /></span>
            {counts.payouts > 0 && (
              <span
                className={cn(
                  "ms-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-bold",
                  kind === "payouts"
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                )}
              >
                {counts.payouts}
              </span>
            )}
          </button>
        </div>
      </div>

      {failed ? (
        <div className="flex items-center justify-between rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive">
          <span><T source="Failed to load review queue." /></span>
          <Button variant="outline" size="sm" onClick={() => setRetry((n) => n + 1)} className="h-7 text-xs">
            <RefreshCw className="size-3 me-1" />
            <T source="Retry" />
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {items.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => {
                const initial = (item.partnerName || "P")[0]?.toUpperCase();
                const isRecon = item.status === "RECONCILIATION_REQUIRED";

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item.partnerCompanyId, kind, item.id)}
                    className="group flex flex-col justify-between gap-2.5 rounded-xl border border-border/80 bg-card p-3 text-start transition-all hover:border-primary/50 hover:bg-card hover:shadow-xs active:scale-[0.99] cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2 w-full">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="grid size-8 place-items-center rounded-lg bg-amber-500/10 text-amber-800 dark:text-amber-300 font-bold text-xs shrink-0 group-hover:bg-amber-500 group-hover:text-white transition-colors">
                          {initial}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <span className="font-semibold text-xs text-foreground group-hover:text-primary transition-colors truncate block">
                            {item.partnerName}
                          </span>
                          <span className="text-[10px] text-muted-foreground block font-mono">
                            {item.reference ? t("Ref: {reference}", { reference: item.reference }) : kind === "top-ups" ? t("Offline deposit") : t("Bank withdrawal")}
                          </span>
                        </div>
                      </div>

                      {item.amount && (
                        <div className="text-end shrink-0">
                          <span className="font-mono font-bold text-xs text-foreground block">
                            {item.currency === "USD" || !item.currency
                              ? <T source={"${value0}"} values={{ value0: (Number(item.amount).toFixed(2)) }} />
                              : <T source={"{value0} {value1}"} values={{ value0: (Number(item.amount).toFixed(2)), value1: (item.currency) }} />}
                          </span>
                          <span className="text-[10px] text-muted-foreground uppercase font-mono">
                            {item.currency || t("USD")}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50 w-full text-[11px]">
                      <div className="flex items-center gap-1.5 truncate">
                        {isRecon ? (
                          <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-400 bg-rose-500/10 px-1.5 py-0.2 rounded border border-rose-500/20">
                            <T source="Reconciliation needed" />
                          </span>
                        ) : (
                          <span className={cn(
                            "text-[10px] font-semibold px-1.5 py-0.2 rounded border",
                            item.status === "PENDING_REVIEW"
                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20"
                              : "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20"
                          )}>
                            {t(item.status)}
                          </span>
                        )}
                        {item.destinationMasked && (
                          <span className="text-[10px] text-muted-foreground truncate font-mono">
                            · {item.destinationMasked}
                          </span>
                        )}
                      </div>

                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary group-hover:translate-x-0.5 transition-transform shrink-0">
                        <span><T source="Review" /></span>
                        <ArrowRight className="size-3" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-background/50 p-3 text-xs text-muted-foreground">
              <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
              <span>
                {busy ? (
                  <T source="Checking pending requests…" />
                ) : (
                  <T source="No pending review requests in this category." />
                )}
              </span>
            </div>
          )}

          {cursor && (
            <div className="pt-1 text-center">
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={async () => {
                  const current = generation.current;
                  setBusy(true);
                  try {
                    const r = await fetch(`/api/platform/wallet/review-queue?kind=${kind}&cursor=${cursor}`);
                    const p = await r.json();
                    if (!r.ok) throw new Error();
                    if (current !== generation.current) return;
                    setItems((old) => [...old, ...(p.data.items ?? [])]);
                    setCursor(p.data.nextCursor ?? null);
                  } catch {
                    if (current === generation.current) setFailed(true);
                  } finally {
                    if (current === generation.current) setBusy(false);
                  }
                }}
                className="h-7 text-xs font-semibold"
              >
                <T source="Load more requests" />
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default WalletReviewQueue;
