"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";

import { WhatsAppInput } from "@/components/whatsapp-input";
import { useAccess } from "@/components/access-provider";
import { hasPermission } from "@fourth-piramida/access";
import { isNotificationPreference, isNotificationPreferenceList } from "@/lib/notification-preference-data";
import { Select } from "@/components/ui/select";

import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";


import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Briefcase,
  Building2,
  CalendarCheck2,
  Check,
  Clock,
  Coins,
  Copy,
  CreditCard,
  ExternalLink,
  FileSpreadsheet,
  History,
  KeyRound,
  Languages,
  Link2,
  LoaderCircle,
  Lock,
  MapPin,
  Navigation,
  Pencil,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User,
  Wallet,
  X,
} from "lucide-react";

import { LanguageSwitcher, T, useT } from "@/components/localization-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { TwoFactorSettings } from "@/components/two-factor-settings";
import { ActiveSessions } from "@/components/active-sessions";
import { useSettingsTab } from "@/lib/use-settings-tab";
import { CairoClock } from "@/components/cairo-clock";
import { PageHeader } from "@/components/page-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import { localizedCode, LocalizedCode } from "@/components/localized-code";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PaymentTermsPanel } from "@/components/payment-terms-panel";
import { ScrollableTabs, type TabItem } from "@/components/ui/scrollable-tabs";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

export type CurrencyChangeRequest = Readonly<{
  id: string;
  partnerCompanyId: string;
  currentCurrency: string;
  requestedCurrency: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  effectiveDate: string | null;
  appliedAt: string | null;
  partnerNotes: string | null;
  adminNotes: string | null;
  createdAt: string;
  updatedAt: string;
  requestedBy: { id: string; name: string; email: string };
  reviewedBy?: { id: string; name: string; email: string } | null;
}>;

export type PartnerCompany = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  country: string | null;
  city: string | null;
  businessType: string | null;
  website: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  preferredSettlementCurrency: string | null;
  scheduledSettlementCurrency?: string | null;
  scheduledSettlementCurrencyEffectiveAt?: string | null;
  estimatedMonthlyVolume: string | null;
  applicationNotes: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}>;

const businessCategories = [
  "Tour Operator / Wholesaler",
  "Destination Management Company (DMC)",
  "Online Travel Agency (OTA)",
  "Corporate & Incentive Travel Desk",
  "Hotel Concierge / Guest Services",
  "Independent Travel Agency",
  "Other Travel Services Provider",
] as const;

const alertCategories = { bookingConfirmations: "BOOKING", pickupDispatches: "PICKUP",
  statementReleases: "STATEMENT", disputeRulings: "DISPUTE" } as const;

type PartnerSettingsTab =
  | "profile"
  | "finance"
  | "security"
  | "notifications"
  | "preferences";
const settingsTabs: readonly PartnerSettingsTab[] = ["profile", "finance", "security", "notifications", "preferences"];

