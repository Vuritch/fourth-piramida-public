"use client";

import { useState } from "react";
import { T, useT } from "@/components/localization-provider";
import { Input } from "@/components/ui/input";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { LookupPages } from "@/components/ui/lookup-pages";
import { Info, Search, Split, FileText } from "lucide-react";

export type BankEvidenceSelection = {
  paymentEvidenceId?: string;
  bankReceivedAmount?: string;
  separatePaymentNote?: string;
  reference?: string;
};

type Evidence = {
  id: string;
  reference: string;
  currencyCode: string;
  receivedAmount: string;
  allocations: { amount: string }[];
};

export function BankPaymentEvidenceFields({
  base,
  currency,
  reference,
  onChange,
}: {
  base: string;
  currency?: string | undefined;
  reference?: string | undefined;
  onChange?: (value: BankEvidenceSelection) => void;
}) {
  const t = useT();
  const [selection, setSelection] = useState<BankEvidenceSelection>({});
  const [search, setSearch] = useState("");

  const params = new URLSearchParams();
  if (currency) params.set("currency", currency);
  if (reference) params.set("reference", reference);

  const lookup = usePagedLookup<Evidence>(
    `${base}/payment-evidence?${params}`,
    search,
    selection.paymentEvidenceId ?? "",
    true,
    50,
    false
  );

  const options =
    lookup.selected && !lookup.items.some((o) => o.id === lookup.selected?.id)
      ? [lookup.selected, ...lookup.items]
      : lookup.items;

  function change(value: BankEvidenceSelection) {
    setSelection(value);
    onChange?.(value);
  }

  const isLinked = Boolean(selection.paymentEvidenceId);

  return (
    <div className="space-y-3.5 rounded-2xl border border-border/80 bg-background/60 p-3.5 text-xs shadow-2xs">
      {/* Header with Status Badge */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <Split className="size-3.5 text-primary" />
          <T source="Bank payment evidence and allocation" />
        </span>
        {isLinked ? (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
            <T source="Linked to Existing Evidence" />
          </span>
        ) : (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 flex items-center gap-1">
            <FileText className="size-3" />
            <T source="New Bank Receipt (Default)" />
          </span>
        )}
      </div>

      {/* Modern Friendly Info Tip */}
      <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-blue-500/[0.05] border border-blue-500/15 text-foreground">
        <Info className="size-3.5 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          <T source="One received payment can be split between Finance and Wallet. Select its existing evidence to allocate the remaining funds; the same money cannot be credited twice." />
        </p>
      </div>

      {/* Search if there are multiple records or active search */}
      {(options.length > 3 || search) && (
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">
            <T source="Search verified payments by reference" />
          </label>
          <div className="relative">
            <Search className="size-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("Filter by reference…")}
              className="h-8.5 ps-8 text-xs bg-background"
            />
          </div>
        </div>
      )}

      <LookupPages lookup={lookup} />

      {/* Select Evidence Dropdown */}
      <div className="space-y-1">
        <label className="text-[11px] font-semibold text-foreground flex items-center justify-between">
          <span><T source="Verified bank payment" /></span>
        </label>
        <select
          name="paymentEvidenceId"
          value={selection.paymentEvidenceId ?? ""}
          onChange={(e) =>
            change({
              paymentEvidenceId: e.target.value,
              reference: options.find((o) => o.id === e.target.value)?.reference ?? "",
            })
          }
          className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        >
          <option value="">{t("New bank receipt (Default — full receipt credited here)")}</option>
          {options
            .filter(
              (o) =>
                (!currency || o.currencyCode.trim() === currency) &&
                (!reference ||
                  o.reference.toLowerCase().replace(/\s/g, "") ===
                    reference.toLowerCase().replace(/\s/g, ""))
            )
            .map((o) => {
              const remaining =
                Number(o.receivedAmount) -
                o.allocations.reduce((n, a) => n + Number(a.amount), 0);
              return (
                <option key={o.id} value={o.id}>
                  {o.reference} · {remaining.toFixed(2)} / {o.receivedAmount} {o.currencyCode}
                </option>
              );
            })}
        </select>
      </div>

      {/* Optional Split Fields (Only when registering a new payment) */}
      {!selection.paymentEvidenceId && (
        <div className="space-y-3 pt-2 border-t border-border/60">
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-foreground">
                <T source="Total bank amount received before allocation" />
              </label>
              {currency && (
                <span className="font-mono text-[10px] text-muted-foreground uppercase">{currency}</span>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground">
              <T source="Leave blank to use this allocation amount. Enter a larger verified total only when splitting the actual receipt." />
            </p>
            <Input
              name="bankReceivedAmount"
              type="number"
              min="0.01"
              step="0.01"
              value={selection.bankReceivedAmount ?? ""}
              onChange={(e) => change({ ...selection, bankReceivedAmount: e.target.value })}
              placeholder={t("Leave blank to use this allocation amount")}
              className="h-8.5 text-xs tabular-nums bg-background"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">
              <T source="Separate payment verification, only if evidence matches another payment" />
            </label>
            <p className="text-[10px] text-muted-foreground">
              <T source="Explain how you verified a genuinely separate payment. This is not permission to credit the same receipt again." />
            </p>
            <Input
              name="separatePaymentNote"
              minLength={10}
              maxLength={1000}
              value={selection.separatePaymentNote ?? ""}
              onChange={(e) => change({ ...selection, separatePaymentNote: e.target.value })}
              placeholder={t("e.g. Verified separate transfer on bank statement")}
              className="h-8.5 text-xs bg-background"
            />
          </div>
        </div>
      )}
    </div>
  );
}
