"use client";
import { T, useT } from "./localization-provider";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { AlertCircle, Baby, Check, CheckCircle2, Info, Layers, Package, Smile, Sparkles, User, UserCheck, Users } from "lucide-react";
import { cn } from "@/lib/utils";

function ExtraQuantityInput({ value, onValueChange, ...props }: Omit<ComponentProps<typeof Input>, "value" | "onChange"> & {
  value: number | undefined; onValueChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value ?? ""));
  const lastEmitted = useRef(value);
  useEffect(() => { if (value !== lastEmitted.current) { setDraft(String(value ?? "")); lastEmitted.current = value; } }, [value]);
  return <Input {...props} value={draft} onChange={event => {
    setDraft(event.target.value); const quantity = Number(event.target.value); lastEmitted.current = quantity; onValueChange(quantity);
  }} />;
}

export type ExtraPassengerCounts = { adultCount: number; childCount: number; infantCount: number };
export type ExtraPassengerQuantities = Record<string, ExtraPassengerCounts>;
export const extraAgeTypes = [
  { unit: "ADULT", key: "adultCount", eligibility: "eligibleAdults", label: "Adults" },
  { unit: "CHILD", key: "childCount", eligibility: "eligibleChildren", label: "Children" },
  { unit: "INFANT", key: "infantCount", eligibility: "eligibleInfants", label: "Infants" },
] as const;
export const extraPricingHints = {
  PER_BOOKING: "One fixed charge for the whole booking, regardless of guest count.",
  PER_PASSENGER: "Choose how many adults, children, and infants receive the service. Each uses its age price.",
  PER_UNIT: "Charge for the number of units selected, such as equipment or vehicles.",
} as const;
export type ExtraServiceChoice = { id: string; label: string; description?: string | null; extraPricingUnit?: string | null;
  minQuantity?: number; maxQuantity?: number; eligibleAdults?: boolean; eligibleChildren?: boolean; eligibleInfants?: boolean;
  prices?: readonly { amount: string; unit: string }[] };
export type ExtraServiceQuoteLine = { choiceId?: string; chargeUnit?: string; label: string; quantity?: number; amountUsd?: string;
  totalUsd: string; totalSettlementAmount?: string; settlementCurrencyCode?: string };

export type ExtraServiceKind = "PER_PASSENGER" | "ALL_GUESTS" | "FLAT_BOOKING" | "PER_UNIT";

export function getExtraServiceKind(choice: ExtraServiceChoice): ExtraServiceKind {
  if (choice.extraPricingUnit === "PER_UNIT") return "PER_UNIT";
  if (choice.extraPricingUnit === "PER_PASSENGER") return "PER_PASSENGER";
  const hasMultipleAgePrices = Boolean(
    choice.prices &&
    choice.prices.some(p => ["ADULT", "CHILD", "INFANT", "PERSON"].includes(p.unit)) &&
    choice.prices.length > 1
  );
  if (hasMultipleAgePrices) return "ALL_GUESTS";
  return "FLAT_BOOKING";
}

const zero = (): ExtraPassengerCounts => ({ adultCount: 0, childCount: 0, infantCount: 0 });
export function resolvedExtraParticipants(choice: ExtraServiceChoice, counts: ExtraPassengerCounts, quantities: ExtraPassengerQuantities | null): ExtraPassengerCounts {
  return quantities === null ? Object.fromEntries(extraAgeTypes.map(age => [age.key, choice[age.eligibility] ? counts[age.key] : 0])) as ExtraPassengerCounts : quantities[choice.id] ?? zero();
}

