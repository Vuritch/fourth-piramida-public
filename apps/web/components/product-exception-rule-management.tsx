"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";


import { NumericDraftInput } from "@/components/ui/numeric-draft-input";
import { Select } from "@/components/ui/select";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { T, useT } from "@/components/localization-provider";
import { useEffect, useState } from "react";
import { Button } from "@/components/access-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PagedHistory } from "@/components/paged-history";
import { toast } from "@/components/ui/toast";
import { Badge } from "@/components/ui/badge";
import {
  Clock,
  UserX,
  Plus,
  Trash2,
  Save,
  History,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  LoaderCircle,
  ShieldCheck,
  ChevronDown,
} from "lucide-react";

type Product = Readonly<{ id: string; code: string; name: string; status: string }>;
type Rule = {
  kind: "CANCELLATION" | "NO_SHOW";
  minimumHoursBeforeService: number;
  chargeKind: "NONE" | "PERCENTAGE" | "FIXED_USD" | "FULL";
  chargeValue: string;
  adultFeeUsd?: string | null;
  childFeeUsd?: string | null;
  infantFeeUsd?: string | null;
};

const inputClass = "h-9 w-full rounded-lg border border-input bg-background px-3 text-xs";
const readData = readApiData;

// Read responses also contain persistence metadata. Only send editable fields.
const editableRule = (rule: Rule): Rule => ({
  kind: rule.kind, minimumHoursBeforeService: rule.minimumHoursBeforeService,
  chargeKind: rule.chargeKind, chargeValue: rule.chargeValue,
  adultFeeUsd: rule.adultFeeUsd ?? null, childFeeUsd: rule.childFeeUsd ?? null, infantFeeUsd: rule.infantFeeUsd ?? null,
});

