"use client";
import { WhatsAppInput } from "@/components/whatsapp-input";
import { useAccess } from "@/components/access-provider";
import { cn } from "@/lib/utils";
import { useCursorPagination } from "@/components/ui/pagination";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { Select } from "@/components/ui/select";

import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";

import { LocalizedCode, localizedCode } from "@/components/localized-code";
import { T, useT } from "@/components/localization-provider";
import { uiDateTimeFormat  } from "@/lib/locale-format";


import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Ban,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  CircleDot,
  Coins,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderTree,
  History,
  KeyRound,
  Link2,
  LoaderCircle,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  User,
  UserPlus,
  Users,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import { toast } from "@/components/ui/toast";
import { reportFormError, type FieldErrorRule } from "@/lib/form-error-feedback";
import {
  Card,
  CardContent,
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

import { partnerStatuses, businessCategories, supportedCurrencies, volumeTiers, workflowActions, inviteableStatuses, formatDate, StatusBadge, type PartnerStatus, type PartnerCompany, type CurrencyChangeRequest, type PartnerResponse, type Invitation, type Operator, type TeamEntry, type InvitationCreateResponse, type InvitationMutationResponse, type WorkflowAction } from "@/components/partner-detail-data";
export type { PartnerStatus, PartnerCompany, InvitationStatus, Invitation } from "@/components/partner-detail-data";

function redirectToLogin(): never {
  window.location.assign("/login");
  throw new Error("Session expired.");
}

function getPartnerInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "P"
  );
}

function getWhatsAppHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^0-9]/g, "");
  return digits ? `https://wa.me/${digits}` : null;
}

function getPhoneHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/[^0-9+]/g, "");
  return cleaned ? `tel:${cleaned}` : null;
}

type TabType = "overview" | "workflow";