export function ExtraServiceSelection({ choices, selectedIds, quantities, passengerQuantities = null, counts = zero(), consumedIds = [], onChange, disabled, lines = [], hideHeader = false }: {
  choices: readonly ExtraServiceChoice[]; selectedIds: readonly string[]; quantities: Readonly<Record<string, number>>;
  passengerQuantities?: ExtraPassengerQuantities | null; counts?: ExtraPassengerCounts; consumedIds?: readonly string[];
  onChange: (ids: string[], quantities: Record<string, number>, participants: ExtraPassengerQuantities) => void;
  disabled?: boolean; lines?: readonly ExtraServiceQuoteLine[];
  hideHeader?: boolean;
}) {
  const t = useT();
  if (!choices.length) return null;
  const resolved = () => Object.fromEntries(choices.filter(c => c.extraPricingUnit === "PER_PASSENGER" && selectedIds.includes(c.id))
    .map(c => [c.id, resolvedExtraParticipants(c, counts, passengerQuantities)]));

  return (
    <fieldset
      className={cn(
        "min-w-0",
        hideHeader
          ? "space-y-3 border-0 p-0 shadow-none bg-transparent"
          : "rounded-xl border border-border bg-card p-4 space-y-4 shadow-2xs"
      )}
      data-testid="extra-service-selection"
    >
      {!hideHeader && (
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <legend className="font-semibold text-sm text-foreground">
              <T source="Extra Services (Add-ons)" />
            </legend>
          </div>
          <span className="rounded-full bg-muted border border-border/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            <T source="Optional" />
          </span>
        </div>
      )}

      <div className="flex flex-col gap-3">
        {choices.map(choice => {
          const selected = selectedIds.includes(choice.id);
          const consumed = consumedIds.includes(choice.id);
          const locked = disabled || consumed;
          const quote = lines.filter(line => line.choiceId === choice.id);
          const participants = resolvedExtraParticipants(choice, counts, passengerQuantities);
          const passenger = choice.extraPricingUnit === "PER_PASSENGER";
          const kind = getExtraServiceKind(choice);
          const hasAgePrices = Boolean(kind === "PER_PASSENGER" || kind === "ALL_GUESTS");
          const invalidCounts = passenger && extraAgeTypes.some(age => participants[age.key] > counts[age.key] || participants[age.key] < 0 || !Number.isInteger(participants[age.key]));
          const total = quote.reduce((sum, line) => sum + Math.round(Number(line.totalSettlementAmount ?? line.totalUsd) * 100), 0) / 100;

          return (
            <div
              key={choice.id}
              className={cn(
                "rounded-2xl border transition-all duration-200 min-w-0 overflow-hidden",
                selected
                  ? "border-primary/60 bg-primary/[0.03] ring-1 ring-primary/20 shadow-xs"
                  : "border-border/80 bg-card hover:border-border hover:shadow-2xs"
              )}
            >
              <div className="p-3.5 sm:p-4 space-y-3">
                {/* Header: Checkbox + Title + Kind Badge + Description */}
                <div className="flex items-start justify-between gap-3">
                  <label className="flex items-start gap-3 cursor-pointer select-none min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={selected}
                      disabled={locked}
                      className="mt-0.5 size-4 rounded-md shrink-0 accent-primary cursor-pointer text-primary focus:ring-primary/30"
                      onChange={event => {
                        const ids = event.target.checked ? [...new Set([...selectedIds, choice.id])] : selectedIds.filter(id => id !== choice.id);
                        const next = { ...quantities }, nextPassengers = resolved();
                        if (event.target.checked && choice.extraPricingUnit === "PER_UNIT") next[choice.id] = choice.minQuantity ?? 1; else delete next[choice.id];
                        if (event.target.checked && passenger) nextPassengers[choice.id] = zero(); else delete nextPassengers[choice.id];
                        onChange(ids, next, nextPassengers);
                      }}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="font-bold text-sm text-foreground leading-snug">
                          {t(choice.label)}
                        </span>

                        {/* Distinct Extra-Service Type Badge */}
                        {kind === "PER_PASSENGER" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 px-2 py-0.5 text-[10px] font-semibold shrink-0">
                            <Users className="size-3" />
                            <T source="Per Traveler" />
                          </span>
                        )}
                        {kind === "ALL_GUESTS" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold shrink-0">
                            <UserCheck className="size-3" />
                            <T source="All Travelers" />
                          </span>
                        )}
                        {kind === "FLAT_BOOKING" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20 px-2 py-0.5 text-[10px] font-semibold shrink-0">
                            <Layers className="size-3" />
                            <T source="Whole Booking" />
                          </span>
                        )}
                        {kind === "PER_UNIT" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20 px-2 py-0.5 text-[10px] font-semibold shrink-0">
                            <Package className="size-3" />
                            <T source="Per Unit" />
                          </span>
                        )}

                        {selected && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-full shrink-0">
                            <Check className="size-2.5 stroke-[2.5]" />
                            <T source="Selected" />
                          </span>
                        )}
                      </div>

                      {choice.description && (
                        <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                          {t(choice.description)}
                        </p>
                      )}

                      {/* Clear, simple explanation of the service type */}
                      <p className="text-[11px] text-foreground/80 dark:text-foreground/80 flex items-center gap-1 font-medium pt-0.5">
                        <Info className="size-3 text-primary shrink-0" />
                        {kind === "PER_PASSENGER" && <T source="Choose how many guests receive this service" />}
                        {kind === "ALL_GUESTS" && <T source="Applies automatically to all guests on this booking" />}
                        {kind === "FLAT_BOOKING" && <T source="One fixed price for the entire booking" />}
                        {kind === "PER_UNIT" && <T source="Charge for equipment or item count" />}
                      </p>
                    </div>
                  </label>

                  {/* Right side Price for flat or per-unit */}
                  {!hasAgePrices && (
                    <div className="text-end shrink-0 select-none">
                      <span className="text-sm font-bold text-foreground tabular-nums block">
                        {choice.prices?.[0]?.amount ?? "—"} <span className="text-xs font-normal text-muted-foreground">{t("USD")}</span>
                      </span>
                      <span className="text-[10px] text-muted-foreground block">
                        {t(choice.extraPricingUnit === "PER_BOOKING" ? "per booking" : "per unit")}
                      </span>
                    </div>
                  )}
                </div>

                {/* Age prices pills across the bottom of the card when not selected or preview */}
                {hasAgePrices && (
                  <div className="pt-2 border-t border-border/40 flex flex-wrap items-center gap-1.5">
                    {extraAgeTypes.filter(age => choice[age.eligibility]).map(age => {
                      const rate = choice.prices?.find(p => p.unit === age.unit)?.amount ?? choice.prices?.find(p => p.unit === "PERSON")?.amount ?? "—";
                      return (
                        <span
                          key={age.unit}
                          className="inline-flex items-center gap-1 rounded-md bg-muted/60 border border-border/50 px-2 py-0.5 text-[11px] text-foreground font-medium"
                        >
                          <span className="text-muted-foreground text-[10px]">{t(age.label)}:</span>
                          <span className="font-semibold tabular-nums">{rate} {t("USD")}</span>
                        </span>
                      );
                    })}
                    {kind === "ALL_GUESTS" && (
                      <span className="text-[10px] text-muted-foreground font-medium">· <T source="applies to all guests" /></span>
                    )}
                  </div>
                )}

                {/* Age-priced per-booking summary when selected */}
                {selected && kind === "ALL_GUESTS" && (
                  <div className="pt-2.5 border-t border-border/50 space-y-1.5 animate-in fade-in-50 duration-200">
                    <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                      <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <T source="Applied automatically to all {count} guests on this booking:" values={{ count: (choice.eligibleAdults ? counts.adultCount : 0) + (choice.eligibleChildren ? counts.childCount : 0) + (choice.eligibleInfants ? counts.infantCount : 0) }} />
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {choice.eligibleAdults && counts.adultCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-muted/80 border border-border/50 px-2 py-0.5 text-[11px] font-medium text-foreground">
                          <span className="font-semibold">{counts.adultCount}</span> <T source="Adults" /> × {choice.prices?.find(p => p.unit === "ADULT")?.amount ?? choice.prices?.find(p => p.unit === "PERSON")?.amount ?? "—"} <T source="USD" />
                        </span>
                      )}
                      {choice.eligibleChildren && counts.childCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-muted/80 border border-border/50 px-2 py-0.5 text-[11px] font-medium text-foreground">
                          <span className="font-semibold">{counts.childCount}</span> <T source="Children" /> × {choice.prices?.find(p => p.unit === "CHILD")?.amount ?? choice.prices?.find(p => p.unit === "PERSON")?.amount ?? "—"} <T source="USD" />
                        </span>
                      )}
                      {choice.eligibleInfants && counts.infantCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-muted/80 border border-border/50 px-2 py-0.5 text-[11px] font-medium text-foreground">
                          <span className="font-semibold">{counts.infantCount}</span> <T source="Infants" /> × {choice.prices?.find(p => p.unit === "INFANT")?.amount ?? choice.prices?.find(p => p.unit === "PERSON")?.amount ?? "—"} <T source="USD" />
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Steppers & Quantity controls when selected */}
                {selected && passenger && (
                  <div className="pt-2.5 border-t border-border/50 space-y-2 animate-in fade-in-50 duration-200">
                    <p className="text-xs font-semibold text-foreground flex items-center justify-between">
                      <span><T source="Assign travelers for this service:" /></span>
                      <span className="text-[11px] font-normal text-muted-foreground">
                        <T source="Booking total: {adults} Adults, {children} Children" values={{ adults: counts.adultCount, children: counts.childCount }} />
                      </span>
                    </p>
                    <div className="space-y-1.5">
                      {extraAgeTypes.map(age => {
                        const eligible = Boolean(choice[age.eligibility]);
                        const count = participants[age.key];
                        const limit = counts[age.key];
                        const rate = choice.prices?.find(p => p.unit === age.unit)?.amount ?? choice.prices?.find(p => p.unit === "PERSON")?.amount;
                        const update = (value: number) => onChange([...selectedIds], { ...quantities }, { ...resolved(), [choice.id]: { ...participants, [age.key]: value } });
                        const isZero = count === 0;
                        const isDisabled = locked || !eligible || (!limit && isZero);

                        return (
                          <div
                            key={age.unit}
                            className={cn(
                              "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-all",
                              !eligible || !limit
                                ? "opacity-50 bg-muted/30 border-dashed border-border/60"
                                : count > 0
                                  ? "border-primary/40 bg-primary/[0.04] shadow-2xs"
                                  : "border-border/70 bg-card hover:border-border"
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className={cn(
                                "grid size-7 place-items-center rounded-lg shrink-0",
                                count > 0 ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                              )}>
                                {age.unit === "ADULT" ? (
                                  <User className="size-3.5" />
                                ) : age.unit === "CHILD" ? (
                                  <Smile className="size-3.5" />
                                ) : (
                                  <Baby className="size-3.5" />
                                )}
                              </div>
                              <div className="min-w-0 text-xs">
                                <p className="font-semibold text-foreground truncate">{t(age.label)}</p>
                                <p className="text-[11px] text-muted-foreground truncate">
                                  {eligible
                                    ? t("{amount} USD each · up to {count}", { amount: rate ?? "—", count: limit })
                                    : t("Not available for this age")}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0" dir="ltr">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="size-7 p-0 rounded-lg hover:border-primary active:scale-95 transition-all cursor-pointer disabled:opacity-30"
                                disabled={locked || !eligible || count <= 0}
                                aria-label={t("Decrease {age} for {service}", { age: t(age.label), service: t(choice.label) })}
                                onClick={() => update(Math.max(0, count - 1))}
                              >
                                −
                              </Button>
                              <ExtraQuantityInput
                                type="number"
                                inputMode="numeric"
                                min={0}
                                max={limit}
                                step={1}
                                value={count}
                                disabled={isDisabled}
                                aria-label={t("{age} for {service}", { age: t(age.label), service: t(choice.label) })}
                                className="h-7 w-11 rounded-lg px-0.5 text-center font-bold text-xs tabular-nums select-none border-border"
                                onValueChange={update}
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="size-7 p-0 rounded-lg hover:border-primary active:scale-95 transition-all cursor-pointer disabled:opacity-30"
                                disabled={locked || !eligible || count >= limit}
                                aria-label={t("Increase {age} for {service}", { age: t(age.label), service: t(choice.label) })}
                                onClick={() => update(Math.min(limit, count + 1))}
                              >
                                +
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {!consumed && invalidCounts && (
                      <p role="alert" className="text-xs text-destructive font-medium flex items-center gap-1.5 pt-1">
                        <AlertCircle className="size-3.5 shrink-0" />
                        <T source="Update extra-service quantities to fit the booking's guest counts." />
                      </p>
                    )}
                  </div>
                )}

                {/* PER_UNIT quantity input */}
                {selected && choice.extraPricingUnit === "PER_UNIT" && (
                  <div className="pt-2.5 border-t border-border/50 space-y-1.5 animate-in fade-in-50 duration-200">
                    <label className="block text-xs space-y-1">
                      <span className="font-semibold text-foreground">
                        <T source="Extra-service quantity: {name}" values={{ name: t(choice.label) }} />
                      </span>
                      <ExtraQuantityInput
                        type="number"
                        inputMode="numeric"
                        min={choice.minQuantity ?? 1}
                        max={choice.maxQuantity ?? 10000}
                        step={1}
                        required
                        value={quantities[choice.id]}
                        disabled={locked}
                        className="h-8 w-24 rounded-lg text-center font-bold text-xs tabular-nums"
                        onValueChange={quantity => onChange([...selectedIds], { ...quantities, [choice.id]: quantity }, resolved())}
                      />
                    </label>
                  </div>
                )}

                {consumed && (
                  <p className="mt-2 text-xs font-medium text-muted-foreground flex items-center gap-1">
                    <Check className="size-3.5 text-emerald-600" />
                    <T source="Consumed service: its accepted charge is protected." />
                  </p>
                )}
              </div>

              {/* Service Total footer if quote lines exist */}
              {selected && quote.length > 0 && (
                <div className="p-3.5 sm:p-4 pt-2.5 border-t border-border/60 text-xs bg-muted/20" data-testid={`extra-service-charge-${choice.id}`}>
                  {passenger && quote.map(line => (
                    <p key={line.chargeUnit ?? "PERSON"} className="text-muted-foreground text-[11px] mb-1 flex items-center justify-between">
                      <T
                        source="{count} {age} × {amount} USD"
                        values={{
                          count: line.quantity ?? 0,
                          age: t(extraAgeTypes.find(age => age.unit === line.chargeUnit)?.label ?? "guests"),
                          amount: line.amountUsd ?? "—"
                        }}
                      />
                    </p>
                  ))}
                  <div className="flex items-center justify-between gap-3 font-semibold text-foreground pt-1 border-t border-border/40">
                    <span className="text-muted-foreground text-xs"><T source="Service subtotal" /></span>
                    <span dir="ltr" className="tabular-nums font-mono text-primary font-bold text-sm">
                      {total.toFixed(2)} {t(quote[0]?.settlementCurrencyCode ?? "USD")}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Validate actual selectable metadata; malformed responses must not become an empty catalog. */
export function validateBookingOptionGroups(value: unknown): boolean {
  return Array.isArray(value) && value.every(group => group && typeof group.id === "string" && typeof group.label === "string" &&
    ["SINGLE", "MULTI"].includes(group.selectionMode) && typeof group.isRequired === "boolean" && Array.isArray(group.choices) &&
    group.choices.every((choice: ExtraServiceChoice) => choice && typeof choice.id === "string" && typeof choice.label === "string" &&
      Array.isArray(choice.prices) && choice.prices.every(price => typeof price.unit === "string" && /^\d+\.\d{2}$/.test(price.amount)) &&
      (!choice.extraPricingUnit || ["PER_BOOKING", "PER_PASSENGER", "PER_UNIT"].includes(choice.extraPricingUnit) &&
        typeof choice.eligibleAdults === "boolean" && typeof choice.eligibleChildren === "boolean" && typeof choice.eligibleInfants === "boolean" &&
        Number.isInteger(choice.minQuantity) && Number.isInteger(choice.maxQuantity) && choice.minQuantity! > 0 && choice.maxQuantity! >= choice.minQuantity!)));
}
