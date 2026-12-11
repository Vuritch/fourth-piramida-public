"use client";
import { WhatsAppInput } from "@/components/whatsapp-input";
import { LocalizedCode } from "@/components/localized-code";
import { T, useT } from "@/components/localization-provider";

import { AlertTriangle, ArrowRight, Check, CheckCircle2, Copy, LoaderCircle, Mail, Phone, Plus, RefreshCw, User } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/access-button";

import { Input } from "@/components/ui/input";
import { EditorDialog, EditorSection } from "@/components/editor-dialog";
import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { reportFormError, type FieldErrorRule } from "@/lib/form-error-feedback";

export type PartnerStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "CHANGES_REQUESTED"
  | "ACTIVE"
  | "SUSPENDED"
  | "REJECTED"
  | "ARCHIVED";

export type PartnerCompany = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: PartnerStatus;
  createdAt: string;
  updatedAt: string;
}>;

type PartnerDialogProps = Readonly<{
  onExit: () => void;
  onCreated?: (partner: PartnerCompany) => void;
}>;

export function PartnerDialog({ onExit, onCreated }: PartnerDialogProps) {
  const translateUi = useT();
  const [activeSection, setActiveSection] = useState<number | null>(0);

  // Form State
  const [legalName, setLegalName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [country, setCountry] = useState("Egypt");
  const [city, setCity] = useState("Cairo");
  const [website, setWebsite] = useState("");

  // Primary Operator
  const [operatorName, setOperatorName] = useState("");
  const [operatorEmail, setOperatorEmail] = useState("");
  const [operatorPhone, setOperatorPhone] = useState("");
  const [sendInvitation, setSendInvitation] = useState(true);

  // Commercial Terms
  const [settlementCurrency, setSettlementCurrency] = useState("USD");
  const [commercialNotes, setCommercialNotes] = useState("");
  const [negativeWalletWarningEnabled, setNegativeWalletWarningEnabled] = useState(false);

  // Target Initial Status
  const [targetStatus, setTargetStatus] = useState<"DRAFT" | "PENDING_REVIEW" | "ACTIVE">("ACTIVE");

  // Submission & Result State
  const [busy, setBusy] = useState(false);
  const [createdPartner, setCreatedPartner] = useState<PartnerCompany | null>(null);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [retryingInvite, setRetryingInvite] = useState(false);
  const [retryingStatus, setRetryingStatus] = useState(false);
  const [onboardingError, setOnboardingError] = useState<{ step: "status" | "invite"; message: string } | null>(null);

  // Copy invitation link helper
  function handleCopyInvite() {
    if (!createdInviteUrl) return;
    void navigator.clipboard.writeText(createdInviteUrl);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2500);
  }

  async function handleRetryInvite() {
    if (!createdPartner || !operatorEmail.trim() || !operatorName.trim()) return;
    setRetryingInvite(true);
    try {
      const res = await fetch(`/api/platform/partners/${createdPartner.id}/invitations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: operatorName.trim(),
          email: operatorEmail.trim().toLowerCase(),
          resend: true,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.message || "Failed to send invitation. Please try again.");
      }
      const data = (await res.json()) as { inviteUrl: string };
      setCreatedInviteUrl(data.inviteUrl);
      setOnboardingError(null);
      toast.success(translateUi("Invitation sent successfully."));
    } catch (e) {
      toast.error(requestErrorMessage(e, "Invitation retry failed."));
    } finally {
      setRetryingInvite(false);
    }
  }

  async function handleRetryActivation() {
    if (!createdPartner) return;
    setRetryingStatus(true);
    try {
      const activeRes = await fetch(`/api/platform/partners/${createdPartner.id}/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: targetStatus }),
      });
      if (!activeRes.ok) {
        const err = await activeRes.json().catch(() => null);
        throw new Error(err?.message || "Failed to update partner status.");
      }
      const updated = await readApiData<PartnerCompany>(activeRes);
      setCreatedPartner(updated);
      setOnboardingError(null);
      toast.success(translateUi("Partner activated successfully."));
    } catch (e) {
      toast.error(requestErrorMessage(e, "Activation retry failed."));
    } finally {
      setRetryingStatus(false);
    }
  }

  // Field error rules for jumping directly to invalid input
  const partnerFieldRules: readonly FieldErrorRule[] = [
    { pattern: /legal.*name|entity.*name|company.*name/i, selector: "#legal-name", section: 0 },
    { pattern: /display.*name|brand/i, selector: "#display-name", section: 0 },
    { pattern: /country/i, selector: "#partner-country", section: 0 },
    { pattern: /city/i, selector: "#partner-city", section: 0 },
    { pattern: /website/i, selector: "#partner-website", section: 0 },
    { pattern: /operator.*name|contact.*name|administrator.*name/i, selector: "#operator-name", section: 1 },
    { pattern: /operator.*email|contact.*email|email/i, selector: "#operator-email", section: 1 },
    { pattern: /phone|whatsapp/i, selector: "#operator-phone", section: 1 },
    { pattern: /currency/i, selector: "#partner-currency-grid", section: 1, openNested: "#partner-currency-details" },
    { pattern: /commercial.*note|notes/i, selector: "#comm-notes", section: 1, openNested: "#partner-currency-details" },
  ];

  // Handle final submission
  async function handleLaunchPartner() {
    if (!legalName.trim()) {
      const msg = "Legal company name is required.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Company name required"),
        targetSelector: "#legal-name",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: partnerFieldRules,
      });
      return;
    }

    if (legalName.trim().length < 2) {
      const msg = "Legal company name must be at least 2 characters.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Company name too short"),
        targetSelector: "#legal-name",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: partnerFieldRules,
      });
      return;
    }

    if (sendInvitation) {
      if (!operatorName.trim() || operatorName.trim().length < 2) {
        const msg = "Administrator full name is required to send an invitation.";
        reportFormError({
          error: msg,
          translate: translateUi,
          title: translateUi("Contact name required"),
          targetSelector: "#operator-name",
          targetSection: 1,
          openSection: (s) => setActiveSection(s),
          fieldRules: partnerFieldRules,
        });
        return;
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!operatorEmail.trim() || !emailRegex.test(operatorEmail.trim())) {
        const msg = "A valid corporate email address is required to send an invitation.";
        reportFormError({
          error: msg,
          translate: translateUi,
          title: translateUi("Valid email required"),
          targetSelector: "#operator-email",
          targetSection: 1,
          openSection: (s) => setActiveSection(s),
          fieldRules: partnerFieldRules,
        });
        return;
      }
    }

    setBusy(true);
    let persistedPartner: PartnerCompany | null = null;

    try {
      // 1. Create Partner Company Draft
      const res = await fetch("/api/platform/partners", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          legalName: legalName.trim(),
          displayName: displayName.trim() || null,
          country: country.trim() || null,
          city: city.trim() || null,
          website: website.trim() || null,
          contactName: operatorName.trim() || null,
          contactEmail: operatorEmail.trim().toLowerCase() || null,
          contactPhone: operatorPhone.trim() || null,
          negativeWalletWarningEnabled,
          preferredSettlementCurrency: settlementCurrency,
          applicationNotes: commercialNotes.trim() || null,
        }),
      });

      let partner = await readApiData<PartnerCompany>(res, "Unable to create partner company.");
      persistedPartner = partner;
      setCreatedPartner(partner);
      onCreated?.(partner);

      // 2. Transition Status if requested (e.g. to PENDING_REVIEW or ACTIVE)
      if (targetStatus === "PENDING_REVIEW" || targetStatus === "ACTIVE") {
        try {
          const reviewRes = await fetch(`/api/platform/partners/${partner.id}/status`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ status: "PENDING_REVIEW" }),
          });

          if (reviewRes.ok) {
            partner = await readApiData<PartnerCompany>(reviewRes);
            persistedPartner = partner;
            setCreatedPartner(partner);

            if (targetStatus === "ACTIVE") {
              const activeRes = await fetch(`/api/platform/partners/${partner.id}/status`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ status: "ACTIVE" }),
              });

              if (activeRes.ok) {
                partner = await readApiData<PartnerCompany>(activeRes);
                persistedPartner = partner;
                setCreatedPartner(partner);
              } else {
                setOnboardingError({ step: "status", message: "Company created, activation failed — Retry Activation" });
              }
            }
          } else {
            setOnboardingError({ step: "status", message: "Company created, review status failed — Retry Activation" });
          }
        } catch {
          setOnboardingError({ step: "status", message: "Company created, activation failed — Retry Activation" });
        }
      }

      // 3. Dispatch Invitation if operator email is provided and checked
      let inviteUrl: string | null = null;
      if (sendInvitation && operatorEmail.trim() && operatorName.trim()) {
        try {
          const inviteRes = await fetch(`/api/platform/partners/${partner.id}/invitations`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              name: operatorName.trim(),
              email: operatorEmail.trim().toLowerCase(),
              resend: true,
            }),
          });

          if (inviteRes.ok) {
            const invitePayload = (await inviteRes.json()) as { inviteUrl: string };
            inviteUrl = invitePayload.inviteUrl;
            setCreatedInviteUrl(inviteUrl);
          } else {
            setOnboardingError({ step: "invite", message: "Company created, invitation failed — Retry Invite" });
          }
        } catch {
          setOnboardingError({ step: "invite", message: "Company created, invitation failed — Retry Invite" });
        }
      }

      toast.success(translateUi("Partner company registered successfully."));
    } catch (err) {
      if (persistedPartner) {
        setCreatedPartner(persistedPartner);
        onCreated?.(persistedPartner);
      } else {
        const failureMsg = requestErrorMessage(err, "Failed to launch partner onboarding.");
        reportFormError({
          error: failureMsg,
          translate: translateUi,
          title: translateUi("Unable to create partner"),
          openSection: (s) => setActiveSection(s),
          fieldRules: partnerFieldRules,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  const validCompany = legalName.trim().length >= 2;
  const inviteReady = !sendInvitation || Boolean(operatorName.trim().length >= 2 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(operatorEmail.trim()));
  return <EditorDialog title={translateUi("Create partner")} description={translateUi("Add the company, its primary contact and portal access in one compact form.")}
    onClose={onExit} busy={busy} dirty={!createdPartner && Boolean(legalName.trim() || displayName.trim() || operatorName.trim() || operatorEmail.trim() || operatorPhone.trim() || website.trim() || commercialNotes.trim() || country !== "Egypt" || city !== "Cairo" || settlementCurrency !== "USD" || !sendInvitation || targetStatus !== "ACTIVE")}
    footer={!createdPartner ? <><span className="text-xs text-muted-foreground"><T source="Company and invitation details are checked before creation." /></span><Button permission="partners.create" disabled={busy} onClick={() => void handleLaunchPartner()}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}<T source="Create partner" /></Button></> : undefined}>
    {createdPartner ? <div className="max-w-2xl mx-auto py-4 space-y-6 text-center animate-in zoom-in-95 duration-200">
              <div className="grid size-16 mx-auto place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600 shadow-sm border border-emerald-500/20">
                <CheckCircle2 className="size-9" />
              </div>

              <div className="space-y-1">
                <h3 className="text-2xl font-bold tracking-tight"><T source={"Partner created"} /></h3>
                <p className="text-sm text-muted-foreground">
                  <strong>{createdPartner.displayName || createdPartner.legalName}</strong><T source={"has been registered in the Fourth Piramida Partner Network with status"} />{" "}
                  <span className="font-semibold text-emerald-600">{<LocalizedCode value={createdPartner.status} />}</span>.
                </p>
              </div>

              {createdInviteUrl && (
                <div className="rounded-2xl border border-primary/20 bg-primary/5 p-5 text-start space-y-3 shadow-xs">
                  <div className="flex items-center gap-2 text-primary font-bold text-xs uppercase tracking-wider">
                    <Mail className="size-4" />
                    <span><T source={"Primary Operator Invitation Ready"} /></span>
                  </div>
                  <p className="text-xs text-muted-foreground"><T source={"An activation invitation has been generated for"} /><strong>{operatorEmail}</strong><T source={". Share this direct secure link with your partner contact:"} /></p>
                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      value={createdInviteUrl}
                      className="font-mono text-xs h-10 bg-background selection:bg-primary/20"
                    />
                    <Button
                      type="button"
                      onClick={handleCopyInvite}
                      className="gap-1.5 px-4 h-10 text-xs font-semibold shrink-0"
                    >
                      {copiedInvite ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                      <span>{copiedInvite ? <T source={"Copied!"} /> : <T source={"Copy Link"} />}</span>
                    </Button>
                  </div>
                </div>
              )}

              {sendInvitation && !createdInviteUrl && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-start space-y-3 shadow-xs">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-xs uppercase tracking-wider">
                    <AlertTriangle className="size-4" />
                    <span><T source={"Company created, invitation failed — Retry Invite"} /></span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <T source={"The partner agency profile was created successfully, but sending the operator invitation to"} />{" "}
                    <strong>{operatorEmail}</strong> <T source={"failed or is pending retry. Click below to retry sending the invite:"} />
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      type="button"
                      disabled={retryingInvite}
                      onClick={() => void handleRetryInvite()}
                      className="gap-1.5 px-4 h-9 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white"
                    >
                      {retryingInvite ? <LoaderCircle className="size-3.5 animate-spin" /> : <Mail className="size-3.5" />}
                      <span>{retryingInvite ? <T source={"Retrying invite…"} /> : <T source={"Retry Invite"} />}</span>
                    </Button>
                  </div>
                </div>
              )}

              {targetStatus !== "DRAFT" && createdPartner.status !== targetStatus && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-start space-y-3 shadow-xs">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-xs uppercase tracking-wider">
                    <AlertTriangle className="size-4" />
                    <span><T source={"Company created, activation failed — Retry Activation"} /></span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <T source={"The partner agency was created in Draft status, but transitioning to"} />{" "}
                    <strong>{targetStatus}</strong> <T source={"failed. Click below to retry activation:"} />
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      type="button"
                      disabled={retryingStatus}
                      onClick={() => void handleRetryActivation()}
                      className="gap-1.5 px-4 h-9 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white"
                    >
                      {retryingStatus ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                      <span>{retryingStatus ? <T source={"Retrying activation…"} /> : <T source={"Retry Activation"} />}</span>
                    </Button>
                  </div>
                </div>
              )}

              <div className="pt-4 flex items-center justify-center gap-3">
                <Button type="button" onClick={onExit} className="h-11 px-8 font-semibold shadow-xs"><T source={"Done & Back to Directory"} /></Button>
              </div>
            </div> : <>
      <EditorSection title={translateUi("Company details")} number={1} summary={displayName || legalName || translateUi("Legal name, brand and location")} open={activeSection === 0 || !validCompany} onOpenChange={(open) => { if (open || validCompany) setActiveSection(open ? 0 : null); }}>
        <div className="space-y-4"><div>
                        <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><T source={"Corporate Legal Identity"} /></h4>
                        <p className="mt-1 text-xs text-muted-foreground"><T source={"Specify legal contractual registration and consumer-facing brand names."} /></p>
                      </div>

                      <div className="space-y-4">
                        <label className="flex items-center justify-between gap-4 rounded-xl border bg-muted/20 p-4 text-sm font-semibold">
                        <span><T source="Apply Negative Wallet Warning" /></span>
                        <input type="checkbox" role="switch" checked={negativeWalletWarningEnabled} onChange={e=>setNegativeWalletWarningEnabled(e.target.checked)} aria-label={translateUi("Apply Negative Wallet Warning")} className="size-5 accent-rose-600" />
                      </label>
                      <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-foreground" htmlFor="legal-name"><T source={"Legal Registered Entity Name *"} /></label>
                          <Input
                            id="legal-name"
                            value={legalName}
                            onChange={(e) => {
                              setLegalName(e.target.value);
                              if (!displayName) setDisplayName(e.target.value.replace(/\s+(LLC|Inc|S\.A\.E\.|Ltd)\.?$/i, ""));
                            }}
                            placeholder={translateUi("e.g. Nile Horizon Travel Services LLC")}
                            maxLength={200}
                            required
                            className="h-11"
                          />
                          <p className="text-[11px] text-muted-foreground"><T source={"Official registered commercial entity for B2B billing and statements."} /></p>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-foreground" htmlFor="display-name"><T source={"Trading / Commercial Display Name (Optional)"} /></label>
                          <Input
                            id="display-name"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            placeholder={translateUi("e.g. Nile Horizon")}
                            maxLength={200}
                            className="h-11"
                          />
                          <p className="text-[11px] text-muted-foreground"><T source={"Branded label displayed in operator selectors and guest dispatch manifests."} /></p>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2 pt-2 border-t border-border">
                          <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-foreground" htmlFor="partner-country"><T source={"Jurisdiction Country"} /></label>
                            <Input
                              id="partner-country"
                              value={country}
                              onChange={(e) => setCountry(e.target.value)}
                              placeholder={translateUi("Egypt, UAE, UK, Germany…")}
                              className="h-10 text-xs"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-foreground" htmlFor="partner-city"><T source={"Operating City / Base"} /></label>
                            <Input
                              id="partner-city"
                              value={city}
                              onChange={(e) => setCity(e.target.value)}
                              placeholder={translateUi("Cairo, Luxor, Hurghada…")}
                              className="h-10 text-xs"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-foreground" htmlFor="partner-website"><T source={"Corporate Website (Optional)"} /></label>
                          <Input
                            id="partner-website"
                            type="url"
                            value={website}
                            onChange={(e) => setWebsite(e.target.value)}
                            placeholder={translateUi("https://example-travel.com")}
                            className="h-10 text-xs"
                          />
                        </div>
                      </div><Button className="fp-primary-action ms-auto flex w-fit rounded-full px-5 border-[#d4af37] font-bold disabled:opacity-40" disabled={!validCompany} onClick={() => setActiveSection(1)}><T source="Continue to contact & access" /><ArrowRight className="size-4" /></Button></div>
      </EditorSection>
      <EditorSection title={translateUi("Contact & access")} number={2} summary={operatorEmail || translateUi("Primary contact, currency and activation")} open={activeSection === 1 && validCompany} onOpenChange={(open) => setActiveSection(open ? 1 : null)} disabled={!validCompany || busy} lockedReason={translateUi("Enter the legal company name first.")}>
        <div className="space-y-4">{!inviteReady && <p className="rounded-xl border border-amber-500/30 border-s-4 border-s-amber-500 bg-amber-500/10 p-3 text-xs text-foreground"><T source="Add a contact name and valid email to send an invitation, or turn off the invitation option." /></p>}<div>
                        <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><T source={"Primary Administrator & Operator"} /></h4>
                        <p className="mt-1 text-xs text-muted-foreground"><T source={"Add the initial agency administrator who will manage bookings and invite additional staff."} /></p>
                      </div>

                      <div className="space-y-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold flex items-center gap-1.5" htmlFor="operator-name">
                            <User className="size-3.5 text-muted-foreground" />
                            <span><T source={"Administrator Full Name"} /></span>
                          </label>
                          <Input
                            id="operator-name"
                            value={operatorName}
                            onChange={(e) => setOperatorName(e.target.value)}
                            placeholder={translateUi("e.g. Tarek Mansour")}
                            maxLength={100}
                            className="h-11"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold flex items-center gap-1.5" htmlFor="operator-email">
                            <Mail className="size-3.5 text-muted-foreground" />
                            <span><T source={"Corporate Business Email Address"} /></span>
                          </label>
                          <Input
                            id="operator-email"
                            type="email"
                            value={operatorEmail}
                            onChange={(e) => setOperatorEmail(e.target.value)}
                            placeholder={translateUi("e.g. operations@nilehorizon.com")}
                            maxLength={320}
                            className="h-11"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold flex items-center gap-1.5" htmlFor="operator-phone">
                            <Phone className="size-3.5 text-muted-foreground" />
                            <span><T source={"Operational Escalation Phone / WhatsApp"} /></span>
                          </label>
                          <WhatsAppInput id="operator-phone" value={operatorPhone} onChange={(e) => setOperatorPhone(e)} />
                        </div>

                        <div className="p-4 rounded-xl border border-accent/40 bg-accent/10 space-y-2">
                          <label className="flex items-start gap-2.5 text-xs font-semibold text-foreground cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sendInvitation}
                              onChange={(e) => setSendInvitation(e.target.checked)}
                              className="size-4 rounded border-input mt-0.5 accent-primary"
                            />
                            <div>
                              <span><T source={"Automatically generate partner portal onboarding invitation link"} /></span>
                              <p className="text-[11px] font-normal text-muted-foreground mt-0.5"><T source={"Creates a secure, single-use activation invitation token for this operator upon launch."} /></p>
                            </div>
                          </label>
                        </div>
                      </div><details id="partner-currency-details" className="rounded-xl border border-border bg-muted/30 p-3.5"><summary className="cursor-pointer text-sm font-bold text-foreground"><T source="Currency & activation settings" /></summary><div className="mt-4">
                        <p className="text-xs text-muted-foreground"><T source="Choose settlement currency, optional notes and the initial Partner status." /></p>
                      </div>

                      <div className="space-y-4">
                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-foreground"><T source={"Default Settlement Currency *"} /></label>
                          <div id="partner-currency-grid" className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            {[
                              { code: "USD", label: "US Dollar ($)", symbol: "$" },
                              { code: "EUR", label: "Euro (€)", symbol: "€" },
                              { code: "GBP", label: "British Pound (£)", symbol: "£" },
                              { code: "EGP", label: "Egyptian Pound (EGP)", symbol: "LE" },
                            ].map((curr) => {
                              const isSelected = settlementCurrency === curr.code;
                              return (
                                <button
                                  key={curr.code}
                                  type="button"
                                  onClick={() => setSettlementCurrency(curr.code)}
                                  className={[
                                    "flex flex-col items-center justify-center p-3 rounded-xl border text-center transition cursor-pointer shadow-2xs",
                                    isSelected
                                      ? "border-[#0b1329] dark:border-[#d4af37] bg-[#0b1329] dark:bg-[#d4af37] text-white dark:text-[#0b1329] font-bold shadow-sm"
                                      : "border-[#e5e0d2] bg-white text-[#5a6378] hover:border-[#d4af37] dark:border-white/10 dark:bg-white/5 dark:text-white/70",
                                  ].join(" ")}
                                >
                                  <span className="text-lg font-bold">{curr.symbol}</span>
                                  <span className="text-xs mt-1">{curr.code}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-border">
                          <label className="text-xs font-semibold text-foreground" htmlFor="comm-notes"><T source={"Internal Account Notes & Contract Reference (Optional)"} /></label>
                          <textarea
                            id="comm-notes"
                            value={commercialNotes}
                            onChange={(e) => setCommercialNotes(e.target.value)}
                            placeholder={translateUi("Special discount overrides, account manager contact, contracted allotment…")}
                            maxLength={1000}
                            className="h-20 w-full rounded-xl border border-input bg-background p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>
                      </div>{/* Initial Status Selector */}
                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-foreground"><T source={"Initial Partner Status"} /></label>
                        <div className="grid gap-2.5 sm:grid-cols-3">
                          {[
                            {
                              status: "ACTIVE" as const,
                              title: "Active Immediately",
                              desc: "Partner can log in, view catalog, and book reservations right away.",
                              badge: "Recommended",
                            },
                            {
                              status: "PENDING_REVIEW" as const,
                              title: "Submit for Review",
                              desc: "Places company in admin review queue for legal verification.",
                              badge: "Standard",
                            },
                            {
                              status: "DRAFT" as const,
                              title: "Save as Draft",
                              desc: "Keeps company in draft state without granting operational access.",
                              badge: "Draft",
                            },
                          ].map((item) => {
                            const isSelected = targetStatus === item.status;
                            return (
                              <button
                                key={item.status}
                                type="button"
                                onClick={() => setTargetStatus(item.status)}
                                className={[
                                  "p-3.5 rounded-xl border text-start transition cursor-pointer shadow-2xs",
                                  isSelected
                                    ? "border-accent bg-accent/10 shadow-sm ring-1 ring-accent/30 text-foreground"
                                    : "border-border/80 bg-card hover:border-accent/40",
                                ].join(" ")}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <p className="text-xs font-bold text-foreground">{<T source={item.title} />}</p>
                                  <span className="rounded-full bg-accent/20 px-2 py-0.5 text-[10px] font-bold text-accent-foreground">
                                    {<T source={item.badge} />}
                                  </span>
                                </div>
                                <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{<T source={item.desc} />}</p>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      </details></div>
      </EditorSection>
    </>}
  </EditorDialog>;
}
