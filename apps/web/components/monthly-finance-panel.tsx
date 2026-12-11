"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { shiftMonth, financeMonth, type FinancePeriodInput } from "@fourth-piramida/access";
import { fetchApiResponse as fetch, readApiData, requestErrorMessage } from "@/lib/api-fetch";
import { Button } from "./access-button";
import { T, useLocalization, useT } from "./localization-provider";
import { FinancePeriodSelect, financePeriodParams, monthLabel } from "./finance-period-select";
import { DropdownMenu } from "radix-ui";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Coins,
  Filter,
  History,
  Info,
  LoaderCircle,
  PencilLine,
  RotateCcw,
  Wallet,
} from "lucide-react";
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { uiNumberFormat } from "@/lib/locale-format";

export type MonthlyFinanceSummary = {
  period: { month: string | null }; currentMonth: string;
  selected: { amountUsd: string | null; missingRates?: string[]; currencies: { currencyCode: string; amount: string; amountUsd?: string | null; unitsPerUsd?: string | null }[] };
  current: { amountUsd: string | null; missingRates?: string[]; currencies: { currencyCode: string; amount: string; amountUsd?: string | null; unitsPerUsd?: string | null }[] };
  financeCredits?: { currencyCode: string; amount: string; eligible: string; unavailable: string }[];
  reservedWalletUsd?: string;
  overdueUsd: string; walletUsd: string; warningActive: boolean;
  overdue: { id: string; billingMonth: string; currencyCode: string; remainingUsd: string; remainingOriginal: string }[];
  settlements: { id: string; billingMonth: string; currencyCode: string; amount: string; amountUsd: string; unitsPerUsd?: string | null; initialOverdueUsd?: string | null; remainingOverdueUsd?: string | null; createdAt?: string }[];
  pendingClose: {billingMonth:string;currencyCode:string;amount:string}[];
};
export type InitialMonthlyFinance = Readonly<{ query: string; data: MonthlyFinanceSummary }>;
function useMonthly(base: string, value: FinancePeriodInput, revision: number, initial?: InitialMonthlyFinance) {
  const query = financePeriodParams(value);
  const key = `${base}?${query}`;
  const initialResult = initial?.query === query ? { key, data: initial.data } : null;
  const initialKey = useRef(initialResult?.key);
  const [result, setResult] = useState<{ key: string; data: MonthlyFinanceSummary } | null>(initialResult);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const data = result?.key === key ? result.data : null;
  const error = failure?.key === key ? failure.message : "";

  useEffect(() => {
    if (!base) return;
    const hasInitialRead = initialKey.current === key && revision === 0 && attempt === 0;
    if (!hasInitialRead) initialKey.current = undefined;
    let alive = true;
    const abort = new AbortController();
    if (!hasInitialRead) setLoading(true);
    setFailure(null);
    let inFlight = false, again = false;
    let scheduled: number;

    const load = async () => {
      if (!alive || document.visibilityState !== "visible") return;
      if (inFlight) { again = true; return; }
      inFlight = true;
      try {
        const d = await fetch(`${base}/monthly-summary?${query}`, { cache: "no-store", signal: abort.signal }).then(readApiData<MonthlyFinanceSummary>);
        if (alive) {
          setResult({ key, data: d });
          setFailure(null);
        }
      } catch (e) {
        if (alive && !abort.signal.aborted) {
          setFailure({ key, message: requestErrorMessage(e, "Monthly Finance could not be loaded.") });
        }
      } finally {
        inFlight = false;
        if (alive) setLoading(false);
        if (again && alive) {
          again = false;
          void load();
        }
      }
    };

    const refresh = () => {
      window.clearTimeout(scheduled);
      scheduled = window.setTimeout(() => void load(), 150);
    };
    if (!hasInitialRead) void load();
    const timer = window.setInterval(refresh, 60000);
    const events = ["wallet:updated", "finance:updated", "focus", "online"];
    for (const event of events) window.addEventListener(event, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false;
      abort.abort();
      clearInterval(timer);
      window.clearTimeout(scheduled);
      for (const event of events) window.removeEventListener(event, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [base, query, key, revision, attempt]);
  return { data, error, loading: loading || Boolean(base && !data && !error), retry: () => setAttempt(value => value + 1) };
}
const usd=(value:string | null)=>value === null ? "—" : Number(value).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});

export function MonthlyFinanceOverview({
  base,
  mode,
  partnerId,
  value,
  onChange,
  revision,
  initial,
}: {
  base: string;
  mode: "platform" | "partner";
  partnerId: string;
  value: FinancePeriodInput;
  onChange: (value: FinancePeriodInput) => void;
  revision: number;
  initial?: InitialMonthlyFinance | undefined;
}) {
  const translateUi = useT();
  const t = useT(),
    { data, loading, error, retry } = useMonthly(base, value, revision, initial);
  const { locale } = useLocalization();
  const amountFormat = uiNumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: "latn" });
  const usd = (value: string | null) => value === null ? "—" : amountFormat.format(Number(value));
  const [editingFxCurrency, setEditingFxCurrency] = useState<string | null>(null);
  const [expectedRateId, setExpectedRateId] = useState<string | null>(null);
  const [newFxRate, setNewFxRate] = useState("");
  const [newFxReason, setNewFxReason] = useState("");
  const [fxModalBusy, setFxModalBusy] = useState(false);
  const [fxModalError, setFxModalError] = useState("");

  const openSettlementFxModal = (currCode: string, currentRateVal: string | null) => {
    setEditingFxCurrency(currCode);
    setNewFxRate(currentRateVal || "");
    setNewFxReason("");
    setFxModalError("");
    setExpectedRateId(null);

    // Preload the active currency rate version ID for optimistic concurrency
    void fetch("/api/platform/finance/currencies", { cache: "no-store" })
      .then(readApiData<Array<{ code: string; currentRate: { id: string; unitsPerUsd: string } | null }>>)
      .then((currencies) => {
        const match = currencies.find((c) => c.code === currCode);
        if (match?.currentRate) {
          setExpectedRateId(match.currentRate.id);
          if (!currentRateVal && match.currentRate.unitsPerUsd) {
            setNewFxRate(match.currentRate.unitsPerUsd);
          }
        }
      })
      .catch(() => {});
  };

  const saveSettlementFxRate = async () => {
    if (!editingFxCurrency) return;
    if (!newFxRate || isNaN(Number(newFxRate)) || Number(newFxRate) <= 0) {
      setFxModalError(t("Please enter a valid positive exchange rate."));
      return;
    }
    if (!newFxReason.trim() || newFxReason.trim().length < 10) {
      setFxModalError(t("Reason must be at least 10 characters explaining why the rate is adjusted."));
      return;
    }
    setFxModalBusy(true);
    setFxModalError("");

    let activeRateId = expectedRateId;
    try {
      // Re-fetch the latest currency rate version right before saving to prevent stale expectedRateId conflicts
      const currencies = await fetch("/api/platform/finance/currencies", { cache: "no-store" }).then(
        readApiData<Array<{ code: string; currentRate: { id: string; unitsPerUsd: string } | null }>>,
      );
      const match = currencies.find((c) => c.code === editingFxCurrency);
      if (match?.currentRate?.id) {
        activeRateId = match.currentRate.id;
        setExpectedRateId(activeRateId);
      }
    } catch {
      // Use currently cached expectedRateId
    }

    try {
      await fetch(`/api/platform/finance/currencies/${editingFxCurrency}/rates`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          unitsPerUsd: newFxRate.trim(),
          referenceRate: null,
          referenceSource: null,
          confirmed: true,
          expectedRateId: activeRateId,
          reason: newFxReason.trim(),
        }),
      }).then(readApiData);
      toast.success(
        t("Commercial FX rate for {currency} updated to {rate} / USD.", {
          currency: editingFxCurrency,
          rate: newFxRate.trim(),
        }),
        { title: t("FX Rate Updated") },
      );
      window.dispatchEvent(new Event("finance:updated"));
      setEditingFxCurrency(null);
    } catch (e) {
      setFxModalError(requestErrorMessage(e, t("Could not update exchange rate.")));
    } finally {
      setFxModalBusy(false);
    }
  };

  const selectedMonth = data?.period.month;
  const isCurrentMonth =
    value.period === undefined ||
    value.period === "THIS_MONTH" ||
    (selectedMonth ? selectedMonth === data?.currentMonth : true);
  const isPastMonth = Boolean(selectedMonth && data?.currentMonth && selectedMonth < data.currentMonth);

  const matchingSettlements = useMemo(() => {
    if (!data?.settlements || !selectedMonth) return [];
    return data.settlements.filter((s) => s.billingMonth === selectedMonth);
  }, [data?.settlements, selectedMonth]);

  const isClosedPeriod = !isCurrentMonth && matchingSettlements.length > 0;

  const totalClosedUsd = useMemo(() => {
    if (!isClosedPeriod) return 0;
    return matchingSettlements.reduce((sum, s) => sum + Number(s.amountUsd), 0);
  }, [isClosedPeriod, matchingSettlements]);

  const matchingOverdue = useMemo(() => {
    if (!data?.overdue || !selectedMonth) return [];
    return data.overdue.filter((o) => o.billingMonth === selectedMonth);
  }, [data?.overdue, selectedMonth]);

  const remainingOverdueUsd = useMemo(() => {
    if (!isClosedPeriod) return 0;
    return matchingOverdue.reduce((sum, o) => sum + Number(o.remainingUsd), 0);
  }, [isClosedPeriod, matchingOverdue]);

  const isOverdue = isClosedPeriod && remainingOverdueUsd > 0;
  const isFullySettled = isClosedPeriod && remainingOverdueUsd === 0;

  const closureDate = useMemo(() => {
    if (!matchingSettlements[0]?.createdAt) return null;
    try {
      return new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "Africa/Cairo",
      }).format(new Date(matchingSettlements[0].createdAt));
    } catch {
      return null;
    }
  }, [matchingSettlements, locale]);

  const displayedCurrencies = useMemo(() => {
    if (isClosedPeriod) {
      return matchingSettlements.map((s) => ({
        currencyCode: s.currencyCode,
        amount: s.amount,
        amountUsd: s.amountUsd,
        unitsPerUsd: s.unitsPerUsd ?? null,
        remainingOverdueUsd: s.remainingOverdueUsd ?? null,
        isSettled: true,
      }));
    }
    return (data?.selected.currencies ?? []).map((c) => ({
      currencyCode: c.currencyCode,
      amount: c.amount,
      amountUsd: c.amountUsd ?? null,
      unitsPerUsd: c.unitsPerUsd ?? null,
      remainingOverdueUsd: null,
      isSettled: false,
    }));
  }, [isClosedPeriod, matchingSettlements, data?.selected.currencies]);

  const hasForeignCurrencies = useMemo(() => {
    return displayedCurrencies.some(
      (c) => c.currencyCode !== "USD" && Number(c.amount) !== 0
    );
  }, [displayedCurrencies]);

  const isNoChargesPastPeriod =
    isPastMonth &&
    !isClosedPeriod &&
    (!data?.selected.amountUsd || Number(data.selected.amountUsd) === 0) &&
    (!data?.pendingClose || !data.pendingClose.some((p) => p.billingMonth === selectedMonth));

  const label =
    value.period === "ALL"
      ? t("All History")
      : value.period === "CUSTOM"
        ? `${value.from ?? ""} – ${value.to ?? ""}`
        : data?.period.month
          ? monthLabel(data.period.month, true, locale)
          : t("Current Month");

  const displayPeriodBadge =
    value.period === undefined || value.period === "THIS_MONTH"
      ? data?.period.month
        ? `${t("Current Month")} (${monthLabel(data.period.month, true, locale)})`
        : t("Current Month")
      : label;

  if (!data && error) {
    return (
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{t(error)}</p>
          <Button type="button" size="sm" variant="outline" onClick={retry}><T source="Retry" /></Button>
        </div>
        <FinancePeriodSelect value={value} onChange={onChange} />
      </div>
    );
  }

  return (
    <div aria-busy={loading} className={cn("space-y-4 transition-opacity duration-200", loading && data ? "opacity-75" : "opacity-100")}>
      {/* Top Header: Period, Big Amount, and Period Selector */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex min-h-6 items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-primary/10 text-primary border border-primary/20">
              <Clock3 className="size-3" />
              {displayPeriodBadge}
            </span>
            {isOverdue && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20">
                <AlertTriangle className="size-3 text-rose-600 dark:text-rose-400" />
                <T source="Overdue Wallet Debt" />
              </span>
            )}
            {isFullySettled && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                <T source="Period Settled in Full" />
              </span>
            )}
            {loading && (
              <span role="status" className={cn("items-center gap-1.5 text-xs text-primary font-medium", data ? "inline-flex" : "sr-only")}>
                <LoaderCircle className="size-3 animate-spin" />
                <T source="Updating..." />
              </span>
            )}
          </div>
          <div className="flex items-baseline gap-2 pt-0.5">
            <div className="flex min-h-9 items-center text-3xl sm:min-h-10 sm:text-4xl font-black tabular-nums tracking-tight text-foreground">
              {loading && !data ? <Skeleton className="h-7 w-28" /> : isClosedPeriod
                ? usd(totalClosedUsd.toFixed(2))
                : data
                  ? usd(data.selected.amountUsd)
                  : "—"}
            </div>
            <span className="font-mono text-sm font-bold text-amber-600 dark:text-amber-400">
              <T source="USD" />
            </span>
          </div>
          <p className="font-medium text-xs text-muted-foreground">
            {isClosedPeriod ? (
              <T source="Total Closed Period Charges (Transferred to Wallet)" />
            ) : (
              <T source="Outstanding Finance for selected period" />
            )}
          </p>
        </div>

        {/* Top Period Selector */}
        <div className="shrink-0 self-start sm:self-auto">
          <FinancePeriodSelect value={value} onChange={onChange} />
        </div>
      </div>

      {error && !error.includes("Partner operational access requires an ACTIVE company") && !error.includes("PENDING_REVIEW") && (
        <div role="alert" className="space-y-2 text-sm font-medium text-destructive">
          <p>{t(error)}</p>
          <p><T source="Showing the last loaded results." /></p>
          <Button type="button" size="sm" variant="outline" onClick={retry}><T source="Retry" /></Button>
        </div>
      )}

      {/* Notice box: Closed Period vs Open Month */}
      {isClosedPeriod ? (
        <div
          className={cn(
            "rounded-2xl border p-4 sm:p-4.5 text-xs transition-all shadow-2xs",
            isOverdue
              ? "border-rose-500/20 bg-rose-500/[0.03] dark:bg-rose-950/[0.08]"
              : "border-emerald-500/20 bg-emerald-500/[0.03] dark:bg-emerald-950/[0.08]"
          )}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={cn(
                  "grid size-9 place-items-center rounded-xl shrink-0 mt-0.5",
                  isOverdue
                    ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20"
                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                )}
              >
                {isOverdue ? (
                  <AlertTriangle className="size-4.5" />
                ) : (
                  <CheckCircle2 className="size-4.5" />
                )}
              </div>
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="font-bold text-sm text-foreground">
                    {isOverdue ? (
                      <T source="Period Closed & Transferred to Wallet" />
                    ) : (
                      <T source="Period Closed & Fully Settled" />
                    )}
                  </h4>
                  {isOverdue && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/20 uppercase tracking-wider">
                      <T source="Overdue Wallet Debt" />
                    </span>
                  )}
                  {closureDate && (
                    <span className="text-[11px] text-muted-foreground" dir="auto">
                      • <T source="Closed on {date}" values={{ date: closureDate }} />
                    </span>
                  )}
                </div>

                <p className="text-xs text-muted-foreground leading-normal max-w-2xl" dir="auto">
                  {isOverdue ? (
                    <T source="This period's total charges were consolidated into the partner's wallet account at month-end closing. Insufficient wallet funds leave an outstanding deficit." />
                  ) : (
                    <T source="This period's total charges were consolidated into the partner's wallet and have been settled in full." />
                  )}
                </p>

                {/* Structured Clean Metrics */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs font-mono">
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground text-[11px] font-sans font-medium"><T source="Total Transferred" />:</span>
                    <span className="font-bold text-foreground font-mono">
                      ${usd(totalClosedUsd.toFixed(2))} <code>USD</code>
                    </span>
                  </div>
                  <span className="text-border hidden sm:inline">|</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground text-[11px] font-sans font-medium">
                      {isOverdue ? <T source="Overdue in Wallet" /> : <T source="Remaining Overdue" />}:
                    </span>
                    <span
                      className={cn(
                        "font-bold font-mono px-2 py-0.5 rounded-md text-xs",
                        isOverdue
                          ? "bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20"
                          : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20"
                      )}
                    >
                      ${usd(remainingOverdueUsd.toFixed(2))} <code>USD</code>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="shrink-0 self-start md:self-center pt-1 md:pt-0">
              <a
                href={mode === "platform" ? `/partner-wallets?search=${encodeURIComponent(partnerId)}` : "/partner/wallet"}
                className={cn(
                  "inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all shadow-2xs group",
                  isOverdue
                    ? "bg-card border-border/80 hover:border-rose-500/40 text-foreground hover:bg-rose-500/[0.06]"
                    : "bg-card border-border/80 hover:border-emerald-500/40 text-foreground hover:bg-emerald-500/[0.06]"
                )}
              >
                <Wallet className="size-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                <span>{mode === "platform" ? <T source="View Partner Wallet" /> : <T source="Go to Wallet" />}</span>
                <ArrowRight className="size-3 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180" />
              </a>
            </div>
          </div>
        </div>
      ) : isNoChargesPastPeriod ? (
        <div className="rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-xs flex items-center gap-2.5 text-muted-foreground">
          <Info className="size-4 shrink-0 text-primary" />
          <span><T source="No tour bookings or financial charges were recorded for this billing period." /></span>
        </div>
      ) : (
        /* Concise Monthly Settlement Notice for Active / Open Period */
        <div className="rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="grid size-7 place-items-center rounded-lg bg-primary/10 text-primary shrink-0">
              <Info className="size-4" />
            </div>
            <div>
              <span className="font-bold text-foreground block">
                <T source="Monthly Settlement" />
              </span>
              <span className="text-muted-foreground text-[11px]">
                <T source="Unpaid tour charges for this month. Automatically transfers to Wallet at month-end." />
              </span>
            </div>
          </div>

          <details className="text-[11px] text-muted-foreground sm:self-center">
            <summary className="cursor-pointer hover:text-foreground font-medium select-none flex items-center gap-1 transition-colors">
              <span><T source="Rules & Details" /></span>
              <span className="text-[9px]">▾</span>
            </summary>
            <div className="mt-2 p-2.5 rounded-xl bg-card border border-border/70 text-[11px] space-y-1 shadow-2xs">
              <p className="flex items-center gap-1.5">
                <span className="size-1 rounded-full bg-primary shrink-0" />
                <T source="This is net unpaid debt, not gross sales or wallet balance." />
              </p>
              <p className="flex items-center gap-1.5">
                <span className="size-1 rounded-full bg-primary shrink-0" />
                <T source="Wallet top-ups reduce older overdue balances first." />
              </p>
            </div>
          </details>
        </div>
      )}

      {/* Warnings & Alerts */}
      {data?.selected.amountUsd === null && (
        <div role="status" className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
          <p className="font-semibold">
            <T source="USD estimate unavailable. Native balances remain valid; configure missing exchange rates before settlement." />{" "}
            {data.selected.missingRates?.join(", ")}
          </p>
        </div>
      )}

      {data?.financeCredits && data.financeCredits.length > 0 && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-xs space-y-1 text-foreground">
          <p className="font-bold text-emerald-800 dark:text-emerald-300">
            <T source="Finance credits are separate from outstanding debt" />
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {data.financeCredits.map((c) => (
              <span key={c.currencyCode} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-background/80 px-2.5 py-1 text-xs tabular-nums">
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{c.currencyCode}</span>
                <span>{c.amount}</span>
                <span className="text-muted-foreground">· <T source="Eligible to transfer" />: {c.eligible}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {data && data.pendingClose.length > 0 && Number(data.reservedWalletUsd) > 0 && (
        <p role="status" className="text-xs text-amber-800 dark:text-amber-300">
          <T source="Withdrawal holds remain protected. A monthly bill that would consume them stays in Finance and retries after the hold is resolved or sufficient unreserved funds are added." />
        </p>
      )}

      {data && data.pendingClose.length > 0 && (
        <div role="status" className="space-y-1.5 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-bold">
            <T source="Previous-month settlement is pending. These amounts have not been cleared or charged to Wallet yet." />
          </p>
          <div className="flex flex-wrap gap-2">
            {data.pendingClose.map((row) => (
              <span key={`${row.billingMonth}:${row.currencyCode}`} className="rounded-lg bg-background/80 px-2.5 py-1 border border-amber-400/30 font-medium">
                {monthLabel(row.billingMonth, true, locale)}: {row.amount} {row.currencyCode}
              </span>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">
            <T source="Admin can review exchange rates and the monthly reconciliation report." />
          </p>
        </div>
      )}

      {/* Currency Grid - Only displayed if the partner has foreign (non-USD) billing currencies */}
      {data && hasForeignCurrencies && displayedCurrencies.length > 0 && (
        <div className="mt-4 pt-3 border-t border-border/60 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Coins className="size-4 text-primary" />
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {isClosedPeriod ? (
                  <T source="Original Billing Currencies (Settled to Wallet at Period Close)" />
                ) : (
                  <T source="Original Billing Currencies (Settles to USD)" />
                )}
              </span>
            </div>
            <span className="text-[11px] text-muted-foreground hidden sm:inline">
              {isClosedPeriod ? (
                <T source="Converted at period closing FX rates" />
              ) : (
                <T source="Calculated at platform FX rates" />
              )}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {displayedCurrencies.map((c) => {
              const num = Number(c.amount);
              const numUsd = c.amountUsd ? Number(c.amountUsd) : null;
              const rate = c.unitsPerUsd && c.currencyCode !== "USD" ? Number(c.unitsPerUsd) : null;
              const hasOverdue = c.remainingOverdueUsd && Number(c.remainingOverdueUsd) > 0;
              return (
                <div
                  key={c.currencyCode}
                  className="flex flex-col justify-between rounded-2xl border border-border/70 bg-card p-3.5 shadow-2xs hover:border-amber-400/50 hover:shadow-xs transition-all dark:bg-[#0a1228]"
                >
                  <div className="flex items-center justify-between gap-1 mb-2">
                    <span className="inline-flex items-center rounded-lg bg-muted px-2 py-0.5 font-mono text-xs font-bold text-foreground">
                      {c.currencyCode}
                    </span>
                    {rate ? (
                      <div className="flex items-center gap-1">
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          {rate < 1 ? rate.toFixed(4) : rate.toFixed(2)} / $
                        </span>
                        {!isClosedPeriod && mode === "platform" && (
                          <button
                            type="button"
                            onClick={() => openSettlementFxModal(c.currencyCode, c.unitsPerUsd ?? "")}
                            title={t("Edit Settlement FX Rate")}
                            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                          >
                            <PencilLine className="size-3" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                          <T source="Base" />
                        </span>
                        {!isClosedPeriod && mode === "platform" && c.currencyCode !== "USD" && (
                          <button
                            type="button"
                            onClick={() => openSettlementFxModal(c.currencyCode, "")}
                            title={t("Set Settlement FX Rate")}
                            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                          >
                            <PencilLine className="size-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-base sm:text-lg font-bold tabular-nums text-foreground tracking-tight">
                      {amountFormat.format(num)}
                    </p>
                    {numUsd !== null && c.currencyCode !== "USD" && (
                      <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                        ≈ ${amountFormat.format(numUsd)} <span className="text-[10px] uppercase font-mono"><T source="USD" /></span>
                      </p>
                    )}
                    {isClosedPeriod && (
                      <div className="pt-1.5 border-t border-border/40 text-[10px] font-medium">
                        {hasOverdue ? (
                          <span className="text-rose-600 dark:text-rose-400 font-semibold tabular-nums">
                            ${usd(c.remainingOverdueUsd)} <T source="overdue" />
                          </span>
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <Check className="size-2.5" />
                            <T source="Settled" />
                          </span>
                        )}
                      </div>
                    )}
                    {!isClosedPeriod && c.currencyCode === "USD" && (
                      <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums flex items-center gap-1">
                        <CheckCircle2 className="size-3" />
                        <T source="Direct USD charge" />
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {mode === "platform" && (
        <DialogRoot
          open={Boolean(editingFxCurrency)}
          onOpenChange={(open) => {
            if (!open && !fxModalBusy) setEditingFxCurrency(null);
          }}
        >
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Coins className="size-5 text-amber-500" />
                <span><T source="Settlement FX Rate Override" /> - {editingFxCurrency}</span>
              </DialogTitle>
              <DialogDescription>
                <T
                  source="Set the official platform commercial exchange rate for {currency} against USD. All pending month-end finance conversions will recalculate using this closing rate."
                  values={{ currency: editingFxCurrency ?? "" }}
                />
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-4 py-2">
              {fxModalError && (
                <div role="alert" className="p-3 text-xs rounded-xl bg-destructive/10 text-destructive border border-destructive/20 font-medium">
                  {translateUi(String(fxModalError ?? ""))}
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  <T source="Exchange Rate (Units per 1 USD)" />
                </label>
                <div className="relative">
                  <Input
                    type="number"
                    step="0.0001"
                    min="0"
                    placeholder={t("e.g. 50.25")}
                    value={newFxRate}
                    onChange={(e) => setNewFxRate(e.target.value)}
                    disabled={fxModalBusy}
                    className="font-mono text-sm pr-16"
                  />
                  <span className="absolute inset-y-0 right-3 flex items-center text-xs font-bold text-muted-foreground pointer-events-none">
                    <T source={"{currency} / USD"} values={{ currency: editingFxCurrency ?? "" }} />
                  </span>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  <T source="Audit Reason (min. 10 characters)" />
                </label>
                <Input
                  type="text"
                  placeholder={t("e.g. Month-end closing market rate alignment")}
                  value={newFxReason}
                  onChange={(e) => setNewFxReason(e.target.value)}
                  disabled={fxModalBusy}
                  className="text-xs"
                />
              </div>
            </DialogBody>
            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditingFxCurrency(null)}
                disabled={fxModalBusy}
              >
                <T source="Cancel" />
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={saveSettlementFxRate}
                disabled={fxModalBusy || !newFxRate || !newFxReason.trim()}
              >
                {fxModalBusy ? <LoaderCircle className="size-4 animate-spin mr-1.5" /> : null}
                <T source="Save Rate" />
              </Button>
            </DialogFooter>
          </DialogContent>
        </DialogRoot>
      )}
    </div>
  );
}

export function MonthlyPaymentTerms({
  base,
  mode = "platform",
  revision,
}: {
  base: string;
  mode?: "platform" | "partner" | undefined;
  revision: number;
}) {
  const [duePeriod, setDuePeriod] = useState<FinancePeriodInput>({ period: "THIS_MONTH" });
  const [overdueMonthFilter, setOverdueMonthFilter] = useState<string>("ALL");
  const [settlementMonthFilter, setSettlementMonthFilter] = useState<string>("ALL");

  const { data, loading, error, retry } = useMonthly(base, duePeriod, revision);
  const { t, direction } = useLocalization();

  // Due Month Selection & Active Values
  const isCurrentDueMonth =
    duePeriod.period === "THIS_MONTH" ||
    !duePeriod.month ||
    (data ? duePeriod.month === data.currentMonth : false);

  const activeDueMonth = isCurrentDueMonth
    ? (data?.currentMonth ?? financeMonth())
    : (duePeriod.month ?? data?.currentMonth ?? financeMonth());

  const activeDueAmountUsd = isCurrentDueMonth
    ? (data?.current.amountUsd ?? null)
    : (data?.selected.amountUsd ?? null);

  const activeDueCurrencies = isCurrentDueMonth
    ? data?.current.currencies
    : data?.selected.currencies;

  const hasActiveForeignCurrencies = useMemo(() => {
    return (activeDueCurrencies ?? []).some(
      (c) => c.currencyCode !== "USD" && Number(c.amount) !== 0
    );
  }, [activeDueCurrencies]);

  // Available due months to filter (Current + past 12 months + any months with settlements / overdue / pendingClose)
  const availableDueMonths = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    set.add(data.currentMonth);
    for (let i = 1; i <= 12; i++) {
      set.add(shiftMonth(data.currentMonth, -i));
    }
    for (const s of data.settlements) set.add(s.billingMonth);
    for (const o of data.overdue) set.add(o.billingMonth);
    for (const p of data.pendingClose) set.add(p.billingMonth);
    return Array.from(set).sort().reverse();
  }, [data]);

  // Unique overdue billing months
  const overdueMonths = useMemo(() => {
    if (!data?.overdue) return [];
    return Array.from(new Set(data.overdue.map((r) => r.billingMonth))).sort().reverse();
  }, [data?.overdue]);

  // Grouped overdue items by month
  const displayedOverdueGroups = useMemo(() => {
    if (!data?.overdue) return [];
    const months =
      overdueMonthFilter === "ALL"
        ? overdueMonths
        : overdueMonths.filter((m) => m === overdueMonthFilter);

    return months.map((m) => {
      const items = data.overdue.filter((r) => r.billingMonth === m);
      const totalUsd = items.reduce((sum, r) => sum + Number(r.remainingUsd), 0);
      return { month: m, totalUsd, items };
    });
  }, [data?.overdue, overdueMonths, overdueMonthFilter]);

  const filteredOverdueTotalUsd = useMemo(() => {
    if (!data) return 0;
    if (overdueMonthFilter === "ALL") {
      return Number(data.overdueUsd);
    }
    return displayedOverdueGroups.reduce((acc, g) => acc + g.totalUsd, 0);
  }, [data, overdueMonthFilter, displayedOverdueGroups]);

  // Settlement Months & Filtering
  const settlementMonths = useMemo(() => {
    if (!data?.settlements) return [];
    return Array.from(new Set(data.settlements.map((s) => s.billingMonth))).sort().reverse();
  }, [data?.settlements]);

  const filteredSettlements = useMemo(() => {
    if (!data?.settlements) return [];
    if (settlementMonthFilter === "ALL") return data.settlements;
    return data.settlements.filter((s) => s.billingMonth === settlementMonthFilter);
  }, [data?.settlements, settlementMonthFilter]);

  const totalSettledUsd = useMemo(() => {
    return filteredSettlements.reduce((sum, s) => sum + Number(s.amountUsd), 0);
  }, [filteredSettlements]);

  if (error) {
    if (error.includes("Partner operational access requires an ACTIVE company") || error.includes("PENDING_REVIEW")) {
      return (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-3">
          <Clock3 className="size-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div className="space-y-1">
            <span className="font-bold text-sm block"><T source="Payment Terms Pending Review" /></span>
            <p className="text-muted-foreground text-xs leading-relaxed">
              <T source="Monthly terms and due calculations will activate once your agency application is approved." />
            </p>
          </div>
        </div>
      );
    }
    return (
      <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-xs text-destructive flex items-center gap-2">
        <AlertTriangle className="size-4 shrink-0" />
        <span>{t(error)}</span>
        <Button type="button" size="sm" variant="outline" onClick={retry}><T source="Retry" /></Button>
      </div>
    );
  }
  if (!data) {
    return (
      <section className="space-y-5 animate-in fade-in duration-300">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarClock className="size-5 text-primary" />
            <Skeleton className="h-5 w-48 rounded-lg" />
          </div>
          <Skeleton className="h-4 w-28 rounded-md" />
        </div>
        <div className="grid gap-4 grid-cols-1 lg:grid-cols-2">
          {[1, 2].map((i) => (
            <div key={i} className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-2xs space-y-4">
              <div className="flex items-center justify-between">
                <Skeleton className="h-6 w-36 rounded-full" />
                <Skeleton className="h-4 w-28 rounded-md" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-8 w-44 rounded-xl" />
                <Skeleton className="h-4 w-32 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }
  const overdue = Number(data.overdueUsd) > 0;

  return (
    <section className="space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarClock className="size-5 text-primary" />
          <h3 className="font-bold text-base text-foreground"><T source="Monthly Payment Terms"/></h3>
        </div>
        <span className="text-xs text-muted-foreground font-medium">
          {monthLabel(data.currentMonth)}
        </span>
      </div>

      <div className={`grid gap-4 ${overdue ? "lg:grid-cols-2" : "grid-cols-1"}`}>
        {/* Due For Month Card */}
        <article
          data-monthly-due-card
          className={`rounded-2xl border p-5 sm:p-6 shadow-2xs space-y-4 transition-all relative ${
            activeDueAmountUsd !== null && Number(activeDueAmountUsd) === 0
              ? "border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-500/10"
              : "border-border/80 bg-gradient-to-br from-card via-card to-muted/20"
          }`}
        >
          {/* Due Header with Month Filter Dropdown */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-primary/10 text-primary border border-primary/20">
                <Clock3 className="size-3.5" />
                {t("Due for {month}", { month: monthLabel(activeDueMonth, false) })}
              </span>
              <span className="text-[11px] font-medium text-muted-foreground hidden sm:inline">
                {isCurrentDueMonth ? (
                  <T source="Current Billing Cycle" />
                ) : (
                  <T source="Historical Billing Cycle" />
                )}
              </span>
            </div>

            {/* Filter by Month Dropdown for Due */}
            <div className="flex items-center gap-1.5">
              <DropdownMenu.Root dir={direction === "RTL" ? "rtl" : "ltr"}>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    aria-label={t("Filter due by month")}
                    className="group inline-flex h-8 items-center gap-1.5 rounded-xl border border-border/80 bg-background/90 px-2.5 text-xs font-semibold text-foreground shadow-2xs hover:border-primary/50 hover:bg-muted/40 transition-all cursor-pointer"
                  >
                    <Calendar className="size-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                    <span className="truncate max-w-[150px]">
                      {monthLabel(activeDueMonth)}
                    </span>
                    <ChevronDown className="size-3 text-muted-foreground group-data-[state=open]:rotate-180 transition-transform" />
                  </button>
                </DropdownMenu.Trigger>

                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    collisionPadding={12}
                    className="z-50 min-w-[220px] max-h-72 overflow-y-auto rounded-2xl border border-border/80 bg-popover/95 backdrop-blur-md p-1.5 text-popover-foreground shadow-2xl motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95"
                  >
                    <DropdownMenu.Label className="px-3 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#8a6d1f] dark:text-[#d4af37]">
                      <T source="Filter Due by Month" />
                    </DropdownMenu.Label>

                    {/* Current Month Item */}
                    <DropdownMenu.Item
                      onClick={() => setDuePeriod({ period: "THIS_MONTH" })}
                      className="flex min-h-8 cursor-pointer select-none items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982]"
                    >
                      <div className="flex items-center gap-2">
                        <Clock3 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{t("Current Month")} ({monthLabel(data.currentMonth)})</span>
                      </div>
                      {isCurrentDueMonth && (
                        <Check className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37] stroke-[2.5] shrink-0" />
                      )}
                    </DropdownMenu.Item>

                    <DropdownMenu.Separator className="my-1 h-px bg-border/60" />

                    {/* Historical Months */}
                    {availableDueMonths
                      .filter((m) => m !== data.currentMonth)
                      .map((m) => {
                        const isSelected = !isCurrentDueMonth && activeDueMonth === m;
                        return (
                          <DropdownMenu.Item
                            key={m}
                            onClick={() => setDuePeriod({ period: "MONTH", month: m })}
                            className="flex min-h-8 cursor-pointer select-none items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982]"
                          >
                            <span>{monthLabel(m)}</span>
                            {isSelected && (
                              <Check className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37] stroke-[2.5] shrink-0" />
                            )}
                          </DropdownMenu.Item>
                        );
                      })}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>

              {!isCurrentDueMonth && (
                <button
                  type="button"
                  onClick={() => setDuePeriod({ period: "THIS_MONTH" })}
                  title={t("Reset to Current Month")}
                  aria-label={t("Reset to Current Month")}
                  className="inline-flex size-8 items-center justify-center rounded-xl border border-border/80 bg-background/80 text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors cursor-pointer"
                >
                  <RotateCcw className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Amount and Subtitle */}
          <div>
            <div className="flex items-baseline gap-2">
              <p className="text-3xl sm:text-4xl font-black tabular-nums tracking-tight text-foreground">
                {usd(activeDueAmountUsd)}
              </p>
              <span className="text-sm font-bold text-muted-foreground uppercase">
                <T source="USD" />
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {isCurrentDueMonth ? (
                <T source="Will transfer automatically to Wallet at month-end." />
              ) : (
                <T source="Historical unclosed/open balances for selected billing cycle." />
              )}
            </p>
          </div>

          {/* Active Currency Postings - Only if foreign currencies exist */}
          {hasActiveForeignCurrencies && activeDueCurrencies && activeDueCurrencies.length > 0 && (
            <div className="pt-3 border-t border-border/60 space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                <T source="Active Currency Postings" />
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {activeDueCurrencies.map((c) => {
                  const num = Number(c.amount);
                  const numUsd = c.amountUsd ? Number(c.amountUsd) : null;
                  return (
                    <div
                      key={c.currencyCode}
                      className="rounded-xl border border-border/70 bg-card/60 p-2.5 shadow-2xs hover:border-primary/40 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-muted text-foreground">
                          {c.currencyCode}
                        </span>
                        {c.currencyCode === "USD" ? (
                          <span className="text-[9px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                            <CheckCircle2 className="size-2.5" />
                            <T source="Direct" />
                          </span>
                        ) : numUsd !== null ? (
                          <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                            ≈ ${usd(c.amountUsd ?? null)}
                          </span>
                        ) : null}
                      </div>
                      <p className="font-mono font-bold text-xs tabular-nums text-foreground">
                        {num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeDueAmountUsd === null && (
            <div role="status" className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              <p className="font-semibold"><T source="USD estimate unavailable. Native balances remain valid; configure missing exchange rates before settlement." /></p>
              <div className="mt-1 flex flex-wrap gap-2">
                {activeDueCurrencies?.map(c => <span key={c.currencyCode} className="font-mono font-bold">{c.amount} {c.currencyCode}</span>)}
              </div>
            </div>
          )}
        </article>

        {/* Overdue Card */}
        {overdue && (
          <article
            data-monthly-overdue-card
            className="rounded-2xl border border-rose-500/30 bg-gradient-to-br from-rose-500/10 via-rose-500/5 to-background p-5 sm:p-6 shadow-2xs space-y-4 text-foreground relative"
          >
            {/* Overdue Header with Month Filter Dropdown */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30">
                  <AlertTriangle className="size-3.5" />
                  <T source="Overdue"/>
                </span>
                <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wide hidden sm:inline">
                  <T source="Requires Top-Up" />
                </span>
              </div>

              {/* Month Filter Dropdown for Overdue */}
              <div className="flex items-center gap-1.5">
                <DropdownMenu.Root dir={direction === "RTL" ? "rtl" : "ltr"}>
                  <DropdownMenu.Trigger asChild>
                    <button
                      type="button"
                      aria-label={t("Filter overdue by month")}
                      className="group inline-flex h-8 items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200 shadow-2xs hover:bg-rose-500/20 transition-all cursor-pointer"
                    >
                      <Filter className="size-3 text-rose-600 dark:text-rose-400" />
                      <span className="truncate max-w-[150px]">
                        {overdueMonthFilter === "ALL"
                          ? t("All Overdue Months")
                          : monthLabel(overdueMonthFilter)}
                      </span>
                      <ChevronDown className="size-3 text-rose-600 dark:text-rose-400 group-data-[state=open]:rotate-180 transition-transform" />
                    </button>
                  </DropdownMenu.Trigger>

                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      align="end"
                      sideOffset={6}
                      collisionPadding={12}
                      className="z-50 min-w-[230px] max-h-72 overflow-y-auto rounded-2xl border border-border/80 bg-popover/95 backdrop-blur-md p-1.5 text-popover-foreground shadow-2xl motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95"
                    >
                      <DropdownMenu.Label className="px-3 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-[0.12em] text-rose-600 dark:text-rose-400">
                        <T source="Filter Overdue Cycles" />
                      </DropdownMenu.Label>

                      {/* All Overdue Cycles */}
                      <DropdownMenu.Item
                        onClick={() => setOverdueMonthFilter("ALL")}
                        className="flex min-h-8 cursor-pointer select-none items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-rose-500/10 data-[highlighted]:text-rose-700 dark:data-[highlighted]:text-rose-300"
                      >
                        <span><T source="All Overdue Months" /></span>
                        {overdueMonthFilter === "ALL" && (
                          <Check className="size-3.5 text-rose-600 dark:text-rose-400 stroke-[2.5] shrink-0" />
                        )}
                      </DropdownMenu.Item>

                      <DropdownMenu.Separator className="my-1 h-px bg-border/60" />

                      {/* Individual Overdue Months */}
                      {overdueMonths.map((m) => {
                        const isSelected = overdueMonthFilter === m;
                        const items = data.overdue.filter((r) => r.billingMonth === m);
                        const mTotal = items.reduce((sum, r) => sum + Number(r.remainingUsd), 0);
                        return (
                          <DropdownMenu.Item
                            key={m}
                            onClick={() => setOverdueMonthFilter(m)}
                            className="flex min-h-8 cursor-pointer select-none items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-rose-500/10 data-[highlighted]:text-rose-700 dark:data-[highlighted]:text-rose-300"
                          >
                            <span>{monthLabel(m)}</span>
                            <span className="font-mono text-[11px] font-bold text-rose-600 dark:text-rose-400">
                              ${usd(String(mTotal.toFixed(2)))}
                            </span>
                          </DropdownMenu.Item>
                        );
                      })}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>

                {overdueMonthFilter !== "ALL" && (
                  <button
                    type="button"
                    onClick={() => setOverdueMonthFilter("ALL")}
                    title={t("Show all overdue months")}
                    aria-label={t("Show all overdue months")}
                    className="inline-flex size-8 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="size-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Overdue Amount and Subtitle */}
            <div>
              <div className="flex items-baseline gap-2">
                <p className="text-3xl sm:text-4xl font-black tabular-nums tracking-tight text-rose-700 dark:text-rose-400">
                  {usd(String(filteredOverdueTotalUsd.toFixed(2)))}
                </p>
                <span className="text-sm font-bold text-rose-700/80 dark:text-rose-400/80 uppercase">
                  <T source="USD"/>
                </span>
              </div>
              <p className="text-xs text-rose-800/80 dark:text-rose-300/80 mt-1">
                {overdueMonthFilter === "ALL" ? (
                  <T source="Accumulated unpaid balances from previous closed cycles." />
                ) : (
                  <span>
                    <T source="Overdue balance for {month}." values={{ month: monthLabel(overdueMonthFilter) }} />{" "}
                    <span className="text-[11px] text-muted-foreground block sm:inline">
                      (<T source="Total across all cycles:" /> ${usd(data.overdueUsd)} <T source="USD" />)
                    </span>
                  </span>
                )}
              </p>
            </div>

            {/* Grouped Overdue Breakdown */}
            <div className="pt-3 border-t border-rose-500/20 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-800/80 dark:text-rose-300/80">
                  <T source="Overdue Months Breakdown" />
                </span>
                {overdueMonthFilter !== "ALL" && (
                  <button
                    type="button"
                    onClick={() => setOverdueMonthFilter("ALL")}
                    className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    <T source="View all cycles" />
                  </button>
                )}
              </div>

              <div className="space-y-2.5 max-h-60 overflow-y-auto pe-1">
                {displayedOverdueGroups.map((group) => (
                  <div
                    key={group.month}
                    className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 space-y-2"
                  >
                    {/* Month Group Header */}
                    <div className="flex items-center justify-between gap-2 border-b border-rose-500/15 pb-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                        <Calendar className="size-3.5 text-rose-600 dark:text-rose-400" />
                        <span>{monthLabel(group.month)}</span>
                      </div>
                      <span className="font-mono text-xs font-bold tabular-nums text-rose-700 dark:text-rose-400">
                        ${usd(String(group.totalUsd.toFixed(2)))} <span className="text-[10px] font-normal uppercase"><T source="USD" /></span>
                      </span>
                    </div>

                    {/* Currencies within this month - Only if foreign currencies exist */}
                    {group.items.some((r) => r.currencyCode !== "USD" && Number(r.remainingOriginal) !== 0) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {group.items.map((row) => (
                          <div
                            key={row.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-background/70 border border-rose-500/10 px-2.5 py-1.5 text-xs"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-800 dark:text-rose-300">
                                {row.currencyCode}
                              </span>
                              {row.currencyCode !== "USD" ? (
                                <span className="font-mono text-[11px] tabular-nums text-muted-foreground truncate">
                                  {Number(row.remainingOriginal).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              ) : (
                                <span className="text-[10px] text-muted-foreground italic">
                                  <T source="Direct charge" />
                                </span>
                              )}
                            </div>
                            <span className="font-mono font-bold tabular-nums text-rose-700 dark:text-rose-400 shrink-0">
                              ${usd(row.remainingUsd)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </article>
        )}
      </div>

      {/* Overdue Notice Callout */}
      <div className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
        <Info className="size-4 shrink-0 text-primary" />
        <span><T source="Overdue is included in the negative Wallet balance. It is not an additional charge."/></span>
      </div>

      {/* Monthly Settlement History Table */}
      {data.settlements.length > 0 && (
        <details className="group rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-2xs">
          <summary className="cursor-pointer text-sm font-semibold flex items-center justify-between select-none">
            <div className="flex items-center gap-2 text-foreground">
              <History className="size-4 text-primary" />
              <span><T source="Monthly settlement history"/></span>
              <span className="text-xs font-normal text-muted-foreground">({data.settlements.length})</span>
            </div>
            <ChevronDown className="size-4 text-muted-foreground group-open:rotate-180 transition-transform duration-200" />
          </summary>

          <div className="mt-4 space-y-3">
            {/* Filter toolbar inside settlement history */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
              <div className="text-xs text-muted-foreground">
                <T source="Total settled:" />{" "}
                <span className="font-mono font-bold text-foreground">
                  ${usd(String(totalSettledUsd.toFixed(2)))} <T source="USD" />
                </span>
              </div>

              {settlementMonths.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <DropdownMenu.Root dir={direction === "RTL" ? "rtl" : "ltr"}>
                    <DropdownMenu.Trigger asChild>
                      <button
                        type="button"
                        aria-label={t("Filter settlement history by month")}
                        className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border/70 bg-background/80 px-2 text-[11px] font-semibold text-foreground shadow-2xs hover:bg-muted/40 transition-colors cursor-pointer"
                      >
                        <Filter className="size-3 text-muted-foreground" />
                        <span>
                          {settlementMonthFilter === "ALL"
                            ? t("All Settlement Months")
                            : monthLabel(settlementMonthFilter)}
                        </span>
                        <ChevronDown className="size-3 text-muted-foreground" />
                      </button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content
                        align="end"
                        sideOffset={4}
                        className="z-50 min-w-[200px] max-h-60 overflow-y-auto rounded-xl border border-border/80 bg-popover/95 p-1 text-popover-foreground shadow-xl"
                      >
                        <DropdownMenu.Item
                          onClick={() => setSettlementMonthFilter("ALL")}
                          className="flex min-h-7 cursor-pointer select-none items-center justify-between rounded-lg px-2 py-1 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-muted"
                        >
                          <span><T source="All Settlement Months" /></span>
                          {settlementMonthFilter === "ALL" && (
                            <Check className="size-3 text-primary stroke-[2.5]" />
                          )}
                        </DropdownMenu.Item>
                        <DropdownMenu.Separator className="my-1 h-px bg-border/60" />
                        {settlementMonths.map((m) => (
                          <DropdownMenu.Item
                            key={m}
                            onClick={() => setSettlementMonthFilter(m)}
                            className="flex min-h-7 cursor-pointer select-none items-center justify-between rounded-lg px-2 py-1 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-muted"
                          >
                            <span>{monthLabel(m)}</span>
                            {settlementMonthFilter === m && (
                              <Check className="size-3 text-primary stroke-[2.5]" />
                            )}
                          </DropdownMenu.Item>
                        ))}
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                </div>
              )}
            </div>

            <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-xl border border-border/60">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-border/70 bg-muted/90 backdrop-blur-xs font-semibold text-muted-foreground">
                    <th className="p-3"><T source="Due Month"/></th>
                    <th className="p-3"><T source="Original bill"/></th>
                    <th className="p-3 text-right"><T source="Transferred to Wallet"/></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {filteredSettlements.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/20 transition-colors">
                      <td className="p-3 font-semibold text-foreground">{monthLabel(row.billingMonth)}</td>
                      <td className="p-3 font-mono tabular-nums text-foreground">{Number(row.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {row.currencyCode}</td>
                      <td className="p-3 font-mono font-bold tabular-nums text-right text-foreground">${Number(row.amountUsd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-[10px] text-muted-foreground uppercase"><T source="USD"/></span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      )}
    </section>
  );
}
