"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { T, useT } from "@/components/localization-provider";
import { cancellationFeeError } from "@/lib/booking-cancellation-fee";
import { CancellationFinancialStrip } from "./cancellation-financial-strip";
import { cn } from "@/lib/utils";
import {
  ShieldCheck,
  Percent,
  CircleDollarSign,
  Users,
  Tags,
  AlertCircle,
  LoaderCircle,
  Sparkles,
} from "lucide-react";

export type FeeMode =
  | "POLICY"
  | "FREE"
  | "FIXED"
  | "PERCENTAGE"
  | "FULL"
  | "CUSTOM"
  | "REDUCTION"
  | "AGE_FEES";

export type CancellationFeeControlsProps = {
  feeMode: FeeMode;
  onChangeFeeMode: (mode: FeeMode) => void;
  feeValue: string;
  onChangeFeeValue: (val: string) => void;
  ageFees: { adultFeeUsd: string; childFeeUsd: string; infantFeeUsd: string };
  onChangeAgeFees: (fees: { adultFeeUsd: string; childFeeUsd: string; infantFeeUsd: string }) => void;
  entitlement: number;
  policyFee: number;
  currencyCode: string;
  travelerCounts?: { adultCount: number; childCount: number; infantCount: number } | undefined;
  previousApprovedFee?: number | null | undefined;
  reviewedFee?: string | null | undefined;
  reviewError?: string | null | undefined;
  isReviewLoading?: boolean | undefined;
  disabled?: boolean | undefined;
  selectAriaLabel?: string | undefined;
  inputAriaLabel?: string | undefined;
};

