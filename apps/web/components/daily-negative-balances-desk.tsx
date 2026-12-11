"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useCan } from "@/components/access-provider";
import {
  ArrowRight,
  Bell,
  Check,
  Clock,
  FileText,
  LoaderCircle,
  Mail,
  Phone,
  Search,
  Wallet,
} from "lucide-react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { SearchInput } from "@/components/ui/search-input";
import { toast } from "@/components/ui/toast";
import { fetchApiResponse as fetch, requestErrorMessage } from "@/lib/api-fetch";

export type DebtorPartner = Readonly<{
  partnerId: string;
  legalName: string;
  displayName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  balanceUsd: string;
  liabilityUsd: string;
  daysOverdue: number;
  oldestTourDate: string | null;
}>;

export type NegativeBalancesPayload = Readonly<{
  debtors: readonly DebtorPartner[];
  totalLiabilityUsd: string;
  debtorCount: number;
  oldestUnsettledTourDate: string | null;
}>;

export function DailyNegativeBalancesDesk({
  onSelectPartner,
  onRefresh,
  searchQuery,
  onSearchChange,
}: {
  onSelectPartner?: (partnerId: string) => void;
  onRefresh?: () => void;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
}) {
  const translateUi = useT();
  const canRemind = useCan("finance.record");
  const reminderRequests = useRef(new Map<string, string>());
  const [data, setData] = useState<NegativeBalancesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [internalSearch, setInternalSearch] = useState("");
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);
  const [remindedIds, setRemindedIds] = useState<Set<string>>(new Set());

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/platform/wallet/negative-balances", { cache: "no-store" });
      const payload = (await res.json()) as { data?: NegativeBalancesPayload };
      if (!res.ok || !payload.data) {
        throw new Error("Unable to retrieve negative balances.");
      }
      setData(payload.data);
    } catch (err) {
      setError(requestErrorMessage(err, "Failed to load debtor records."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSendReminder = async (debtor: DebtorPartner) => {
    setSendingReminderId(debtor.partnerId);
    try {
      const requestId = reminderRequests.current.get(debtor.partnerId) ?? crypto.randomUUID();
      reminderRequests.current.set(debtor.partnerId, requestId);
      const response = await fetch(`/api/platform/wallet/accounts/${debtor.partnerId}/actions/payment-reminder`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId, reason: "Administrator requested an outstanding Wallet balance reminder" }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? translateUi("Failed to queue reminder."));
      setRemindedIds((prev) => new Set(prev).add(debtor.partnerId));
      toast.success(
        translateUi("Reminder recorded: {notifications} in-app notifications and {emails} emails queued.", {
          notifications: payload.data.notificationsCreated,
          emails: payload.data.emailsQueued,
        }),
        { title: translateUi("Reminder queued") }
      );
    } catch (error) {
      toast.error(requestErrorMessage(error, translateUi("Failed to queue reminder.")));
    } finally {
      setSendingReminderId(null);
    }
  };

  const effectiveQuery = (searchQuery !== undefined ? searchQuery : internalSearch).trim().toLowerCase();
  const filteredDebtors = useMemo(() => {
    if (!data?.debtors) return [];
    if (!effectiveQuery) return data.debtors;
    return data.debtors.filter(
      (d) =>
        d.legalName.toLowerCase().includes(effectiveQuery) ||
        (d.displayName && d.displayName.toLowerCase().includes(effectiveQuery)) ||
        (d.contactEmail && d.contactEmail.toLowerCase().includes(effectiveQuery)) ||
        d.partnerId.toLowerCase().includes(effectiveQuery)
    );
  }, [data?.debtors, effectiveQuery]);

  if (loading && !data) {
    return (
      <Card className="border-border/80 shadow-2xs">
        <CardContent className="p-8 flex flex-col items-center justify-center gap-3 text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin text-primary" />
          <p className="text-xs font-medium"><T source="Loading debt collections desk…" /></p>
        </CardContent>
      </Card>
    );
  }

  if (error && !data) {
    return (
      <FormAlert
        variant="error"
        title={<T source="Collections Desk Error" />}
        message={error}
        action={{
          label: <T source="Retry" />,
          onClick: () => void loadData(),
        }}
      />
    );
  }

  const debtorsCount = data?.debtorCount ?? 0;
  const totalLiability = data?.totalLiabilityUsd ?? "0.00";
  const oldestDate = data?.oldestUnsettledTourDate;

  const liabilityNum = parseFloat(totalLiability);
  const formattedTotalLiability = isNaN(liabilityNum)
    ? totalLiability
    : liabilityNum.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="space-y-4">
      {error && (
        <FormAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}

      <Card className="border-border/80 shadow-2xs overflow-hidden">
        {/* Modern Unified Header */}
        <div className="p-4 sm:p-5 border-b border-border/60 bg-muted/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="size-2 rounded-full bg-rose-500" />
              <h2 className="text-sm font-bold text-foreground">
                <T source="Negative Wallet Balances" />
              </h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/20 text-[10px] font-bold uppercase tracking-wider">
                <T source="Overdue · Past Operations" />
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20 text-xs font-bold font-mono">
                ${formattedTotalLiability} <code>USD</code> <T source="total deficit" />
              </span>
              {oldestDate && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 text-[11px] font-medium" dir="auto">
                  <Clock className="size-3 text-amber-600" />
                  <T source="Oldest tour: {date}" values={{ date: oldestDate }} />
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground" dir="auto">
              <T
                source="Cumulative overdue wallet deficits carried over from past operations (prior months). Dispatch reminders or open ledgers to reconcile."
              />
            </p>
          </div>

          {searchQuery === undefined && (
            <div className="relative w-48 sm:w-60 self-start md:self-center shrink-0">
              <Search className="size-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <SearchInput
                value={internalSearch}
                onValueChange={(val) => {
                  setInternalSearch(val);
                  onSearchChange?.(val);
                }}
                placeholder={translateUi("Filter debtors…")}
                className="h-8 ps-8 text-xs rounded-xl"
              />
            </div>
          )}
        </div>

        {/* Debtor List */}
        <CardContent className="p-0">
          {filteredDebtors.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="size-10 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 grid place-items-center mx-auto">
                <Check className="size-5 stroke-[2.5]" />
              </div>
              <p className="text-xs font-semibold text-foreground">
                <T source="No Negative Wallet Balances" />
              </p>
              <p className="text-[11px] text-muted-foreground max-w-sm mx-auto">
                <T source="All partner agency wallets are currently in good standing with zero or positive funds." />
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/60">
              {filteredDebtors.map((debtor) => {
                const isReminded = remindedIds.has(debtor.partnerId);
                const isSending = sendingReminderId === debtor.partnerId;
                const balanceNum = parseFloat(debtor.balanceUsd);
                const formattedBalance = isNaN(balanceNum)
                  ? debtor.balanceUsd
                  : `${balanceNum < 0 ? "-" : ""}$${Math.abs(balanceNum).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

                return (
                  <div
                    key={debtor.partnerId}
                    className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#d4af37]/[0.04] transition-colors"
                  >
                    {/* Left: Agency info with avatar */}
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="grid size-9 place-items-center rounded-xl bg-rose-500/10 text-rose-700 dark:text-rose-400 font-bold text-xs shrink-0 border border-rose-500/20">
                        {debtor.displayName ? debtor.displayName[0]?.toUpperCase() : debtor.legalName[0]?.toUpperCase()}
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-xs text-foreground">
                            {debtor.displayName || debtor.legalName}
                          </span>
                          {debtor.displayName && debtor.legalName && debtor.displayName.trim().toLowerCase() !== debtor.legalName.trim().toLowerCase() && (
                            <span className="text-[11px] text-muted-foreground truncate">
                              ({debtor.legalName})
                            </span>
                          )}
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/20">
                            {debtor.daysOverdue > 0 ? (
                              <T source="{days} days overdue" values={{ days: debtor.daysOverdue }} />
                            ) : (
                              <T source="Overdue past month" />
                            )}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-[11px] text-muted-foreground flex-wrap">
                          {debtor.contactEmail && (
                            <a
                              href={`mailto:${debtor.contactEmail}`}
                              className="flex items-center gap-1 hover:text-foreground transition-colors"
                            >
                              <Mail className="size-3 text-muted-foreground/70" />
                              <span>{debtor.contactEmail}</span>
                            </a>
                          )}
                          {debtor.contactPhone && (
                            <a
                              href={`tel:${debtor.contactPhone}`}
                              className="flex items-center gap-1 hover:text-foreground transition-colors"
                            >
                              <Phone className="size-3 text-muted-foreground/70" />
                              <span>{debtor.contactPhone}</span>
                            </a>
                          )}
                          {debtor.oldestTourDate && (
                            <span className="flex items-center gap-1">
                              <Clock className="size-3 text-muted-foreground/70" />
                              <T source="Earliest linked tour: {date}" values={{ date: debtor.oldestTourDate }} />
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Balance & Actions */}
                    <div className="flex items-center gap-3 self-start md:self-auto shrink-0 flex-wrap">
                      <div className="text-right pe-2">
                        <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                          <T source="Overdue Wallet Deficit" />
                        </span>
                        <span className="text-sm font-bold font-mono text-rose-600 dark:text-rose-400 block">
                          {formattedBalance} <T source="USD" />
                        </span>
                        <span className="text-[10px] font-medium text-rose-600/70 dark:text-rose-400/70 block">
                          <T source="Past operations" />
                        </span>
                      </div>

                      {/* Quick Action 1: Send Reminder */}
                      <Button
                        type="button"
                        variant={isReminded ? "secondary" : "outline"}
                        size="sm"
                        disabled={!canRemind || isSending || isReminded}
                        onClick={() => void handleSendReminder(debtor)}
                        className="h-8 text-xs gap-1.5 cursor-pointer rounded-xl"
                      >
                        {isSending ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : isReminded ? (
                          <Check className="size-3.5 text-emerald-600" />
                        ) : (
                          <Bell className="size-3.5 text-amber-600" />
                        )}
                        <span>
                          {isReminded ? <T source="Reminded" /> : <T source="Send Reminder" />}
                        </span>
                      </Button>

                      {/* Quick Action: Statements & Wallet Shortcuts */}
                      <Link
                        href={`/statements?partnerId=${encodeURIComponent(debtor.partnerId)}`}
                        className="p-2 rounded-xl border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition shrink-0"
                        title={translateUi("Open Statements")}
                      >
                        <FileText className="size-3.5" />
                      </Link>
                      <Link
                        href={`/wallets?view=partner&partnerId=${encodeURIComponent(debtor.partnerId)}`}
                        className="p-2 rounded-xl border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition shrink-0"
                        title={translateUi("Open Wallet")}
                      >
                        <Wallet className="size-3.5" />
                      </Link>

                      {/* Quick Action 2: Open Settlement Ledger */}
                      {onSelectPartner && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onSelectPartner(debtor.partnerId)}
                          className="h-8 text-xs gap-1.5 cursor-pointer font-semibold shadow-2xs rounded-xl hover:bg-[#d4af37] hover:text-[#0b1329] hover:border-[#d4af37] transition-all"
                        >
                          <span><T source="Open Ledger" /></span>
                          <ArrowRight className="size-3 rtl:rotate-180" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
