"use client";
import { GeneralFxManagement } from "./general-fx-management";
import { uiDateTimeFormat } from "@/lib/locale-format";

import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { useCallback, useEffect, useState, useRef } from "react";
import { T, useT, useLocalization } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Coins,
  RefreshCw,
  ShieldCheck,
  ChevronDown,
  Info,
  ExternalLink,
  History,
  SlidersHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Rate = {
  id: string;
  unitsPerBase: string;
  provider: string;
  source: string;
  rateTimestamp: string;
  fetchedAt: string;
  overrideReason: string | null;
};
type Status = {
  provider: string;
  maxAgeHours: number;
  overrideHours: number;
  currencies: { code: string; observation: Rate | null }[];
};

const data = readApiData;

const currencyFlags: Record<string, string> = {
  EUR: "🇪🇺",
  GBP: "🇬🇧",
  EGP: "🇪🇬",
  PLN: "🇵🇱",
};

const currencyLabels: Record<string, string> = {
  EUR: "🇪🇺 EUR — Euro (€)",
  GBP: "🇬🇧 GBP — British Pound (£)",
  EGP: "🇪🇬 EGP — Egyptian Pound (E£)",
  PLN: "🇵🇱 PLN — Polish Złoty (zł)",
};

export function LiveFxManagement() {
  const t = useT();
  const { locale } = useLocalization();
  const [status, setStatus] = useState<Status | null>(null);
  const [history, setHistory] = useState<Rate[]>([]);
  const [code, setCode] = useState("EUR");
  const pagination = useCursorPagination(code);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [rate, setRate] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastVerifiedAt, setLastVerifiedAt] = useState<string | null>(null);

  const sequenceRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const refresh = useCallback(async () => {
    const sequence = ++sequenceRef.current;
    setLoading(true);
    try {
      const [current, rows] = await Promise.all([
        fetch("/api/platform/finance/live-fx", { cache: "no-store" }).then(data<Status>),
        fetch(
          `/api/platform/finance/live-fx/${code}/history?${new URLSearchParams({
            paged: "1",
            limit: String(pagination.size),
            ...(pagination.cursor ? { cursor: pagination.cursor } : {}),
          })}`,
          { cache: "no-store" }
        ).then(data<{ items: Rate[]; nextCursor: string | null }>),
      ]);
      if (sequence !== sequenceRef.current) return;
      setStatus(current);
      setHistory(rows.items);
      setNextCursor(rows.nextCursor);
    } finally {
      if (sequence === sequenceRef.current) setLoading(false);
    }
  }, [code, pagination.cursor, pagination.size]);

  useEffect(() => {
    void refresh().catch((cause) => {
      const msg = requestErrorMessage(cause, "Exchange rates could not be loaded.");
      toast.error(t(msg));
    });
    return () => {
      sequenceRef.current++;
    };
  }, [refresh]);

  async function handleRefreshLiveRates() {
    setRefreshing(true);
    setError(null);
    try {
      const response = await fetch("/api/platform/finance/live-fx/refresh", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const resData = await data<{ refreshed?: boolean; fetchedAt?: string }>(response);
      await refresh();
      const verifiedTime = resData.fetchedAt ?? new Date().toISOString();
      setLastVerifiedAt(verifiedTime);
      toast.success(
        `${t(
          "Latest provider rates verified. Active overrides remain in effect until they expire."
        )} (${time(verifiedTime)})`
      );
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Exchange rates could not be refreshed.");
      toast.error(t(msg));
    } finally {
      setRefreshing(false);
    }
  }

  async function mutate(url: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }).then(data<unknown>);
      await refresh();
      setReason("");
      setRate("");
      toast.success(t("Audited exchange rate override saved successfully."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Exchange rates could not be loaded.");
      toast.error(t(msg));
    } finally {
      setBusy(false);
    }
  }

  const time = (value: string) =>
    uiDateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Cairo",
    }).format(new Date(value));

  return (
    <div className="space-y-6">
      <GeneralFxManagement />
      {/* Top Header Card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-xs">
        <div className="flex items-start gap-3.5">
          <div className="grid size-11 place-items-center rounded-2xl border border-[#d4af37]/30 bg-[#d4af37]/10 text-[#856313] dark:text-[#f3d982] shrink-0 mt-0.5">
            <Coins className="size-5.5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-foreground">
              <T source="Automatic exchange rates" />
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              <T source="Daily rates are fetched automatically. Each collection freezes its conversion rate permanently." />
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRefreshLiveRates}
          disabled={refreshing || busy}
          className="h-9 gap-2 rounded-xl border-border/80 text-xs font-semibold shadow-2xs hover:border-[#d4af37]/60 hover:text-foreground cursor-pointer shrink-0"
        >
          <RefreshCw className={cn("size-3.5", refreshing && "animate-spin text-[#d4af37]")} />
          <T source={refreshing ? "Refreshing…" : "Refresh live rates"} />
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive font-medium"
        >
          {t(error)}
        </p>
      )}

      {/* Currency Rate Cards Grid */}
      {!status && loading ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="space-y-3 rounded-2xl border border-border/70 bg-card p-4.5 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-24 rounded-md" />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
              <Skeleton className="h-8 w-36 rounded-md" />
              <div className="space-y-2 pt-1">
                <Skeleton className="h-3 w-40 rounded" />
                <Skeleton className="h-3 w-32 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          {status?.currencies.map((currency) => (
            <div
              className="group rounded-2xl border border-border/80 bg-card p-5 shadow-xs transition-all hover:border-[#d4af37]/50 flex flex-col justify-between gap-3"
              key={currency.code}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xl leading-none select-none">
                      {currencyFlags[currency.code] ?? "🌐"}
                    </span>
                    <h3 className="font-bold text-sm text-foreground" dir="ltr">
                      <T source="USD" /> → {currency.code}
                    </h3>
                  </div>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                      currency.observation
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-300"
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        currency.observation ? "bg-emerald-500" : "bg-amber-500"
                      )}
                    />
                    {currency.observation ? <T source="Active" /> : <T source="Unavailable" />}
                  </span>
                </div>

                {currency.observation ? (
                  <>
                    <p
                      className="text-2xl font-black tracking-tight text-foreground tabular-nums"
                      dir="ltr"
                    >
                      <span className="text-xs font-semibold text-muted-foreground me-1.5 font-sans">
                        <T source="1 USD =" />
                      </span>
                      {currency.observation.unitsPerBase}{" "}
                      <span className="text-sm font-bold text-muted-foreground">{currency.code}</span>
                    </p>

                    <div className="space-y-1 rounded-xl border border-border/50 bg-muted/30 p-2.5 text-[11px] text-muted-foreground">
                      <p className="flex items-center justify-between">
                        <span>
                          <T source="Market rate date:" />
                        </span>
                        <span className="font-medium text-foreground">
                          {time(currency.observation.rateTimestamp)}
                        </span>
                      </p>
                      <p className="flex items-center justify-between text-[10px]">
                        <span>
                          <T source="Last verified:" />
                        </span>
                        <span className="text-foreground">
                          {time(lastVerifiedAt ?? currency.observation.fetchedAt)}
                        </span>
                      </p>
                      <p className="truncate pt-0.5 text-[10px] text-muted-foreground/80">
                        <T source="Rate source" />: {currency.observation.source}
                      </p>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    <T source="No fresh rate. Refresh or enter an audited override." />
                  </p>
                )}
              </div>

              {currency.observation && (
                <div className="border-t border-border/50 pt-2 flex items-center justify-between text-[10px] text-muted-foreground">
                  <Badge variant="outline" className="text-[10px] font-mono py-0">
                    {currency.observation.provider === "MANUAL_OVERRIDE" ? (
                      <T source="Admin override" />
                    ) : (
                      <T source="Live daily benchmark rate" />
                    )}
                  </Badge>
                  <ShieldCheck className="size-3 text-emerald-500" />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Refined Explanatory Tip */}
      <div className="rounded-2xl border border-border/70 bg-card/60 p-4 shadow-2xs flex items-start gap-3 text-xs text-muted-foreground">
        <Info className="size-4 text-[#d4af37] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 leading-relaxed">
          <p className="font-semibold text-foreground">
            <T source="About daily exchange rates" />
          </p>
          <p>
            <T source="The configured provider publishes daily benchmark rates. Refresh live rates verifies the latest available rates; the market rate date shows when each rate became effective." />
          </p>
          <p className="text-[11px]">
            {t(
              "Cached rates may be used for up to {hours} hours. Older rates require a refresh or admin intervention.",
              { hours: status?.maxAgeHours ?? 24 }
            )}
          </p>
        </div>
      </div>

      {/* Modern Collapsible: Manual Override */}
      <details className="group rounded-2xl border border-border/80 bg-card p-5 shadow-xs transition-all">
        <summary className="cursor-pointer font-bold text-sm text-foreground flex items-center justify-between select-none">
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-primary" />
            <T source="Manual override for an exceptional case" />
          </span>
          <ChevronDown className="size-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
        </summary>
        <div className="mt-4 pt-3 border-t border-border/60 space-y-4">
          <p className="text-xs text-muted-foreground leading-relaxed">
            <T source="An override lasts 24 hours and requires a recorded reason. It never changes conversions already posted." />
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1.5 text-xs font-semibold text-foreground">
              <T source="Currency" />
              <Select
                className="w-full h-9.5 rounded-xl border border-border/80 bg-background px-3 text-xs"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              >
                {["EUR", "GBP", "EGP"].map((value) => (
                  <option key={value} value={value}>{currencyLabels[value] ?? value}</option>
                ))}
              </Select>
            </label>
            <label className="space-y-1.5 text-xs font-semibold text-foreground">
              <T source="Currency units per USD" />
              <Input
                inputMode="decimal"
                value={rate}
                onChange={(event) => setRate(event.target.value)}
                placeholder={t("e.g. 0.925")}
                className="h-9.5 text-xs rounded-xl"
              />
            </label>
            <label className="space-y-1.5 text-xs font-semibold text-foreground">
              <T source="Override reason" />
              <Input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={t("At least 10 characters explaining this adjustment")}
                className="h-9.5 text-xs rounded-xl"
              />
            </label>
          </div>
          <div className="flex justify-end pt-1">
            <Button
              size="sm"
              disabled={busy || !rate || reason.trim().length < 10}
              onClick={() =>
                void mutate(`/api/platform/finance/live-fx/${code}/override`, {
                  unitsPerUsd: rate,
                  reason,
                })
              }
              className="h-9 rounded-xl text-xs font-bold shadow-xs cursor-pointer"
            >
              <T source="Save audited override" />
            </Button>
          </div>
        </div>
      </details>

      {/* Modern Collapsible: Rate History */}
      <details className="group rounded-2xl border border-border/80 bg-card p-5 shadow-xs transition-all">
        <summary className="cursor-pointer font-bold text-sm text-foreground flex items-center justify-between select-none">
          <span className="flex items-center gap-2">
            <History className="size-4 text-primary" />
            <T source="Rate history" />
          </span>
          <ChevronDown className="size-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
        </summary>
        <div className="mt-4 pt-3 border-t border-border/60 space-y-4">
          <div className="flex items-center gap-3">
            <label className="text-xs font-semibold text-foreground shrink-0">
              <T source="Currency" />:
            </label>
            <Select
              aria-label={t("History currency")}
              className="w-40 h-8.5 rounded-xl border border-border/80 bg-background px-3 text-xs font-semibold"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            >
              {["EUR", "GBP", "EGP"].map((value) => (
                <option key={value} value={value}>{currencyLabels[value] ?? value}</option>
              ))}
            </Select>
          </div>

          <div className="space-y-2">
            {history.map((observation) => (
              <div
                className="rounded-xl border border-border/70 bg-card p-3 text-xs flex flex-wrap items-center justify-between gap-3 shadow-2xs hover:border-border transition-colors"
                key={observation.id}
              >
                <div>
                  <p className="font-bold text-sm text-foreground" dir="ltr">
                    <T source="1 USD =" /> {observation.unitsPerBase} {code}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {time(observation.rateTimestamp)} ·{" "}
                    {observation.provider === "MANUAL_OVERRIDE" ? (
                      <span className="font-semibold text-amber-700 dark:text-amber-400">
                        {t("Admin override")}
                      </span>
                    ) : (
                      t("Live daily rate")
                    )}
                  </p>
                  {observation.overrideReason && (
                    <p className="text-xs text-foreground mt-1 italic">
                      "{observation.overrideReason}"
                    </p>
                  )}
                </div>
                <div className="text-end text-[11px] text-muted-foreground">
                  <p>{t("Fetched at {time}", { time: time(observation.fetchedAt) })}</p>
                  <span className="text-[10px] font-mono text-muted-foreground/70">
                    {observation.source}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <Pagination
            navigation={pagination}
            nextCursor={nextCursor}
            count={history.length}
            busy={busy || refreshing || loading}
          />
        </div>
      </details>

      <div className="flex items-center justify-end">
        <a
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
          href="https://www.exchangerate-api.com"
          target="_blank"
          rel="noreferrer"
        >
          <T source="Rates by ExchangeRate-API" />
          <ExternalLink className="size-3" />
        </a>
      </div>
    </div>
  );
}