export function ProductExceptionRuleManagement({
  initialProductId,
  hideProductSelect = false,
  embedded = false,
  onDirtyChange,
  onSaved,
  onBusyChange,
}: Readonly<{
  initialProductId?: string | undefined;
  hideProductSelect?: boolean | undefined;
  embedded?: boolean | undefined;
  onDirtyChange?: ((dirty: boolean) => void) | undefined;
  onSaved?: (() => void) | undefined;
  onBusyChange?: ((busy: boolean) => void) | undefined;
}> = {}) {
  const translateUi = useT();
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [productId, setProductId] = useState(initialProductId ?? "");
  const [loadedId, setLoadedId] = useState("");
  const [rules, setRules] = useState<Rule[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);

  useEffect(() => {
    let active = true;
    fetch(
      `/api/platform/catalog/products/lookup${
        initialProductId ? `?productId=${encodeURIComponent(initialProductId)}` : ""
      }`,
      { cache: "no-store" }
    )
      .then(readData<readonly Product[]>)
      .then((rows) => {
        if (active) {
          setProducts(rows);
          setProductId((cur) => initialProductId || cur || rows[0]?.id || "");
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, "Unable to load products."));
      });
    return () => {
      active = false;
    };
  }, [initialProductId]);

  useEffect(() => {
    if (!productId) return;
    let active = true;
    setRules([]);
    setError(null);
    setNotice(null);
    fetch(
      `/api/platform/catalog/products/${encodeURIComponent(productId)}/exception-rules`,
      { cache: "no-store" }
    )
      .then(readData<readonly Rule[]>)
      .then((rows) => {
        if (active) {
          setRules(rows.filter(rule => rule.kind === "CANCELLATION").map(editableRule));
          setLoadedId(productId);
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            requestErrorMessage(cause, "Unable to load exception rules.")
          );
      });
    return () => {
      active = false;
    };
  }, [productId]);

  const update = (index: number, values: Partial<Rule>) => {
    setRules((current) =>
      current.map((item, at) => (at === index ? { ...item, ...values } : item))
    );
    onDirtyChange?.(true);
  };

  const hasCancellation = rules.some((rule) => rule.kind === "CANCELLATION");
  const hasZeroHourCancellation = rules.some(
    (rule) => rule.kind === "CANCELLATION" && rule.minimumHoursBeforeService === 0
  );
  const isMissingZeroHour = hasCancellation && !hasZeroHourCancellation;

  function addZeroHourRule() {
    setRules((current) => [
      ...current,
      {
        kind: "CANCELLATION",
        minimumHoursBeforeService: 0,
        chargeKind: "FULL",
        chargeValue: "0.00",
      },
    ]);
    onDirtyChange?.(true);
  }

  function addCancellationWindow() {
    const hasZero = rules.some((r) => r.kind === "CANCELLATION" && r.minimumHoursBeforeService === 0);
    if (!hasZero) {
      addZeroHourRule();
      return;
    }
    const existingHours = rules.filter((r) => r.kind === "CANCELLATION").map((r) => r.minimumHoursBeforeService);
    let nextHours = 24;
    while (existingHours.includes(nextHours)) {
      nextHours += 24;
    }
    setRules((current) => [
      ...current,
      {
        kind: "CANCELLATION",
        minimumHoursBeforeService: nextHours,
        chargeKind: "PERCENTAGE",
        chargeValue: "50.00",
      },
    ]);
    onDirtyChange?.(true);
  }

  async function save(): Promise<boolean> {
    if (!productId) return true;
    const form = document.getElementById("product-exception-rules-form") as HTMLFormElement | null;
    if (form && !form.reportValidity()) return false;
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    setNotice(null);

    if (rules.some((rule) => rule.kind === "CANCELLATION") && !rules.some((rule) => rule.kind === "CANCELLATION" && rule.minimumHoursBeforeService === 0)) {
      const message = translateUi("A 0-hour cancellation window is required. Please add and configure the 0-hour rule before saving.");
      toast.error(message);
      setBusy(false);
      onBusyChange?.(false);
      return false;
    }
    const rulesToSave = rules;

    try {
      const saved = await fetch(
        `/api/platform/catalog/products/${encodeURIComponent(productId)}/exception-rules`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rules: rulesToSave.map(editableRule) }),
        }
      ).then(readData<readonly Rule[]>);
      setRules(saved.filter(rule => rule.kind === "CANCELLATION").map(editableRule));
      setHistoryRevision((revision) => revision + 1);
      const successMsg =
        "Rules saved for future confirmations. Existing confirmed bookings keep their frozen rules.";
      setNotice(successMsg);
      toast.success(translateUi(successMsg));
      onDirtyChange?.(false);
      await completeSavedCallback(() => onSaved?.());
      return true;
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to save exception rules.");
      toast.error(translateUi(msg));
      return false;
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <div className="space-y-4">
      {!hideProductSelect && (
        <Card className="shadow-xs">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" />
              <T source="Cancellation terms" />
            </CardTitle>
            <CardDescription className="text-xs">
              <T source="Charges use the confirmed B2B entitlement. Fixed charges are set in USD and converted using the booking’s frozen commercial rate. A booking keeps the rules present at confirmation." />
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-2">
            <label className="grid max-w-xl gap-1 text-xs font-semibold">
              <T source="Product" />
              <Select
                className={inputClass}
                value={productId}
                onChange={(event) => setProductId(event.target.value)}
              >
                {products.map((item) => (
                  <option key={item.id} value={item.id}>
                    {translateUi(item.name)} · {item.code}
                  </option>
                ))}
              </Select>
            </label>
          </CardContent>
        </Card>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/20 p-3 rounded-xl"
        >
          <AlertCircle className="size-4 shrink-0" />
          <p>{translateUi(String(error ?? ""))}</p>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 p-3 rounded-xl"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <p>{translateUi(String(notice ?? ""))}</p>
        </div>
      )}

      {loadedId === productId && (
        <div className="space-y-4">
          <form
            id="product-exception-rules-form"
            ref={(node) => {
              if (node) {
                (node as unknown as { __submitAsync: () => Promise<boolean> }).__submitAsync = () => save();
              }
            }}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            className="space-y-4"
          >
            {/* Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShieldCheck className="size-4 text-primary" />
                  <T source="Cancellation & penalty rules" />
                  <Badge variant="outline" className="text-xs font-medium ml-1">
                    {rules.length}
                  </Badge>
                </h4>
                <p className="text-xs text-muted-foreground mt-0.5">
                  <T source="Cancellation at least 24h prior is free by default. Add cutoff tiers for cancellation fees below." />
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button permission="tours.edit"
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || rules.length >= 30}
                  onClick={addCancellationWindow}
                  className="text-xs h-8 font-semibold gap-1.5"
                >
                  <Plus className="size-3.5" />
                  <T source="Add cancellation window" />
                </Button>

              </div>
            </div>

          {/* Alert if 0h fallback rule is missing */}
          {isMissingZeroHour && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                <div>
                  <p className="font-bold text-amber-950 dark:text-amber-100">
                    <T source="Zero-hour fallback cancellation rule required" />
                  </p>
                  <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                    <T source="Cancellation policies require a 0-hour rule to define the fee when a guest cancels right before the tour time slot." />
                  </p>
                </div>
              </div>
              <Button permission="tours.edit"
                type="button"
                size="sm"
                onClick={addZeroHourRule}
                className="h-8 gap-1.5 text-xs font-semibold shrink-0 bg-amber-600 hover:bg-amber-700 text-white"
              >
                <Plus className="size-3.5" />
                <T source="Add 0h fallback rule" />
              </Button>
            </div>
          )}

          {/* Rules List */}
          {rules.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-6 text-center space-y-2">
              <div className="size-10 rounded-xl bg-muted grid place-items-center mx-auto text-muted-foreground">
                <Clock className="size-5" />
              </div>
              <p className="text-xs font-semibold text-foreground">
                <T source="No cancellation policy configured: cancellations have no fee by default." />
              </p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                <T source="Add cutoff windows for late cancellation fees and tour time slot day cancellations." />
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {rules.map((rule, index) => {
                const isNoShow = rule.kind === "NO_SHOW";
                return (
                  <div
                    key={`${rule.kind}-${index}`}
                    className="rounded-xl border border-border bg-card p-4 space-y-3.5 shadow-2xs transition hover:border-primary/30"
                  >
                    {/* Rule Top Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={isNoShow ? "destructive" : "default"}
                          className="text-[11px] font-bold uppercase gap-1"
                        >
                          {isNoShow ? (
                            <UserX className="size-3" />
                          ) : (
                            <Clock className="size-3" />
                          )}
                          {isNoShow ? translateUi("Cancellation") : translateUi("Cancellation")}
                        </Badge>
                        <span className="text-xs font-semibold text-muted-foreground">
                          {isNoShow
                            ? translateUi("Applies when traveler fails to arrive")
                            : rule.minimumHoursBeforeService === 0
                              ? translateUi("0h Fallback window (up to tour time slot)")
                              : translateUi("Cutoff: {hours}h before the tour time slot", {
                                  hours: String(rule.minimumHoursBeforeService),
                                })}
                        </span>
                        {rule.kind === "CANCELLATION" && rule.minimumHoursBeforeService === 0 && (
                          <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            <T source="Required fallback" />
                          </span>
                        )}
                      </div>

                      <Button permission="tours.edit"
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setRules((current) => current.filter((_, at) => at !== index));
                          onDirtyChange?.(true);
                        }}
                        className="text-destructive hover:bg-destructive/10 text-xs h-7 px-2 gap-1"
                      >
                        <Trash2 className="size-3.5" />
                        <T source="Remove rule" />
                      </Button>
                    </div>

                    {/* Rule Inputs */}
                    <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4 items-end">
                      <label className="grid gap-1 text-xs font-semibold">
                        <span className="text-foreground"><T source="Type" /></span>
                        <Select
                          className={inputClass}
                          value={rule.kind}
                          onChange={(event) =>
                            update(index, {
                              kind: event.target.value as Rule["kind"],
                              minimumHoursBeforeService:
                                event.target.value === "NO_SHOW"
                                  ? 0
                                  : rule.minimumHoursBeforeService,
                            })
                          }
                          disabled={busy}
                        >
                          <option value="CANCELLATION">{translateUi("Cancellation")}</option>

                        </Select>
                      </label>

                      <label className="grid gap-1 text-xs font-semibold">
                        <span className="text-foreground">
                          <T source="At least hours before service" />
                        </span>
                        <NumericDraftInput
                          min={0}
                          max={87600}
                          value={rule.minimumHoursBeforeService}
                          onValueChange={(value) =>
                            update(index, { minimumHoursBeforeService: value })
                          }
                          disabled={busy || isNoShow}
                          className="h-9 text-xs"
                        />
                      </label>

                      <label className="grid gap-1 text-xs font-semibold">
                        <span className="text-foreground"><T source="Charge" /></span>
                        <Select
                          className={inputClass}
                          value={rule.chargeKind}
                          onChange={(event) =>
                            update(index, {
                              chargeKind: event.target.value as Rule["chargeKind"],
                              chargeValue: "0.00",
                            })
                          }
                          disabled={busy}
                        >
                          <option value="NONE">{translateUi("No fee")}</option>
                          <option value="PERCENTAGE">{translateUi("Percentage")}</option>
                          <option value="FIXED_USD">{translateUi("Fixed USD")}</option>
                          <option value="FULL">{translateUi("Full B2B amount")}</option>
                        </Select>
                      </label>

                      <label className="grid gap-1 text-xs font-semibold">
                        <span className="text-foreground">
                          {rule.chargeKind === "PERCENTAGE" ? (
                            <T source="Percent" />
                          ) : (
                            <T source="USD amount" />
                          )}
                        </span>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                            {rule.chargeKind === "PERCENTAGE" ? "%" : "$"}
                          </span>
                          <Input
                            inputMode="decimal"
                            value={rule.chargeValue}
                            onChange={(event) => update(index, { chargeValue: event.target.value })}
                            disabled={busy || rule.chargeKind === "NONE" || rule.chargeKind === "FULL"}
                            className="pl-7 h-9 text-xs font-semibold"
                          />
                        </div>
                      </label>
                    </div>

                    {/* Fixed USD Tier Breakdown */}
                    {rule.chargeKind === "FIXED_USD" && (
                      <div className="rounded-lg border border-border/80 bg-muted/30 p-3 space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground">
                          <T source="Fixed passenger cancellation fees (Optional per age category)" />
                        </p>
                        <div className="grid gap-2.5 sm:grid-cols-3">
                          {(["adultFeeUsd", "childFeeUsd", "infantFeeUsd"] as const).map(
                            (key, at) => (
                              <label key={key} className="grid gap-1 text-xs font-medium">
                                <span>
                                  {translateUi(
                                    ["Adult fee USD", "Child fee USD", "Infant fee USD"][at]!
                                  )}
                                </span>
                                <div className="relative">
                                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                                    $
                                  </span>
                                  <Input
                                    inputMode="decimal"
                                    value={rule[key] ?? ""}
                                    placeholder={rule.chargeValue}
                                    disabled={busy}
                                    onChange={(event) =>
                                      update(index, { [key]: event.target.value || null })
                                    }
                                    className="pl-7 h-9 text-xs"
                                  />
                                </div>
                              </label>
                            )
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

            {/* Save Bar */}
            {!embedded && (
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button permission="tours.edit"
                  type="submit"
                  disabled={busy}
                  className="text-xs h-9 font-semibold gap-1.5"
                >
                  {busy ? (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  {busy ? <T source="Saving…" /> : <T source="Save rules" />}
                </Button>
              </div>
            )}
          </form>

          {/* Collapsible Revision History */}
          <details className="group rounded-xl border border-border bg-card p-3 shadow-2xs">
            <summary className="flex cursor-pointer items-center justify-between text-xs font-semibold text-muted-foreground hover:text-foreground select-none">
              <span className="flex items-center gap-2">
                <History className="size-3.5 text-primary" />
                <T source="Policy revision history" />
              </span>
              <ChevronDown className="size-3.5 transition group-open:rotate-180" />
            </summary>
            <div className="pt-3 text-xs text-muted-foreground space-y-2">
              <p className="text-[11px] leading-relaxed">
                <T source="Each saved rule set is retained for audit. Confirmed bookings keep their own frozen copy." />
              </p>
              <PagedHistory<{ id: string; createdAt: string; rules: readonly Rule[] }>
                key={`${productId}:${historyRevision}`}
                endpoint={`/api/platform/catalog/products/${encodeURIComponent(
                  productId
                )}/exception-rules/history`}
                renderItem={(revision) => (
                  <div
                    key={revision.id}
                    className="flex items-center justify-between border-b border-border/60 py-2 text-xs text-foreground"
                  >
                    <span>{uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(revision.createdAt))}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {revision.rules.length} <T source="rules" />
                    </Badge>
                  </div>
                )}
              />
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
