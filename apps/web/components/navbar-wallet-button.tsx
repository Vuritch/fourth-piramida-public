"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Globe,
  Lock,
  Plus,
  Wallet,
  WalletCards,
  X,
} from "lucide-react";
import { fetchApiResponse as fetch } from "@/lib/api-fetch";
import { broadcastWalletUpdated } from "@/lib/wallet-events";
import { useLocalization, T } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { WalletAction, WalletConfiguration } from "@/components/wallet-action-form";
import { WalletActionForm } from "@/components/lazy-wallet-action-form";
import { cn } from "@/lib/utils";

interface NavbarWalletButtonProps {
  mode: "partner" | "platform";
  className?: string;
  topUps: number;
  payouts: number;
}

type QuickSummary = {
  installed: boolean;
  partner?: { id: string; legalName: string };
  available?: string;
  total?: string;
  reserved?: string;
  outgoingRestricted?: boolean;
  currency?: string;
  currencies?: { code: string; displayName: string }[];
  finance?: { currency: string; enabled: boolean; eligible: string; blockingDebt: string }[];
};

type QuickTransaction = {
  id: string;
  action?: string;
  amount?: string;
  currencyCode?: string;
  creditedUsd?: string;
  sourceAmount?: string;
  sourceCurrency?: string;
  status?: string;
  createdAt?: string;
  reference?: string;
  reason?: string;
  postings?: {
    id: string;
    account: string;
    currencyCode: string;
    signedAmount: string;
  }[];
};

const ACTION_LABELS: Record<string, string> = {
  TOP_UP_APPROVED: "Deposit verified & credited",
  TOP_UP_DEPOSIT: "Deposit under review",
  FINANCE_TRANSFER: "Finance credit moved to Wallet",
  BOOKING_CAPTURE: "Booking paid from Wallet",
  BOOKING_RECONCILED: "Booking payment reconciled",
  PAYOUT_PAID: "Bank withdrawal completed",
  PAYOUT_APPROVED: "Bank withdrawal approved",
  PAYOUT_RETURN: "Bank withdrawal returned",
  PAYOUT_CANCELLED: "Bank withdrawal cancelled",
  CREDIT_VERIFIED: "Finance credit verified",
  CREDIT_OFFSET: "Credit allocated to debt",
  CREDIT_RECOVERY: "Credit correction applied",
  TOP_UP_RECOVERY: "Reversed top-up corrected",
  RECOVERY_COLLECTED: "Financial recovery applied",
  BOOKING_RESERVED: "Booking funds reserved for tour",
  BOOKING_RELEASED: "Reserved funds released",
  SAFETY_RESTRICTION_ENABLED: "Wallet spending restricted",
  SAFETY_RESTRICTION_REMOVED: "Wallet spending restored",
  BOOKING_NET_COLLECTION_SETTLED: "Tour collection delta settled",
};

function resolveTransactionKey(tx: QuickTransaction): string {
  const mapped = tx.action ? ACTION_LABELS[tx.action] : undefined;
  if (mapped) {
    return mapped;
  }
  const reason = (tx.reason || "").trim();
  if (/commercial credit|historical credit/i.test(reason)) {
    return "Commercial Credit Moved to Wallet";
  }
  if (/platform administrator|direct update/i.test(reason)) {
    return "Admin Balance Adjustment";
  }
  if (/booking funding|confirmed booking/i.test(reason)) {
    return "Booking Payment";
  }
  if (/cancellation fee|audited cancellation/i.test(reason)) {
    return "Cancellation Fee";
  }
  if (/bank withdrawal|payout/i.test(reason)) {
    return "Bank Withdrawal";
  }
  if (/top-up|deposit/i.test(reason)) {
    return "Wallet Deposit";
  }
  if (tx.reference) {
    return tx.reference;
  }
  return "Account Movement";
}

type AdminReviewItem = {
  id: string;
  partnerCompanyId: string;
  partnerName: string;
  status: string;
  kind: "top-ups" | "payouts";
  createdAt?: string;
};