export function CancellationFeeControls({
  feeMode,
  onChangeFeeMode,
  feeValue,
  onChangeFeeValue,
  ageFees,
  onChangeAgeFees,
  entitlement,
  policyFee,
  currencyCode,
  travelerCounts,
  previousApprovedFee,
  reviewedFee = null,
  reviewError = null,
  isReviewLoading = false,
  disabled = false,
  selectAriaLabel,
  inputAriaLabel,
}: CancellationFeeControlsProps) {
  const t = useT();
  const inputId = useId();

  const totalTravelers = travelerCounts
    ? travelerCounts.adultCount + travelerCounts.childCount + travelerCounts.infantCount
    : 1;

  const inputError = cancellationFeeError(
    { mode: feeMode, value: feeValue, ...ageFees },
    { entitlement, policyFee, travelerCount: totalTravelers }
  );
  const calculatedFee = !inputError && reviewedFee !== null && /^\d+\.\d{2}$/.test(reviewedFee) ? Number(reviewedFee) : null;
  const netRefund = Math.max(0, entitlement - (calculatedFee ?? 0));
  const diffFromPolicy = (calculatedFee ?? 0) - policyFee;
  const diffFromPrevious = previousApprovedFee != null ? (calculatedFee ?? 0) - previousApprovedFee : null;

  // Modern metadata explaining every single option clearly
  const modeMetadata: Record<
    FeeMode,
    {
      title: string;
      description: string;
      actionGuide: string;
      icon: typeof Percent;
      inputPlaceholder?: string;
      inputLabel?: string;
      suffix?: string;
    }
  > = {
    POLICY: {
      title: t("Standard tour policy (Automatic)"),
      description: t(
        "Automatically calculates the fee according to the tour's policy rules and tour time slot timing."
      ),
      actionGuide: t("Automatic calculation. No manual input required."),
      icon: ShieldCheck,
    },
    FREE: {
      title: t("Waive cancellation fee"),
      description: t(
        "Sets the cancellation fee to zero. Any refund or balance adjustment depends on recorded funding and collections."
      ),
      actionGuide: t("No fee will be charged to the partner or guest."),
      icon: Sparkles,
    },
    PERCENTAGE: {
      title: t("Percentage of tour price (%)"),
      description: t(
        "Charges a percentage of the cancelled tour value. Funding and collections determine any refund or balance adjustment."
      ),
      actionGuide: t("Enter a percentage (0% to 100%), or click one of the quick presets below."),
      icon: Percent,
      inputLabel: t("Fee percentage (%)"),
      inputPlaceholder: "25",
      suffix: "%",
    },
    CUSTOM: {
      title: t("Fixed total amount"),
      description: t(
        "Sets a fixed lump-sum cancellation fee for the whole cancellation, regardless of guest count."
      ),
      actionGuide: t("Enter the total amount in the booking settlement currency."),
      icon: CircleDollarSign,
      inputLabel: `${t("Fee value")} (${currencyCode})`,
      inputPlaceholder: "0.00",
      suffix: currencyCode,
    },
    FIXED: {
      title: t("Fixed fee per traveler"),
      description: t(
        "Charges a fixed settlement-currency amount for each cancelled traveler."
      ),
      actionGuide: t("Enter the fee per person. Total fee is automatically multiplied by travelers."),
      icon: Users,
      inputLabel: `${t("Fee value")} (${currencyCode} / person)`,
      inputPlaceholder: "0.00",
      suffix: `${currencyCode}/person`,
    },
    FULL: {
      title: t("Charge full cancelled tour value"),
      description: t(
        "Charges the full cancelled tour value. Actual payments and collections remain separate financial records."
      ),
      actionGuide: t("Review the resulting fee and settle any funding or collection adjustment separately."),
      icon: AlertCircle,
    },
    REDUCTION: {
      title: t("Discount off policy fee"),
      description: t(
        "Reduces the standard policy fee by a specific discount amount."
      ),
      actionGuide: t("Enter the discount amount to subtract from the standard policy fee."),
      icon: Tags,
      inputLabel: `${t("Fee value")} (${currencyCode} discount)`,
      inputPlaceholder: "0.00",
      suffix: currencyCode,
    },
    AGE_FEES: {
      title: t("Custom fee by age group"),
      description: t(
        "Applies the entered USD fees by age, converted using the accepted booking exchange rate."
      ),
      actionGuide: t("Enter the specific USD fee for each traveler age band."),
      icon: Users,
    },
  };

  const currentMeta = modeMetadata[feeMode];
  const IconComponent = currentMeta.icon;

  const percentagePresets = ["10", "20", "25", "50", "75", "100"];

  return (
    <div className="space-y-3">
      {/* 1. Selector Row with grouped clean options */}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5 text-xs font-semibold">
          <span className="text-muted-foreground flex items-center justify-between">
            <span>
              <T source="Cancellation fee method" />
            </span>
            <span className="text-[11px] font-mono font-normal text-muted-foreground">
              {currencyCode}
            </span>
          </span>
          <Select
            aria-label={selectAriaLabel ?? t("Cancellation fee")}
            value={feeMode}
            disabled={disabled}
            onChange={(event) => onChangeFeeMode(event.target.value as FeeMode)}
            className="h-10 text-xs rounded-xl font-medium"
          >
            <optgroup label={t("Standard Rules")}>
              <option value="POLICY">{t("Standard tour policy (Automatic)")}</option>
              <option value="FREE">{t("Waive cancellation fee")}</option>
              <option value="FULL">{t("Charge full cancelled tour value")}</option>
            </optgroup>
            <optgroup label={t("Custom Adjustments")}>
              <option value="PERCENTAGE">{t("Percentage of tour price (%)")}</option>
              <option value="CUSTOM">{t("Fixed total amount")}</option>
              <option value="FIXED">{t("Fixed fee per traveler")}</option>
              <option value="AGE_FEES">{t("Custom fee by age group")}</option>
              <option value="REDUCTION">{t("Discount off policy fee")}</option>
            </optgroup>
          </Select>
        </label>

        {/* Value Input (for modes that take a single number) */}
        {["FIXED", "PERCENTAGE", "CUSTOM", "REDUCTION"].includes(feeMode) && (
          <div className="space-y-1.5 text-xs font-semibold">
            <label htmlFor={inputId} className="text-muted-foreground block">
              {currentMeta.inputLabel ?? <T source="Fee value" />}
            </label>
            <div className="relative">
              <Input
                id={inputId}
                aria-label={inputAriaLabel ?? t("Fee value")}
                inputMode="decimal"
                value={feeValue}
                disabled={disabled}
                onChange={(event) => onChangeFeeValue(event.target.value)}
                className="h-10 text-xs rounded-xl font-mono pe-12"
                placeholder={currentMeta.inputPlaceholder ?? "0.00"}
              />
              {currentMeta.suffix && (
                <span className="absolute inset-y-0 end-3 flex items-center text-xs font-mono font-medium text-muted-foreground pointer-events-none">
                  {currentMeta.suffix}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Value Input (for Age Fees) */}
        {feeMode === "AGE_FEES" && (
          <div className="grid grid-cols-3 gap-1.5 sm:col-span-2">
            {(["adultFeeUsd", "childFeeUsd", "infantFeeUsd"] as const).map((key) => {
              const label =
                key === "adultFeeUsd"
                  ? t("Adult fee (USD)")
                  : key === "childFeeUsd"
                  ? t("Child fee (USD)")
                  : t("Infant fee (USD)");
              return (
                <label key={key} className="space-y-1 text-xs font-semibold">
                  <span className="text-muted-foreground text-[11px] truncate block">
                    {label}
                  </span>
                  <Input
                    inputMode="decimal"
                    aria-label={label}
                    value={ageFees[key]}
                    disabled={disabled}
                    onChange={(event) =>
                      onChangeAgeFees({ ...ageFees, [key]: event.target.value })
                    }
                    className="h-10 text-xs rounded-xl font-mono"
                    placeholder="0.00"
                  />
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Percentage Presets */}
      {feeMode === "PERCENTAGE" && !disabled && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[11px] font-medium text-muted-foreground me-1">
            <T source="Quick percentage:" />
          </span>
          {percentagePresets.map((pct) => (
            <button
              key={pct}
              type="button"
              disabled={disabled}
              onClick={() => onChangeFeeValue(pct)}
              className={cn(
                "h-6 px-2.5 rounded-lg text-xs font-mono font-semibold transition-all cursor-pointer border",
                feeValue === pct
                  ? "fp-selected-control border-primary shadow-2xs"
                  : "bg-muted/30 hover:bg-muted/70 text-muted-foreground hover:text-foreground border-border/60"
              )}
            >
              {pct}%
            </button>
          ))}
        </div>
      )}

      {/* 2. Explanatory Context Card (Clean, modern, explains what it does & what to do) */}
      <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 sm:p-3 text-xs space-y-1">
        <div className="flex items-center gap-2 font-semibold text-foreground">
          <IconComponent className="size-3.5 text-primary shrink-0" aria-hidden="true" />
          <span>{currentMeta.title}</span>
        </div>
        <p className="text-muted-foreground text-[11px] sm:text-xs leading-relaxed ps-5.5">
          {currentMeta.description}
        </p>
        <p className="text-[11px] text-primary/90 font-medium ps-5.5 pt-0.5">
          <span className="text-muted-foreground font-normal me-1"><T source="What to do:" /></span>
          {currentMeta.actionGuide}
        </p>
      </div>

      {inputError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive animate-in fade-in">
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{t(inputError)}</span>
        </div>
      )}

      {!inputError && !reviewError && calculatedFee === null && isReviewLoading && (
        <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground py-1">
          <LoaderCircle className="size-3.5 animate-spin text-primary" />
          <T source="Reviewing cancellation fee…" />
        </div>
      )}
      {calculatedFee !== null && <>
      {/* 3. LIVE PRICE PREVIEW BOX (Real-time calculation & breakdown) */}
      <div
        className="rounded-xl border border-primary/25 bg-primary/[0.04] p-3 space-y-2 shadow-2xs"
        aria-label={t("Live Price Preview")}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-[#d4af37]" aria-hidden="true" />
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <T source="Live Price Preview" />
            </span>
          </div>
          <span
            className={cn(
              "px-2 py-0.5 rounded-full text-[11px] font-semibold tracking-wide",
              feeMode === "FREE"
                ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
                : feeMode === "FULL"
                ? "bg-rose-500/15 text-rose-800 dark:text-rose-200"
                : "bg-primary/10 text-primary"
            )}
          >
            {feeMode === "POLICY"
              ? t("Policy")
              : feeMode === "FREE"
              ? t("Fee waived")
              : feeMode === "FULL"
              ? t("Full fee")
              : <T source={"{value0}"} values={{ value0: (currentMeta.title.split("(")[0]?.trim() || "") }} />}
          </span>
        </div>

        {/* Modern Financial Equation: Tour Value − Fee = Refund */}
        <CancellationFinancialStrip
          tourAmount={entitlement}
          feeAmount={calculatedFee}
          refundAmount={netRefund}
          currency={currencyCode}
          policyFee={policyFee}
          feeCustomInfo={feeMode !== "POLICY" ? `${calculatedFee.toFixed(2)} ${currencyCode} (${t(currentMeta.title.split("(")[0]?.trim() || feeMode)})` : null}
          tourSubtitle={travelerCounts ? `${(travelerCounts.adultCount ?? 0) + (travelerCounts.childCount ?? 0) + (travelerCounts.infantCount ?? 0)} travelers affected` : undefined}
          refundSubtitle={
            entitlement > 0
              ? netRefund === 0
                ? t("No refund (100% fee kept)")
                : netRefund === entitlement
                ? t("100% credited to partner ledger")
                : `${Math.round((netRefund / entitlement) * 100)}% credited to partner ledger`
              : undefined
          }
        />

        {/* Comparison Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground border-t border-border/40">
          <div className="flex items-center gap-1.5">
            <span><T source="Standard policy fee" />:</span>
            <bdi dir="ltr" className="font-mono font-semibold text-foreground">
              {policyFee.toFixed(2)} {currencyCode}
            </bdi>
            {feeMode !== "POLICY" && (
              <span
                className={cn(
                  "font-mono font-semibold text-[11px]",
                  diffFromPolicy < 0
                    ? "text-emerald-700 dark:text-emerald-300"
                    : diffFromPolicy > 0
                    ? "text-rose-700 dark:text-rose-300"
                    : "text-muted-foreground"
                )}
              >
                ({diffFromPolicy < 0 ? "-" : "+"}{Math.abs(diffFromPolicy).toFixed(2)} {currencyCode})
              </span>
            )}
          </div>

          {previousApprovedFee != null && (
            <div className="flex items-center gap-1.5">
              <span><T source="Previous approved fee" />:</span>
              <bdi dir="ltr" className="font-mono font-semibold text-foreground">
                {previousApprovedFee.toFixed(2)} {currencyCode}
              </bdi>
              {diffFromPrevious !== null && (
                <span
                  className={cn(
                    "font-mono font-semibold text-[11px]",
                    diffFromPrevious < 0
                      ? "text-emerald-700 dark:text-emerald-300"
                      : diffFromPrevious > 0
                      ? "text-rose-700 dark:text-rose-300"
                      : "text-muted-foreground"
                  )}
                >
                  ({diffFromPrevious < 0 ? "-" : "+"}{Math.abs(diffFromPrevious).toFixed(2)} {currencyCode})
                </span>
              )}
            </div>
          )}
        </div>

      </div>
      </>}
    </div>
  );
}
