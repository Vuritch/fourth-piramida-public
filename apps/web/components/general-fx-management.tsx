"use client";

import { useEffect, useState } from "react";
import { fetchApiResponse as fetch, readApiData, requestErrorMessage } from "@/lib/api-fetch";
import { T, useT, useLocalization } from "./localization-provider";
import { Button } from "./access-button";
import { DialogRoot, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter } from "./ui/dialog";
import { Select as RadixSelect } from "radix-ui";
import { Check, ChevronDown, Coins, Ban, Info } from "lucide-react";
import { cn } from "@/lib/utils";

type Currency = {
  code: string;
  displayName: string;
  isEnabled: boolean;
  currentRate: { id: string; unitsPerUsd: string } | null;
};

const currencyMeta: Record<string, { flag: string; symbol: string; name: string }> = {
  EUR: { flag: "🇪🇺", symbol: "€", name: "Euro" },
  EGP: { flag: "🇪🇬", symbol: "E£", name: "Egyptian Pound" },
  GBP: { flag: "🇬🇧", symbol: "£", name: "British Pound" },
  PLN: { flag: "🇵🇱", symbol: "zł", name: "Polish Złoty" },
  USD: { flag: "🇺🇸", symbol: "$", name: "US Dollar" },
  AED: { flag: "🇦🇪", symbol: "AED", name: "UAE Dirham" },
  SAR: { flag: "🇸🇦", symbol: "SAR", name: "Saudi Riyal" },
  CAD: { flag: "🇨🇦", symbol: "CA$", name: "Canadian Dollar" },
  AUD: { flag: "🇦🇺", symbol: "A$", name: "Australian Dollar" },
  CHF: { flag: "🇨🇭", symbol: "CHF", name: "Swiss Franc" },
  JPY: { flag: "🇯🇵", symbol: "¥", name: "Japanese Yen" },
  TRY: { flag: "🇹🇷", symbol: "₺", name: "Turkish Lira" },
  KWD: { flag: "🇰🇼", symbol: "KD", name: "Kuwaiti Dinar" },
  QAR: { flag: "🇶🇦", symbol: "QR", name: "Qatari Riyal" },
  BHD: { flag: "🇧🇭", symbol: "BD", name: "Bahraini Dinar" },
  OMR: { flag: "🇴🇲", symbol: "OMR", name: "Omani Rial" },
  JOD: { flag: "🇯🇴", symbol: "JD", name: "Jordanian Dinar" },
};

