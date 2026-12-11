"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  CalendarCheck2,
  Check,
  Clock,
  Copy,
  FileSpreadsheet,
  FileText,
  Lock,
  MessageCircle,
  PackageOpen,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Timer,
  WalletCards,
} from "lucide-react";

import { T, useT } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

export type LockedFeatureType =
  | "overview"
  | "wallet"
  | "bookings"
  | "products"
  | "finance"
  | "statements"
  | "disputes"
  | "reports"
  | "chat";

export type PartnerPendingCompany = Readonly<{
  id?: string;
  partnerCompanyId?: string;
  legalName: string;
  displayName: string | null;
  status:
    | "DRAFT"
    | "PENDING_REVIEW"
    | "CHANGES_REQUESTED"
    | "ACTIVE"
    | "SUSPENDED"
    | "REJECTED"
    | "ARCHIVED";
  createdAt?: string;
}>;

export interface PartnerPendingApprovalStateProps {
  feature?: LockedFeatureType | undefined;
  company: PartnerPendingCompany;
  user?:
    | Readonly<{
        name?: string | undefined;
        email?: string | undefined;
      }>
    | undefined;
  onRefresh?: (() => Promise<void> | void) | undefined;
  isRefreshing?: boolean | undefined;
}

const FEATURE_CONFIG: Record<
  LockedFeatureType,
  {
    title: string;
    description: string;
    icon: typeof Lock;
    eyebrow: string;
  }
> = {
  overview: {
    title: "Agency Application Awaiting Approval",
    description:
      "Your partner onboarding submission is currently being reviewed by Fourth Piramida compliance administrators. Live wholesale booking access will unlock once approved.",
    icon: Clock,
    eyebrow: "Onboarding In Progress",
  },
  wallet: {
    title: "Agency Wallet Locked During Review",
    description:
      "Wholesale balance top-ups, credit allocations, offline settlement receipts, and direct tour booking debits activate as soon as your agency license is approved.",
    icon: WalletCards,
    eyebrow: "Financial Settlements",
  },
  bookings: {
    title: "Direct Tour Bookings Locked During Review",
    description:
      "Instant voucher generation, passenger manifest assignment, departure time slot dispatch, and booking amendments become available upon compliance clearance.",
    icon: CalendarCheck2,
    eyebrow: "Reservations & Dispatch",
  },
  products: {
    title: "Wholesale Experience Catalog Under Review",
    description:
      "Confidential contracted B2B net rates, multilingual excursion media, and daily seat availability matrices unlock as soon as your partner account is activated.",
    icon: PackageOpen,
    eyebrow: "B2B Net Inventory",
  },
  finance: {
    title: "Financial Ledger Locked During Review",
    description:
      "Real-time double-entry audit trails, credit line movements, and deposit logs become accessible once commercial trading commences.",
    icon: WalletCards,
    eyebrow: "Accounting & Settlements",
  },
  statements: {
    title: "Settlement Statements Locked During Review",
    description:
      "Periodic financial statement reviews, monthly closure acceptance, and VAT invoices will be generated as tours are operated.",
    icon: FileSpreadsheet,
    eyebrow: "Statements & Closures",
  },
  disputes: {
    title: "Dispute Operations Locked During Review",
    description:
      "Operational resolution cases and claim filing workflows are available to active agencies with confirmed passenger bookings.",
    icon: ShieldAlert,
    eyebrow: "Claim Management",
  },
  reports: {
    title: "Settlement Reports Locked During Review",
    description:
      "Turnover metrics, passenger volume graphs, and excursion utilization breakdowns activate once tour operations commence.",
    icon: FileText,
    eyebrow: "Business Intelligence",
  },
  chat: {
    title: "Operations Concierge Locked During Review",
    description:
      "Direct instant dispatch chat with Fourth Piramida operations desk opens as soon as your partner agency status is active.",
    icon: MessageCircle,
    eyebrow: "Operations Dispatch",
  },
};