export function NavbarWalletButton({ mode, className, topUps, payouts }: NavbarWalletButtonProps) {
  const { t, locale } = useLocalization();
  const pathname = usePathname();
  const router = useRouter();
  const isPartner = mode === "partner";
  const href = isPartner ? "/partner/wallet" : "/wallets";
  const isActive = pathname === href || pathname.startsWith(`${href}/`);

  const [isOpen, setIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [summary, setSummary] = useState<QuickSummary | null>(null);
  const [recentItems, setRecentItems] = useState<QuickTransaction[]>([]);
  const [queueDetails, setAdminQueue] = useState<{
    topUpsCount: number;
    payoutsCount: number;
    recentItems: AdminReviewItem[];
  } | null>(null);
  const adminQueue = isOpen && queueDetails ? queueDetails : { topUpsCount: topUps, payoutsCount: payouts, recentItems: [] };
  const [config, setConfig] = useState<WalletConfiguration>({
    methods: [],
    destinations: [],
    routes: [],
  });
  const [actionModal, setActionModal] = useState<WalletAction | null>(null);
  const [loading, setLoading] = useState(false);
  const quickBusy = useRef(false), quickAgain = useRef(false), needsDetails = useRef(false);
  needsDetails.current = isOpen || Boolean(actionModal);

  const containerRef = useRef<HTMLDivElement>(null);
  const mobilePanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Format currency helper
  const formatCurrency = useCallback(
    (amount: string | number | undefined, code = "USD") => {
      return new Intl.NumberFormat(locale === "und" ? "en" : locale, {
        style: "currency",
        currency: code,
      }).format(Number(amount ?? 0));
    },
    [locale]
  );

  const formatShortCurrency = useCallback(
    (amount: string | number | undefined, code = "USD") => {
      return new Intl.NumberFormat(locale === "und" ? "en" : locale, {
        style: "currency",
        currency: code,
        maximumFractionDigits: 0,
      }).format(Number(amount ?? 0));
    },
    [locale]
  );

  // Fetch quick summary data when button mounts or dropdown opens
  const loadQuickData = useCallback(async (): Promise<void> => {
    if (document.visibilityState !== "visible") return;
    const details = needsDetails.current;
    if (!isPartner && !details) return;
    if (quickBusy.current) { quickAgain.current = true; return; }
    quickBusy.current = true;
    setLoading(true);
    try {
    if (isPartner) {
      try {
        const [sumRes, txRes, configRes] = await Promise.all([
          fetch("/api/partner/wallet/accounts/self"),
          details ? fetch("/api/partner/wallet/accounts/self/pages/transactions?limit=3") : Promise.resolve(null),
          details ? fetch("/api/partner/wallet/accounts/self/configuration") : Promise.resolve(null),
        ]);

        if (sumRes.ok) {
          const sumData = await sumRes.json();
          if (sumData.data?.installed) {
            setSummary({
              installed: true,
              partner: sumData.data.partner,
              available: sumData.data.available ?? "0.00",
              total: sumData.data.total ?? "0.00",
              reserved: sumData.data.reserved ?? "0.00",
              outgoingRestricted: Boolean(sumData.data.outgoingRestricted),
              currency: sumData.data.currency ?? "USD",
              currencies: sumData.data.currencies,
              finance: sumData.data.finance,
            });
          }
        }

        if (txRes?.ok) {
          const txData = await txRes.json();
          setRecentItems(txData.data?.items?.slice(0, 3) ?? []);
        }

        if (configRes?.ok) {
          const configData = await configRes.json();
          if (configData.data) {
            setConfig(configData.data);
          }
        }
      } catch {
        // Quiet catch for navbar
      } finally {
        setLoading(false);
      }
    } else {
      // Platform Admin: fetch review queue data for quick actions
      try {
        const [topUpsRes, payoutsRes] = await Promise.all([
          fetch("/api/platform/wallet/review-queue?kind=top-ups"),
          fetch("/api/platform/wallet/review-queue?kind=payouts"),
        ]);

        let topUps: any[] = [];
        let payouts: any[] = [];
        let topUpsTotal = 0, payoutsTotal = 0;

        if (topUpsRes.ok) {
          const d = await topUpsRes.json();
          topUps = d.data?.items ?? [];
          topUpsTotal = d.data?.total ?? topUps.length;
        }
        if (payoutsRes.ok) {
          const d = await payoutsRes.json();
          payouts = d.data?.items ?? [];
          payoutsTotal = d.data?.total ?? payouts.length;
        }

        const recent: AdminReviewItem[] = [
          ...topUps.map((item) => ({ ...item, kind: "top-ups" as const })),
          ...payouts.map((item) => ({ ...item, kind: "payouts" as const })),
        ].sort((a,b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")).slice(0, 4);

        setAdminQueue(previous => ({
          topUpsCount: topUpsTotal,
          payoutsCount: payoutsTotal,
          recentItems: details ? recent : previous?.recentItems ?? [],
        }));
      } catch {
        // Quiet catch
      } finally {
        setLoading(false);
      }
    }
    } finally {
      quickBusy.current = false;
      if (quickAgain.current) { quickAgain.current = false; void loadQuickData(); }
    }
  }, [isPartner]);

  useEffect(() => {
    void loadQuickData();
  }, [loadQuickData]);
  // Real-time synchronization for navbar balance (smart polling + cross-tab + focus listeners)
  useEffect(() => {
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => { clearTimeout(scheduled); scheduled = setTimeout(() => { void loadQuickData(); }, 150); };

    // 1. In-window event
    window.addEventListener("wallet:updated", refresh);
    window.addEventListener("notifications:changed", refresh);

    // 2. Cross-tab sync via BroadcastChannel
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel("wallet-channel");
        channel.onmessage = refresh;
      } catch {
        channel = null;
      }
    }

    // Slower reconciliation recovers missed live/cross-tab events.
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void loadQuickData();
      }
    }, 60000);

    // 4. Instant revalidation when switching or focusing back to window
    const handleFocus = refresh;
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("wallet:updated", refresh);
      window.removeEventListener("notifications:changed", refresh);
      clearTimeout(scheduled);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      clearInterval(interval);
      if (channel) {
        channel.close();
      }
    };
  }, [loadQuickData]);
  useEffect(() => { if (isOpen) void loadQuickData(); }, [isOpen, loadQuickData]);

  const handleQuickAction = (action: WalletAction) => {
    setIsOpen(false);
    setActionModal(action);
  };

  const handleAdminQueueAction = (queueKind: "top-ups" | "payouts") => {
    setIsOpen(false);
    const query=new URLSearchParams({view:"partner",queue:queueKind});
    router.push("/wallets?"+query.toString());
  };

  const handleAdminItemSelect = (item: AdminReviewItem) => {
    setIsOpen(false);
    router.push(`/wallets?view=partner&partnerId=${item.partnerCompanyId}&queue=${item.kind}&itemId=${item.id}`);
  };

  const handleAdminGlobalSettings = () => {
    setIsOpen(false);
    router.push("/wallets?view=global");
  };

  // Handle outside click & escape key to close popover
  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(e: MouseEvent | TouchEvent) {
      const target = e.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (mobilePanelRef.current?.contains(target)) return;
      setIsOpen(false);
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const navigateTo = (path: string) => {
    setIsOpen(false);
    router.push(path);
  };

  const partnerCurrency = summary?.currency ?? "USD";
  const numTotal = Number(summary?.total) || 0;
  const numReserved = Math.max(0, Number(summary?.reserved) || 0);
  const isPaused = Boolean(summary?.outgoingRestricted);
  const isCashDeficit = numTotal < 0;
  const isHoldShortage = !isCashDeficit && numTotal < numReserved;
  const numSpendable = isPaused || isCashDeficit || isHoldShortage ? 0 : numTotal - numReserved;

  const financeEntry = summary?.finance?.find((f) => f.currency === partnerCurrency);
  const financeDebts = summary?.finance?.filter(f => Number(f.blockingDebt) > 0) ?? [];
  const hasDebt = financeDebts.length > 0;
  const eligibleCredit = financeEntry?.eligible ?? "0.00";

  // Content for the popup card
  const renderPopupContent = () => (
    <div className="flex flex-col text-foreground">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border/80 px-4 py-3 bg-muted/20">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="grid size-8 place-items-center rounded-xl bg-primary/10 text-primary font-bold shrink-0">
            <Wallet className="size-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-xs text-foreground leading-tight truncate">
              {isPartner
                ? summary?.partner?.legalName
                  ? summary.partner.legalName.replace(/^Prartner\b/i, "Partner")
                  : t("Partner Wallet")
                : t("Partner Wallets")}
            </h3>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              {isPartner ? t("Settlement Account") : t("Administration & Verification")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isPartner && summary && (
            <Badge
              variant="outline"
              className={cn(
                "h-5 px-2 text-[10px] font-semibold border rounded-full flex items-center gap-1",
                isPaused
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : isCashDeficit
                  ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  : isHoldShortage
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full shrink-0",
                  isPaused || isHoldShortage
                    ? "bg-amber-500"
                    : isCashDeficit
                    ? "bg-rose-500"
                    : "bg-emerald-500"
                )}
              />
              {isPaused
                ? t("Spending Paused")
                : isCashDeficit
                ? t("Deficit")
                : isHoldShortage
                ? t("Hold Shortage")
                : t("Active")}
            </Badge>
          )}

          <button
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label={t("Close wallet panel")}
            className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Main Body */}
      <div className="p-3.5 space-y-3 overflow-y-auto max-h-[calc(100vh-6rem)]">
        {isPartner ? (
          <>
            {/* Modern Executive Balance Hero Card */}
            <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-gradient-to-br from-card via-card to-muted/20 p-4 text-foreground shadow-2xs">
              {/* Available Balance Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "size-2.5 rounded-full shrink-0",
                      isCashDeficit
                        ? "bg-rose-500"
                        : isPaused || isHoldShortage
                        ? "bg-amber-500"
                        : "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                    )}
                  />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <T source="Available Balance" />
                  </span>
                </div>

                {(isPaused || isCashDeficit || isHoldShortage) && (
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[9px] font-bold uppercase px-1.5 py-0.2 border",
                      isCashDeficit
                        ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    )}
                  >
                    {isPaused ? (
                      <T source="Spending Paused" />
                    ) : isCashDeficit ? (
                      <T source="ACTION REQUIRED" />
                    ) : (
                      <T source="HOLD SHORTAGE" />
                    )}
                  </Badge>
                )}
              </div>

              {/* Main Amount */}
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-black tabular-nums tracking-tight text-foreground">
                  {formatCurrency(isCashDeficit ? numTotal : numSpendable, partnerCurrency)}
                </span>
                <span className="text-xs font-bold font-mono text-muted-foreground">
                  {partnerCurrency}
                </span>
              </div>

              {/* On Hold & Total Balance Strip (Crisp and Clean) */}
              {numReserved > 0 && (
                <div className="mt-3 pt-3 border-t border-border/60 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Lock className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="text-[11px] font-medium"><T source="On Hold" />:</span>
                    <span className="font-bold tabular-nums text-foreground">
                      {formatCurrency(numReserved, partnerCurrency)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <span className="text-[11px] font-medium"><T source="Total Balance" />:</span>
                    <span className="font-bold tabular-nums text-foreground">
                      {formatCurrency(numTotal, partnerCurrency)}
                    </span>
                  </div>
                </div>
              )}

              {/* Deficit Notice if cash balance below zero */}
              {isCashDeficit && (
                <p className="mt-2.5 pt-2.5 border-t border-rose-500/30 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                  <T source="Your wallet cash balance is below zero. Top-up required." />
                </p>
              )}
            </div>

            {/* Quick Actions Grid (2 clean columns: Top Up & Withdraw) */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickAction("top-up")}
                className="group flex flex-col items-center justify-center rounded-2xl border border-border/80 bg-card p-3 text-center transition-all hover:border-[#d4af37]/60 hover:bg-[#d4af37]/5 active:scale-95 cursor-pointer shadow-2xs"
              >
                <div className="grid size-8 place-items-center rounded-xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] mb-1.5 group-hover:scale-105 transition-transform">
                  <Plus className="size-4" />
                </div>
                <span className="text-xs font-bold text-foreground leading-tight"><T source="Top Up" /></span>
                <span className="text-[10px] text-muted-foreground mt-0.5"><T source="Bank deposit" /></span>
              </button>

              <button
                type="button"
                onClick={() => handleQuickAction("payout")}
                disabled={summary?.outgoingRestricted || Number(summary?.available ?? 0) <= 0}
                className="group flex flex-col items-center justify-center rounded-2xl border border-border/80 bg-card p-3 text-center transition-all hover:border-rose-500/50 hover:bg-rose-500/5 active:scale-95 cursor-pointer shadow-2xs disabled:opacity-40 disabled:pointer-events-none"
              >
                <div className="grid size-8 place-items-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 mb-1.5 group-hover:scale-105 transition-transform">
                  <ArrowUpRight className="size-4" />
                </div>
                <span className="text-xs font-bold text-foreground leading-tight"><T source="Withdraw" /></span>
                <span className="text-[10px] text-muted-foreground mt-0.5"><T source="Bank payout" /></span>
              </button>
            </div>

            {/* Recent Activity Snapshot */}
            <div className="space-y-2 pt-0.5">
              <div className="flex items-center justify-between">
                <span className="font-bold uppercase tracking-wider text-muted-foreground text-[10px]">
                  <T source="Recent Activity" />
                </span>
                <button
                  type="button"
                  onClick={() => navigateTo("/partner/wallet")}
                  className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                >
                  <T source="View all" />
                </button>
              </div>

              {recentItems.length > 0 ? (
                <div className="divide-y divide-border/60 rounded-2xl border border-border/80 overflow-hidden bg-card/60 shadow-2xs">
                  {recentItems.map((tx) => {
                    const walletPostings = tx.postings?.filter((p) => p.account === "WALLET") ?? [];
                    const walletMovement = walletPostings.reduce((sum, p) => sum + Number(p.signedAmount), 0);
                    const otherMovement = tx.postings?.find((p) => Number(p.signedAmount) < 0 && ["FINANCE_CLEARING", "BOOKING_FUNDING"].includes(p.account));

                    const isCredit =
                      walletMovement > 0 ||
                      (tx.action ? ["TOP_UP_APPROVED", "FINANCE_TRANSFER", "CREDIT_OFFSET"].includes(tx.action) : false);
                    const isDebit =
                      walletMovement < 0 ||
                      (tx.action ? ["PAYOUT_PAID", "BOOKING_CAPTURE"].includes(tx.action) : false);
                    const isHold = tx.action?.includes("RESERVED") || tx.action?.includes("HOLD");

                    let formattedAmount = "";
                    if (tx.creditedUsd) {
                      formattedAmount = `+ ${formatCurrency(tx.creditedUsd, "USD")}`;
                    } else if (walletMovement !== 0) {
                      formattedAmount = `${walletMovement > 0 ? "+" : "-"} ${formatCurrency(Math.abs(walletMovement), tx.postings?.[0]?.currencyCode ?? partnerCurrency)}`;
                    } else if (otherMovement) {
                      formattedAmount = `- ${formatCurrency(Math.abs(Number(otherMovement.signedAmount)), otherMovement.currencyCode ?? partnerCurrency)}`;
                    } else if (tx.amount) {
                      formattedAmount = `${isCredit ? "+" : isDebit ? "-" : ""} ${formatCurrency(tx.amount, tx.currencyCode ?? partnerCurrency)}`;
                    } else if (tx.sourceAmount) {
                      formattedAmount = `- ${formatCurrency(tx.sourceAmount, tx.sourceCurrency ?? partnerCurrency)}`;
                    } else {
                      formattedAmount = "—";
                    }

                    const itemKey = resolveTransactionKey(tx);

                    return (
                      <div key={tx.id} className="flex items-center justify-between p-2.5 text-xs hover:bg-muted/40 transition-colors">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={cn(
                              "grid size-7 place-items-center rounded-xl shrink-0 shadow-2xs",
                              isCredit && "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
                              isDebit && "bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20",
                              isHold && "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20",
                              !isCredit && !isDebit && !isHold && "bg-muted text-muted-foreground border border-border"
                            )}
                          >
                            {isCredit ? (
                              <ArrowDownLeft className="size-3.5" />
                            ) : isDebit ? (
                              <ArrowUpRight className="size-3.5" />
                            ) : isHold ? (
                              <Lock className="size-3.5" />
                            ) : (
                              <ArrowRight className="size-3.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-foreground leading-tight">
                              {t(itemKey)}
                            </p>
                            {tx.createdAt && (
                              <p className="text-[10px] text-muted-foreground leading-tight mt-0.5">
                                {new Intl.DateTimeFormat(locale === "und" ? "en" : locale, {
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                }).format(new Date(tx.createdAt))}
                              </p>
                            )}
                          </div>
                        </div>
                        <span
                          className={cn(
                            "tabular-nums text-xs font-extrabold shrink-0 ms-2",
                            isCredit && "text-emerald-700 dark:text-emerald-400",
                            isDebit && "text-foreground",
                            isHold && "text-amber-700 dark:text-amber-400"
                          )}
                        >
                          {formattedAmount}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-border/80 p-4 text-center text-xs text-muted-foreground bg-muted/20">
                  <T source="No recent wallet movements." />
                </div>
              )}
            </div>
          </>
        ) : (
          /* Platform Admin Quick Snapshot */
          <div className="space-y-3">
            {/* Status Summary Banner */}
            <div
              className={cn(
                "rounded-2xl border p-3 flex items-center justify-between text-xs",
                adminQueue.topUpsCount + adminQueue.payoutsCount > 0
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
              )}
            >
              <div className="flex items-center gap-2">
                {adminQueue.topUpsCount + adminQueue.payoutsCount > 0 ? (
                  <Clock className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
                <span className="font-bold">
                  {adminQueue.topUpsCount + adminQueue.payoutsCount > 0
                    ? t("{count} request(s) awaiting review", {
                        count: adminQueue.topUpsCount + adminQueue.payoutsCount,
                      })
                    : t("All review queues caught up")}
                </span>
              </div>
              <Badge variant="outline" className="text-[10px] font-bold">
                {adminQueue.topUpsCount + adminQueue.payoutsCount > 0 ? t("Action Needed") : t("Clear")}
              </Badge>
            </div>

            {/* Quick Actions: Review Deposits & Process Payouts */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => handleAdminQueueAction("top-ups")}
                className="group flex flex-col items-center justify-center rounded-xl border border-border/80 bg-card p-3 text-center hover:border-amber-500/60 hover:bg-muted/60 transition-all cursor-pointer shadow-2xs active:scale-95"
              >
                <div className="flex items-center justify-center size-8 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 mb-1.5 group-hover:scale-105 transition-transform">
                  <ArrowDownToLine className="size-4" />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-xs text-foreground"><T source="Review Deposits" /></span>
                  {adminQueue.topUpsCount > 0 && (
                    <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                      {adminQueue.topUpsCount}
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-muted-foreground mt-0.5"><T source="Offline top-ups" /></span>
              </button>

              <button
                type="button"
                onClick={() => handleAdminQueueAction("payouts")}
                className="group flex flex-col items-center justify-center rounded-xl border border-border/80 bg-card p-3 text-center hover:border-emerald-500/60 hover:bg-muted/60 transition-all cursor-pointer shadow-2xs active:scale-95"
              >
                <div className="flex items-center justify-center size-8 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 mb-1.5 group-hover:scale-105 transition-transform">
                  <ArrowUpFromLine className="size-4" />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-xs text-foreground"><T source="Process Payouts" /></span>
                  {adminQueue.payoutsCount > 0 && (
                    <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.2 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                      {adminQueue.payoutsCount}
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-muted-foreground mt-0.5"><T source="Bank withdrawals" /></span>
              </button>
            </div>

            {/* Pending Items Snapshot */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold uppercase tracking-wider text-muted-foreground text-[10px]">
                  <T source="Awaiting Verification" />
                </span>
                <button
                  type="button"
                  onClick={() => navigateTo("/wallets")}
                  className="text-xs font-semibold text-[#8a6d1f] dark:text-[#d4af37] hover:underline cursor-pointer"
                >
                  <T source="Open queue" />
                </button>
              </div>

              {adminQueue.recentItems.length > 0 ? (
                <div className="divide-y divide-border/60 rounded-xl border border-border/70 overflow-hidden bg-muted/20">
                  {adminQueue.recentItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleAdminItemSelect(item)}
                      className="w-full flex items-center justify-between p-2.5 text-xs hover:bg-muted/50 transition-colors text-start cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={cn(
                            "grid size-6 place-items-center rounded-md shrink-0",
                            item.kind === "top-ups"
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          )}
                        >
                          {item.kind === "top-ups" ? (
                            <ArrowDownToLine className="size-3" />
                          ) : (
                            <ArrowUpFromLine className="size-3" />
                          )}
                        </div>
                        <div className="min-w-0 truncate">
                          <p className="truncate text-[11px] font-semibold text-foreground">
                            {item.partnerName}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            {item.kind === "top-ups" ? t("Deposit Request") : t("Withdrawal Request")}
                          </p>
                        </div>
                      </div>

                      <Badge variant="outline" className="text-[9px] font-bold uppercase shrink-0 ms-2">
                        {item.status.replaceAll("_", " ")}
                      </Badge>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border/80 p-3 text-center text-xs text-muted-foreground">
                  <T source="No items awaiting review in the queue." />
                </div>
              )}
            </div>

            {/* Platform Global Settings Shortcut */}
            <button
              type="button"
              onClick={handleAdminGlobalSettings}
              className="w-full flex items-center justify-between rounded-xl border border-border/70 bg-muted/30 p-2.5 text-xs hover:bg-muted transition-colors cursor-pointer text-start"
            >
              <div className="flex items-center gap-2">
                <Globe className="size-4 text-[#8a6d1f] dark:text-[#d4af37]" />
                <div>
                  <span className="font-bold text-foreground text-[11px]"><T source="Platform Global Settings" /></span>
                  <p className="text-[10px] text-muted-foreground"><T source="Receiving accounts & payout corridors" /></p>
                </div>
              </div>
              <ChevronRight className="size-3.5 text-muted-foreground" />
            </button>
          </div>
        )}
      </div>

      {/* Footer: Open Full Workspace */}
      <div className="border-t border-border/80 p-2.5 bg-muted/20">
        <Button
          type="button"
          size="sm"
          onClick={() => navigateTo(href)}
          className="fp-primary-action w-full h-8.5 rounded-xl font-bold text-xs gap-1.5 justify-center shadow-xs cursor-pointer"
        >
          <span>{isPartner ? <T source="Open Full Wallet Workspace" /> : <T source="Open Wallets Management" />}</span>
          <ArrowRight className="size-3.5" />
        </Button>
      </div>
    </div>
  );

  return (
    <div className="relative" ref={containerRef}>
      {/* Trigger Navbar Pill */}
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev);
          if (!isOpen) void loadQuickData();
        }}
        aria-label={isPartner ? t("Toggle Wallet Menu") : t("Toggle Wallets Menu")}
        aria-expanded={isOpen}
        className={cn(
          "group relative inline-flex h-9 items-center gap-2 rounded-xl border px-2.5 sm:px-3 text-xs font-semibold transition-all duration-200 select-none cursor-pointer shadow-2xs",
          isOpen || isActive
            ? "border-[#d4af37]/60 bg-[#d4af37]/15 text-[#0b1329] dark:text-[#f4f1e8] shadow-xs ring-1 ring-[#d4af37]/30"
            : "border-border/70 bg-card/80 text-foreground hover:bg-muted hover:border-[#d4af37]/50 active:scale-95",
          className
        )}
      >
        <div className="relative flex items-center justify-center">
          {isPartner ? (
            <Wallet
              className={cn(
                "size-4 transition-transform duration-200 group-hover:scale-110",
                isOpen || isActive
                  ? "text-[#8a6d1f] dark:text-[#d4af37]"
                  : "text-muted-foreground group-hover:text-foreground"
              )}
              aria-hidden="true"
            />
          ) : (
            <WalletCards
              className={cn(
                "size-4 transition-transform duration-200 group-hover:scale-110",
                isOpen || isActive
                  ? "text-[#8a6d1f] dark:text-[#d4af37]"
                  : "text-muted-foreground group-hover:text-foreground"
              )}
              aria-hidden="true"
            />
          )}

          {isPartner && (
            <span
              className={cn(
                "absolute -top-1 -end-1 size-2 rounded-full ring-2 ring-card",
                isPaused || isCashDeficit || isHoldShortage
                  ? "bg-amber-500 animate-pulse"
                  : "bg-emerald-500"
              )}
            />
          )}

          {!isPartner && adminQueue.topUpsCount + adminQueue.payoutsCount > 0 && (
            <span className="absolute -top-1 -end-1 size-2 rounded-full bg-amber-500 ring-2 ring-card animate-pulse" />
          )}
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <span className="hidden sm:inline font-bold tracking-tight">
            {isPartner ? <T source="Wallet" /> : <T source="Wallets" />}
          </span>

          {isPartner && summary != null && (
            <span
              className={cn(
                "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums tracking-tight",
                isCashDeficit
                  ? "bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300"
                  : isPaused || isHoldShortage
                  ? "bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300"
                  : "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
              )}
            >
              {formatShortCurrency(isCashDeficit ? numTotal : numSpendable, partnerCurrency)}
            </span>
          )}

          {!isPartner && adminQueue.topUpsCount + adminQueue.payoutsCount > 0 && (
            <span className="inline-flex items-center rounded-md bg-amber-500/15 dark:bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-amber-800 dark:text-amber-300">
              {adminQueue.topUpsCount + adminQueue.payoutsCount}
            </span>
          )}

          <ChevronDown
            className={cn(
              "size-3 text-muted-foreground transition-transform duration-200 shrink-0",
              isOpen && "rotate-180"
            )}
            aria-hidden="true"
          />
        </div>
      </button>

      {/* Desktop Inline Popover */}
      {isOpen && (
        <div
          role="dialog"
          aria-label={t("Wallet summary popup")}
          className="hidden sm:flex absolute end-0 top-full mt-2 w-[395px] flex-col rounded-2xl bg-card border border-border shadow-2xl ring-1 ring-black/5 dark:ring-white/10 overflow-hidden animate-in fade-in-0 zoom-in-95 slide-in-from-top-1 duration-150 z-50"
        >
          {renderPopupContent()}
        </div>
      )}

      {/* Mobile Popover via Portal */}
      {mounted &&
        typeof document !== "undefined" &&
        isOpen &&
        createPortal(
          <>
            <div
              className="sm:hidden fixed inset-0 bg-black/40 backdrop-blur-2xs z-50 animate-in fade-in-0 duration-150"
              onClick={() => setIsOpen(false)}
              aria-hidden="true"
            />
            <div
              ref={mobilePanelRef}
              role="dialog"
              aria-label={t("Wallet summary popup")}
              className="sm:hidden fixed top-[4.25rem] inset-x-3 z-50 max-h-[calc(100dvh-5.5rem)] flex flex-col rounded-2xl bg-card border border-border shadow-2xl overflow-hidden animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 duration-150"
            >
              {renderPopupContent()}
            </div>
          </>,
          document.body
        )}
      {/* Action Dialog Form rendered globally from the navbar */}
      {actionModal && (
        <WalletActionForm
          key={`navbar:${actionModal}`}
          action={actionModal}
          admin={!isPartner}
          base={isPartner ? "/api/partner/wallet/accounts/self" : "/api/platform/wallet/accounts/global"}
          config={config}
          currencies={summary?.currencies ?? []}
          summary={summary ?? undefined}
          onClose={() => setActionModal(null)}
          onSuccess={() => {
            setActionModal(null);
            void loadQuickData();
            broadcastWalletUpdated();
          }}
        />
      )}
    </div>
  );
}

export default NavbarWalletButton;