export function PartnerSettingsWorkspace() {
  const translateUi = useT();

  const access = useAccess();
  const allowedTabs = settingsTabs.filter(tab => !access || access.owner || tab === "profile" ? !access || access.owner || hasPermission(access, "settings.view") : tab === "finance" ? hasPermission(access, "finance.view") : true);
  const [activeTab, setActiveTab] = useSettingsTab(allowedTabs, allowedTabs.includes("profile") ? "profile" : "security");

  const [company, setCompany] = useState<PartnerCompany | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Security password change form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  // Edit Profile Modal State
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editBusinessType, setEditBusinessType] = useState("Tour Operator / Wholesaler");
  const [editCountry, setEditCountry] = useState("Egypt");
  const [editCity, setEditCity] = useState("Cairo");
  const [editWebsite, setEditWebsite] = useState("");
  const [editContactName, setEditContactName] = useState("");
  const [editContactPhone, setEditContactPhone] = useState("");
  const [editCurrency, setEditCurrency] = useState("");
  const [supportedCurrencies, setSupportedCurrencies] = useState<readonly {
    code: string; displayName: string; isEnabled: boolean }[]>([]);
  const [loadingCurrencies, setLoadingCurrencies] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [currencyLoadError, setCurrencyLoadError] = useState<string | null>(null);

  // Currency Change Requests state
  const [currencyRequests, setCurrencyRequests] = useState<readonly CurrencyChangeRequest[]>([]);
  const [currencyRequestsError, setCurrencyRequestsError] = useState<string | null>(null);
  const [loadingCurrencyRequests, setLoadingCurrencyRequests] = useState(false);
  const [isCurrencyRequestModalOpen, setIsCurrencyRequestModalOpen] = useState(false);
  const [isCurrencyHistoryModalOpen, setIsCurrencyHistoryModalOpen] = useState(false);
  const [requestedCurrency, setRequestedCurrency] = useState("");
  const [currencyRequestNotes, setCurrencyRequestNotes] = useState("");
  const [submittingCurrencyRequest, setSubmittingCurrencyRequest] = useState(false);
  const [cancellingRequestId, setCancellingRequestId] = useState<string | null>(null);
  const pendingCurrencyRequest = currencyRequests.find((r) => r.status === "PENDING");
  const [dismissedNoticeIds, setDismissedNoticeIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem("partner_dismissed_currency_notices") || "[]");
    } catch {
      return [];
    }
  });

  const dismissNotice = (id: string) => {
    setDismissedNoticeIds((prev) => {
      const next = [...prev, id];
      try {
        localStorage.setItem("partner_dismissed_currency_notices", JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const latestResolvedRequest =
    !company?.scheduledSettlementCurrency && !pendingCurrencyRequest && currencyRequests.length > 0
      ? currencyRequests[0]
      : null;

  // Copied ID Feedback
  const [hasCopiedId, setHasCopiedId] = useState(false);

  // Alert preferences state (interactive)
  const [partnerAlerts, setPartnerAlerts] = useState({
    bookingConfirmations: true,
    pickupDispatches: true,
    statementReleases: true,
    disputeRulings: true,
  });

  const [loadingAlerts, setLoadingAlerts] = useState(true);
  const [alertsLoaded, setAlertsLoaded] = useState(false);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [alertsRevision, setAlertsRevision] = useState(0);
  const [companyRevision, setCompanyRevision] = useState(0);
  const [savingAlert, setSavingAlert] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab !== "notifications") return;
    const controller = new AbortController();
    setLoadingAlerts(true);
    setAlertsLoaded(false); setAlertsError(null);
    void fetch("/api/notifications/preferences", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as { data?: readonly { category: string; enabled: boolean }[]; message?: string };
        if (!response.ok || !body.data) throw new Error(body.message ?? "Unable to load notification preferences.");
        if (!isNotificationPreferenceList(body.data, Object.values(alertCategories))) throw new Error("Unable to load notification preferences.");
        const rows = body.data;
        if (controller.signal.aborted) return;
        setPartnerAlerts(Object.fromEntries(Object.entries(alertCategories).map(([key, category]) =>
          [key, rows.find((row) => row.category === category)?.enabled ?? true])) as typeof partnerAlerts);
        setAlertsLoaded(true);
      }).catch((cause: unknown) => {
        if (!controller.signal.aborted) setAlertsError(requestErrorMessage(cause, "Unable to load notification preferences."));
      }).finally(() => { if (!controller.signal.aborted) setLoadingAlerts(false); });
    return () => controller.abort();
  }, [activeTab, alertsRevision]);

  const loadSupportedCurrencies = useCallback(async (signal?: AbortSignal) => {
    setLoadingCurrencies(true);
    setCurrencyLoadError(null);
    try {
      const response = await fetch("/api/partner/me/settlement-currencies", { cache: "no-store", ...(signal ? { signal } : {}) });
      const body = (await response.json()) as { data?: typeof supportedCurrencies; message?: string };
      if (!response.ok || !body.data) throw new Error(body.message ?? "Unable to load settlement currencies.");
      if (!signal?.aborted) setSupportedCurrencies(body.data.filter((currency) => currency.isEnabled));
    } catch (cause: unknown) {
      if (!signal?.aborted) {
        const errorMsg = requestErrorMessage(cause, "Unable to load settlement currencies.");
        setEditError(errorMsg);
        setCurrencyLoadError(errorMsg);
      }
    } finally {
      if (!signal?.aborted) setLoadingCurrencies(false);
    }
  }, []);

  useEffect(() => {
    if (!isEditOpen && !isCurrencyRequestModalOpen) return;
    const controller = new AbortController();
    void loadSupportedCurrencies(controller.signal);
    return () => controller.abort();
  }, [isEditOpen, isCurrencyRequestModalOpen, loadSupportedCurrencies]);

  async function togglePartnerAlert(key: keyof typeof partnerAlerts) {
    if (loadingAlerts || !alertsLoaded || savingAlert) return;
    setSavingAlert(key); setAlertsError(null);
    try {
      const response = await fetch(`/api/notifications/preferences/${alertCategories[key]}`, {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: !partnerAlerts[key] }) });
      const body = await response.json() as { data?: { enabled: boolean }; message?: string };
      if (!response.ok || !body.data) throw new Error(body.message ?? "Unable to save notification preferences.");
      if (!isNotificationPreference(body.data) || body.data.category !== alertCategories[key]) throw new Error("Unable to save notification preferences.");
      setPartnerAlerts((current) => ({ ...current, [key]: body.data!.enabled }));
      toast.success(translateUi("Notification preferences saved."));
    } catch (cause) { setAlertsError(requestErrorMessage(cause, "Unable to save notification preferences.")); }
    finally { setSavingAlert(null); }
  }

  const loadCurrencyRequests = useCallback(async (signal?: AbortSignal) => {
    setLoadingCurrencyRequests(true);
    setCurrencyRequestsError(null);
    try {
      const response = await fetch("/api/partner/me/currency-requests", {
        cache: "no-store",
        ...(signal ? { signal } : {}),
      });
      const body = (await response.json()) as { data?: readonly CurrencyChangeRequest[]; message?: string };
      if (!response.ok || !body.data) {
        throw new Error(body.message ?? "Unable to load active currency requests.");
      }
      if (!signal?.aborted) {
        setCurrencyRequests(body.data);
      }
    } catch (cause: unknown) {
      if (!signal?.aborted) {
        setCurrencyRequestsError(requestErrorMessage(cause, "Unable to load active currency requests."));
      }
    } finally {
      if (!signal?.aborted) setLoadingCurrencyRequests(false);
    }
  }, []);

  useEffect(() => {
    if (isCurrencyRequestModalOpen) {
      void loadCurrencyRequests();
    }
  }, [isCurrencyRequestModalOpen, loadCurrencyRequests]);

  async function handleSubmitCurrencyRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requestedCurrency) return;
    setSubmittingCurrencyRequest(true);
    try {
      const response = await fetch("/api/partner/me/currency-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          requestedCurrency,
          partnerNotes: currencyRequestNotes.trim() || null,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.message || "Unable to submit currency change request.");
      }
      toast.success(translateUi("Currency change request submitted. Platform administrators will review your request."));
      setIsCurrencyRequestModalOpen(false);
      setCurrencyRequestNotes("");
      setRequestedCurrency("");
      await Promise.all([loadCompany(), loadCurrencyRequests()]);
    } catch (cause) {
      toast.error(requestErrorMessage(cause, "Error submitting currency request."));
    } finally {
      setSubmittingCurrencyRequest(false);
    }
  }

  async function handleCancelCurrencyRequest(requestId: string) {
    setCancellingRequestId(requestId);
    try {
      const response = await fetch(`/api/partner/me/currency-requests/${requestId}/cancel`, {
        method: "POST",
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.message || "Unable to cancel currency request.");
      }
      toast.success(translateUi("Currency change request cancelled."));
      await loadCurrencyRequests();
    } catch (cause) {
      toast.error(requestErrorMessage(cause, "Error cancelling currency request."));
    } finally {
      setCancellingRequestId(null);
    }
  }

  async function loadCompany(signal?: AbortSignal) {
    setLoading(true); setError(null);
    try {
      const response = await fetch("/api/partner/me", {
        cache: "no-store",
        ...(signal ? { signal } : {}),
      });
      const body = (await response.json()) as {
        data?: PartnerCompany;
        message?: string;
      };
      if (!response.ok || !body.data) {
        throw new Error(body.message ?? "Unable to load agency company details.");
      }
      if (!signal?.aborted) setCompany(body.data);
    } catch (cause: unknown) {
      if (!signal?.aborted) {
        setError(requestErrorMessage(cause, "Unable to load company details."));
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadCompany(controller.signal);
    void loadCurrencyRequests(controller.signal);
    return () => controller.abort();
  }, [companyRevision]);

  function handleOpenEdit() {
    if (loading || error || !company) return;
    setEditDisplayName(company.displayName ?? "");
    setEditBusinessType(company.businessType ?? "Tour Operator / Wholesaler");
    setEditCountry(company.country ?? "Egypt");
    setEditCity(company.city ?? "Cairo");
    setEditWebsite(company.website ?? "");
    setEditContactName(company.contactName ?? "");
    setEditContactPhone(company.contactPhone ?? "");
    setEditCurrency(company.preferredSettlementCurrency ?? "");
    setEditError(null);
    setIsEditOpen(true);
  }

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingProfile(true);
    setEditError(null);
    setError(null);

    try {
      const response = await fetch("/api/partner/me", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          displayName: editDisplayName.trim() || null,
          businessType: editBusinessType.trim() || null,
          country: editCountry.trim() || null,
          city: editCity.trim() || null,
          website: editWebsite.trim() || null,
          contactName: editContactName.trim() || null,
          contactPhone: editContactPhone.trim() || null,
          expectedUpdatedAt: company?.updatedAt,
        }),
      });

      const body = (await response.json()) as {
        data?: PartnerCompany;
        message?: string;
      };

      if (!response.ok || !body.data) {
        throw new Error(body.message ?? "Unable to update agency profile.");
      }

      setCompany(body.data);
      setIsEditOpen(false);
      toast.success(translateUi("Agency profile successfully updated."));
    } catch (cause: unknown) {
      setEditError(requestErrorMessage(cause, "Failed to update profile."));
    } finally {
      setSavingProfile(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (newPassword.length < 12) {
      setError(translateUi("Use a new password of at least 12 characters."));
      return;
    }

    if (newPassword !== confirmPassword) {
      setError(translateUi("The new passwords do not match."));
      return;
    }

    setSavingPassword(true);
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });

      if (result?.error) {
        throw new Error(result.error.message || "Failed to update password.");
      }

      toast.success(translateUi("Password changed successfully. Other active sessions have been terminated."));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (cause: unknown) {
      setError(requestErrorMessage(cause, "Failed to update password."));
    } finally {
      setSavingPassword(false);
    }
  }

  function handleCopyCompanyId() {
    if (!company) return;
    void navigator.clipboard.writeText(company.id);
    setHasCopiedId(true);
    setTimeout(() => setHasCopiedId(false), 2000);
  }

  const tabItems: readonly TabItem<PartnerSettingsTab>[] = [
    { id: "profile", label: translateUi("Agency Profile"), icon: Building2 },
    { id: "finance", label: translateUi("Billing & Terms"), icon: Coins, badge: "B2B" },
    { id: "security", label: translateUi("Account Security"), icon: KeyRound },
    { id: "notifications", label: translateUi("Dispatch Alerts"), icon: Bell },
    { id: "preferences", label: translateUi("Preferences & Time"), icon: Clock },
  ];

  return (
    <div className="space-y-6" data-settings-theme>
      {/* Top Header */}
      <PageHeader
        eyebrow={translateUi("Partner Account")}
        title={translateUi("Company & Account Settings")}
        description={translateUi(
          "Manage agency profile, contact credentials, settlement rules, and security."
        )}
        actions={
          <div className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-card/75 px-3.5 py-1.5 text-xs text-muted-foreground shadow-2xs backdrop-blur-sm">
            <span className="size-2 rounded-full bg-emerald-500 animate-pulse ring-4 ring-emerald-500/20" />
            <span className="font-semibold tracking-wide text-foreground">
              <T source={"Cairo Desk:"} /> <CairoClock fallback="12:00:00" /> <span className="text-muted-foreground font-normal"><T source={"(Africa/Cairo)"} /></span>
            </span>
          </div>
        }
      />

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{translateUi(String(error ?? ""))}</span>
          <Button variant="outline" size="sm" disabled={loading} onClick={() => setCompanyRevision(value => value + 1)}><T source="Retry" /></Button>
        </div>
      )}



      {/* 1. Scheduled Currency Transition Banner (Prominently displayed across all tabs) */}
      {company?.scheduledSettlementCurrency && (
        <div className="rounded-2xl border-2 border-blue-500/40 bg-gradient-to-r from-blue-500/10 via-sky-500/5 to-card p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="grid size-10 place-items-center rounded-xl bg-blue-500/20 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
              <Clock className="size-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sm text-foreground">
                  <T source="Upcoming Settlement Currency Transition" />
                </span>
                <Badge variant="outline" className="text-[10px] border-blue-500/50 bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold uppercase">
                  <T source="Approved & Scheduled" />
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <T
                  source="Your agency settlement currency is scheduled to change from {current} to {scheduled} on {date}."
                  values={{
                    current: company.preferredSettlementCurrency ?? "USD",
                    scheduled: company.scheduledSettlementCurrency,
                    date: company.scheduledSettlementCurrencyEffectiveAt
                      ? uiDateTimeFormat(undefined, {
                          year: "numeric",
                          month: "long",
                          day: "numeric",
                        }).format(new Date(company.scheduledSettlementCurrencyEffectiveAt))
                      : "",
                  }}
                />
              </p>
              {(() => {
                const latestApproved = currencyRequests.find(
                  (r) => r.status === "APPROVED" && r.requestedCurrency === company.scheduledSettlementCurrency,
                );
                if (latestApproved?.adminNotes) {
                  return (
                    <p className="text-[11px] text-foreground/85 italic bg-blue-500/10 border border-blue-500/20 rounded-lg px-2.5 py-1.5 mt-1 inline-block">
                      <span className="not-italic font-semibold text-blue-700 dark:text-blue-300">
                        <T source="Platform Admin Note:" />
                      </span>{" "}
                      "{latestApproved.adminNotes}"
                    </p>
                  );
                }
                return null;
              })()}
            </div>
          </div>
          <div className="flex items-center gap-2 self-start md:self-center shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsCurrencyHistoryModalOpen(true)}
              className="text-xs h-8.5 px-3 rounded-xl border-blue-500/30 hover:bg-blue-500/15 text-blue-700 dark:text-blue-300 gap-1.5 font-semibold"
            >
              <History className="size-3.5" />
              <span><T source="View Currency History" /></span>
            </Button>
          </div>
        </div>
      )}

      {/* 2. Pending Currency Change Request Banner */}
      {pendingCurrencyRequest && (
        <div className="rounded-2xl border-2 border-amber-500/40 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-card p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="grid size-10 place-items-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
              <RefreshCw className="size-5 animate-spin" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sm text-foreground">
                  <T source="Settlement Currency Change Request Under Review" />
                </span>
                <Badge variant="outline" className="text-[10px] border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold uppercase">
                  <T source="Pending Admin Review" />
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <T
                  source="You submitted a formal request to transition from {current} to {requested}. Platform administrators have been notified."
                  values={{
                    current: pendingCurrencyRequest.currentCurrency,
                    requested: pendingCurrencyRequest.requestedCurrency,
                  }}
                />
              </p>
              {pendingCurrencyRequest.partnerNotes && (
                <p className="text-[11px] text-foreground/85 italic bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5 mt-1 inline-block">
                  <span className="not-italic font-semibold text-amber-700 dark:text-amber-300"><T source="Your Note:" /></span> "{pendingCurrencyRequest.partnerNotes}"
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 self-start md:self-center shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={cancellingRequestId === pendingCurrencyRequest.id}
              onClick={() => handleCancelCurrencyRequest(pendingCurrencyRequest.id)}
              className="text-xs h-8.5 px-3 rounded-xl border-amber-500/40 hover:bg-amber-500/20 text-amber-900 dark:text-amber-100 font-semibold gap-1.5"
            >
              {cancellingRequestId === pendingCurrencyRequest.id ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <>
                  <X className="size-3.5" />
                  <span><T source="Cancel Request" /></span>
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsCurrencyHistoryModalOpen(true)}
              className="text-xs h-8.5 px-2.5 rounded-xl text-muted-foreground hover:text-foreground"
            >
              <History className="size-3.5 me-1" />
              <span><T source="History" /></span>
            </Button>
          </div>
        </div>
      )}

      {/* 3. Resolved Currency Status Notice (Cancelled / Declined) */}
      {latestResolvedRequest && latestResolvedRequest.status === "CANCELLED" && !dismissedNoticeIds.includes(latestResolvedRequest.id) && (
        <div className="rounded-2xl border-2 border-rose-500/30 bg-gradient-to-r from-rose-500/10 via-rose-500/5 to-card p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="grid size-10 place-items-center rounded-xl bg-rose-500/20 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5">
              <AlertCircle className="size-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sm text-foreground">
                  <T source="Scheduled Currency Transition Cancelled" />
                </span>
                <Badge variant="outline" className="text-[10px] border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold uppercase">
                  <T source="Cancelled" />
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <T
                  source="The scheduled transition to {requested} was cancelled by platform administration. Your active settlement currency remains {current}."
                  values={{
                    requested: latestResolvedRequest.requestedCurrency,
                    current: company?.preferredSettlementCurrency ?? "USD",
                  }}
                />
              </p>
              {latestResolvedRequest.adminNotes && (
                <p className="text-[11px] text-foreground/85 italic bg-rose-500/10 border border-rose-500/20 rounded-lg px-2.5 py-1.5 mt-1 inline-block">
                  <span className="not-italic font-semibold text-rose-700 dark:text-rose-300">
                    <T source="Platform Admin Note:" />
                  </span>{" "}
                  "{latestResolvedRequest.adminNotes}"
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 self-start md:self-center shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsCurrencyHistoryModalOpen(true)}
              className="text-xs h-8.5 px-3 rounded-xl border-rose-500/30 hover:bg-rose-500/15 text-rose-700 dark:text-rose-300 gap-1.5 font-semibold"
            >
              <History className="size-3.5" />
              <span><T source="View History" /></span>
            </Button>
            <Button permission="settings.edit"
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => dismissNotice(latestResolvedRequest.id)}
              className="text-xs h-8.5 px-2.5 rounded-xl text-muted-foreground hover:text-foreground"
              aria-label={translateUi("Dismiss notice")}
            >
              <X className="size-3.5 me-1" />
              <span><T source="Dismiss" /></span>
            </Button>
          </div>
        </div>
      )}

      {latestResolvedRequest && latestResolvedRequest.status === "REJECTED" && !dismissedNoticeIds.includes(latestResolvedRequest.id) && (
        <div className="rounded-2xl border-2 border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-card p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="grid size-10 place-items-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
              <AlertCircle className="size-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sm text-foreground">
                  <T source="Settlement Currency Request Declined" />
                </span>
                <Badge variant="outline" className="text-[10px] border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold uppercase">
                  <T source="Declined" />
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <T
                  source="Your request to change your settlement currency to {requested} was declined."
                  values={{
                    requested: latestResolvedRequest.requestedCurrency,
                  }}
                />
              </p>
              {latestResolvedRequest.adminNotes && (
                <p className="text-[11px] text-foreground/85 italic bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5 mt-1 inline-block">
                  <span className="not-italic font-semibold text-amber-700 dark:text-amber-300">
                    <T source="Reason:" />
                  </span>{" "}
                  "{latestResolvedRequest.adminNotes}"
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 self-start md:self-center shrink-0">
            <Button permission="settings.edit"
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setRequestedCurrency("");
                setCurrencyRequestNotes("");
                setIsCurrencyRequestModalOpen(true);
              }}
              className="text-xs h-8.5 px-3 rounded-xl border-amber-500/40 hover:bg-amber-500/20 text-amber-800 dark:text-amber-200 gap-1.5 font-semibold"
            >
              <Coins className="size-3.5" />
              <span><T source="New Request" /></span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsCurrencyHistoryModalOpen(true)}
              className="text-xs h-8.5 px-2.5 rounded-xl text-muted-foreground hover:text-foreground"
            >
              <History className="size-3.5 me-1" />
              <span><T source="History" /></span>
            </Button>
            <Button permission="settings.edit"
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => dismissNotice(latestResolvedRequest.id)}
              className="text-xs h-8.5 px-2.5 rounded-xl text-muted-foreground hover:text-foreground"
              aria-label={translateUi("Dismiss notice")}
            >
              <X className="size-3.5 me-1" />
              <span><T source="Dismiss" /></span>
            </Button>
          </div>
        </div>
      )}

      {/* Modern Tabs Navigation Bar with Scroll Affordance */}
      <ScrollableTabs
        tabs={tabItems.filter(item => allowedTabs.includes(item.id))}
        activeTab={activeTab}
        onTabChange={setActiveTab}
      />

      {/* TAB 1: Agency Commercial Profile */}
      {activeTab === "profile" && (
        <div className="space-y-6 animate-in fade-in-50 duration-200">
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="border-border/80 shadow-xs lg:col-span-8 flex flex-col justify-between">
              <CardHeader className="pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="grid size-10 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                      <Building2 className="size-5" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-bold text-foreground">
                        <T source={"Agency Commercial Profile"} />
                      </CardTitle>
                      <CardDescription className="text-xs text-muted-foreground">
                        <T source={"Registered B2B organization entity and operational contacts."} />
                      </CardDescription>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {company && (
                      <Badge
                        variant="outline"
                        className={`font-semibold text-[11px] px-2.5 py-0.5 rounded-full ${
                          company.status === "ACTIVE"
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : company.status === "PENDING_REVIEW"
                            ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            : "border-border bg-muted text-muted-foreground"
                        }`}
                      >
                        {company.status === "ACTIVE" && <Check className="size-3 me-1" />}
                        {company.status === "PENDING_REVIEW" && <Clock className="size-3 me-1" />}
                        <span>{localizedCode(company.status, translateUi)}</span>
                      </Badge>
                    )}

                    <Button permission="settings.edit"
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleOpenEdit}
                      disabled={loading || Boolean(error) || !company}
                      className="gap-1.5 text-xs font-semibold h-8 rounded-xl"
                    >
                      <Pencil className="size-3" />
                      <span><T source={"Edit Profile"} /></span>
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-4 text-xs">
                {loading && (
                  <div className="flex items-center justify-center py-12 text-muted-foreground">
                    <RefreshCw className="size-5 animate-spin mr-2" />
                    <span><T source={"Loading agency profile…"} /></span>
                  </div>
                )}

                {company && (
                  <>
                    <div className="rounded-2xl border border-border/80 bg-gradient-to-r from-card via-muted/30 to-card p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="size-11 rounded-xl bg-gradient-to-br from-primary/20 via-primary/10 to-primary/5 border border-primary/20 grid place-items-center font-bold text-primary text-base">
                            {(company.displayName || company.legalName || "A").slice(0, 1).toUpperCase()}
                          </div>
                          <div>
                            <span className="text-sm font-bold text-foreground">
                              {company.displayName || company.legalName}
                            </span>
                            <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                              <ShieldCheck className="size-3.5 text-emerald-500" />
                              <span>
                                <T source={"Legal Entity:"} />{" "}
                                <strong className="text-foreground font-medium">{company.legalName}</strong>
                              </span>
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="secondary" className="font-mono text-xs px-2.5 py-0.5 rounded-lg border border-border/60">
                            {company.preferredSettlementCurrency ?? <T source={"USD"} />}
                          </Badge>
                          {company.scheduledSettlementCurrency && (
                            <Badge variant="outline" className="text-[10px] border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 font-normal">
                              <Clock className="size-2.5 me-1 inline" />
                              <T source="Scheduled: {curr}" values={{ curr: company.scheduledSettlementCurrency }} />
                            </Badge>
                          )}
                          {pendingCurrencyRequest && (
                            <Badge variant="outline" className="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-normal">
                              <RefreshCw className="size-2.5 me-1 inline animate-spin" />
                              <T source="Pending ({curr})" values={{ curr: pendingCurrencyRequest.requestedCurrency }} />
                            </Badge>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setIsCurrencyHistoryModalOpen(true)}
                            className="h-6 px-2 text-[10px] font-semibold text-muted-foreground hover:text-foreground"
                          >
                            <History className="size-2.5 me-1" />
                            <T source="History" />
                          </Button>
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-1.5 hover:border-border transition-colors">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                          <span className="p-1 rounded-md bg-primary/10 text-primary">
                            <Briefcase className="size-3" />
                          </span>
                          <T source={"Business Category"} />
                        </span>
                        <p className="font-semibold text-foreground text-xs pl-0.5">
                          {company.businessType || <T source={"Tour Operator / Wholesaler"} />}
                        </p>
                      </div>

                      <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-1.5 hover:border-border transition-colors">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                          <span className="p-1 rounded-md bg-primary/10 text-primary">
                            <MapPin className="size-3" />
                          </span>
                          <T source={"Headquarters City & Country"} />
                        </span>
                        <p className="font-semibold text-foreground text-xs pl-0.5">
                          {[company.city, company.country].filter(Boolean).join(", ") || (
                            <T source={"Cairo, Egypt"} />
                          )}
                        </p>
                      </div>

                      <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-1.5 hover:border-border transition-colors">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                          <span className="p-1 rounded-md bg-primary/10 text-primary">
                            <User className="size-3" />
                          </span>
                          <T source={"Primary Administrator"} />
                        </span>
                        <p className="font-semibold text-foreground text-xs pl-0.5">
                          {company.contactName || <T source={"Not configured"} />}
                        </p>
                      </div>

                      <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-1.5 hover:border-border transition-colors">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                          <span className="p-1 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                            <Phone className="size-3" />
                          </span>
                          <T source={"Dispatch Phone / WhatsApp"} />
                        </span>
                        <p className="font-semibold text-foreground text-xs pl-0.5">
                          {company.contactPhone || <T source={"Not configured"} />}
                        </p>
                      </div>
                    </div>

                    {company.website && (
                      <div className="rounded-xl border border-border/70 bg-card p-3.5 flex items-center justify-between">
                        <span className="text-muted-foreground flex items-center gap-2">
                          <span className="p-1 rounded-md bg-muted text-muted-foreground">
                            <Link2 className="size-3.5" />
                          </span>
                          <span className="text-xs"><T source={"Website:"} /></span>
                        </span>
                        <a
                          href={company.website.startsWith("http") ? company.website : `https://${company.website}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-xs text-primary hover:underline flex items-center gap-1.5"
                        >
                          <span>{company.website}</span>
                          <ExternalLink className="size-3" />
                        </a>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>

            {/* Right: Company ID & Registration Metadata Card */}
            <div className="space-y-4 lg:col-span-4">
              <Card className="border-border/80 shadow-xs">
                <CardHeader>
                  <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                    <ShieldCheck className="size-4 text-emerald-500" />
                    <span><T source={"Partner Verification"} /></span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3.5 text-xs">
                  {company && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] text-muted-foreground font-medium"><T source={"Partner Company UUID"} /></span>
                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-border/70 bg-muted/40 font-mono text-[11px]">
                        <span className="truncate select-all">{company.id}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={handleCopyCompanyId}
                          className="size-7 shrink-0 rounded-lg"
                          title={translateUi("Copy Company ID")}
                        >
                          {hasCopiedId ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5 text-muted-foreground" />}
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="border-t border-border/60 pt-3 space-y-2 text-muted-foreground">
                    <p className="flex items-center justify-between">
                      <span><T source={"Partner Tier:"} /></span>
                      <strong className="text-foreground"><T source={"Wholesale B2B Agency"} /></strong>
                    </p>
                    <p className="flex items-center justify-between">
                      <span><T source={"Allocations:"} /></span>
                      <strong className="text-emerald-600 dark:text-emerald-400 font-semibold"><T source={"Zero Overbooking"} /></strong>
                    </p>
                    <p className="flex items-center justify-between">
                      <span><T source={"Cairo Desk Sync:"} /></span>
                      <strong className="text-foreground"><T source={"Cairo local time"} /></strong>
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Financial Terms & Settlement */}
      {activeTab === "finance" && (
        <div className="space-y-6 animate-in fade-in-50 duration-200">
          <div className="grid gap-6 md:grid-cols-2">
            <Card className="border-border/80 shadow-xs">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <Coins className="size-4.5" />
                  </div>
                  <span><T source={"Settlement Currency & Volume"} /></span>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  <T source={"Interparty invoices and B2B balances settle in this currency."} />
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs pt-1">
                <div className="rounded-xl border border-border/70 bg-card p-3.5 flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-foreground block"><T source={"Default Settlement Currency"} /></span>
                    <span className="text-[11px] text-muted-foreground"><T source={"Used for wholesale tour prices and statements"} /></span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className="font-mono text-xs">{company?.preferredSettlementCurrency ?? <T source={"USD"} />}</Badge>
                    {!pendingCurrencyRequest && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setRequestedCurrency("");
                          setCurrencyRequestNotes("");
                          setIsCurrencyRequestModalOpen(true);
                        }}
                        className="text-xs h-7.5 px-2.5 rounded-lg gap-1.5 font-semibold"
                      >
                        <RefreshCw className="size-3" />
                        <span><T source={"Request Change"} /></span>
                      </Button>
                    )}
                  </div>
                </div>

                {company?.scheduledSettlementCurrency && (
                  <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-3.5 flex items-start gap-2.5 text-xs text-blue-800 dark:text-blue-300">
                    <Clock className="size-4 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">
                        <T source="Scheduled Currency Change" />
                      </span>
                      <p className="text-[11px] opacity-90 mt-0.5">
                        <T source="Your contractual currency will automatically transition to {curr} on {date}." values={{ curr: company.scheduledSettlementCurrency, date: company.scheduledSettlementCurrencyEffectiveAt ? uiDateTimeFormat(undefined).format(new Date(company.scheduledSettlementCurrencyEffectiveAt)) : "" }} />
                      </p>
                    </div>
                  </div>
                )}

                {pendingCurrencyRequest && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-2 text-xs text-amber-800 dark:text-amber-300">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <RefreshCw className="size-4 shrink-0 mt-0.5 animate-spin" />
                        <div>
                          <span className="font-bold block">
                            <T source="Currency Change Request Pending Review" />
                          </span>
                          <p className="text-[11px] opacity-90 mt-0.5">
                            <T source="You requested to change currency to {curr}. Platform administrators have been notified." values={{ curr: pendingCurrencyRequest.requestedCurrency }} />
                          </p>
                          {pendingCurrencyRequest.partnerNotes && (
                            <p className="text-[11px] italic mt-1 bg-amber-500/10 p-2 rounded-lg">
                              "{pendingCurrencyRequest.partnerNotes}"
                            </p>
                          )}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={cancellingRequestId === pendingCurrencyRequest.id}
                        onClick={() => handleCancelCurrencyRequest(pendingCurrencyRequest.id)}
                        className="text-[11px] h-7 px-2.5 rounded-lg border-amber-500/40 hover:bg-amber-500/20 text-amber-900 dark:text-amber-100"
                      >
                        {cancellingRequestId === pendingCurrencyRequest.id ? <LoaderCircle className="size-3 animate-spin" /> : <T source="Cancel Request" />}
                      </Button>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-border/70 bg-card p-3.5 flex items-center justify-between">
                  <span className="font-semibold text-foreground"><T source={"Agency Volume Tier"} /></span>
                  <span className="font-bold text-foreground">{company?.estimatedMonthlyVolume ?? <T source={"Standard Tier"} />}</span>
                </div>

                {currencyRequests.length > 0 && (
                  <div className="pt-2 border-t border-border/50 space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                      <T source={"Currency Request History"} />
                    </span>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {currencyRequests.map((req) => (
                        <div key={req.id} className="p-2.5 rounded-lg bg-muted/40 border border-border/50 text-[11px] flex items-center justify-between">
                          <div>
                            <span className="font-bold text-foreground">{req.currentCurrency} → {req.requestedCurrency}</span>
                            <span className="text-muted-foreground block text-[10px]">
                              {uiDateTimeFormat(undefined).format(new Date(req.createdAt))}
                              {req.adminNotes && <T source={"• {value0}"} values={{ value0: (req.adminNotes) }} />}
                            </span>
                          </div>
                          <Badge variant={req.status === "APPROVED" ? "default" : req.status === "PENDING" ? "secondary" : "outline"} className="text-[10px]">
                            <LocalizedCode value={req.status} />
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-border/80 shadow-xs flex flex-col justify-between">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <Wallet className="size-4.5" />
                  </div>
                  <span><T source={"Financial Workspaces"} /></span>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  <T source={"Quick navigation to ledger, statements, and dispute resolution."} />
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 pt-1">
                <Button asChild variant="outline" size="sm" className="w-full justify-between h-9.5 text-xs rounded-xl hover:bg-muted/60 transition-colors">
                  <Link href="/partner/finance">
                    <span className="flex items-center gap-2.5">
                      <CreditCard className="size-3.5 text-primary" />
                      <span><T source={"Customer Payment Collections"} /></span>
                    </span>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="w-full justify-between h-9.5 text-xs rounded-xl hover:bg-muted/60 transition-colors">
                  <Link href="/partner/statements">
                    <span className="flex items-center gap-2.5">
                      <FileSpreadsheet className="size-3.5 text-emerald-500" />
                      <span><T source={"Monthly Invoices & Statements"} /></span>
                    </span>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="w-full justify-between h-9.5 text-xs rounded-xl hover:bg-muted/60 transition-colors">
                  <Link href="/partner/disputes">
                    <span className="flex items-center gap-2.5">
                      <ShieldAlert className="size-3.5 text-amber-500" />
                      <span><T source={"Commercial Dispute Desk"} /></span>
                    </span>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Payment Terms and Due Amounts */}
          {company?.status === "ACTIVE" ? (
            <PaymentTermsPanel
              base="/api/partner/bookings"
              mode="partner"
              refreshKey={0}
            />
          ) : (
            <Card className="border-border/80 shadow-xs bg-muted/20">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base font-bold text-foreground flex items-center gap-2.5">
                    <div className="grid size-9 place-items-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                      <Clock className="size-4.5" />
                    </div>
                    <span><T source={"Monthly Settlement Terms"} /></span>
                  </CardTitle>
                  <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold text-[10px] uppercase">
                    <T source={"Pending Activation"} />
                  </Badge>
                </div>
                <CardDescription className="text-xs text-muted-foreground mt-1">
                  <T source={"Contractual payment cycles, monthly settlement schedules, and overdue tracking will activate once compliance approval is complete."} />
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-1">
                <div className="rounded-xl border border-border/70 bg-card p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground"><T source={"Onboarding Stage:"} /></span>
                    <span className="font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-amber-500 animate-pulse" />
                      <T source={"Compliance Verification In Progress"} />
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground"><T source={"Wholesale Credit Terms:"} /></span>
                    <span className="font-medium text-foreground"><T source={"Configured upon partner activation"} /></span>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* TAB 3: Account Security & Password */}
      {activeTab === "security" && (
        <div className="space-y-6 animate-in fade-in-50 duration-200">
          <TwoFactorSettings />
          <ActiveSessions />
          <div className="grid gap-6 md:grid-cols-2">
            <Card className="border-border/80 shadow-xs">
              <CardHeader>
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                    <KeyRound className="size-4.5" />
                  </div>
                  <span><T source={"Update Account Password"} /></span>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  <T source={"Establish a secure 12+ character password. Updating terminates previous sessions on other devices."} />
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <form className="space-y-3.5 text-sm" onSubmit={(event) => void changePassword(event)}>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="p-curr">
                      <Lock className="size-3 text-muted-foreground" />
                      <T source={"Current Password"} />
                    </label>
                    <Input
                      id="p-curr"
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      required
                      disabled={savingPassword}
                      className="h-9.5 text-xs rounded-xl"
                      placeholder="••••••••••••"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                      <label htmlFor="p-new" className="flex items-center gap-1.5">
                        <Lock className="size-3 text-muted-foreground" />
                        <T source={"New Password"} />
                      </label>
                      <span className="text-[10px] text-muted-foreground font-normal">
                        {newPassword.length}<T source={"/12 min chars"} /></span>
                    </div>
                    <Input
                      id="p-new"
                      type="password"
                      autoComplete="new-password"
                      minLength={12}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      required
                      disabled={savingPassword}
                      className="h-9.5 text-xs rounded-xl"
                      placeholder="••••••••••••"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="p-conf">
                      <Lock className="size-3 text-muted-foreground" />
                      <T source={"Confirm New Password"} />
                    </label>
                    <Input
                      id="p-conf"
                      type="password"
                      autoComplete="new-password"
                      minLength={12}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                      disabled={savingPassword}
                      className="h-9.5 text-xs rounded-xl"
                      placeholder="••••••••••••"
                    />
                  </div>

                  <Button permission="settings.edit"
                    type="submit"
                    disabled={
                      savingPassword ||
                      !currentPassword ||
                      newPassword.length < 12 ||
                      newPassword !== confirmPassword
                    }
                    className="w-full h-9.5 font-semibold text-xs mt-2 rounded-xl"
                  >
                    {savingPassword ? (
                      <>
                        <RefreshCw className="size-3.5 animate-spin mr-1.5" />
                        <span><T source={"Updating password…"} /></span>
                      </>
                    ) : (
                      <span><T source={"Update Password"} /></span>
                    )}
                  </Button>
                </form>

                <div className="pt-2 border-t border-border/60">
                  <p className="text-xs text-muted-foreground">
                    <T source={"Forgot your current password?"} />{" "}
                    <Link className="text-primary font-medium hover:underline" href="/forgot-password">
                      <T source={"Request a reset link"} />
                    </Link>
                    .
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 shadow-xs">
              <CardHeader>
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="size-4.5" />
                  </div>
                  <span><T source={"Tenant Defense & Audit"} /></span>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  <T source={"Enterprise security policies protecting agency workflows and customer privacy."} />
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3.5 text-xs text-muted-foreground leading-relaxed">
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl border border-border/50 bg-card">
                  <span className="grid size-6 place-items-center rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">
                    <Check className="size-3.5" />
                  </span>
                  <span><T source={"All reservations and customer data are isolated to your agency tenant."} /></span>
                </div>
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl border border-border/50 bg-card">
                  <span className="grid size-6 place-items-center rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">
                    <Check className="size-3.5" />
                  </span>
                  <span><T source={"Password changes invalidate existing sessions across all browsers."} /></span>
                </div>
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl border border-border/50 bg-card">
                  <span className="grid size-6 place-items-center rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">
                    <Check className="size-3.5" />
                  </span>
                  <span><T source={"Booking cancellations and passenger amendments are signed with immutable audit stamps."} /></span>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 4: Operational Alert Preferences */}
      {activeTab === "notifications" && (
        <div className="space-y-6 animate-in fade-in-50 duration-200">
          <p role="status" className="sr-only">{loadingAlerts && <T source="Loading notification preferences…" />}</p>
          {alertsError && <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 p-4 text-sm"><span>{translateUi(alertsError)}</span><Button variant="outline" disabled={loadingAlerts} onClick={() => setAlertsRevision(value => value + 1)}><T source="Retry" /></Button></div>}
          <p className="text-sm text-muted-foreground"><T source="These preferences belong to your account. Critical operational warnings about missing booking requirements are always delivered." /></p>
          <Card className="border-border/80 shadow-xs">
            <CardHeader className="flex flex-row items-center justify-between pb-4">
              <div className="space-y-1">
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                    <Bell className="size-4.5" />
                  </div>
                  <span><T source={"Agency Operational Alerts"} /></span>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  <T source={"Choose real-time alerts for booking dispatches, capacity holds, statements, and message threads."} />
                </CardDescription>
              </div>

              <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs rounded-xl h-8">
                <Link href="/partner/notifications">
                  <span><T source={"View Activity Feed"} /></span>
                  <ArrowRight className="size-3" />
                </Link>
              </Button>
            </CardHeader>

            <CardContent className="space-y-3">
              <div className="grid gap-3.5 sm:grid-cols-2" aria-busy={loadingAlerts}>
                <div className="flex items-center justify-between p-3.5 rounded-xl border border-border/70 bg-card hover:border-border transition-colors">
                  <div className="flex items-start gap-3">
                    <span className="grid size-8 place-items-center rounded-lg border border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                      <CalendarCheck2 className="size-4" />
                    </span>
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-foreground"><T source={"Booking Confirmations & Seat Locks"} /></p>
                      <p className="text-[11px] text-muted-foreground"><T source={"Receive immediate voucher and capacity confirmation notices."} /></p>
                    </div>
                  </div>
                  {loadingAlerts ? <Skeleton className="h-8 w-18 shrink-0 rounded-xl" /> : <Button
                    type="button"
                    variant={partnerAlerts.bookingConfirmations ? "selected" : "outline"}
                    size="sm"
                    disabled={loadingAlerts || !alertsLoaded || savingAlert !== null}
                    onClick={() => togglePartnerAlert("bookingConfirmations")}
                    className={`h-8 text-xs font-semibold min-w-18 rounded-xl shrink-0 ${
                      partnerAlerts.bookingConfirmations ? "shadow-2xs" : "text-muted-foreground"
                    }`}
                  >
                    <T source={!alertsLoaded ? "Unavailable" : partnerAlerts.bookingConfirmations ? "Active" : "Muted"} />
                  </Button>}
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-xl border border-border/70 bg-card hover:border-border transition-colors">
                  <div className="flex items-start gap-3">
                    <span className="grid size-8 place-items-center rounded-lg border border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
                      <Navigation className="size-4" />
                    </span>
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-foreground"><T source={"Pickup Arrangements"} /></p>
                      <p className="text-[11px] text-muted-foreground"><T source={"Alert when driver name and vehicle details are assigned for guest transfers."} /></p>
                    </div>
                  </div>
                  {loadingAlerts ? <Skeleton className="h-8 w-18 shrink-0 rounded-xl" /> : <Button
                    type="button"
                    variant={partnerAlerts.pickupDispatches ? "selected" : "outline"}
                    size="sm"
                    disabled={loadingAlerts || !alertsLoaded || savingAlert !== null}
                    onClick={() => togglePartnerAlert("pickupDispatches")}
                    className={`h-8 text-xs font-semibold min-w-18 rounded-xl shrink-0 ${
                      partnerAlerts.pickupDispatches ? "shadow-2xs" : "text-muted-foreground"
                    }`}
                  >
                    <T source={!alertsLoaded ? "Unavailable" : partnerAlerts.pickupDispatches ? "Active" : "Muted"} />
                  </Button>}
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-xl border border-border/70 bg-card hover:border-border transition-colors">
                  <div className="flex items-start gap-3">
                    <span className="grid size-8 place-items-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">
                      <FileSpreadsheet className="size-4" />
                    </span>
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-foreground"><T source={"Monthly Invoices & Statement Releases"} /></p>
                      <p className="text-[11px] text-muted-foreground"><T source={"Notify primary administrator when new accounting statements are issued."} /></p>
                    </div>
                  </div>
                  {loadingAlerts ? <Skeleton className="h-8 w-18 shrink-0 rounded-xl" /> : <Button
                    type="button"
                    variant={partnerAlerts.statementReleases ? "selected" : "outline"}
                    size="sm"
                    disabled={loadingAlerts || !alertsLoaded || savingAlert !== null}
                    onClick={() => togglePartnerAlert("statementReleases")}
                    className={`h-8 text-xs font-semibold min-w-18 rounded-xl shrink-0 ${
                      partnerAlerts.statementReleases ? "shadow-2xs" : "text-muted-foreground"
                    }`}
                  >
                    <T source={!alertsLoaded ? "Unavailable" : partnerAlerts.statementReleases ? "Active" : "Muted"} />
                  </Button>}
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-xl border border-border/70 bg-card hover:border-border transition-colors">
                  <div className="flex items-start gap-3">
                    <span className="grid size-8 place-items-center rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5">
                      <ShieldAlert className="size-4" />
                    </span>
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-foreground"><T source={"Dispute Decisions & Claim Resolutions"} /></p>
                      <p className="text-[11px] text-muted-foreground"><T source={"Updates when the Cairo Compliance Desk rulings are posted."} /></p>
                    </div>
                  </div>
                  {loadingAlerts ? <Skeleton className="h-8 w-18 shrink-0 rounded-xl" /> : <Button
                    type="button"
                    variant={partnerAlerts.disputeRulings ? "selected" : "outline"}
                    size="sm"
                    disabled={loadingAlerts || !alertsLoaded || savingAlert !== null}
                    onClick={() => togglePartnerAlert("disputeRulings")}
                    className={`h-8 text-xs font-semibold min-w-18 rounded-xl shrink-0 ${
                      partnerAlerts.disputeRulings ? "shadow-2xs" : "text-muted-foreground"
                    }`}
                  >
                    <T source={!alertsLoaded ? "Unavailable" : partnerAlerts.disputeRulings ? "Active" : "Muted"} />
                  </Button>}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 5: Preferences & Regional Time */}
      {activeTab === "preferences" && (
        <div className="space-y-6 animate-in fade-in-50 duration-200">
          <div className="grid gap-6 md:grid-cols-2">
            <Card className="border-border/80 shadow-xs">
              <CardHeader>
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                    <Clock className="size-4.5" />
                  </div>
                  <span><T source={"Regional Time Synchronization"} /></span>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  <T source={"Operating schedule for tours, booking cutoff times, and Cairo dispatch coordination."} />
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="rounded-xl border border-border/70 bg-card p-4 space-y-1.5">
                  <p className="font-bold text-foreground flex items-center gap-2">
                    <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span><T source={"Operating Timezone:"} />{" "}<T source={"Africa/Cairo"} /></span>
                  </p>
                  <p className="text-muted-foreground leading-relaxed"><T source="Tour Time Slots and cutoffs use Cairo local time, including applicable daylight-saving changes. The confirmed service time remains frozen for your booking." /></p>
                  <Badge variant="outline" className="font-mono text-xs border-emerald-500/30 text-emerald-600 dark:text-emerald-400 mt-2 px-2.5 py-0.5 rounded-lg">
                    <CairoClock fallback={translateUi("Cairo local time")} />
                  </Badge>
                </div>
              </CardContent>
            </Card>

            {/* Right column: Display & Theme and Interface language as two separate cards */}
            <div className="flex flex-col gap-6">
            <Card className="border-border/80 shadow-xs">
              {/* Display & Theme: bold heading, then the theme switch under it */}
              <CardHeader>
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <Sparkles className="size-4.5" />
                  </div>
                  <span><T source={"Display & Theme"} /></span>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  <T source={"Personalize your portal workspace visual theme."} />
                </CardDescription>
              </CardHeader>
              <CardContent className="pb-5">
                <div className="flex min-h-16 items-center justify-between gap-4 py-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-foreground"><T source={"Interface Theme Mode"} /></p>
                    <p className="text-[11px] text-muted-foreground"><T source={"Switch between dark and light themes."} /></p>
                  </div>
                  <div className="shrink-0"><ThemeToggle /></div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 shadow-xs">
              {/* Interface language: bold heading, then the language dropdown under it */}
              <CardHeader>
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                    <Languages className="size-4.5" />
                  </div>
                  <span><T source="Interface language" /></span>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  <T source="Choose your personal interface language. Agency details and confirmed booking prices are unchanged." />
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex min-h-16 items-center justify-between gap-4 py-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-foreground"><T source="Select language" /></p>
                    <p className="text-[11px] text-muted-foreground"><T source="Interface language" /></p>
                  </div>
                  <div className="shrink-0"><LanguageSwitcher /></div>
                </div>
              </CardContent>
            </Card>
            </div>
          </div>
        </div>
      )}

      {/* EDIT PROFILE POP-UP MODAL (DIALOG) */}
      {(() => {
        const isProfileDirty = Boolean(
          company && (
            editDisplayName !== (company.displayName ?? "") ||
            editBusinessType !== (company.businessType ?? "Tour Operator / Wholesaler") ||
            editCountry !== (company.country ?? "Egypt") ||
            editCity !== (company.city ?? "Cairo") ||
            editWebsite !== (company.website ?? "") ||
            editContactName !== (company.contactName ?? "") ||
            editContactPhone !== (company.contactPhone ?? "")
          )
        );
        return (
          <DialogRoot open={isEditOpen} onOpenChange={open => { if (!savingProfile) setIsEditOpen(open); }}>
            <DialogContent
              className="fp-themed-dialog sm:max-w-2xl max-h-[90vh] flex flex-col p-0 overflow-hidden rounded-2xl"
              onInteractOutside={(event) => {
                if (savingProfile || isProfileDirty) {
                  event.preventDefault();
                }
              }}
            >
              <form onSubmit={handleSaveProfile} className="flex flex-col min-h-0 flex-1">
            <DialogHeader className="px-5 py-4 sm:px-6 bg-muted/30 border-b border-border/60 shrink-0">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary shrink-0">
                  <Building2 className="size-5" />
                </div>
                <div>
                  <DialogTitle className="text-base sm:text-lg font-bold text-foreground">
                    <T source={"Edit Agency Operational Profile"} />
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    <T source={"Update your agency trading name, dispatch telephone, and operational parameters."} />
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <DialogBody className="space-y-5 px-5 py-5 sm:px-6 overflow-y-auto flex-1 min-h-0">
              {editError && (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive font-medium flex items-center gap-2"
                >
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{translateUi(editError)}</span>
                </div>
              )}

              {/* Group 1: Corporate & Brand Identity */}
              <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-3.5 shadow-2xs">
                <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                  <Building2 className="size-3.5 text-primary" />
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    <T source={"1. Corporate & Brand Identity"} />
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {/* Locked Legal Name */}
                  <div className="space-y-1.5 sm:col-span-2">
                    <label htmlFor="partner-legal-name" className="text-xs font-semibold text-foreground flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <T source={"Legal Company Name"} />
                        <span className="text-destructive">*</span>
                      </span>
                      <Badge variant="outline" className="text-[10px] gap-1 border-muted-foreground/30 text-muted-foreground">
                        <Lock className="size-2.5" />
                        <span><T source={"Compliance Locked"} /></span>
                      </Badge>
                    </label>
                    <Input
                      id="partner-legal-name"
                      value={company?.legalName ?? ""}
                      disabled
                      className="h-10 text-xs bg-muted/50 cursor-not-allowed font-medium rounded-xl"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      <T source={"Official legal entity as recorded on your tourism license."} />
                    </p>
                  </div>

                  {/* Trading / Display Brand Name */}
                  <div className="space-y-1.5">
                    <label htmlFor="partner-display-name" className="text-xs font-semibold text-foreground flex items-center justify-between">
                      <span><T source={"Brand / Trading Display Name"} /></span>
                      <span className="text-[10px] text-muted-foreground font-normal"><T source={"(Optional)"} /></span>
                    </label>
                    <Input
                      id="partner-display-name"
                      disabled={savingProfile}
                      value={editDisplayName}
                      onChange={(e) => setEditDisplayName(e.target.value)}
                      placeholder={company?.legalName ?? translateUi("e.g. Sunrise Nile Tours")}
                      className="h-10 text-xs rounded-xl"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      <T source={"Shown on booking vouchers, confirmation receipts, and customer statements."} />
                    </p>
                  </div>

                  {/* Business Category */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="partner-business-type">
                      <T source={"Business Category"} />
                    </label>
                    <Select
                      id="partner-business-type"
                      aria-label={translateUi("Business Category")}
                      disabled={savingProfile}
                      value={editBusinessType}
                      onChange={(e) => setEditBusinessType(e.target.value)}
                      className="w-full h-10 rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      {businessCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {<T source={cat} />}
                        </option>
                      ))}
                    </Select>
                    <p className="text-[11px] text-muted-foreground">
                      <T source={"Your operational classification on the Fourth Piramida B2B network."} />
                    </p>
                  </div>
                </div>
              </div>

              {/* Group 2: Headquarters & Online Presence */}
              <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-3.5 shadow-2xs">
                <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                  <MapPin className="size-3.5 text-primary" />
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    <T source={"2. Headquarters & Web Presence"} />
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="partner-city" className="text-xs font-semibold text-foreground">
                      <T source={"City of Operation"} />
                    </label>
                    <div className="relative">
                      <Input
                        id="partner-city"
                        disabled={savingProfile}
                        value={editCity}
                        onChange={(e) => setEditCity(e.target.value)}
                        placeholder={translateUi("e.g. Cairo")}
                        className="h-10 text-xs ps-8 rounded-xl"
                      />
                      <Building2 className="size-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="partner-country" className="text-xs font-semibold text-foreground">
                      <T source={"Country"} />
                    </label>
                    <div className="relative">
                      <Input
                        id="partner-country"
                        disabled={savingProfile}
                        value={editCountry}
                        onChange={(e) => setEditCountry(e.target.value)}
                        placeholder={translateUi("e.g. Egypt")}
                        className="h-10 text-xs ps-8 rounded-xl"
                      />
                      <MapPin className="size-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label htmlFor="partner-website" className="text-xs font-semibold text-foreground">
                      <T source={"Official Agency Website"} />
                    </label>
                    <div className="relative">
                      <Input
                        id="partner-website"
                        disabled={savingProfile}
                        type="url"
                        value={editWebsite}
                        onChange={(e) => setEditWebsite(e.target.value)}
                        placeholder={translateUi("https://agency.com")}
                        className="h-10 text-xs ps-8 rounded-xl"
                      />
                      <Link2 className="size-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Group 3: Operations & Dispatch Contacts */}
              <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-3.5 shadow-2xs">
                <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                  <User className="size-3.5 text-primary" />
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    <T source={"3. Primary Operations & Dispatch Contact"} />
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="partner-contact-name" className="text-xs font-semibold text-foreground">
                      <T source={"Primary Operations Contact"} />
                    </label>
                    <div className="relative">
                      <Input
                        id="partner-contact-name"
                        disabled={savingProfile}
                        value={editContactName}
                        onChange={(e) => setEditContactName(e.target.value)}
                        placeholder={translateUi("e.g. Tarek Mansour")}
                        className="h-10 text-xs ps-8 rounded-xl"
                      />
                      <User className="size-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="partner-contact-phone" className="text-xs font-semibold text-foreground">
                      <T source={"Dispatch Telephone / WhatsApp Line"} />
                    </label>
                    <div className="relative">
                      <WhatsAppInput id="partner-contact-phone" disabled={savingProfile} value={editContactPhone} onChange={(e) => setEditContactPhone(e)} />
                      <Phone className="size-3.5 text-emerald-500 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      <T source={"Used for urgent pickup coordination on the tour date."} />
                    </p>
                  </div>
                </div>
              </div>

              {/* Group 4: Commercial Settlement Currency */}
              <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-3.5 shadow-2xs">
                <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                  <CreditCard className="size-3.5 text-primary" />
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    <T source={"4. Settlement Currency"} />
                  </span>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between p-3 rounded-xl border border-border/60 bg-muted/30">
                    <div>
                      <span className="text-xs font-bold text-foreground">
                        {company?.preferredSettlementCurrency ?? <T source={"USD"} />}
                      </span>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        <T source={"Official billing and tour settlement currency."} />
                      </p>
                    </div>
                    <Badge variant="secondary" className="font-mono text-xs">
                      <T source={"Controlled"} />
                    </Badge>
                  </div>

                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    <T source={"Settlement currency changes are protected to maintain ledger consistency. Submit a currency change request for administrator approval."} />
                  </p>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setIsEditOpen(false);
                      setRequestedCurrency("");
                      setCurrencyRequestNotes("");
                      setIsCurrencyRequestModalOpen(true);
                    }}
                    className="text-xs h-8 rounded-lg gap-1.5 font-semibold"
                  >
                    <RefreshCw className="size-3" />
                    <span><T source={"Request Currency Change"} /></span>
                  </Button>
                </div>
              </div>
            </DialogBody>

            <DialogFooter className="px-5 py-3.5 sm:px-6 bg-muted/20 border-t border-border/60 shrink-0 flex items-center justify-between gap-3">
              <div className="text-[11px] text-muted-foreground hidden sm:block">
                <T source={"Changes update immediately across your active agency profile."} />
              </div>
              <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                <DialogClose asChild>
                  <Button type="button" variant="outline" size="sm" disabled={savingProfile} className="h-9 px-4 text-xs font-medium rounded-xl">
                    <T source={"Cancel"} />
                  </Button>
                </DialogClose>

                <Button permission="settings.edit"
                  type="submit"
                  size="sm"
                  disabled={savingProfile}
                  className="gap-2 h-9 px-5 text-xs font-semibold rounded-xl shadow-xs"
                >
                  {savingProfile ? (
                    <>
                      <LoaderCircle className="size-3.5 animate-spin" />
                      <span><T source={"Saving…"} /></span>
                    </>
                  ) : (
                    <>
                      <Check className="size-3.5" />
                      <span><T source={"Save Changes"} /></span>
                    </>
                  )}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>
    );
  })()}

      {/* REQUEST CURRENCY CHANGE DIALOG */}
      <DialogRoot open={isCurrencyRequestModalOpen} onOpenChange={setIsCurrencyRequestModalOpen}>
        <DialogContent className="fp-themed-dialog sm:max-w-lg flex flex-col p-0 overflow-hidden rounded-2xl">
          <form onSubmit={handleSubmitCurrencyRequest} className="flex flex-col min-h-0 flex-1">
            <DialogHeader className="px-5 py-4 sm:px-6 bg-muted/30 border-b border-border/60 shrink-0">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary shrink-0">
                  <Coins className="size-5" />
                </div>
                <div>
                  <DialogTitle className="text-base sm:text-lg font-bold text-foreground">
                    <T source={"Request Settlement Currency Change"} />
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    <T source={"Submit a formal request to platform administrators to update your contractual currency."} />
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <DialogBody className="space-y-4 px-5 py-5 sm:px-6 overflow-y-auto">
              {(currencyLoadError || currencyRequestsError) && (
                <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{currencyLoadError || currencyRequestsError}</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void loadSupportedCurrencies();
                      void loadCurrencyRequests();
                    }}
                    className="h-7 text-xs px-2.5"
                  >
                    <T source="Retry" />
                  </Button>
                </div>
              )}

              {pendingCurrencyRequest && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertCircle className="size-3.5 text-amber-600 shrink-0" />
                    <span><T source="Pending Request Exists" /></span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    <T source="You already have an active request to change currency to {code} submitted on {date}. Submitting this form will automatically replace your previous pending request." values={{ code: pendingCurrencyRequest.requestedCurrency, date: uiDateTimeFormat(undefined).format(new Date(pendingCurrencyRequest.createdAt)) }} />
                  </p>
                </div>
              )}

              <div className="rounded-xl border border-border/70 bg-card p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                    <T source={"Current Settlement Currency"} />
                  </span>
                  <span className="text-sm font-bold text-foreground">
                    {company?.preferredSettlementCurrency ?? translateUi("USD")}
                  </span>
                </div>
                <Badge variant="outline" className="font-mono text-xs">
                  <T source={"Active"} />
                </Badge>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-foreground">
                  <T source={"Requested New Currency *"} />
                </label>
                {loadingCurrencies ? (
                  <div className="flex items-center justify-center p-6 text-xs text-muted-foreground gap-2">
                    <LoaderCircle className="size-4 animate-spin text-primary" />
                    <span><T source="Loading settlement currencies..." /></span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {supportedCurrencies
                      .filter((c) => c.code !== (company?.preferredSettlementCurrency ?? "USD"))
                      .map((curr) => {
                        const isSelected = requestedCurrency === curr.code;
                        return (
                          <button
                            key={curr.code}
                            type="button"
                            onClick={() => setRequestedCurrency(curr.code)}
                            className={cn(
                              "flex flex-col items-center justify-center p-3 rounded-xl border text-center transition-all cursor-pointer",
                              isSelected
                                ? "border-[#d4af37] bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#f3d982] shadow-xs font-bold"
                                : "border-border/70 bg-card hover:bg-muted/40 text-foreground"
                            )}
                          >
                            <span className="text-base font-black">{curr.code}</span>
                            <span className="text-[10px] text-muted-foreground mt-0.5"><T source={curr.displayName} /></span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="currency-request-notes" className="text-xs font-semibold text-foreground">
                  <T source={"Reason / Operational Context"} />{" "}
                  <span className="text-muted-foreground font-normal">({translateUi("Optional")})</span>
                </label>
                <textarea
                  id="currency-request-notes"
                  rows={3}
                  value={currencyRequestNotes}
                  onChange={(e) => setCurrencyRequestNotes(e.target.value)}
                  placeholder={translateUi("Explain why you are changing currency (e.g., European banking integration, local market expansion)...")}
                  className="w-full rounded-xl border border-input bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-[#d4af37] resize-none"
                />
              </div>

              <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-xs text-muted-foreground leading-relaxed flex items-start gap-2.5">
                <AlertCircle className="size-4 text-blue-500 shrink-0 mt-0.5" />
                <span>
                  <T source={"Platform administrators will review your request. Administrators can approve the change immediately, schedule it for a future date (e.g. tomorrow or next billing cycle), or request more details."} />
                </span>
              </div>
            </DialogBody>

            <DialogFooter className="px-5 py-4 sm:px-6 bg-muted/20 border-t border-border/60 flex justify-end gap-2.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsCurrencyRequestModalOpen(false)}
                disabled={submittingCurrencyRequest}
                className="text-xs h-9 rounded-xl"
              >
                <T source={"Cancel"} />
              </Button>
              <Button permission="settings.edit"
                type="submit"
                size="sm"
                disabled={!requestedCurrency || submittingCurrencyRequest || loadingCurrencies || loadingCurrencyRequests || Boolean(currencyLoadError) || Boolean(currencyRequestsError)}
                className="text-xs h-9 rounded-xl font-bold gap-1.5"
              >
                {submittingCurrencyRequest && <LoaderCircle className="size-3.5 animate-spin" />}
                <span><T source={"Submit Request"} /></span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      {/* CURRENCY REQUEST HISTORY DIALOG */}
      <DialogRoot open={isCurrencyHistoryModalOpen} onOpenChange={setIsCurrencyHistoryModalOpen}>
        <DialogContent className="fp-themed-dialog sm:max-w-2xl flex flex-col p-0 overflow-hidden rounded-2xl max-h-[85vh]">
          <DialogHeader className="px-5 py-4 sm:px-6 bg-muted/30 border-b border-border/60 shrink-0">
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary shrink-0">
                <History className="size-5" />
              </div>
              <div>
                <DialogTitle className="text-base sm:text-lg font-bold text-foreground">
                  <T source={"Settlement Currency History & Requests"} />
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  <T source={"Audit log of all currency change requests, schedules, and administrator reviews."} />
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <DialogBody className="space-y-4 px-5 py-5 sm:px-6 overflow-y-auto">
            {/* Active & Scheduled Summary */}
            <div className="grid sm:grid-cols-2 gap-3 pb-3 border-b border-border/60">
              <div className="p-3.5 rounded-xl border border-border/70 bg-card">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                  <T source="Active Settlement Currency" />
                </span>
                <span className="text-base font-black font-mono text-foreground mt-0.5 block">
                  {company?.preferredSettlementCurrency ?? translateUi("USD")}
                </span>
              </div>
              <div className="p-3.5 rounded-xl border border-blue-500/30 bg-blue-500/5">
                <span className="text-[10px] font-semibold text-blue-700 dark:text-blue-300 uppercase tracking-wider block">
                  <T source="Scheduled Transition" />
                </span>
                {company?.scheduledSettlementCurrency ? (
                  <div className="mt-0.5">
                    <span className="text-base font-black font-mono text-blue-700 dark:text-blue-300">
                      {company.scheduledSettlementCurrency}
                    </span>
                    <span className="text-[11px] text-muted-foreground block">
                      <T source="Effective: {date}" values={{ date: company.scheduledSettlementCurrencyEffectiveAt ? uiDateTimeFormat(undefined).format(new Date(company.scheduledSettlementCurrencyEffectiveAt)) : "" }} />
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground italic mt-0.5 block">
                    <T source="No upcoming changes scheduled" />
                  </span>
                )}
              </div>
            </div>

            {/* History List */}
            {currencyRequests.length === 0 ? (
              <div className="py-8 text-center text-muted-foreground">
                <Coins className="size-8 mx-auto mb-2 opacity-40" />
                <p className="text-xs"><T source="No currency change requests have been submitted yet." /></p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {currencyRequests.map((req) => (
                  <div key={req.id} className="p-3.5 rounded-xl border border-border/70 bg-card space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-foreground">
                          {req.currentCurrency} → {req.requestedCurrency}
                        </span>
                        <Badge
                          variant={
                            req.status === "APPROVED"
                              ? "default"
                              : req.status === "PENDING"
                              ? "secondary"
                              : req.status === "REJECTED"
                              ? "destructive"
                              : "outline"
                          }
                          className="text-[10px] uppercase font-bold"
                        >
                          <LocalizedCode value={req.status} />
                        </Badge>
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        {uiDateTimeFormat(undefined).format(new Date(req.createdAt))}
                      </span>
                    </div>

                    <div className="text-[11px] text-muted-foreground space-y-1">
                      <p>
                        <T source="Requested by:" /> <strong>{req.requestedBy.name}</strong> ({req.requestedBy.email})
                      </p>
                      {req.effectiveDate && (
                        <p className="text-blue-600 dark:text-blue-400 font-medium">
                          <Clock className="size-3 inline me-1" />
                          <T source="Effective transition date: {date}" values={{ date: uiDateTimeFormat(undefined).format(new Date(req.effectiveDate)) }} />
                        </p>
                      )}
                      {req.partnerNotes && (
                        <p className="italic bg-muted/40 p-2 rounded-lg border border-border/40 text-foreground/85">
                          <span className="not-italic font-semibold text-muted-foreground"><T source="Reason:" /></span> "{req.partnerNotes}"
                        </p>
                      )}
                      {req.adminNotes && (
                        <p className="bg-primary/5 p-2 rounded-lg border border-primary/20 text-foreground/85">
                          <span className="font-semibold text-primary"><T source="Platform Admin Note:" /></span> {req.adminNotes}
                        </p>
                      )}
                      {req.appliedAt && (
                        <p className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          <Check className="size-3 inline me-1" />
                          <T source="Active and applied on {date}" values={{ date: uiDateTimeFormat(undefined).format(new Date(req.appliedAt)) }} />
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </DialogBody>

          <DialogFooter className="px-5 py-3 sm:px-6 bg-muted/20 border-t border-border/60 flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsCurrencyHistoryModalOpen(false)}
              className="text-xs h-8.5 rounded-xl"
            >
              <T source={"Close"} />
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
    </div>
  );
}