export function PartnerPendingApprovalState({
  feature = "overview",
  company,
  user,
  onRefresh,
  isRefreshing = false,
}: Readonly<PartnerPendingApprovalStateProps>) {
  const translateUi = useT();
  const router = useRouter();
  const [copiedId, setCopiedId] = useState(false);
  const [checking, setChecking] = useState(false);

  const config = FEATURE_CONFIG[feature] ?? FEATURE_CONFIG.overview;
  const FeatureIcon = config.icon;
  const companyName = company.displayName || company.legalName;
  const referenceId = company.partnerCompanyId || company.id;

  async function handleCheckStatus() {
    setChecking(true);
    try {
      if (onRefresh) {
        await onRefresh();
      } else {
        const res = await fetch("/api/partner/me", { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (json?.data?.status === "ACTIVE") {
          toast.success(translateUi("Congratulations! Your agency is now ACTIVE."), {
            title: translateUi("Account Approved"),
          });
          router.refresh();
          return;
        }
      }
      toast.info(
        translateUi(
          "Your agency application is still under review. Standard compliance audit completes within 12–24 hours."
        ),
        {
          title: translateUi("Review In Progress"),
        }
      );
    } catch {
      toast.info(
        translateUi("Unable to verify status at this moment. Please check back shortly.")
      );
    } finally {
      setChecking(false);
    }
  }

  function handleCopyReference() {
    if (referenceId && typeof navigator?.clipboard?.writeText === "function") {
      navigator.clipboard.writeText(referenceId).catch(() => {});
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
      toast.success(translateUi("Partner Reference ID copied to clipboard"));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 sm:space-y-8 animate-in fade-in duration-300 py-4 sm:py-6">
      {/* Top Breadcrumb / Return when navigating an operational subpage */}
      {feature !== "overview" && (
        <div className="flex items-center justify-between gap-3 text-xs">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground hover:text-foreground h-9 px-2.5 rounded-xl cursor-pointer"
          >
            <Link href="/partner">
              <ArrowLeft className="size-3.5 rtl:rotate-180" />
              <span><T source="Return to Agency Overview" /></span>
            </Link>
          </Button>

          <Badge
            variant="outline"
            className="gap-1.5 border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-bold px-2.5 py-1 text-[11px]"
          >
            <Clock className="size-3 animate-pulse" />
            <span><T source="Application Under Review" /></span>
          </Badge>
        </div>
      )}

      {/* Main Locked State Card */}
      <Card className="rounded-3xl border border-border/80 bg-card shadow-xl overflow-hidden ring-1 ring-border/50">
        {/* Top Gold & Navy Accent Line */}
        <div className="h-2 w-full bg-gradient-to-r from-[#d4af37]/60 via-[#d4af37] to-[#8a6d1f]" />

        <CardHeader className="p-6 sm:p-10 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="grid size-14 sm:size-16 shrink-0 place-items-center rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/25 shadow-sm">
                <FeatureIcon className="size-7 sm:size-8" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#8a6d1f] dark:text-[#d4af37]">
                    <T source={config.eyebrow} />
                  </span>
                  <span className="text-muted-foreground/40">•</span>
                  <Badge
                    variant="outline"
                    className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-bold text-[10px] uppercase tracking-wider px-2 py-0.5"
                  >
                    <T source="Pending Review" />
                  </Badge>
                </div>
                <CardTitle className="text-xl sm:text-2xl font-black tracking-tight text-foreground">
                  <T source={config.title} />
                </CardTitle>
                <CardDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-2xl">
                  <T source={config.description} />
                </CardDescription>
              </div>
            </div>

            {/* Quick Status Check Button in Header */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCheckStatus}
              disabled={checking || isRefreshing}
              className="shrink-0 gap-1.5 h-10 px-4 rounded-xl border-border/80 bg-background/80 hover:bg-background text-xs font-semibold shadow-2xs cursor-pointer active:scale-95 transition-all self-start"
            >
              <RefreshCw
                className={cn("size-3.5", (checking || isRefreshing) && "animate-spin")}
              />
              <span>
                {checking || isRefreshing ? (
                  <T source="Checking..." />
                ) : (
                  <T source="Check Approval Status" />
                )}
              </span>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-6 sm:p-10 pt-0 space-y-6">
          {/* 3-Step Onboarding Roadmap Stepper */}
          <div className="rounded-2xl border border-border/80 bg-muted/20 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-black uppercase tracking-[0.18em] text-[#8a6d1f] dark:text-[#d4af37] flex items-center gap-1.5">
                <ShieldCheck className="size-4" />
                <T source="Agency Onboarding Journey" />
              </h4>
              <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                <Timer className="size-3 text-amber-600 dark:text-amber-400" />
                <T source="Standard review: 12–24h" />
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {/* Step 1: Registered */}
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="size-6 rounded-full bg-emerald-500 text-white font-black text-xs grid place-items-center">
                    ✓
                  </span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/30 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 text-[10px] font-bold uppercase tracking-wider"
                  >
                    <T source="Completed" />
                  </Badge>
                </div>
                <div>
                  <p className="font-bold text-xs text-foreground">
                    <T source="Agency Registration" />
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                    <T source="Legal details and administrator account recorded." />
                  </p>
                </div>
              </div>

              {/* Step 2: Under Review (Current) */}
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2 ring-1 ring-amber-500/30">
                <div className="flex items-center justify-between">
                  <span className="size-6 rounded-full bg-amber-500 text-white font-black text-xs grid place-items-center">
                    2
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded-md border border-amber-500/30">
                    <span className="size-1.5 rounded-full bg-amber-500 animate-ping" />
                    <T source="In Review" />
                  </span>
                </div>
                <div>
                  <p className="font-bold text-xs text-foreground">
                    <T source="Compliance & License Audit" />
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                    <T source="Desk reviews tour operator credentials & documents." />
                  </p>
                </div>
              </div>

              {/* Step 3: Live Access */}
              <div className="rounded-xl border border-border/60 bg-muted/40 p-4 space-y-2 opacity-75">
                <div className="flex items-center justify-between">
                  <span className="size-6 rounded-full bg-muted text-muted-foreground font-black text-xs grid place-items-center border border-border">
                    3
                  </span>
                  <Badge
                    variant="outline"
                    className="border-border text-muted-foreground text-[10px] font-medium uppercase tracking-wider"
                  >
                    <T source="Upcoming" />
                  </Badge>
                </div>
                <div>
                  <p className="font-bold text-xs text-foreground">
                    <T source="Live Wholesale Trading" />
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                    <T source="Book Cairo, Luxor & Red Sea tours with instant vouchers." />
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Agency Application Details Card */}
          <div className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 space-y-3.5 shadow-2xs">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <T source="Application Summary" />
              </span>
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-emerald-500" />
                <T source="Work email verified" />
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="flex items-center justify-between sm:justify-start sm:gap-4 p-2.5 rounded-xl bg-muted/30">
                <span className="text-muted-foreground shrink-0"><T source="Agency Legal Name:" /></span>
                <span className="font-bold text-foreground text-right sm:text-left truncate">
                  {companyName}
                </span>
              </div>

              {referenceId && (
                <div className="flex items-center justify-between sm:justify-start sm:gap-3 p-2.5 rounded-xl bg-muted/30">
                  <span className="text-muted-foreground shrink-0"><T source="Reference ID:" /></span>
                  <div className="flex items-center gap-1.5">
                    <code className="font-mono font-bold text-[#8a6d1f] dark:text-[#f3d982] text-[11px]">
                      {referenceId}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyReference}
                      className="size-5 grid place-items-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                      title={translateUi("Copy Reference ID")}
                    >
                      {copiedId ? (
                        <Check className="size-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {user?.email && (
                <div className="flex items-center justify-between sm:justify-start sm:gap-4 p-2.5 rounded-xl bg-muted/30">
                  <span className="text-muted-foreground shrink-0"><T source="Admin Account:" /></span>
                  <span className="font-semibold text-foreground truncate">
                    {user.email}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between sm:justify-start sm:gap-4 p-2.5 rounded-xl bg-muted/30">
                <span className="text-muted-foreground shrink-0"><T source="Audit Desk:" /></span>
                <span className="font-semibold text-foreground">
                  <T source="Cairo Destination Operations" />
                </span>
              </div>
            </div>
          </div>

          {/* Action Buttons & Fast Links */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <Button
                asChild
                className="fp-primary-action h-11 px-5 rounded-xl font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer w-full sm:w-auto"
              >
                <Link href="/partner/settings" className="flex items-center gap-2 justify-center">
                  <Building2 className="size-3.5" />
                  <span><T source="Review Agency Profile & Documents" /></span>
                </Link>
              </Button>

              {feature !== "overview" ? (
                <Button
                  asChild
                  variant="outline"
                  className="h-11 px-4 rounded-xl text-xs font-semibold w-full sm:w-auto cursor-pointer"
                >
                  <Link href="/partner">
                    <span><T source="Go to Overview" /></span>
                  </Link>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCheckStatus}
                  disabled={checking || isRefreshing}
                  className="h-11 px-4 rounded-xl text-xs font-semibold w-full sm:w-auto cursor-pointer gap-2"
                >
                  <RefreshCw
                    className={cn("size-3.5", (checking || isRefreshing) && "animate-spin")}
                  />
                  <span><T source="Refresh Status" /></span>
                </Button>
              )}
            </div>

            {/* Support Concierge Badge */}
            <div className="text-[11px] text-muted-foreground text-center sm:text-right">
              <span className="block font-medium">
                <T source="Need expedited verification?" />
              </span>
              <a
                href="mailto:partners@fourth-piramida.com"
                className="font-bold text-[#8a6d1f] dark:text-[#d4af37] hover:underline"
              >
                <T source="Contact Partner Support →" />
              </a>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Helpful Pre-launch Preparation Box */}
      <div className="rounded-2xl border border-dashed border-border/80 p-5 bg-card/50">
        <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2">
          <Sparkles className="size-3.5 text-[#d4af37]" />
          <T source="What can your agency do right now?" />
        </h5>
        <div className="grid gap-3 sm:grid-cols-2 text-xs">
          <div className="flex gap-2.5 items-start">
            <span className="size-5 rounded-lg bg-muted text-foreground font-bold text-[11px] grid place-items-center shrink-0 mt-0.5">
              1
            </span>
            <p className="text-muted-foreground leading-relaxed">
              <strong className="text-foreground"><T source="Verify Agency Settings:" /></strong>{" "}
              <T source="Ensure your official trade license number and emergency dispatch contacts are accurate in Settings." />
            </p>
          </div>
          <div className="flex gap-2.5 items-start">
            <span className="size-5 rounded-lg bg-muted text-foreground font-bold text-[11px] grid place-items-center shrink-0 mt-0.5">
              2
            </span>
            <p className="text-muted-foreground leading-relaxed">
              <strong className="text-foreground"><T source="Prepare Team Access:" /></strong>{" "}
              <T source="Staff reservationists and tour desk managers can be invited directly once your account is active." />
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