export function GeneralFxManagement() {
  const translateUi = useT();
  const t = useT();
  const { direction } = useLocalization();
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [code, setCode] = useState("EUR");
  const [rate, setRate] = useState("");
  const [reason, setReason] = useState("");
  const [review, setReview] = useState(false);
  const [toggleDialog, setToggleDialog] = useState(false);
  const [toggleReason, setToggleReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const current = currencies.find((c) => c.code === code)?.currentRate;
  const availableCurrencies = currencies.filter((c) => c.code !== "USD");

  const load = () =>
    fetch("/api/platform/finance/currencies", { cache: "no-store" })
      .then(readApiData<Currency[]>)
      .then(setCurrencies);

  useEffect(() => {
    void load().catch((e) => setError(requestErrorMessage(e, "General FX rates could not be loaded.")));
  }, []);

  async function save() {
    setBusy(true);
    try {
      await fetch(`/api/platform/finance/currencies/${code}/rates`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          unitsPerUsd: rate,
          referenceRate: null,
          referenceSource: null,
          confirmed: true,
          expectedRateId: current?.id ?? null,
          reason,
        }),
      }).then(readApiData);
      await load();
      setReview(false);
      setRate("");
      setReason("");
      setError("");
      window.dispatchEvent(new Event("finance:updated"));
    } catch (e) {
      setError(requestErrorMessage(e, "General FX rate could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCurrencyEnabled() {
    if (!selectedCurrency) return;
    setBusy(true);
    try {
      const targetState = !selectedCurrency.isEnabled;
      await fetch(`/api/platform/finance/currencies/${code}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          isEnabled: targetState,
          reason: toggleReason.trim() || undefined,
        }),
      }).then(readApiData);
      await load();
      setToggleDialog(false);
      setToggleReason("");
      setError("");
      window.dispatchEvent(new Event("finance:updated"));
    } catch (e) {
      setError(requestErrorMessage(e, "Currency status could not be updated."));
    } finally {
      setBusy(false);
    }
  }

  const selectedCurrency = currencies.find((c) => c.code === code);
  const selectedMeta = currencyMeta[code] ?? { flag: "🌐", symbol: code, name: selectedCurrency?.displayName || code };

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-xs">
      <div>
        <h2 className="font-bold text-foreground text-sm sm:text-base">
          <T source="General settlement FX rates" />
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          <T source="Month-end Finance uses these confirmed rates. Existing settlements keep their frozen rate. USD always equals 1." />
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {/* Enhanced Currency Dropdown */}
        <div className="grid gap-1.5 text-xs">
          <span className="font-semibold text-foreground">
            <T source="Currency" />
          </span>
          <RadixSelect.Root
            value={code}
            onValueChange={(next) => {
              setCode(next);
              setRate("");
            }}
            dir={direction === "RTL" ? "rtl" : "ltr"}
          >
            <RadixSelect.Trigger
              aria-label={t("Select settlement currency")}
              className={cn(
                "group inline-flex h-10 min-w-[220px] sm:min-w-[260px] items-center justify-between gap-2.5 rounded-xl border border-input/80 bg-background px-3 py-2 text-start text-xs sm:text-sm font-medium shadow-2xs outline-none transition-all cursor-pointer",
                "hover:border-[#d4af37]/60 hover:bg-muted/20 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50"
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xl leading-none select-none shrink-0">{selectedMeta.flag}</span>
                <span className="font-bold text-sm text-foreground tracking-tight">{code}</span>
                <span className="text-xs text-muted-foreground truncate max-w-[120px]">
                  {t(selectedCurrency?.displayName || selectedMeta.name)}
                </span>
                <span className="text-xs font-semibold text-muted-foreground/80 shrink-0">
                  ({selectedMeta.symbol})
                </span>
              </div>
              <RadixSelect.Icon>
                <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
              </RadixSelect.Icon>
            </RadixSelect.Trigger>

            <RadixSelect.Portal>
              <RadixSelect.Content
                position="popper"
                sideOffset={6}
                collisionPadding={12}
                className="z-[100] max-h-[min(24rem,var(--radix-select-content-available-height))] min-w-[300px] sm:min-w-[360px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-border/80 bg-popover/95 backdrop-blur-md text-popover-foreground shadow-2xl motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95"
              >
                <div className="px-3 pt-2.5 pb-2 border-b border-border/60 flex items-center justify-between select-none">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#8a6d1f] dark:text-[#d4af37] flex items-center gap-1.5">
                    <Coins className="size-3 text-[#8a6d1f] dark:text-[#d4af37]" />
                    <T source="Settlement Currencies" />
                  </span>
                  <span className="text-[10px] text-muted-foreground font-mono">
                    {availableCurrencies.length} {t("currencies")}
                  </span>
                </div>

                <RadixSelect.Viewport className="p-1.5 space-y-1">
                  {availableCurrencies.map((c) => {
                    const meta = currencyMeta[c.code] ?? { flag: "🌐", symbol: c.code, name: c.displayName || c.code };
                    return (
                      <RadixSelect.Item
                        key={c.code}
                        value={c.code}
                        textValue={`${c.code} ${c.displayName || meta.name}`}
                        className={cn(
                          "relative flex min-h-12 cursor-pointer select-none items-center justify-between rounded-xl px-3 py-2 text-xs sm:text-sm font-medium outline-none transition-colors",
                          "data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982]",
                          "data-[state=checked]:bg-[#8a6d1f]/15 data-[state=checked]:font-semibold"
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-2xl leading-none select-none shrink-0">{meta.flag}</span>
                          <div className="min-w-0 text-start">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-sm text-foreground">{c.code}</span>
                              <span className="text-xs font-semibold text-muted-foreground">({meta.symbol})</span>
                            </div>
                            <span className="text-xs text-muted-foreground truncate block leading-tight">
                              {t(c.displayName || meta.name)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 ms-3">
                          <span
                            className={cn(
                              "text-[10px] font-semibold px-2 py-0.5 rounded-full border",
                              c.isEnabled
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
                                : "bg-muted text-muted-foreground border-border/80"
                            )}
                          >
                            {c.isEnabled ? t("Active") : t("Disabled")}
                          </span>
                          {c.currentRate ? (
                            <span
                              className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 font-medium"
                              title={t("Current rate per 1 USD")}
                            >
                              <T source="1 USD =" /> {c.currentRate.unitsPerUsd}
                            </span>
                          ) : (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                              {t("Not configured")}
                            </span>
                          )}
                          <RadixSelect.ItemIndicator className="text-[#8a6d1f] dark:text-[#d4af37]">
                            <Check className="size-4 stroke-[2.5]" />
                          </RadixSelect.ItemIndicator>
                        </div>
                      </RadixSelect.Item>
                    );
                  })}
                </RadixSelect.Viewport>
              </RadixSelect.Content>
            </RadixSelect.Portal>
          </RadixSelect.Root>
        </div>

        {/* Currency units per 1 USD */}
        <label className="grid gap-1.5 text-xs min-w-[180px]">
          <span className="font-semibold text-foreground">
            <T source="Currency units per 1 USD" />
          </span>
          <input
            aria-label={t("New general FX rate")}
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            inputMode="decimal"
            placeholder={current?.unitsPerUsd ? translateUi("e.g. {value0}", { value0: String(current.unitsPerUsd) }) : translateUi("e.g. 0.9200")}
            className="h-10 rounded-xl border border-input/80 bg-background px-3 text-xs sm:text-sm font-mono shadow-2xs outline-none transition-all hover:border-ring/50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
          />
        </label>

        {/* Reason */}
        <label className="grid flex-1 gap-1.5 text-xs min-w-[200px]">
          <span className="font-semibold text-foreground">
            <T source="Reason" />
          </span>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("Audit reason for this rate change (min 10 characters)…")}
            className="h-10 rounded-xl border border-input/80 bg-background px-3 text-xs sm:text-sm shadow-2xs outline-none transition-all hover:border-ring/50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
            maxLength={1000}
          />
        </label>
      </div>

      {/* Current Active Rate Indicator */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground pt-1">
        <span className="font-medium text-foreground">{t("Current rate")}:</span>
        {current?.unitsPerUsd ? (
          <span className="inline-flex items-center gap-1.5 font-mono text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/25">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            {current.unitsPerUsd} {code} / <T source="USD" />
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25">
            <span className="size-1.5 rounded-full bg-amber-500" />
            {t("Not configured")}
          </span>
        )}
      </div>

      {/* Operational Currency Status & Enable/Disable Control (Decision B19 / FS-04 & FS-05) */}
      <div className="rounded-2xl border border-border/80 bg-muted/20 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-xs text-foreground">
                <T source="Operational Status:" />
              </span>
              {code === "USD" ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/25">
                  <Check className="size-3.5 text-emerald-600" />
                  <T source="Base Platform Currency (Always Enabled)" />
                </span>
              ) : selectedCurrency?.isEnabled ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/25">
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  <T source="Enabled for new quotes, top-ups & withdrawals" />
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-semibold text-xs px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25">
                  <span className="size-1.5 rounded-full bg-amber-500" />
                  <T source="Disabled for new business (Past debts settle normally)" />
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {code === "USD"
                ? t("USD is the base currency for all financial operations and cannot be disabled.")
                : selectedCurrency?.isEnabled
                ? t("Partner travel agencies can generate tour quotes, top up their wallet, and request payouts in this currency.")
                : t("Disabling blocks new quotes, wallet deposits, and payout requests. Existing bookings and past month-end debts remain active and payable normally (Decision B19).")}
            </p>
          </div>

          {code !== "USD" && (
            <Button
              permission="financial_settings.edit"
              type="button"
              variant={selectedCurrency?.isEnabled ? "outline" : "default"}
              size="sm"
              disabled={busy || (!selectedCurrency?.isEnabled && !current)}
              title={!selectedCurrency?.isEnabled && !current ? t("Set an FX rate before enabling this currency.") : undefined}
              onClick={() => setToggleDialog(true)}
              className={cn(
                "rounded-xl text-xs font-semibold gap-1.5 h-8.5 px-3.5",
                selectedCurrency?.isEnabled
                  ? "border-destructive/40 text-destructive hover:bg-destructive/10"
                  : "fp-primary-action hover:bg-[#1a2544]"
              )}
            >
              {selectedCurrency?.isEnabled ? (
                <>
                  <Ban className="size-3.5" />
                  <span><T source="Disable Currency" /></span>
                </>
              ) : (
                <>
                  <Check className="size-3.5" />
                  <span><T source="Enable Currency" /></span>
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      <Button
        permission="financial_settings.edit"
        type="button"
        disabled={!/^\d+(\.\d{1,8})?$/.test(rate) || Number(rate) <= 0 || reason.trim().length < 10 || busy}
        onClick={() => setReview(true)}
        className="rounded-xl"
      >
        <T source="Review rate change" />
      </Button>

      {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}

      {review && (
        <DialogRoot open onOpenChange={(open) => { if (!busy) setReview(open); }}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle><T source="Confirm general FX rate change" /></DialogTitle>
              <DialogDescription>
                <T source="Review commercial exchange rate scope, effective boundaries, and operational impact." />
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-3.5 text-xs">
              <div className="flex items-center justify-between p-3 rounded-xl bg-muted/30 border border-border/70">
                <span className="font-semibold text-foreground"><T source="Rate Revision:" /></span>
                <span className="font-mono text-sm font-bold text-primary">
                  <T source={"1 USD = {rate} {currency}"} values={{ rate, currency: code }} />
                </span>
              </div>

              {/* FS-08 Scope Breakdown */}
              <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3">
                <span className="font-bold text-foreground text-xs block">
                  <T source="Operational Scope & Impact Disclosure (FS-08):" />
                </span>

                <div className="space-y-1.5 text-[11px] leading-relaxed">
                  <div className="flex items-start gap-2">
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">✓</span>
                    <div>
                      <strong className="text-foreground"><T source="New Tour Quotes & Bookings:" /></strong>{" "}
                      <span className="text-muted-foreground">
                        <T source="Applies immediately to all new reservations, quotes, and customer collections created after this revision." />
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start gap-2">
                    <Info className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <strong className="text-foreground"><T source="Open Month-End Estimates:" /></strong>{" "}
                      <span className="text-muted-foreground">
                        <T source="Current unclosed billing periods will use this rate to estimate current month USD balances." />
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start gap-2">
                    <span className="text-sky-600 dark:text-sky-400 font-bold shrink-0">🔒</span>
                    <div>
                      <strong className="text-foreground"><T source="Past Confirmed Tours & Closed Statements:" /></strong>{" "}
                      <span className="text-muted-foreground">
                        <T source="Completely protected and frozen. Confirmed vouchers, locked commercial snapshots, and historical closed statements will never be repriced." />
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-foreground"><T source="Audit Justification:" /></label>
                <p className="text-xs text-muted-foreground bg-muted/40 p-2.5 rounded-xl border border-border/60">
                  {reason}
                </p>
              </div>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setReview(false)}>
                <T source="Cancel" />
              </Button>
              <Button permission="financial_settings.edit" type="button" disabled={busy} onClick={() => void save()}>
                <T source="Confirm rate change" />
              </Button>
            </DialogFooter>
          </DialogContent>
        </DialogRoot>
      )}

      {toggleDialog && (
        <DialogRoot open onOpenChange={(open) => { if (!busy) setToggleDialog(open); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {selectedCurrency?.isEnabled ? (
                  <T source="Disable Currency for New Bookings" />
                ) : (
                  <T source="Enable Currency for New Bookings" />
                )}
              </DialogTitle>
              <DialogDescription>
                {selectedCurrency?.isEnabled ? (
                  <T source="Disabling stops new tour quotes, wallet deposits, and payout requests in this currency. Past bookings and outstanding month-end debts settle normally." />
                ) : (
                  <T source="Enabling this currency allows partner travel agencies to request quotes and deposit funds in this currency using the confirmed commercial rate." />
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-3">
              <div className="p-3 rounded-xl bg-muted/30 border border-border/60 text-xs space-y-1">
                <p className="font-bold text-foreground">
                  {code} — {t(selectedCurrency?.displayName || selectedMeta.name)}
                </p>
                <p className="text-muted-foreground">
                  <T source="Current rate:" /> <span className="font-mono font-medium">{current?.unitsPerUsd ?? "—"} {code} / <T source="USD" /></span>
                </p>
              </div>
              <label className="grid gap-1.5 text-xs">
                <span className="font-semibold text-foreground">
                  <T source="Audit reason (optional)" />
                </span>
                <input
                  value={toggleReason}
                  onChange={(e) => setToggleReason(e.target.value)}
                  placeholder={t("Explain why this currency is being enabled or disabled…")}
                  className="h-9 rounded-xl border border-input/80 bg-background px-3 text-xs shadow-2xs outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
                  maxLength={1000}
                />
              </label>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setToggleDialog(false)}>
                <T source="Cancel" />
              </Button>
              <Button
                permission="financial_settings.edit"
                type="button"
                variant={selectedCurrency?.isEnabled ? "destructive" : "default"}
                disabled={busy}
                onClick={() => void toggleCurrencyEnabled()}
              >
                {selectedCurrency?.isEnabled ? (
                  <T source="Confirm Disabling" />
                ) : (
                  <T source="Confirm Enabling" />
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </DialogRoot>
      )}
    </section>
  );
}