export function PartnerDetail({
  partnerId,
}: Readonly<{
  partnerId: string;
}>) {
  const translateUi = useT();
  const [partner, setPartner] = useState<PartnerCompany | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Invitations State
  const access = useAccess(), canManageTeam = !access || access.owner;
  const [invitations, setInvitations] = useState<readonly Invitation[]>([]);
  const [isLoadingInvitations, setIsLoadingInvitations] = useState(false);
  const [operators, setOperators] = useState<readonly Operator[]>([]);
  const [isLoadingOperators, setIsLoadingOperators] = useState(false);
  const [operatorLoadError, setOperatorLoadError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Operator | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // Password Reset Link State
  const [resetTarget, setResetTarget] = useState<Operator | null>(null);
  const [resetResult, setResetResult] = useState<{ resetUrl: string; email: string; name: string; expiresAt: string } | null>(null);
  const [isGeneratingReset, setIsGeneratingReset] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [copiedResetUrl, setCopiedResetUrl] = useState(false);

  // Active Tab & Filters
  const [activeTab, setActiveTab] = useState<TabType>("overview");
  const [teamStatusFilter, setTeamStatusFilter] = useState<"all" | "active" | "pending">("all");

  // Copy States
  const [copiedId, setCopiedId] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [copiedContactEmail, setCopiedContactEmail] = useState(false);
  const [copiedContactPhone, setCopiedContactPhone] = useState(false);

  // Edit Profile Dialog
  const [editOpen, setEditOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Status Transition Dialog
  const [pendingAction, setPendingAction] = useState<WorkflowAction | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [transitionError, setTransitionError] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<PartnerStatus | "">("");

  // Invite Operator Dialog
  const [inviteOpen, setInviteOpen] = useState(false);
  const [isInviting, setIsInviting] = useState(false);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [copiedCreatedUrl, setCopiedCreatedUrl] = useState(false);

  // Revoke Invitation Dialog
  const [revokeTarget, setRevokeTarget] = useState<Invitation | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  // Currency change requests state
  const [currencyRequests, setCurrencyRequests] = useState<readonly CurrencyChangeRequest[]>([]);
  const [isLoadingCurrencyRequests, setIsLoadingCurrencyRequests] = useState(false);
  const [decisionModalOpen, setDecisionModalOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<CurrencyChangeRequest | null>(null);
  const [decisionType, setDecisionType] = useState<"APPROVE_INSTANT" | "APPROVE_SCHEDULED" | "REJECT">("APPROVE_INSTANT");
  const [decisionEffectiveDate, setDecisionEffectiveDate] = useState("");
  const [decisionAdminNotes, setDecisionAdminNotes] = useState("");
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);
  const pendingCurrencyRequest = currencyRequests.find((r) => r.status === "PENDING");

  // Load Partner
  const loadCurrencyRequests = useCallback(async (signal?: AbortSignal) => {
    setIsLoadingCurrencyRequests(true);
    try {
      const response = await fetch(
        `/api/platform/partners/${encodeURIComponent(partnerId)}/currency-requests`,
        { method: "GET", cache: "no-store", ...(signal ? { signal } : {}) },
      );
      if (response.ok) {
        const payload = (await response.json()) as { data?: readonly CurrencyChangeRequest[] };
        if (!signal?.aborted && payload.data) {
          setCurrencyRequests(payload.data);
        }
      }
    } catch {
      // Ignore currency request fetch errors
    } finally {
      if (!signal?.aborted) setIsLoadingCurrencyRequests(false);
    }
  }, [partnerId]);

  const handleSubmitDecision = async () => {
    if (!selectedRequest) return;
    if (decisionType === "APPROVE_SCHEDULED" && !decisionEffectiveDate) {
      toast.error(translateUi("Please specify an effective date."));
      return;
    }
    if (decisionType === "REJECT" && !decisionAdminNotes.trim()) {
      toast.error(translateUi("Please provide a reason for declining the request."));
      return;
    }
    setIsSubmittingDecision(true);
    try {
      const response = await fetch(
        `/api/platform/partners/${encodeURIComponent(partnerId)}/currency-requests/${encodeURIComponent(selectedRequest.id)}/decision`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            decision: decisionType,
            effectiveDate: decisionType === "APPROVE_SCHEDULED" ? decisionEffectiveDate : null,
            adminNotes: decisionAdminNotes.trim() || null,
          }),
        },
      );
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.message || "Unable to save currency request decision.");
      }
      toast.success(
        decisionType === "APPROVE_INSTANT"
          ? translateUi("Currency change approved and active immediately.")
          : decisionType === "APPROVE_SCHEDULED"
          ? translateUi("Currency change approved and scheduled.")
          : translateUi("Currency change request declined."),
      );
      setDecisionModalOpen(false);
      setSelectedRequest(null);
      setDecisionAdminNotes("");
      setDecisionEffectiveDate("");
      await Promise.all([loadPartner(), loadCurrencyRequests()]);
    } catch (cause) {
      toast.error(requestErrorMessage(cause, "Error processing decision."));
    } finally {
      setIsSubmittingDecision(false);
    }
  };

  // Scheduled Currency Actions state
  const [isApplyingScheduledNow, setIsApplyingScheduledNow] = useState(false);
  const [isCancellingScheduled, setIsCancellingScheduled] = useState(false);
  const [scheduledActionConfirmOpen, setScheduledActionConfirmOpen] = useState<"APPLY_NOW" | "CANCEL" | null>(null);
  const [scheduledActionNotes, setScheduledActionNotes] = useState("");

  const handleApplyScheduledCurrencyNow = async () => {
    if (!partner?.scheduledSettlementCurrency) return;
    setIsApplyingScheduledNow(true);
    try {
      const response = await fetch(
        `/api/platform/partners/${encodeURIComponent(partnerId)}/scheduled-currency/apply-now`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ adminNotes: scheduledActionNotes.trim() || null }),
        },
      );
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.message || "Unable to apply scheduled currency immediately.");
      }
      toast.success(translateUi("Scheduled currency applied immediately and is now active."));
      setScheduledActionConfirmOpen(null);
      setScheduledActionNotes("");
      await Promise.all([loadPartner(), loadCurrencyRequests()]);
    } catch (cause) {
      toast.error(requestErrorMessage(cause, "Error applying scheduled currency."));
    } finally {
      setIsApplyingScheduledNow(false);
    }
  };

  const handleCancelScheduledCurrency = async () => {
    if (!partner?.scheduledSettlementCurrency) return;
    setIsCancellingScheduled(true);
    try {
      const response = await fetch(
        `/api/platform/partners/${encodeURIComponent(partnerId)}/scheduled-currency/cancel`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ adminNotes: scheduledActionNotes.trim() || null }),
        },
      );
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.message || "Unable to cancel scheduled currency.");
      }
      toast.success(translateUi("Scheduled currency transition cancelled."));
      setScheduledActionConfirmOpen(null);
      setScheduledActionNotes("");
      await Promise.all([loadPartner(), loadCurrencyRequests()]);
    } catch (cause) {
      toast.error(requestErrorMessage(cause, "Error cancelling scheduled currency."));
    } finally {
      setIsCancellingScheduled(false);
    }
  };

  const loadPartner = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const response = await fetch(
        `/api/platform/partners/${encodeURIComponent(partnerId)}`,
        { method: "GET", cache: "no-store" },
      );

      if (response.status === 401) {
        redirectToLogin();
      }

      if (response.status === 404) {
        setPartner(null);
        setLoadError("This partner company could not be found.");
        return;
      }

      if (!response.ok) {
        throw new Error("Unable to load the partner company.");
      }

      const payload = (await response.json()) as PartnerResponse;
      setPartner(payload.data);
    } catch (error) {
      setLoadError(
        requestErrorMessage(error, "Unable to load partner company."),
      );
    } finally {
      setIsLoading(false);
    }
  }, [partnerId]);

  const [teamSearch, setTeamSearch] = useState("");
  const teamTerm = useDebouncedValue(teamSearch);
  const teamPages = useCursorPagination(JSON.stringify([partnerId, teamTerm]));
  const [teamEntries, setTeamEntries] = useState<readonly TeamEntry[]>([]);
  const [teamPage, setTeamPage] = useState({ total: 0, operatorCount: 0, pendingCount: 0, nextCursor: null as string | null });
  const loadTeam = useCallback(async (signal?: AbortSignal) => {
    if (!canManageTeam) return;
    setIsLoadingOperators(true); setIsLoadingInvitations(true); setOperatorLoadError(null);
    try {
      const response = await fetch(`/api/platform/partners/${encodeURIComponent(partnerId)}/operators/team?${new URLSearchParams({ limit: String(teamPages.size), search: teamTerm, ...(teamPages.cursor ? { cursor: teamPages.cursor } : {}) })}`, { cache: "no-store", signal: signal ?? null });
      if (response.status === 401) redirectToLogin();
      if (!response.ok) throw new Error("Unable to load operator accounts.");
      const payload = await response.json() as { data: typeof teamPage & { items: readonly TeamEntry[] } };
      if (signal?.aborted) return;
      setTeamEntries(payload.data.items); setTeamPage(payload.data);
      setOperators(payload.data.items.flatMap((row) => row.operator ? [row.operator] : []));
      setInvitations(payload.data.items.flatMap((row) => row.invitation ? [row.invitation] : []));
    } catch (error) { if (!signal?.aborted) setOperatorLoadError(requestErrorMessage(error, "Unable to load operator accounts.")); }
    finally { if (!signal?.aborted) { setIsLoadingOperators(false); setIsLoadingInvitations(false); } }
  }, [partnerId, teamTerm, teamPages.cursor, teamPages.size, canManageTeam]);
  const loadInvitations = loadTeam, loadOperators = loadTeam;
  useEffect(() => { void loadPartner(); void loadCurrencyRequests(); }, [loadPartner, loadCurrencyRequests]);
  useEffect(() => { const controller = new AbortController(); void loadTeam(controller.signal); return () => controller.abort(); }, [loadTeam]);

  // SE-06: Deep Link handling for partner tab selection and currency change request modals
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const currencyRequestIdParam = searchParams.get("currencyRequestId");

  useEffect(() => {
    if (tabParam === "workflow") {
      setActiveTab("workflow");
    } else if (tabParam === "terms" || tabParam === "currency-requests" || tabParam === "overview") {
      setActiveTab("overview");
    }
  }, [tabParam]);

  useEffect(() => {
    if (!currencyRequests.length) return;
    if (currencyRequestIdParam) {
      const targetReq = currencyRequests.find((r) => r.id === currencyRequestIdParam);
      if (targetReq) {
        setSelectedRequest(targetReq);
        if (targetReq.status === "PENDING") {
          setDecisionModalOpen(true);
        }
      }
    } else if (tabParam === "currency-requests" && pendingCurrencyRequest) {
      setSelectedRequest(pendingCurrencyRequest);
      setDecisionModalOpen(true);
    }
  }, [currencyRequests, currencyRequestIdParam, tabParam, pendingCurrencyRequest]);
  const canInvite = partner ? inviteableStatuses.has(partner.status) : false;
  const pendingInvitationsCount = teamPage.pendingCount;

  const actions = useMemo(
    () => (partner ? workflowActions[partner.status] : []),
    [partner],
  );

  // Copy Partner ID
  function handleCopyPartnerId() {
    if (!partner) return;
    void navigator.clipboard.writeText(partner.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  }

  function handleCopyContactEmail(email: string) {
    void navigator.clipboard.writeText(email);
    setCopiedContactEmail(true);
    setTimeout(() => setCopiedContactEmail(false), 2000);
  }

  function handleCopyContactPhone(phone: string) {
    void navigator.clipboard.writeText(phone);
    setCopiedContactPhone(true);
    setTimeout(() => setCopiedContactPhone(false), 2000);
  }

  const filteredTeamEntries = useMemo(() => {
    if (teamStatusFilter === "active") {
      return teamEntries.filter((entry) => Boolean(entry.operator));
    }
    if (teamStatusFilter === "pending") {
      return teamEntries.filter((entry) => entry.invitation?.status === "PENDING");
    }
    return teamEntries;
  }, [teamEntries, teamStatusFilter]);

  const partnerProfileFieldRules: readonly FieldErrorRule[] = [
    { pattern: /legal.*name|entity.*name|company.*name/i, selector: "#legalName" },
    { pattern: /display.*name|brand/i, selector: "#displayName" },
    { pattern: /business.*category|business.*type/i, selector: "#businessType" },
    { pattern: /website/i, selector: "#website" },
    { pattern: /country/i, selector: "#country" },
    { pattern: /city/i, selector: "#city" },
    { pattern: /contact.*name|administrator/i, selector: "#contactName" },
    { pattern: /contact.*email|email/i, selector: "#contactEmail" },
    { pattern: /phone|whatsapp/i, selector: "#contactPhone" },
    { pattern: /currency/i, selector: "#preferredSettlementCurrency" },
    { pattern: /volume/i, selector: "#estimatedMonthlyVolume" },
    { pattern: /note/i, selector: "#applicationNotes" },
  ];

  const invitationFieldRules: readonly FieldErrorRule[] = [
    { pattern: /name/i, selector: "#invite-name" },
    { pattern: /email/i, selector: "#invite-email" },
  ];

  // Handle Edit Profile Save
  async function handleProfileSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!partner || isSaving) return;

    const form = event.currentTarget;
    const formData = new FormData(form);
    const legalName = String(formData.get("legalName") ?? "").trim();
    const displayNameValue = String(formData.get("displayName") ?? "").trim();
    const profileField = (name: string) => String(formData.get(name) ?? "").trim() || null;

    if (!legalName || legalName.length < 2) {
      const msg = "Legal entity name is required (at least 2 characters).";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Company name required"),
        targetSelector: "#legalName",
        fieldRules: partnerProfileFieldRules,
      });
      return;
    }

    setIsSaving(true);

    try {
      const response = await fetch(
        `/api/platform/partners/${encodeURIComponent(partner.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            legalName,
            displayName: displayNameValue || null,
            country: profileField("country"),
            city: profileField("city"),
            businessType: profileField("businessType"),
            website: profileField("website"),
            contactName: profileField("contactName"),
            contactEmail: profileField("contactEmail"),
            contactPhone: profileField("contactPhone"),
            preferredSettlementCurrency: profileField("preferredSettlementCurrency"),
            estimatedMonthlyVolume: profileField("estimatedMonthlyVolume"),
            negativeWalletWarningEnabled: formData.get("negativeWalletWarningEnabled") === "on",
            applicationNotes: profileField("applicationNotes"),
          }),
        },
      );

      if (response.status === 401) {
        redirectToLogin();
      }

      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message ?? "Unable to update partner profile.");
      }

      const payload = (await response.json()) as PartnerResponse;
      setPartner(payload.data);
      toast.success(translateUi("Partner corporate profile updated successfully."));
      setEditOpen(false);
    } catch (error) {
      reportFormError({
        error,
        translate: translateUi,
        title: translateUi("Unable to update partner profile"),
        fieldRules: partnerProfileFieldRules,
      });
    } finally {
      setIsSaving(false);
    }
  }

  // Confirm Status Change
  async function confirmStatusChange() {
    if (!partner || !pendingAction || isTransitioning) return;

    setIsTransitioning(true);
    setTransitionError(null);

    try {
      const response = await fetch(
        `/api/platform/partners/${encodeURIComponent(partner.id)}/status`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: pendingAction.target }),
        },
      );

      if (response.status === 401) {
        redirectToLogin();
      }

      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message ?? "Unable to change partner status.");
      }

      const payload = (await response.json()) as PartnerResponse;
      setPartner(payload.data);
      toast.success(translateUi("Partner status updated successfully."));
      setPendingAction(null);
      setSelectedStatus("");
    } catch (error) {
      const res = reportFormError({
        error,
        translate: translateUi,
        title: translateUi("Status transition failed"),
      });
      setTransitionError(res.rawMessage);
    } finally {
      setIsTransitioning(false);
    }
  }

  // Create Invitation
  async function handleCreateInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!partner || isInviting || !canInvite) return;

    const form = event.currentTarget;
    const formData = new FormData(form);
    const name = String(formData.get("name") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim().toLowerCase();

    if (!name || name.length < 2) {
      const msg = "Operator full name is required (at least 2 characters).";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Operator name required"),
        targetSelector: "#invite-name",
        fieldRules: invitationFieldRules,
      });
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      const msg = "A valid corporate email address is required.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Valid email required"),
        targetSelector: "#invite-email",
        fieldRules: invitationFieldRules,
      });
      return;
    }

    setIsInviting(true);
    setCopiedCreatedUrl(false);

    try {
      const response = await fetch(
        `/api/platform/partners/${encodeURIComponent(partner.id)}/invitations`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, email }),
        },
      );

      if (response.status === 401) {
        redirectToLogin();
      }

      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message ?? "Unable to create operator invitation.");
      }

      const payload = (await response.json()) as InvitationCreateResponse;
      setInvitations((current) => [payload.data, ...current]);
      setCreatedInviteUrl(payload.inviteUrl);
      toast.success(translateUi("Operator invitation generated successfully."));
      form.reset();
    } catch (error) {
      reportFormError({
        error,
        translate: translateUi,
        title: translateUi("Unable to create invitation"),
        fieldRules: invitationFieldRules,
      });
    } finally {
      setIsInviting(false);
    }
  }

  // Revoke Invitation
  async function handleRevokeInvitation() {
    if (!partner || !revokeTarget || isRevoking) return;

    setIsRevoking(true);
    setRevokeError(null);

    try {
      const response = await fetch(
        `/api/platform/partners/${encodeURIComponent(partner.id)}/invitations/${encodeURIComponent(revokeTarget.id)}/revoke`,
        { method: "POST" },
      );

      if (response.status === 401) {
        redirectToLogin();
      }

      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message ?? "Unable to revoke operator invitation.");
      }

      const payload = (await response.json()) as InvitationMutationResponse;
      setInvitations((current) =>
        current.map((inv) => (inv.id === payload.data.id ? payload.data : inv)),
      );
      setRevokeTarget(null);
    } catch (error) {
      setRevokeError(
        requestErrorMessage(error, "Unable to revoke operator invitation."),
      );
    } finally {
      setIsRevoking(false);
    }
  }


  const primaryOperator = useMemo(() => {
    return operators[0] || null;
  }, [operators]);

  async function handleGenerateResetLink(targetOperator?: Operator | null) {
    if (!partner) return;
    setIsGeneratingReset(true);
    setResetError(null);
    try {
      const operatorId = (targetOperator ?? primaryOperator)?.id;
      const url = operatorId
        ? `/api/platform/partners/${encodeURIComponent(partner.id)}/operators/${encodeURIComponent(operatorId)}/reset-password`
        : `/api/platform/partners/${encodeURIComponent(partner.id)}/reset-password`;

      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });

      const payload = await response.json();
      if (!response.ok) {
        if (response.status === 404 && payload.error === "NO_OPERATOR_FOUND") {
          toast.error(translateUi("No operator account found for this partner. Please invite an operator first."));
          setCreatedInviteUrl(null);
          setInviteOpen(true);
          return;
        }
        throw new Error(payload.message || "Failed to generate password reset link.");
      }

      setResetResult({
        resetUrl: payload.data.resetUrl,
        email: payload.data.email,
        name: payload.data.name || partner.displayName || partner.legalName,
        expiresAt: payload.data.expiresAt,
      });
      toast.success(translateUi("Password reset link generated successfully."));
    } catch (error) {
      const message = requestErrorMessage(error, "Unable to generate password reset link.");
      toast.error(message);
      setResetError(message);
    } finally {
      setIsGeneratingReset(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-[30rem] flex-col items-center justify-center gap-3 text-center">
        <LoaderCircle className="size-8 animate-spin text-primary" aria-hidden="true" />
        <p className="font-semibold text-foreground"><T source={"Loading Partner Management Center..."} /></p>
        <p className="text-xs text-muted-foreground"><T source={"Retrieving partner profile, corporate governance, and operator permissions."} /></p>
      </div>
    );
  }

  if (!partner || loadError) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={translateUi("Platform Admin")}
          title={translateUi("Partner record unavailable")}
          description={loadError ?? translateUi("This partner company could not be found.")}
        />
        <Card className="border-destructive/20 bg-destructive/5">
          <CardContent className="flex min-h-64 flex-col items-center justify-center p-8 text-center">
            <Building2 className="mb-4 size-10 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-lg font-bold"><T source={"Partner Company Not Found"} /></h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground"><T source={"The requested partner company ID does not exist or you may not have platform authorization to access it."} /></p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button asChild variant="outline" className="gap-2">
                <Link href="/partners">
                  <ArrowLeft className="size-4 rtl:rotate-180" /><span><T source={"Return to Partners Directory"} /></span></Link>
              </Button>
              <Button type="button" onClick={() => void loadPartner()} className="gap-2">
                <RefreshCw className="size-4" /><T source={"Retry"} /></Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isArchived = partner.status === "ARCHIVED";
  const PendingActionIcon = pendingAction?.icon;
  const whatsappHref = getWhatsAppHref(partner.contactPhone);
  const phoneHref = getPhoneHref(partner.contactPhone);

  return (
    <div className="space-y-6 pb-12">
      {/* 1. Breadcrumbs & Top Toolbar */}
      <div>
        <div className="flex items-center justify-between gap-3 mb-3">
          <Link
            href="/partners"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition group"
          >
            <ArrowLeft className="size-3.5 group-hover:-translate-x-0.5 transition-transform rtl:rotate-180" />
            <span><T source={"Back to Partner Network"} /></span>
          </Link>
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Link href="/partners" className="hover:text-foreground transition"><T source={"Partners"} /></Link>
            <span>/</span>
            <span className="font-semibold text-foreground truncate max-w-[200px]">
              {partner.displayName ?? partner.legalName}
            </span>
          </div>
        </div>

        {/* Hero Header */}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs">
          <div className="flex items-start gap-4 min-w-0">
            {/* Status-colored Monogram Avatar */}
            <div
              className={[
                "grid size-14 place-items-center rounded-2xl shrink-0 font-black text-xl shadow-xs transition relative group",
                partner.status === "ACTIVE"
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25"
                  : partner.status === "PENDING_REVIEW" || partner.status === "CHANGES_REQUESTED"
                    ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/25"
                    : partner.status === "SUSPENDED" || partner.status === "REJECTED"
                      ? "bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/25"
                      : "bg-muted text-muted-foreground border border-border",
              ].join(" ")}
            >
              <span>{getPartnerInitials(partner.displayName || partner.legalName)}</span>
              <span className="absolute -bottom-1 -end-1 size-5 rounded-full bg-background border border-border flex items-center justify-center text-muted-foreground shadow-2xs">
                <Building2 className="size-3" />
              </span>
            </div>

            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-black tracking-tight text-foreground truncate">
                  {partner.displayName ?? partner.legalName}
                </h1>
                <StatusBadge status={partner.status} />
                {partner.negativeWalletWarningEnabled && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                    title={translateUi("Apply Negative Wallet Warning")}
                  >
                    <AlertTriangle className="size-3 text-rose-600 dark:text-rose-400 shrink-0" />
                    <T source={"Warning"} />
                  </span>
                )}
                {partner.businessType && (
                  <span className="text-[11px] font-medium text-muted-foreground rounded-md bg-muted px-2 py-0.5 border border-border/60">
                    <T source={partner.businessType} />
                  </span>
                )}
              </div>

              {/* Subtext info line */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                {partner.displayName && partner.displayName !== partner.legalName && (
                  <>
                    <span className="font-medium text-foreground/90">
                      <T source={"Legal Entity:"} />{" "}
                      <strong className="font-semibold text-foreground">{partner.legalName}</strong>
                    </span>
                    <span>•</span>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleCopyPartnerId}
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] bg-muted/70 hover:bg-muted text-foreground/80 px-2 py-0.5 rounded-md border border-border/60 transition group/id"
                  title={translateUi("Copy Full UUID")}
                >
                  <span><T source={"ID:"} /> {partner.id.slice(0, 8)}…</span>
                  {copiedId ? (
                    <Check className="size-3 text-emerald-600" />
                  ) : (
                    <Copy className="size-3 opacity-60 group-hover/id:opacity-100" />
                  )}
                  {copiedId && <span className="text-[10px] text-emerald-600 font-bold"><T source={"Copied!"} /></span>}
                </button>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="size-3 text-muted-foreground" />
                  <span>
                    <T source={"Member since"} /> {formatDate(partner.createdAt)}
                  </span>
                </span>
              </div>

              {/* Quick Contact & Channel Chips */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                {(partner.city || partner.country) && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground rounded-md bg-muted/50 px-2 py-0.5 border border-border/50">
                    <MapPin className="size-3 text-muted-foreground" />
                    <span>{[partner.city, partner.country].filter(Boolean).join(", ")}</span>
                  </span>
                )}

                {partner.contactEmail && (
                  <a
                    href={`mailto:${partner.contactEmail}`}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground rounded-md bg-muted/50 hover:bg-muted px-2 py-0.5 border border-border/50 transition"
                    title={translateUi("Send Email")}
                  >
                    <Mail className="size-3 text-primary" />
                    <span>{partner.contactEmail}</span>
                  </a>
                )}

                {partner.contactPhone && (
                  <div className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground rounded-md bg-muted/50 px-2 py-0.5 border border-border/50">
                    {whatsappHref && (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-600 hover:text-emerald-700 transition"
                        title={translateUi("Chat on WhatsApp")}
                      >
                        <MessageCircle className="size-3.5" />
                      </a>
                    )}
                    {phoneHref && (
                      <a
                        href={phoneHref}
                        className="text-blue-600 hover:text-blue-700 transition"
                        title={translateUi("Call Phone")}
                      >
                        <Phone className="size-3" />
                      </a>
                    )}
                    <span>{partner.contactPhone}</span>
                  </div>
                )}

                {partner.website && (
                  <a
                    href={partner.website.startsWith("http") ? partner.website : `https://${partner.website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline rounded-md bg-muted/50 px-2 py-0.5 border border-border/50"
                  >
                    <Link2 className="size-3" />
                    <span className="truncate max-w-[150px]">{partner.website.replace(/^https?:\/\//, "")}</span>
                    <ExternalLink className="size-2.5 opacity-70" />
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Quick Header Actions */}
          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto shrink-0">
            {partner.status === "PENDING_REVIEW" && (
              <>
                <Button permission="partners.approve"
                  type="button"
                  size="sm"
                  onClick={() => {
                    setTransitionError(null);
                    setPendingAction({
                      target: "ACTIVE",
                      label: "Accept & Activate partner",
                      description: "Approve the company and enable active B2B tour reservations.",
                      isDestructive: false,
                      icon: CheckCircle2,
                    });
                  }}
                  className="gap-1.5 h-9 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                >
                  <CheckCircle2 className="size-3.5" />
                  <span><T source={"Accept & Activate"} /></span>
                </Button>
                <Button permission="partners.approve"
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setTransitionError(null);
                    setPendingAction({
                      target: "REJECTED",
                      label: "Decline application",
                      description: "Decline this onboarding application. It can later be returned to Draft if resolved.",
                      isDestructive: true,
                      icon: XCircle,
                    });
                  }}
                  className="gap-1.5 h-9 text-xs font-semibold text-destructive border-destructive/30 hover:bg-destructive/10"
                >
                  <X className="size-3.5" />
                  <span><T source={"Decline"} /></span>
                </Button>
              </>
            )}

            {!isArchived && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleGenerateResetLink()}
                disabled={isGeneratingReset}
                className="gap-1.5 h-9 text-xs font-semibold text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/10 hover:border-amber-500/50 shadow-2xs"
                title={translateUi("Generate one-time password reset link for this partner")}
              >
                {isGeneratingReset ? (
                  <LoaderCircle className="size-3.5 animate-spin text-amber-600" />
                ) : (
                  <KeyRound className="size-3.5 text-amber-600 dark:text-amber-400" />
                )}
                <span><T source={"Generate Password Link"} /></span>
              </Button>
            )}

            {!isArchived && (
              <Button permission="partners.edit"
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditOpen(true)}
                className="gap-1.5 h-9 text-xs font-semibold"
              >
                <Pencil className="size-3.5" />
                <span><T source={"Edit Profile"} /></span>
              </Button>
            )}

            {!isArchived && (
              <Button asChild variant="outline" size="sm" className="gap-1.5 h-9 text-xs font-semibold shadow-2xs">
                <Link href={`/team?partner=${encodeURIComponent(partner.id)}`}>
                  <Users className="size-3.5 text-primary" />
                  <span><T source={"Users & Roles"} /></span>
                  <ArrowRight className="size-3.5 ms-0.5 rtl:rotate-180" />
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Status Context Notification Banner (when attention is required) */}
      {partner.status === "PENDING_REVIEW" && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-sky-500/25 bg-sky-500/5 p-4 text-sky-950 dark:text-sky-200 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 shrink-0">
              <Clock className="size-4.5" />
            </div>
            <div className="text-xs leading-5">
              <strong><T source={"Compliance Review in Progress:"} /></strong>{" "}<T source={"Company registration is awaiting Platform Admin verification before tour booking capabilities are activated."} />
            </div>
          </div>
          <Button permission="partners.approve"
            type="button"
            size="sm"
            onClick={() => {
              setTransitionError(null);
              setPendingAction({
                target: "ACTIVE",
                label: "Accept & Activate partner",
                description: "Approve the company and enable active B2B tour reservations.",
                isDestructive: false,
                icon: CheckCircle2,
              });
            }}
            className="h-8.5 px-3.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shrink-0 gap-1.5 shadow-2xs"
          >
            <CheckCircle2 className="size-3.5" />
            <span><T source={"Accept & Activate"} /></span>
          </Button>
        </div>
      )}

      {partner.status === "CHANGES_REQUESTED" && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4 text-amber-950 dark:text-amber-200 shadow-2xs">
          <div className="grid size-9 place-items-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
            <AlertTriangle className="size-4.5" />
          </div>
          <div className="text-xs leading-5">
            <strong><T source={"Corrections Requested:"} /></strong>{" "}<T source={"Changes have been requested from this partner company. Update legal identity or commercial agreements before resubmission."} />
          </div>
        </div>
      )}

      {partner.status === "SUSPENDED" && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-rose-500/25 bg-rose-500/5 p-4 text-rose-950 dark:text-rose-200 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 shrink-0">
              <Ban className="size-4.5" />
            </div>
            <div className="text-xs leading-5">
              <strong><T source={"Operations Suspended:"} /></strong>{" "}<T source={"This partner cannot create or confirm new tour reservations. Operator logins are currently blocked."} />
            </div>
          </div>
          <Button permission="partners.approve"
            type="button"
            size="sm"
            onClick={() => {
              setTransitionError(null);
              setPendingAction({
                target: "ACTIVE",
                label: "Reactivate partner",
                description: "Restore the partner to active status and reinstate booking capability.",
                isDestructive: false,
                icon: RotateCcw,
              });
            }}
            className="h-8.5 px-3.5 text-xs font-semibold shrink-0 gap-1.5 shadow-2xs"
          >
            <RotateCcw className="size-3.5" />
            <span><T source={"Reactivate Partner"} /></span>
          </Button>
        </div>
      )}

      {partner.status === "ARCHIVED" && (
        <div className="flex items-center gap-3 rounded-2xl border border-border/80 bg-muted/40 p-4 text-muted-foreground shadow-2xs">
          <div className="grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground shrink-0">
            <Archive className="size-4.5" />
          </div>
          <div className="text-xs leading-5">
            <strong><T source={"Archived Company Record:"} /></strong>{" "}<T source={"Company access is closed. Profile changes are blocked until a Platform Admin restores the company in Lifecycle & Governance. Bookings and financial history are preserved."} />
          </div>
        </div>
      )}

      {/* 3. Tab Navigation Switcher */}
      <nav
        aria-label={translateUi("Partner Management Sections")}
        className="flex items-center gap-1.5 p-1 rounded-full border border-border/80 bg-muted/40 backdrop-blur-xs shadow-2xs overflow-x-auto"
      >
        <button
          type="button"
          onClick={() => setActiveTab("overview")}
          className={cn(
            "flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition cursor-pointer whitespace-nowrap",
            activeTab === "overview"
              ? "fp-selected-control font-bold shadow-xs"
              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          )}
        >
          <Building2 className="size-3.5" />
          <span><T source={"Profile & Commercial Terms"} /></span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("workflow")}
          className={cn(
            "flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition cursor-pointer whitespace-nowrap",
            activeTab === "workflow"
              ? "fp-selected-control font-bold shadow-xs"
              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          )}
        >
          <CircleDot className="size-3.5" />
          <span><T source={"Lifecycle & Governance"} /></span>
        </button>
      </nav>

      {/* 5. Tab Content Panes */}

      {/* TAB 1: OVERVIEW & COMMERCIAL PROFILE */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* Scheduled Settlement Currency Transition Alert */}
          {partner.scheduledSettlementCurrency && (
            <Card className="border-2 border-blue-500/40 bg-gradient-to-r from-blue-500/5 via-sky-500/5 to-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-blue-500/20">
                <div className="flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400">
                    <Clock className="size-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-sm font-bold text-foreground">
                        <T source={"Scheduled Settlement Currency Transition"} />
                      </CardTitle>
                      <Badge variant="outline" className="border-blue-500/50 bg-blue-500/10 text-blue-700 dark:text-blue-300 text-[10px] uppercase font-bold">
                        <T source={"Scheduled Change"} />
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      <T source={"Partner settlement currency is scheduled to transition automatically on the effective date."} />
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-5 space-y-4 text-xs">
                <div className="grid sm:grid-cols-3 gap-4 pb-3 border-b border-border/50">
                  <div>
                    <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1">
                      <T source={"Current Active Currency"} />
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md bg-muted font-mono font-bold text-xs text-foreground">
                      {partner.preferredSettlementCurrency ?? translateUi("USD")}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1">
                      <T source={"Scheduled Currency"} />
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md bg-blue-500/15 border border-blue-500/40 font-mono font-black text-xs text-blue-700 dark:text-blue-300">
                      {partner.scheduledSettlementCurrency}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1">
                      <T source={"Effective Date"} />
                    </span>
                    <p className="font-semibold text-foreground flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-blue-600 dark:text-blue-400" />
                      <span>
                        {partner.scheduledSettlementCurrencyEffectiveAt
                          ? uiDateTimeFormat(undefined, {
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                            }).format(new Date(partner.scheduledSettlementCurrencyEffectiveAt))
                          : <T source={"Pending date"} />}
                      </span>
                    </p>
                    {partner.scheduledSettlementCurrencyEffectiveAt && (
                      <span className="text-[10px] text-muted-foreground block mt-0.5">
                        {new Date(partner.scheduledSettlementCurrencyEffectiveAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
                      </span>
                    )}
                  </div>
                </div>

                {/* Scheduled Review Notes */}
                {(() => {
                  const scheduledReq = currencyRequests.find(
                    (r) => r.status === "APPROVED" && r.requestedCurrency === partner.scheduledSettlementCurrency,
                  );
                  if (scheduledReq?.adminNotes) {
                    return (
                      <div className="rounded-xl bg-blue-500/5 border border-blue-500/20 p-3 space-y-1">
                        <span className="text-[10px] uppercase font-bold text-blue-700 dark:text-blue-300 tracking-wider block">
                          <T source={"Scheduled Approval Notes"} />
                        </span>
                        <p className="text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap">
                          {scheduledReq.adminNotes}
                        </p>
                      </div>
                    );
                  }
                  return null;
                })()}

                {/* Admin Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-[11px] text-muted-foreground">
                    <T source={"You can apply this scheduled currency immediately now, or cancel the scheduled transition."} />
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setScheduledActionNotes("");
                        setScheduledActionConfirmOpen("CANCEL");
                      }}
                      disabled={isCancellingScheduled || isApplyingScheduledNow}
                      className="text-xs h-9 rounded-xl text-destructive hover:bg-destructive/10 border-destructive/30"
                    >
                      <X className="size-3.5 me-1" />
                      <T source={"Cancel Scheduled Change"} />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setScheduledActionNotes("");
                        setScheduledActionConfirmOpen("APPLY_NOW");
                      }}
                      disabled={isCancellingScheduled || isApplyingScheduledNow}
                      className="text-xs h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1.5 shadow-2xs"
                    >
                      <Check className="size-3.5" />
                      <span><T source={"Apply Instantly Now"} /></span>
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {pendingCurrencyRequest && (
            <Card className="border-2 border-amber-500/40 bg-amber-500/5 shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-amber-500/20">
                <div className="flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                    <Coins className="size-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-sm font-bold text-foreground">
                        <T source={"Currency Change Request Pending Review"} />
                      </CardTitle>
                      <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] uppercase font-bold">
                        <T source={"Action Required"} />
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      <T source={"Partner submitted a formal request to change their commercial settlement currency."} />
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-5 space-y-4 text-xs">
                <div className="grid sm:grid-cols-3 gap-4 pb-3 border-b border-border/50">
                  <div>
                    <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1">
                      <T source={"Current Currency"} />
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md bg-muted font-mono font-bold text-xs text-foreground">
                      {pendingCurrencyRequest.currentCurrency}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1">
                      <T source={"Requested Currency"} />
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md bg-accent/20 border border-accent/40 font-mono font-bold text-xs text-accent-foreground">
                      {pendingCurrencyRequest.requestedCurrency}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1">
                      <T source={"Requested By"} />
                    </span>
                    <p className="font-semibold text-foreground">
                      {pendingCurrencyRequest.requestedBy.name} ({pendingCurrencyRequest.requestedBy.email})
                    </p>
                    <span className="text-[10px] text-muted-foreground">
                      {uiDateTimeFormat(undefined).format(new Date(pendingCurrencyRequest.createdAt))}
                    </span>
                  </div>
                </div>

                {pendingCurrencyRequest.partnerNotes && (
                  <div className="rounded-xl bg-card border border-border/60 p-3 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                      <T source={"Partner Rationale / Notes"} />
                    </span>
                    <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap">
                      {pendingCurrencyRequest.partnerNotes}
                    </p>
                  </div>
                )}

                {/* Decision Buttons */}
                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  <Button permission="partners.approve"
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedRequest(pendingCurrencyRequest);
                      setDecisionType("REJECT");
                      setDecisionAdminNotes("");
                      setDecisionModalOpen(true);
                    }}
                    className="text-xs h-9 rounded-xl text-destructive hover:bg-destructive/10 border-destructive/30"
                  >
                    <T source={"Decline Request"} />
                  </Button>
                  <Button permission="partners.approve"
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedRequest(pendingCurrencyRequest);
                      setDecisionType("APPROVE_SCHEDULED");
                      const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
                      setDecisionEffectiveDate(tomorrow);
                      setDecisionAdminNotes("");
                      setDecisionModalOpen(true);
                    }}
                    className="text-xs h-9 rounded-xl border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 font-semibold gap-1.5"
                  >
                    <Clock className="size-3.5" />
                    <span><T source={"Approve from Specific Date..."} /></span>
                  </Button>
                  <Button permission="partners.approve"
                    type="button"
                    size="sm"
                    onClick={() => {
                      setSelectedRequest(pendingCurrencyRequest);
                      setDecisionType("APPROVE_INSTANT");
                      setDecisionAdminNotes("");
                      setDecisionModalOpen(true);
                    }}
                    className="text-xs h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1.5"
                  >
                    <Check className="size-3.5" />
                    <span><T source={"Approve Instant"} /></span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
          {/* Merged Card: Corporate Identity & Operations */}
          <Card className="shadow-2xs border-border/80 lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-border/60">
              <div className="flex items-center gap-2.5">
                <div className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Building2 className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-sm font-bold"><T source={"Corporate Identity"} /></CardTitle>
                  <p className="text-[11px] text-muted-foreground"><T source={"Core company details and commercial brand representation."} /></p>
                </div>
              </div>

              {!isArchived && (
                <Button permission="partners.edit"
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEditOpen(true)}
                  className="gap-1.5 h-8 text-xs font-semibold"
                >
                  <Pencil className="size-3" />
                  <span><T source={"Edit Profile"} /></span>
                </Button>
              )}
            </CardHeader>

            <CardContent className="p-5 space-y-5 text-xs">
              <div className="grid gap-6 md:grid-cols-2">
                {/* Column 1: Corporate Details */}
                <div className="space-y-3.5">
                  <div className="flex items-center gap-2 pb-1.5 border-b border-border/40 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <Building2 className="size-3.5 text-primary" />
                    <span><T source={"Corporate Legal Identity"} /></span>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <span className="text-muted-foreground block text-[11px] font-medium mb-1"><T source={"Display / Trading Name"} /></span>
                      <p className="font-bold text-sm text-foreground">
                        {partner.displayName || partner.legalName}
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[11px] font-medium mb-1"><T source={"Legal Registered Entity"} /></span>
                      <p className="font-semibold text-sm text-foreground">
                        {partner.legalName}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4 pt-1">
                    <div>
                      <span className="text-muted-foreground block text-[11px] font-medium mb-1"><T source={"Business Category"} /></span>
                      {partner.businessType ? (
                        <span className="inline-flex items-center font-medium px-2 py-0.5 rounded-md bg-muted text-foreground text-xs border border-border/60">
                          <T source={partner.businessType} />
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[11px] font-medium mb-1"><T source={"Operating Headquarters"} /></span>
                      <p className="font-medium text-foreground flex items-center gap-1.5">
                        <MapPin className="size-3.5 text-muted-foreground shrink-0" />
                        <span>{[partner.city, partner.country].filter(Boolean).join(", ") || "—"}</span>
                      </p>
                    </div>
                  </div>

                  {partner.website && (
                    <div className="pt-1">
                      <span className="text-muted-foreground block text-[11px] font-medium mb-1"><T source={"Official Website"} /></span>
                      <a
                        href={partner.website.startsWith("http") ? partner.website : `https://${partner.website}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-primary hover:underline font-medium text-xs"
                      >
                        <Link2 className="size-3 text-muted-foreground" />
                        <span className="truncate max-w-[220px]">{partner.website}</span>
                        <ExternalLink className="size-3 opacity-70" />
                      </a>
                    </div>
                  )}
                </div>

                {/* Column 2: Operations & Contacts */}
                <div className="space-y-3.5">
                  <div className="flex items-center gap-2 pb-1.5 border-b border-border/40 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <User className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span><T source={"Operations & Dispatch Contacts"} /></span>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <span className="text-muted-foreground block text-[11px] font-medium mb-1"><T source={"Primary Operations Contact"} /></span>
                      <p className="font-semibold text-sm text-foreground flex items-center gap-1.5">
                        <User className="size-3.5 text-muted-foreground shrink-0" />
                        <span>{partner.contactName || "—"}</span>
                      </p>
                    </div>

                    <div>
                      <span className="text-muted-foreground block text-[11px] font-medium mb-1"><T source={"Official Contact Email"} /></span>
                      {partner.contactEmail ? (
                        <div className="flex items-center gap-1.5">
                          <a href={`mailto:${partner.contactEmail}`} className="font-semibold text-primary hover:underline truncate">
                            {partner.contactEmail}
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyContactEmail(partner.contactEmail!)}
                            className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition shrink-0"
                            title={translateUi("Copy Email")}
                          >
                            {copiedContactEmail ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                          </button>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                  </div>

                  <div className="pt-1">
                    <span className="text-muted-foreground block text-[11px] font-medium mb-1"><T source={"Dispatch Phone / WhatsApp"} /></span>
                    {partner.contactPhone ? (
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{partner.contactPhone}</span>
                        {whatsappHref && (
                          <a
                            href={whatsappHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-600 hover:text-emerald-700 p-1 hover:bg-emerald-500/10 rounded transition"
                            title={translateUi("WhatsApp")}
                          >
                            <MessageCircle className="size-3.5" />
                          </a>
                        )}
                        {phoneHref && (
                          <a
                            href={phoneHref}
                            className="text-blue-600 hover:text-blue-700 p-1 hover:bg-blue-500/10 rounded transition"
                            title={translateUi("Call Phone")}
                          >
                            <Phone className="size-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyContactPhone(partner.contactPhone!)}
                          className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition shrink-0"
                          title={translateUi("Copy Phone")}
                        >
                          {copiedContactPhone ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                        </button>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Internal Compliance Notes (only when recorded) */}
              {partner.applicationNotes && (
                <div className="pt-3 border-t border-border/50 space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
                    <T source={"Internal Compliance Notes"} />
                  </span>
                  <div className="rounded-xl bg-muted/40 border border-border/60 p-3 text-xs leading-relaxed text-foreground/90 whitespace-pre-wrap font-sans">
                    {partner.applicationNotes}
                  </div>
                </div>
              )}

              {/* Compact System & Audit Footer */}
              <div className="pt-3 border-t border-border/50 flex flex-wrap items-center justify-between gap-3 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-2">
                  <span><T source={"Partner System UUID"} />:</span>
                  <button
                    type="button"
                    onClick={handleCopyPartnerId}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] bg-muted/60 hover:bg-muted text-foreground/80 px-2 py-0.5 rounded border border-border/60 transition group/id"
                    title={translateUi("Copy Full UUID")}
                  >
                    <span>{partner.id}</span>
                    {copiedId ? (
                      <Check className="size-3 text-emerald-600" />
                    ) : (
                      <Copy className="size-3 opacity-60 group-hover/id:opacity-100" />
                    )}
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <span><T source={"Registration Date"} />: {formatDate(partner.createdAt)}</span>
                  <span>•</span>
                  <span><T source={"Last Profile Update"} />: {formatDate(partner.updatedAt)}</span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Card 2: Commercial Terms & Settlement */}
          <Card className="shadow-2xs border-border/80 lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-border/60">
              <div className="flex items-center gap-2.5">
                <div className="grid size-8 place-items-center rounded-lg bg-blue-500/10 text-blue-600">
                  <CreditCard className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-sm font-bold"><T source={"Commercial & Settlement Terms"} /></CardTitle>
                  <p className="text-[11px] text-muted-foreground"><T source={"Contractual currency, billing cycle, and pricing terms."} /></p>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-5 space-y-4 text-xs">
              <div className="grid sm:grid-cols-4 gap-4 pb-3 border-b border-border/50">
                <div>
                  <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1"><T source={"Settlement Currency"} /></span>
                  <div className="flex flex-wrap items-center gap-1.5 font-bold text-sm text-foreground">
                    <span className="px-2.5 py-0.5 rounded-md bg-primary/10 text-primary font-mono text-xs border border-primary/20">
                      {partner.preferredSettlementCurrency ?? <T source={"USD"} />}
                    </span>
                    {partner.scheduledSettlementCurrency && (
                      <Badge variant="outline" className="text-[10px] border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 font-normal">
                        <Clock className="size-2.5 me-1 inline" />
                        <T source="Scheduled: {curr}" values={{ curr: partner.scheduledSettlementCurrency }} />
                      </Badge>
                    )}
                    {pendingCurrencyRequest && (
                      <Badge variant="outline" className="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-normal">
                        <RefreshCw className="size-2.5 me-1 inline animate-spin" />
                        <T source="Pending ({curr})" values={{ curr: pendingCurrencyRequest.requestedCurrency }} />
                      </Badge>
                    )}
                  </div>
                </div>

                <div>
                  <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1"><T source={"Billing Policy"} /></span>
                  <p className="font-semibold text-sm text-foreground"><T source={"Monthly Payment Terms"} /></p>
                </div>

                <div>
                  <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1"><T source={"Apply Negative Wallet Warning"} /></span>
                  {partner.negativeWalletWarningEnabled ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                      <AlertTriangle className="size-3 text-rose-600 dark:text-rose-400" />
                      <T source={"Warning Enabled"} />
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      <T source={"Off"} />
                    </span>
                  )}
                </div>

                <div>
                  <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider mb-1"><T source={"Estimated Monthly Volume"} /></span>
                  <span className="inline-flex items-center font-medium px-2 py-0.5 rounded bg-muted text-foreground text-xs">
                    {partner.estimatedMonthlyVolume || "—"}
                  </span>
                </div>
              </div>

              <div className="pb-3 border-b border-border/50 space-y-1.5">
                <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wider"><T source={"Pricing & Margin Strategy"} /></span>
                <p className="text-muted-foreground text-xs leading-5"><T source={"Partner books at global B2B net rates. Partner-specific margin discounts and promotional rates are resolved automatically at checkout."} /></p>
              </div>

              {/* Quick Jump Links */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs h-8">
                    <Link href={`/statements?partnerId=${partner.id}`}>
                      <FileText className="size-3.5" />
                      <span><T source={"View Partner Statements"} /></span>
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs h-8">
                    <Link href={`/finance?partnerId=${partner.id}`}>
                      <DollarSign className="size-3.5" />
                      <span><T source={"Partner Ledger"} /></span>
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs h-8">
                    <Link href={`/wallets`}>
                      <Wallet className="size-3.5" />
                      <span><T source={"Partner Wallets"} /></span>
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs h-8">
                    <Link href={`/bookings`}>
                      <FileSpreadsheet className="size-3.5" />
                      <span><T source={"Tour Bookings"} /></span>
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs h-8">
                    <Link href="/partner-groups">
                      <FolderTree className="size-3.5" />
                      <span><T source={"Partner Groups"} /></span>
                    </Link>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Card 4: Currency Requests & Transition History */}
          {currencyRequests.length > 0 && (
            <Card className="shadow-2xs border-border/80 lg:col-span-2">
              <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-border/60">
                <div className="flex items-center gap-2.5">
                  <div className="grid size-8 place-items-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <History className="size-4" />
                  </div>
                  <div>
                    <CardTitle className="text-sm font-bold"><T source={"Currency Change Requests & Audit History"} /></CardTitle>
                    <p className="text-[11px] text-muted-foreground"><T source={"Complete log of currency modification requests, approvals, and transition schedules."} /></p>
                  </div>
                </div>
                <Badge variant="outline" className="text-xs">
                  {currencyRequests.length} {translateUi(currencyRequests.length === 1 ? "Record" : "Records")}
                </Badge>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-border/60">
                  {currencyRequests.map((req) => (
                    <div key={req.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-muted/20 transition-colors">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-foreground font-mono">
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
                          {req.effectiveDate && (
                            <span className="text-[11px] text-muted-foreground">
                              <T source="Effective: {date}" values={{ date: uiDateTimeFormat(undefined).format(new Date(req.effectiveDate)) }} />
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2">
                          <span><T source="Requested by:" /> <strong>{req.requestedBy.name}</strong> ({req.requestedBy.email})</span>
                          <span>•</span>
                          <span>{uiDateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(req.createdAt))}</span>
                          {req.reviewedBy && (
                            <>
                              <span>•</span>
                              <span><T source="Reviewed by:" /> <strong>{req.reviewedBy.name}</strong></span>
                            </>
                          )}
                        </div>
                        {req.partnerNotes && (
                          <p className="text-[11px] text-foreground/80 italic bg-muted/40 p-2 rounded-lg mt-1 border border-border/40">
                            <span className="not-italic font-semibold text-muted-foreground"><T source="Partner note:" /></span> "{req.partnerNotes}"
                          </p>
                        )}
                        {req.adminNotes && (
                          <p className="text-[11px] text-foreground/80 bg-primary/5 p-2 rounded-lg mt-1 border border-primary/20">
                            <span className="font-semibold text-primary"><T source="Admin decision note:" /></span> {req.adminNotes}
                          </p>
                        )}
                      </div>
                      {req.appliedAt && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">
                          <Check className="size-3 inline me-1" />
                          <T source="Applied {date}" values={{ date: uiDateTimeFormat(undefined).format(new Date(req.appliedAt)) }} />
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
          </div>
        </div>
      )}

      {/* TAB 2: LIFECYCLE & GOVERNANCE */}
      {activeTab === "workflow" && (
        <div className="space-y-6">
          {/* Current Status Header Card */}
          <Card className="shadow-2xs border-border/80 bg-gradient-to-r from-card via-card to-primary/5">
            <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                  <CircleDot className="size-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-foreground">
                      <T source={"Lifecycle & Governance State"} />
                    </h3>
                    <StatusBadge status={partner.status} />
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    <T source={"Manage partner operational status, lifecycle state, and system access policies."} />
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Workflow Transitions */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Operational Actions */}
            <Card className="shadow-2xs border-border/80">
              <CardHeader className="pb-3 border-b border-border/60">
                <CardTitle className="text-sm font-bold"><T source={"Operational Transitions"} /></CardTitle>
                <p className="text-[11px] text-muted-foreground"><T source="Available company actions for the current status: {status}." values={{ status: localizedCode(partner.status, translateUi) }} />
                </p>
              </CardHeader>

              <CardContent className="p-5 space-y-3">
                {actions.filter((a) => !a.isDestructive).length > 0 ? (
                  <div className="grid gap-2.5">
                    {actions
                      .filter((a) => !a.isDestructive)
                      .map((action) => {
                        const Icon = action.icon;
                        return (
                          <div
                            key={action.target}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-border bg-card hover:bg-muted/20 transition"
                          >
                            <div className="space-y-0.5">
                              <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                <Icon className="size-3.5 text-primary" />
                                <span>{translateUi(action.label)}</span>
                              </p>
                              <p className="text-[11px] text-muted-foreground leading-4">
                                {translateUi(action.description)}
                              </p>
                            </div>
                            <Button permission="partners.approve"
                              type="button"
                              size="sm"
                              onClick={() => {
                                setTransitionError(null);
                                setPendingAction(action);
                              }}
                              className="h-8 px-3 text-xs font-semibold shrink-0"
                            >
                              <span><T source={"Apply Transition"} /></span>
                              <ArrowRight className="size-3 ms-1 rtl:rotate-180" />
                            </Button>
                          </div>
                        );
                      })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-border p-4 text-center text-xs text-muted-foreground"><T source={"No positive operational transitions currently available."} /></div>
                )}
              </CardContent>
            </Card>

            {/* Governance & Restrictions */}
            <Card className="shadow-2xs border-destructive/20 bg-destructive/5">
              <CardHeader className="pb-3 border-b border-destructive/20">
                <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold text-sm">
                  <ShieldAlert className="size-4" />
                  <span><T source={"Administrative Governance"} /></span>
                </div>
                <p className="text-[11px] text-muted-foreground"><T source={"Safety and access restrictions. These actions impact live booking and operator logins."} /></p>
              </CardHeader>

              <CardContent className="p-5 space-y-3">
                {actions.filter((a) => a.isDestructive).length > 0 ? (
                  <div className="grid gap-2.5">
                    {actions
                      .filter((a) => a.isDestructive)
                      .map((action) => {
                        const Icon = action.icon;
                        return (
                          <div
                            key={action.target}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-destructive/20 bg-background/80 hover:bg-background transition"
                          >
                            <div className="space-y-0.5">
                              <p className="text-xs font-bold text-destructive flex items-center gap-1.5">
                                <Icon className="size-3.5" />
                                <span>{translateUi(action.label)}</span>
                              </p>
                              <p className="text-[11px] text-muted-foreground leading-4">
                                {translateUi(action.description)}
                              </p>
                            </div>
                            <Button permission="partners.approve"
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setTransitionError(null);
                                setPendingAction(action);
                              }}
                              className="h-8 px-3 text-xs font-semibold text-destructive border-destructive/30 hover:bg-destructive/10 shrink-0"
                            >
                              <span>{<T source={action.label} />}</span>
                            </Button>
                          </div>
                        );
                      })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-border p-4 text-center text-xs text-muted-foreground"><T source={"No restrictive governance actions available for this record."} /></div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Admin Override Card */}
          <Card className="shadow-2xs border-border/80">
            <CardHeader className="pb-3 border-b border-border/60">
              <CardTitle className="text-sm font-bold"><T source={"Change company status"} /></CardTitle>
              <p className="text-xs text-muted-foreground"><T source={"Platform Admins can choose any company status, including restoring archived companies."} /></p>
            </CardHeader>
            <CardContent className="p-5 flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1.5">
                <label htmlFor="company-status" className="text-xs font-semibold"><T source={"New company status"} /></label>
                <Select id="company-status" value={selectedStatus} onChange={(event) => setSelectedStatus(event.target.value as PartnerStatus | "")}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  <option value=""><T source={"Choose a status"} /></option>
                  {partnerStatuses.filter((status) => status !== partner.status).map((status) => (
                    <option key={status} value={status}>{localizedCode(status, translateUi)}</option>
                  ))}
                </Select>
              </div>
              <Button permission="partners.approve" type="button" disabled={!selectedStatus || selectedStatus === partner.status || isTransitioning}
                onClick={() => {
                  if (!selectedStatus) return;
                  setTransitionError(null);
                  setPendingAction({ target: selectedStatus, label: "Apply status change",
                    description: "This updates company access. Existing bookings and financial records are preserved.",
                    isDestructive: ["ARCHIVED", "SUSPENDED", "REJECTED"].includes(selectedStatus), icon: RotateCcw });
                }}><T source={"Review status change"} /></Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 6. Modals & Dialogs */}

      {/* Edit Profile Dialog */}
      <DialogRoot
        open={editOpen}
        onOpenChange={(open) => {
          if (!isSaving) setEditOpen(open);
        }}
      >
        <DialogContent
          className="fp-themed-dialog sm:max-w-3xl max-h-[92vh] flex flex-col p-0 overflow-hidden rounded-2xl"
          onInteractOutside={(event) => {
            if (isSaving) {
              event.preventDefault();
            }
          }}
        >
          <form onSubmit={handleProfileSave} className="flex flex-col min-h-0 flex-1">
            <DialogHeader className="px-5 py-4 sm:px-6 bg-muted/30 border-b border-border/60 shrink-0">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary shrink-0">
                  <Building2 className="size-5" />
                </div>
                <div>
                  <DialogTitle className="text-base sm:text-lg font-bold text-foreground">
                    <T source={"Edit Partner Corporate Profile"} />
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    <T source={"Update legal entity credentials, commercial branding, operational contacts, and settlement terms."} />
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <DialogBody className="space-y-6 px-5 py-5 sm:px-6 overflow-y-auto flex-1 min-h-0">
              {/* Section 1: Corporate Identity & Location */}
              <div className="space-y-3.5">
                <div className="flex items-center gap-2 pb-2 border-b border-border/50 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <Building2 className="size-3.5 text-primary" />
                  <span><T source={"Corporate Identity"} /></span>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-1" htmlFor="legalName">
                      <T source={"Legal Entity Name"} />
                      <span className="text-destructive">*</span>
                    </label>
                    <Input
                      id="legalName"
                      name="legalName"
                      defaultValue={partner.legalName}
                      minLength={2}
                      maxLength={200}
                      required
                      className="h-10 text-xs font-medium rounded-xl"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="displayName">
                      <T source={"Commercial Display Name"} />
                    </label>
                    <Input
                      id="displayName"
                      name="displayName"
                      defaultValue={partner.displayName ?? ""}
                      minLength={2}
                      maxLength={200}
                      placeholder={translateUi("e.g. Red Sea Journeys")}
                      className="h-10 text-xs rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="businessType">
                      <T source={"Business Category"} />
                    </label>
                    <Select
                      id="businessType"
                      name="businessType"
                      defaultValue={partner.businessType ?? "Tour Operator / Wholesaler"}
                      className="w-full h-10 rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      {partner.businessType && !businessCategories.includes(partner.businessType as any) && (
                        <option value={partner.businessType}>{<T source={partner.businessType} />}</option>
                      )}
                      {businessCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {<T source={cat} />}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="country">
                      <T source={"Country"} />
                    </label>
                    <Input
                      id="country"
                      name="country"
                      defaultValue={partner.country ?? ""}
                      maxLength={100}
                      placeholder={translateUi("e.g. Egypt")}
                      className="h-10 text-xs rounded-xl"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="city">
                      <T source={"City"} />
                    </label>
                    <Input
                      id="city"
                      name="city"
                      defaultValue={partner.city ?? ""}
                      maxLength={100}
                      placeholder={translateUi("e.g. Cairo")}
                      className="h-10 text-xs rounded-xl"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="website">
                    <T source={"Official Website"} />
                  </label>
                  <Input
                    id="website"
                    name="website"
                    type="url"
                    defaultValue={partner.website ?? ""}
                    maxLength={255}
                    placeholder={translateUi("https://example.com")}
                    className="h-10 text-xs rounded-xl"
                  />
                </div>
              </div>

              {/* Section 2: Operations & Dispatch Contacts */}
              <div className="space-y-3.5 pt-1">
                <div className="flex items-center gap-2 pb-2 border-b border-border/50 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <User className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span><T source={"Operations & Dispatch Contacts"} /></span>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="contactName">
                      <T source={"Contact Name"} />
                    </label>
                    <Input
                      id="contactName"
                      name="contactName"
                      defaultValue={partner.contactName ?? ""}
                      maxLength={200}
                      placeholder={translateUi("e.g. Tarek Mansour")}
                      className="h-10 text-xs rounded-xl"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="contactEmail">
                      <T source={"Official Contact Email"} />
                    </label>
                    <Input
                      id="contactEmail"
                      name="contactEmail"
                      type="email"
                      defaultValue={partner.contactEmail ?? ""}
                      maxLength={320}
                      placeholder={translateUi("contact@agency.com")}
                      className="h-10 text-xs rounded-xl"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-1">
                    <label className="text-xs font-semibold text-foreground" htmlFor="contactPhone">
                      <T source={"Dispatch Phone / WhatsApp"} />
                    </label>
                    <WhatsAppInput id="contactPhone" name="contactPhone" defaultValue={partner.contactPhone ?? ""} />
                  </div>
                </div>
              </div>

              {/* Section 3: Commercial & Settlement Terms */}
              <div className="space-y-3.5 pt-1">
                <div className="flex items-center gap-2 pb-2 border-b border-border/50 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <CreditCard className="size-3.5 text-blue-600 dark:text-blue-400" />
                  <span><T source={"Commercial & Settlement Terms"} /></span>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="preferredSettlementCurrency">
                      <T source={"Settlement Currency"} />
                    </label>
                    <Select
                      id="preferredSettlementCurrency"
                      name="preferredSettlementCurrency"
                      defaultValue={partner.preferredSettlementCurrency ?? "USD"}
                      className="w-full h-10 rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      {supportedCurrencies.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} — {<T source={c.label} />}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="estimatedMonthlyVolume">
                      <T source={"Estimated Monthly Volume"} />
                    </label>
                    <Select
                      id="estimatedMonthlyVolume"
                      name="estimatedMonthlyVolume"
                      defaultValue={partner.estimatedMonthlyVolume ?? "50 - 200 guests / month"}
                      className="w-full h-10 rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      {partner.estimatedMonthlyVolume && !volumeTiers.includes(partner.estimatedMonthlyVolume as any) && (
                        <option value={partner.estimatedMonthlyVolume}>{<T source={partner.estimatedMonthlyVolume} />}</option>
                      )}
                      {volumeTiers.map((tier) => (
                        <option key={tier} value={tier}>
                          {<T source={tier} />}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground block">
                      <T source={"Apply Negative Wallet Warning"} />
                    </label>
                    <label className="flex h-10 items-center justify-between gap-3 rounded-xl border border-input bg-background px-3 cursor-pointer hover:bg-muted/30 transition">
                      <span className="text-xs text-muted-foreground font-medium flex items-center gap-1.5">
                        <AlertTriangle className="size-3.5 text-amber-500 shrink-0" />
                        <T source={"Warning"} />
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        name="negativeWalletWarningEnabled"
                        defaultChecked={partner.negativeWalletWarningEnabled ?? false}
                        aria-label={translateUi("Apply Negative Wallet Warning")}
                        className="size-4.5 accent-rose-600 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>

                {/* Internal Compliance Notes */}
                <div className="space-y-1.5 pt-1">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between" htmlFor="applicationNotes">
                    <span><T source={"Internal Compliance Notes"} /></span>
                  </label>
                  <textarea
                    id="applicationNotes"
                    name="applicationNotes"
                    defaultValue={partner.applicationNotes ?? ""}
                    maxLength={1000}
                    rows={2}
                    placeholder={translateUi("Record audit observations, agreement caveats, or special handling notes...")}
                    className="w-full rounded-xl border border-input bg-background p-3 text-xs text-foreground leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                  />
                </div>
              </div>
            </DialogBody>

            <DialogFooter className="px-5 py-3.5 sm:px-6 bg-muted/20 border-t border-border/60 shrink-0 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
              <div className="text-[11px] text-muted-foreground hidden sm:block">
                <T source={"All modifications are logged in the platform compliance audit trail."} />
              </div>
              <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                <DialogClose asChild>
                  <Button type="button" variant="outline" size="sm" className="h-9 px-4 text-xs font-medium w-full sm:w-auto rounded-xl">
                    <T source={"Cancel"} />
                  </Button>
                </DialogClose>
                <Button permission="partners.edit"
                  type="submit"
                  size="sm"
                  disabled={isSaving}
                  className="gap-2 h-9 px-5 text-xs font-semibold w-full sm:w-auto shadow-xs rounded-xl cursor-pointer"
                >
                  {isSaving ? <LoaderCircle className="size-3.5 animate-spin" /> : <Pencil className="size-3.5" />}
                  <span>{isSaving ? <T source={"Saving..."} /> : <T source={"Save Changes"} />}</span>
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      {/* Invite Operator Dialog */}
      <DialogRoot
        open={inviteOpen}
        onOpenChange={(open) => {
          setInviteOpen(open);
          if (!open) {
            setCreatedInviteUrl(null);
            setCopiedCreatedUrl(false);
          }
        }}
      >
        <DialogContent>
          {createdInviteUrl ? (
            <div className="space-y-4 py-2">
              <DialogHeader>
                <DialogTitle><T source={"Operator Invitation Dispatched"} /></DialogTitle>
                <DialogDescription><T source={"A single-use onboarding URL has been generated for this partner operator."} /></DialogDescription>
              </DialogHeader>

              <DialogBody className="space-y-3">
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2.5">
                  <ShieldCheck className="size-4 shrink-0 text-emerald-600" />
                  <span><T source={"Secure SHA-256 token generated. Valid for 7 days."} /></span>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground"><T source={"One-Time Activation URL"} /></label>
                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      value={createdInviteUrl}
                      className="font-mono text-xs h-10 bg-background selection:bg-primary/20"
                    />
                    <Button ownerOnly
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(createdInviteUrl);
                        setCopiedCreatedUrl(true);
                        setTimeout(() => setCopiedCreatedUrl(false), 2000);
                      }}
                      className="gap-1.5 px-3 h-10 text-xs font-semibold shrink-0"
                    >
                      {copiedCreatedUrl ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                      <span>{copiedCreatedUrl ? <T source={"Copied!"} /> : <T source={"Copy"} />}</span>
                    </Button>
                  </div>
                </div>
              </DialogBody>

              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" size="sm" className="h-9 text-xs font-semibold"><T source={"Done"} /></Button>
                </DialogClose>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleCreateInvitation}>
              <DialogHeader>
                <DialogTitle><T source={"Invite Partner Administrator"} /></DialogTitle>
                <DialogDescription><T source={"Send an activation link allowing an operator to manage bookings for"} />{partner.displayName || partner.legalName}.
                </DialogDescription>
              </DialogHeader>

              <DialogBody className="space-y-4 py-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="invite-name"><T source={"Operator Full Name"} /><span className="text-rose-500">*</span>
                  </label>
                  <Input
                    id="invite-name"
                    name="name"
                    minLength={2}
                    maxLength={200}
                    placeholder={translateUi("e.g. Sarah Miller")}
                    required
                    autoFocus
                    className="h-10 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="invite-email"><T source={"Corporate Email Address"} /><span className="text-rose-500">*</span>
                  </label>
                  <Input
                    id="invite-email"
                    name="email"
                    type="email"
                    maxLength={320}
                    placeholder={translateUi("sarah@agency.com")}
                    required
                    className="h-10 text-xs"
                  />
                  <p className="text-[11px] text-muted-foreground"><T source={"The operator will use this email to log in and receive booking confirmations."} /></p>
                </div>


              </DialogBody>

              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline" size="sm" className="h-9 text-xs"><T source={"Cancel"} /></Button>
                </DialogClose>
                <Button permission="partners.edit" type="submit" size="sm" disabled={isInviting} className="gap-1.5 h-9 text-xs font-semibold">
                  {isInviting ? <LoaderCircle className="size-3.5 animate-spin" /> : <UserPlus className="size-3.5" />}
                  <span>{isInviting ? <T source={"Creating..."} /> : <T source={"Generate Invitation"} />}</span>
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </DialogRoot>

      {/* Revoke Invitation Dialog */}
      <DialogRoot
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !isRevoking) {
            setRevokeTarget(null);
            setRevokeError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle><T source={"Revoke Invitation"} /></DialogTitle>
            <DialogDescription><T source={"Are you sure you want to revoke the invitation for"} /><strong>{revokeTarget?.name}</strong> ({revokeTarget?.email}<T source={")? The single-use link will be invalidated immediately."} /></DialogDescription>
          </DialogHeader>

          <DialogBody>
            {revokeError && (
              <div className="rounded-xl border border-rose-500/25 bg-rose-500/8 p-3 text-xs text-rose-700 dark:text-rose-400">
                {translateUi(String(revokeError ?? ""))}
              </div>
            )}
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRevoking}
              onClick={() => setRevokeTarget(null)}
              className="h-9 text-xs"
            ><T source={"Cancel"} /></Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={isRevoking}
              onClick={() => void handleRevokeInvitation()}
              className="gap-1.5 h-9 text-xs font-semibold"
            >
              {isRevoking ? <LoaderCircle className="size-3.5 animate-spin" /> : <XCircle className="size-3.5" />}
              <span>{isRevoking ? <T source={"Revoking..."} /> : <T source={"Revoke Access"} />}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Password Reset Link Generated Dialog */}
      <DialogRoot open={Boolean(resetResult)} onOpenChange={(open) => {
        if (!open) {
          setResetResult(null);
          setCopiedResetUrl(false);
        }
      }}>
        <DialogContent>
          <div className="space-y-4 py-2">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <KeyRound className="size-5 text-primary" />
                <T source={"Password Reset Link Generated"} />
              </DialogTitle>
              <DialogDescription>
                {resetResult ? translateUi("A secure one-time password reset link has been created for {name} ({email}).", {
                  name: resetResult.name,
                  email: resetResult.email,
                }) : ""}
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-3">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2.5">
                <ShieldCheck className="size-4 shrink-0 text-emerald-600" />
                <span><T source={"Single-use cryptographic token. Valid for 60 minutes."} /></span>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground"><T source={"Password Reset Link"} /></label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={resetResult?.resetUrl ?? ""}
                    className="font-mono text-xs h-10 bg-background selection:bg-primary/20"
                  />
                  <Button
                    type="button"
                    onClick={() => {
                      if (resetResult?.resetUrl) {
                        void navigator.clipboard.writeText(resetResult.resetUrl);
                        setCopiedResetUrl(true);
                        setTimeout(() => setCopiedResetUrl(false), 2000);
                      }
                    }}
                    className="gap-1.5 px-3 h-10 text-xs font-semibold shrink-0"
                  >
                    {copiedResetUrl ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                    <span>{copiedResetUrl ? <T source={"Copied!"} /> : <T source={"Copy Link"} />}</span>
                  </Button>
                </div>
              </div>

              <div className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground space-y-1">
                <p>• <T source={"Share this link directly with the partner so they can create or update their password."} /></p>
                <p>• <T source={"For security, all existing active login sessions for this account have been terminated."} /></p>
              </div>
            </DialogBody>

            <DialogFooter className="flex items-center justify-between sm:justify-between pt-2">
              {resetResult?.resetUrl ? (
                <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs">
                  <a href={resetResult.resetUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-3.5" />
                    <span><T source={"Open in new tab"} /></span>
                  </a>
                </Button>
              ) : <div />}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setResetResult(null);
                  setCopiedResetUrl(false);
                }}
              >
                <T source={"Done"} />
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </DialogRoot>


      {/* Status Transition Dialog */}
      <DialogRoot
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open && !isTransitioning) {
            setPendingAction(null);
            setTransitionError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {pendingAction?.isDestructive ? <T source={"Confirm Administrative Action"} /> : <T source={"Change Partner Status"} />}
            </DialogTitle>
            <DialogDescription>{pendingAction ? translateUi(pendingAction.description) : null}</DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4 py-3">
            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block"><T source={"Workflow Transition"} /></span>
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge status={partner.status} />
                <ArrowRight className="size-3.5 text-muted-foreground rtl:rotate-180" />
                {pendingAction && <StatusBadge status={pendingAction.target} />}
              </div>
            </div>

            {pendingAction?.isDestructive && (
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3.5 text-xs text-rose-800 dark:text-rose-300 flex items-start gap-2.5">
                <AlertTriangle className="size-4 shrink-0 text-rose-600 mt-0.5" />
                <div>
                  <strong><T source={"Caution:"} /></strong><T source={"This status change directly affects live booking capability and operator portal authentication."} /></div>
              </div>
            )}

            {transitionError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive shadow-xs animate-in fade-in duration-200"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <AlertCircle className="size-4 shrink-0 text-destructive" />
                  <span className="break-words font-medium">{translateUi(String(transitionError ?? ""))}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setTransitionError(null)}
                  aria-label={translateUi("Dismiss error")}
                  className="rounded-lg p-1 text-destructive/70 hover:bg-destructive/15 hover:text-destructive"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}
          </DialogBody>

          <DialogFooter>
            <Button permission="partners.approve"
              type="button"
              variant="outline"
              size="sm"
              disabled={isTransitioning}
              onClick={() => {
                setPendingAction(null);
                setTransitionError(null);
              }}
              className="h-9 text-xs"
            ><T source={"Cancel"} /></Button>
            <Button
              type="button"
              variant={pendingAction?.isDestructive ? "destructive" : "default"}
              size="sm"
              disabled={isTransitioning}
              onClick={() => void confirmStatusChange()}
              className="gap-1.5 h-9 text-xs font-semibold"
            >
              {isTransitioning ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : PendingActionIcon ? (
                <PendingActionIcon className="size-3.5" />
              ) : null}
              <span>{isTransitioning ? <T source={"Updating..."} /> : (pendingAction ? translateUi(pendingAction.label) : <T source={"Confirm"} />)}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* ADMIN CURRENCY REQUEST DECISION DIALOG */}
      <DialogRoot open={decisionModalOpen} onOpenChange={setDecisionModalOpen}>
        <DialogContent className="fp-themed-dialog sm:max-w-lg flex flex-col p-0 overflow-hidden rounded-2xl">
          <div className="flex flex-col min-h-0 flex-1">
            <DialogHeader className="px-5 py-4 sm:px-6 bg-muted/30 border-b border-border/60 shrink-0">
              <div className="flex items-center gap-3">
                <div className={cn(
                  "grid size-10 place-items-center rounded-xl border shrink-0",
                  decisionType === "APPROVE_INSTANT" ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600" :
                  decisionType === "APPROVE_SCHEDULED" ? "bg-blue-500/10 border-blue-500/20 text-blue-600" :
                  "bg-destructive/10 border-destructive/20 text-destructive"
                )}>
                  {decisionType === "APPROVE_INSTANT" ? <Check className="size-5" /> :
                   decisionType === "APPROVE_SCHEDULED" ? <Clock className="size-5" /> :
                   <AlertCircle className="size-5" />}
                </div>
                <div>
                  <DialogTitle className="text-base sm:text-lg font-bold text-foreground">
                    {decisionType === "APPROVE_INSTANT" ? <T source={"Approve Currency Change Immediately"} /> :
                     decisionType === "APPROVE_SCHEDULED" ? <T source={"Schedule Currency Change Approval"} /> :
                     <T source={"Decline Currency Change Request"} />}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    {decisionType === "APPROVE_INSTANT" ? <T source={"Switch partner contractual settlement currency right now."} /> :
                     decisionType === "APPROVE_SCHEDULED" ? <T source={"Set a future effective date for the currency transition (e.g. tomorrow)."} /> :
                     <T source={"Reject the request and provide feedback to the partner."} />}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <DialogBody className="space-y-4 px-5 py-5 sm:px-6 overflow-y-auto">
              <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground font-semibold"><T source={"Partner Company"} />:</span>
                  <span className="font-bold text-foreground">{partner?.displayName || partner?.legalName}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground font-semibold"><T source={"Currency Transition"} />:</span>
                  <span className="font-mono font-bold text-foreground">
                    {selectedRequest?.currentCurrency} → {selectedRequest?.requestedCurrency}
                  </span>
                </div>
              </div>

              {/* If Scheduled: Date selection */}
              {decisionType === "APPROVE_SCHEDULED" && (
                <div className="space-y-2.5">
                  <label className="text-xs font-bold text-foreground">
                    <T source={"Effective Activation Date *"} />
                  </label>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
                        setDecisionEffectiveDate(tomorrow);
                      }}
                      className={cn("text-xs h-8 rounded-lg", decisionEffectiveDate === new Date(Date.now() + 86400000).toISOString().slice(0, 10) && "border-primary bg-primary/10 text-primary font-bold")}
                    >
                      <T source={"Tomorrow"} />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const now = new Date();
                        const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString().slice(0, 10);
                        setDecisionEffectiveDate(nextMonth);
                      }}
                      className={cn("text-xs h-8 rounded-lg", decisionEffectiveDate === new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1).toISOString().slice(0, 10) && "border-primary bg-primary/10 text-primary font-bold")}
                    >
                      <T source={"1st of Next Month"} />
                    </Button>
                  </div>
                  <Input
                    type="date"
                    value={decisionEffectiveDate}
                    min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)}
                    onChange={(e) => setDecisionEffectiveDate(e.target.value)}
                    className="h-10 text-xs rounded-xl"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    <T source={"The partner will continue using their current currency until 00:00 UTC on this date, at which point the system transitions automatically."} />
                  </p>
                </div>
              )}

              {/* Admin Notes */}
              <div className="space-y-1.5">
                <label htmlFor="admin-decision-notes" className="text-xs font-semibold text-foreground">
                  {decisionType === "REJECT" ? <T source={"Rejection Reason *"} /> : <T source={"Administrative Note to Partner (Optional)"} />}
                </label>
                <textarea
                  id="admin-decision-notes"
                  rows={3}
                  value={decisionAdminNotes}
                  onChange={(e) => setDecisionAdminNotes(e.target.value)}
                  placeholder={
                    decisionType === "REJECT"
                      ? translateUi("State the reason for rejecting (e.g., active unpaid credit period in current currency)...")
                      : translateUi("Add an optional explanation or confirmation note...")
                  }
                  className="w-full rounded-xl border border-input bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                />
              </div>
            </DialogBody>

            <DialogFooter className="px-5 py-4 sm:px-6 bg-muted/20 border-t border-border/60 flex justify-end gap-2.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDecisionModalOpen(false)}
                disabled={isSubmittingDecision}
                className="text-xs h-9 rounded-xl"
              >
                <T source={"Cancel"} />
              </Button>
              <Button permission="partners.approve"
                type="button"
                size="sm"
                onClick={handleSubmitDecision}
                disabled={isSubmittingDecision || (decisionType === "APPROVE_SCHEDULED" && !decisionEffectiveDate) || (decisionType === "REJECT" && !decisionAdminNotes.trim())}
                className={cn(
                  "text-xs h-9 rounded-xl font-bold gap-1.5",
                  decisionType === "APPROVE_INSTANT" ? "bg-emerald-600 hover:bg-emerald-700 text-white" :
                  decisionType === "APPROVE_SCHEDULED" ? "bg-blue-600 hover:bg-blue-700 text-white" :
                  "bg-destructive hover:bg-destructive/90 text-white"
                )}
              >
                {isSubmittingDecision && <LoaderCircle className="size-3.5 animate-spin" />}
                <span>
                  {decisionType === "APPROVE_INSTANT" ? <T source={"Confirm Immediate Approval"} /> :
                   decisionType === "APPROVE_SCHEDULED" ? <T source={"Confirm Scheduled Approval"} /> :
                   <T source={"Confirm Rejection"} />}
                </span>
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </DialogRoot>

      {/* SCHEDULED CURRENCY ACTION CONFIRMATION DIALOG */}
      <DialogRoot
        open={scheduledActionConfirmOpen !== null}
        onOpenChange={(open) => {
          if (!open) {
            setScheduledActionConfirmOpen(null);
            setScheduledActionNotes("");
          }
        }}
      >
        <DialogContent className="fp-themed-dialog sm:max-w-md flex flex-col p-0 overflow-hidden rounded-2xl">
          <div className="flex flex-col min-h-0 flex-1">
            <DialogHeader className="px-5 py-4 sm:px-6 bg-muted/30 border-b border-border/60 shrink-0">
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    "grid size-10 place-items-center rounded-xl border shrink-0",
                    scheduledActionConfirmOpen === "APPLY_NOW"
                      ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600"
                      : "bg-destructive/10 border-destructive/20 text-destructive",
                  )}
                >
                  {scheduledActionConfirmOpen === "APPLY_NOW" ? (
                    <Check className="size-5" />
                  ) : (
                    <AlertCircle className="size-5" />
                  )}
                </div>
                <div>
                  <DialogTitle className="text-base font-bold text-foreground">
                    {scheduledActionConfirmOpen === "APPLY_NOW" ? (
                      <T source={"Apply Scheduled Currency Immediately"} />
                    ) : (
                      <T source={"Cancel Scheduled Currency Transition"} />
                    )}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    {scheduledActionConfirmOpen === "APPLY_NOW" ? (
                      <T
                        source={"Promote {curr} to active settlement currency right now without waiting."}
                        values={{ curr: partner?.scheduledSettlementCurrency ?? "" }}
                      />
                    ) : (
                      <T
                        source={"Discard scheduled transition to {curr}. Partner continues in {currCurrent}."}
                        values={{
                          curr: partner?.scheduledSettlementCurrency ?? "",
                          currCurrent: partner?.preferredSettlementCurrency ?? "USD",
                        }}
                      />
                    )}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <DialogBody className="space-y-4 px-5 py-5 sm:px-6 overflow-y-auto">
              <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-semibold"><T source={"Partner Company"} /></span>
                  <span className="font-bold text-foreground">{partner?.displayName || partner?.legalName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-semibold"><T source={"Scheduled Currency"} /></span>
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">{partner?.scheduledSettlementCurrency}</span>
                </div>
                {partner?.scheduledSettlementCurrencyEffectiveAt && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground font-semibold"><T source={"Original Effective Date"} /></span>
                    <span className="font-semibold text-foreground">
                      {uiDateTimeFormat(undefined).format(new Date(partner.scheduledSettlementCurrencyEffectiveAt))}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 text-xs">
                <label htmlFor="scheduled-action-notes" className="font-semibold text-foreground block">
                  <T source={"Administrative Note (Sent to partner in notification)"} />
                </label>
                <textarea
                  id="scheduled-action-notes"
                  rows={3}
                  value={scheduledActionNotes}
                  onChange={(e) => setScheduledActionNotes(e.target.value)}
                  placeholder={
                    scheduledActionConfirmOpen === "APPLY_NOW"
                      ? translateUi("e.g. Applied immediately upon verbal confirmation with agency director...")
                      : translateUi("e.g. Cancelled due to requested billing cycle adjustment...")
                  }
                  className="w-full rounded-xl border border-input bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                />
              </div>
            </DialogBody>

            <DialogFooter className="px-5 py-4 sm:px-6 bg-muted/20 border-t border-border/60 flex justify-end gap-2.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setScheduledActionConfirmOpen(null);
                  setScheduledActionNotes("");
                }}
                disabled={isApplyingScheduledNow || isCancellingScheduled}
                className="text-xs h-9 rounded-xl"
              >
                <T source={"Cancel"} />
              </Button>
              <Button permission="partners.approve"
                type="button"
                size="sm"
                disabled={isApplyingScheduledNow || isCancellingScheduled}
                onClick={
                  scheduledActionConfirmOpen === "APPLY_NOW"
                    ? handleApplyScheduledCurrencyNow
                    : handleCancelScheduledCurrency
                }
                className={cn(
                  "text-xs h-9 rounded-xl font-bold gap-1.5",
                  scheduledActionConfirmOpen === "APPLY_NOW"
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                    : "bg-destructive hover:bg-destructive/90 text-white",
                )}
              >
                {(isApplyingScheduledNow || isCancellingScheduled) && (
                  <LoaderCircle className="size-3.5 animate-spin" />
                )}
                <span>
                  {scheduledActionConfirmOpen === "APPLY_NOW" ? (
                    <T source={"Confirm Apply Immediately"} />
                  ) : (
                    <T source={"Confirm Cancellation"} />
                  )}
                </span>
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </DialogRoot>
    </div>
  );
}

