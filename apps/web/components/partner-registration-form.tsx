"use client";
import { fetchApiResponse as fetch, requestErrorMessage } from "@/lib/api-fetch";

import { WhatsAppInput } from "@/components/whatsapp-input";

import Link from "next/link";
import { Select } from "@/components/ui/select";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  LoaderCircle,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent } from "react";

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
import { Input } from "@/components/ui/input";
import { FormAlert } from "@/components/ui/form-alert";
import { SocialAuthButtons } from "@/components/social-auth-buttons";
import { highlightAndScrollToField } from "@/lib/form-error-feedback";
import { cn } from "@/lib/utils";

type RegisteredData = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
  contactName: string;
  contactEmail: string;
  createdAt: string;
  verificationEmailSent: boolean;
}>;

const businessTypes = [
  "Tour Operator / Wholesaler",
  "Destination Management Company (DMC)",
  "Online Travel Agency (OTA)",
  "Corporate & Incentive Travel Desk",
  "Hotel Concierge / Guest Services",
  "Independent Travel Agency",
  "Other Travel Services Provider",
] as const;

const currencies = [
  { code: "USD", symbol: "$", name: "US Dollar" },
  { code: "EUR", symbol: "€", name: "Euro" },
  { code: "GBP", symbol: "£", name: "British Pound" },
  { code: "EGP", symbol: "EGP", name: "Egyptian Pound" },
] as const;

const volumeEstimates = [
  "Under 50 guests / month",
  "50 - 200 guests / month",
  "200 - 500 guests / month",
  "500+ guests / month",
] as const;

export function PartnerRegistrationForm() {
  const translateUi = useT();
  const router = useRouter();

  // Wizard Step: 1 = Agency Entity, 2 = Primary Admin, 3 = Operations & Review
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  // Form Fields
  const [legalName, setLegalName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [businessType, setBusinessType] = useState<string>("Tour Operator / Wholesaler");
  const [country, setCountry] = useState("Egypt");
  const [city, setCity] = useState("Cairo");
  const [website, setWebsite] = useState("");

  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [capsLockActive, setCapsLockActive] = useState(false);

  const [settlementCurrency, setSettlementCurrency] = useState("USD");
  const [estimatedMonthlyVolume, setEstimatedMonthlyVolume] = useState("50 - 200 guests / month");
  const [notes, setNotes] = useState("");

  // Submission State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rejectedIssues, setRejectedIssues] = useState<readonly string[]>([]);
  const [registeredData, setRegisteredData] = useState<RegisteredData | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  // Field-level inline error state
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function setFieldError(field: string, msg: string) {
    setFieldErrors((prev) => ({ ...prev, [field]: msg }));
  }
  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  // Password validation helpers
  const passwordLengthOk = password.length >= 12;
  const passwordsMatch = password === confirmPassword && confirmPassword.length > 0;

  function checkCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    if (typeof event.getModifierState === "function") {
      setCapsLockActive(event.getModifierState("CapsLock"));
    }
  }

  function validateStep1(): boolean {
    if (!legalName.trim() || legalName.trim().length < 2) {
      const msg = "Please enter your official company legal name (at least 2 characters).";
      setFieldError("legalName", translateUi("Enter at least 2 characters for the legal company name."));
      setErrorMessage(msg);
      setRejectedIssues([translateUi("Legal Company Name")]);
      highlightAndScrollToField("#legalName");
      return false;
    }
    clearFieldError("legalName");

    // Website URL validation (if provided)
    if (website.trim()) {
      const urlVal = website.trim();
      const hasProtocol = /^https?:\/\//i.test(urlVal);
      if (!hasProtocol) {
        const msg = "Agency website must start with https:// or http:// — e.g. https://agency.com";
        setFieldError("website", translateUi("URL must include https:// — e.g. https://agency.com"));
        setErrorMessage(msg);
        setRejectedIssues([translateUi("Agency Website / Portal")]);
        highlightAndScrollToField("#website");
        return false;
      }
      try {
        new URL(urlVal);
        clearFieldError("website");
      } catch {
        const msg = "The agency website URL is not valid. Please enter a full URL like https://agency.com";
        setFieldError("website", translateUi("Enter a valid URL — e.g. https://agency.com"));
        setErrorMessage(msg);
        setRejectedIssues([translateUi("Agency Website / Portal")]);
        highlightAndScrollToField("#website");
        return false;
      }
    } else {
      clearFieldError("website");
    }

    setErrorMessage(null);
    setRejectedIssues([]);
    return true;
  }

  function validateStep2(): boolean {
    if (!contactName.trim() || contactName.trim().length < 2) {
      const msg = "Please provide the primary administrator's full name.";
      setFieldError("contactName", translateUi("Enter the administrator's full name (at least 2 characters)."));
      setErrorMessage(msg);
      setRejectedIssues([translateUi("Full Name")]);
      highlightAndScrollToField("#contactName");
      return false;
    }
    clearFieldError("contactName");

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!contactEmail.trim() || !emailRegex.test(contactEmail.trim())) {
      const msg = "Please provide a valid work email address.";
      setFieldError("contactEmail", translateUi("Enter a valid email address — e.g. name@company.com"));
      setErrorMessage(msg);
      setRejectedIssues([translateUi("Email address")]);
      highlightAndScrollToField("#contactEmail");
      return false;
    }
    clearFieldError("contactEmail");

    if (!passwordLengthOk) {
      const msg = "Password must be at least 12 characters long.";
      setFieldError("password", translateUi("Use at least 12 characters for your password."));
      setErrorMessage(msg);
      setRejectedIssues([translateUi("Password (minimum 12 characters)")]);
      highlightAndScrollToField("#password");
      return false;
    }
    clearFieldError("password");

    if (!passwordsMatch) {
      const msg = "Passwords do not match. Please re-enter.";
      setFieldError("confirmPassword", translateUi("Passwords don't match — please re-enter to confirm."));
      setErrorMessage(msg);
      setRejectedIssues([translateUi("Confirm Password")]);
      highlightAndScrollToField("#confirmPassword");
      return false;
    }
    clearFieldError("confirmPassword");

    setErrorMessage(null);
    setRejectedIssues([]);
    return true;
  }

  function handleNextStep() {
    if (currentStep === 1) {
      if (validateStep1()) setCurrentStep(2);
    } else if (currentStep === 2) {
      if (validateStep2()) setCurrentStep(3);
    }
  }

  function handlePrevStep() {
    setErrorMessage(null);
    setRejectedIssues([]);
    setFieldErrors({});
    if (currentStep === 3) setCurrentStep(2);
    else if (currentStep === 2) setCurrentStep(1);
  }

  function copyReferenceId(id: string) {
    if (typeof navigator?.clipboard?.writeText === "function") {
      navigator.clipboard.writeText(id).catch(() => {});
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    if (!validateStep1() || !validateStep2()) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setRejectedIssues([]);

    try {
      const response = await fetch("/api/partner-registration", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          legalName: legalName.trim(),
          displayName: displayName.trim() || null,
          businessType: businessType.trim() || null,
          country: country.trim() || null,
          city: city.trim() || null,
          website: website.trim() || null,
          contactName: contactName.trim(),
          contactEmail: contactEmail.toLowerCase().trim(),
          contactPhone: contactPhone.trim() || null,
          password,
          settlementCurrency: settlementCurrency.trim().toUpperCase() || null,
          estimatedMonthlyVolume: estimatedMonthlyVolume.trim() || null,
          notes: notes.trim() || null,
        }),
      });

      const json = (await response.json().catch(() => null)) as {
        data?: RegisteredData;
        error?: string;
        message?: string;
        issues?: readonly { path: string; message: string }[];
      } | null;

      if (!response.ok || !json?.data) {
        if (json?.error === "EMAIL_ALREADY_EXISTS") {
          const existsMsg = "An account with this email is already registered. Please sign in or use another email.";
          setErrorMessage(existsMsg);
          setRejectedIssues([contactEmail]);
          setCurrentStep(2);
          highlightAndScrollToField("#contactEmail");
          return;
        }

        const fieldLabels: Record<string, string> = {
          legalName: translateUi("Legal Company Name"),
          displayName: translateUi("Brand / Trading Name"),
          website: translateUi("Agency Website / Portal"),
          contactName: translateUi("Full Name"),
          contactEmail: translateUi("Email address"),
          contactPhone: translateUi("WhatsApp number"),
          password: translateUi("Password"),
          country: translateUi("Country"),
          city: translateUi("City"),
          settlementCurrency: translateUi("Settlement Currency"),
          notes: translateUi("Notes"),
        };

        // Field-level inline error hints (what exactly is wrong)
        const fieldHints: Record<string, string> = {
          legalName: translateUi("Enter your official registered company name."),
          displayName: translateUi("Enter your agency trading or brand name."),
          website: translateUi("URL must start with https:// — e.g. https://agency.com"),
          contactName: translateUi("Enter the administrator's full name."),
          contactEmail: translateUi("Enter a valid work email — e.g. name@company.com"),
          contactPhone: translateUi("Enter a valid international phone number."),
          password: translateUi("Use at least 12 characters for your password."),
          country: translateUi("Enter your country of operation."),
          city: translateUi("Enter your primary office city."),
          settlementCurrency: translateUi("Select a settlement currency."),
          notes: translateUi("Review your notes for invalid content."),
        };

        const rawIssues = json?.issues ?? [];
        const localizedFields = [...new Set(rawIssues.map((issue) => fieldLabels[issue.path] ?? issue.path))];

        // Apply inline field-level errors for all rejected fields
        const newFieldErrors: Record<string, string> = {};
        for (const issue of rawIssues) {
          if (fieldHints[issue.path]) {
            newFieldErrors[issue.path] = fieldHints[issue.path] ?? issue.message;
          }
        }
        setFieldErrors(newFieldErrors);

        const step1Keys = new Set(["legalName", "displayName", "businessType", "website", "country", "city"]);
        const step2Keys = new Set(["contactName", "contactEmail", "contactPhone", "password"]);

        const firstRejected = rawIssues[0]?.path;
        let targetSelector: string | null = null;
        if (firstRejected) {
          targetSelector = `#${firstRejected}`;
          if (step1Keys.has(firstRejected)) {
            setCurrentStep(1);
          } else if (step2Keys.has(firstRejected)) {
            setCurrentStep(2);
          }
        }

        const failMsg =
          json?.error === "VALIDATION_ERROR" && localizedFields.length > 0
            ? localizedFields.length === 1
              ? `${translateUi("Please fix the highlighted field")}: ${localizedFields[0]}.`
              : `${translateUi("Please fix")} ${localizedFields.length} ${translateUi("highlighted fields")}: ${localizedFields.join(", ")}.`
            : (json?.message ?? "Unable to complete registration. Please verify your details.");

        setErrorMessage(failMsg);
        setRejectedIssues(localizedFields);

        if (targetSelector) {
          highlightAndScrollToField(targetSelector);
        }
        return;
      }

      setRegisteredData(json.data);
    } catch (err) {
      const unexpectedMsg = requestErrorMessage(err, "An unexpected error occurred during registration.");
      setErrorMessage(unexpectedMsg);
    } finally {
      setIsSubmitting(false);
    }
  }

  // Success Screen
  if (registeredData) {
    return (
      <Card className="rounded-2xl border-border/80 shadow-2xl bg-card overflow-hidden">
        <div className="h-2 w-full bg-gradient-to-r from-[#d4af37] via-emerald-500 to-[#d4af37]" />
        <CardHeader className="text-center pb-4 pt-8">
          <div className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shadow-md">
            <CheckCircle2 className="size-8 stroke-[2.5]" />
          </div>
          <Badge className="mx-auto border-[#d4af37]/40 bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#f3d982] font-bold px-3 py-1 text-xs uppercase tracking-wider">
            <T source={"Status: Pending Review"} />
          </Badge>
          <CardTitle className="text-2xl sm:text-3xl font-black tracking-tight text-foreground mt-3">
            <T source={"Application Received!"} />
          </CardTitle>
          <CardDescription className="max-w-md mx-auto text-sm text-muted-foreground mt-1.5 leading-relaxed">
            <T source={"Thank you for applying to join the Fourth Piramida B2B travel distribution network."} />
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6 px-6 pb-8">
          {/* Reference Details Box */}
          <div className="rounded-2xl border border-border/80 bg-muted/30 p-5 space-y-3 text-xs sm:text-sm">
            <div className="flex items-center justify-between pb-2.5 border-b border-border/60">
              <span className="text-muted-foreground"><T source={"Company Name:"} /></span>
              <span className="font-bold text-foreground">
                {registeredData.displayName ?? registeredData.legalName}
              </span>
            </div>
            <div className="flex items-center justify-between pb-2.5 border-b border-border/60">
              <span className="text-muted-foreground"><T source={"Partner Reference ID:"} /></span>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-[#8a6d1f] dark:text-[#f3d982] bg-muted px-2 py-0.5 rounded-md">
                  {registeredData.id}
                </span>
                <button
                  type="button"
                  onClick={() => copyReferenceId(registeredData.id)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                  aria-label={translateUi("Copy reference ID")}
                >
                  {copiedId ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                  <span>{copiedId ? translateUi("Copied") : translateUi("Copy")}</span>
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between pb-2.5 border-b border-border/60">
              <span className="text-muted-foreground"><T source={"Admin Account:"} /></span>
              <span className="font-semibold text-foreground">{registeredData.contactEmail}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground"><T source={"Email verification:"} /></span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
                {registeredData.verificationEmailSent ? <T source={"Link sent to inbox"} /> : <T source={"Delivery pending"} />}
              </span>
            </div>
          </div>

          {/* Next Steps Guidance */}
          <div className="space-y-3.5 rounded-2xl border border-border/80 p-5 bg-card">
            <h4 className="text-xs font-black uppercase tracking-[0.14em] text-[#8a6d1f] dark:text-[#d4af37]">
              <T source={"Next Steps in Onboarding"} />
            </h4>
            <div className="grid gap-3 sm:grid-cols-3 text-xs">
              <div className="flex gap-3 rounded-xl border border-border/60 bg-muted/20 p-3">
                <div className="size-7 shrink-0 grid place-items-center rounded-xl bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#f3d982] font-black text-xs">
                  1
                </div>
                <div>
                  <p className="font-bold text-foreground"><T source={"Verify Work Email"} /></p>
                  <p className="text-muted-foreground text-[11px] mt-0.5 leading-snug">
                    <T source={"Open the activation link sent to your inbox."} />
                  </p>
                </div>
              </div>
              <div className="flex gap-3 rounded-xl border border-border/60 bg-muted/20 p-3">
                <div className="size-7 shrink-0 grid place-items-center rounded-xl bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#f3d982] font-black text-xs">
                  2
                </div>
                <div>
                  <p className="font-bold text-foreground"><T source={"Compliance Audit"} /></p>
                  <p className="text-muted-foreground text-[11px] mt-0.5 leading-snug">
                    <T source={"Desk reviews company license (within 24h)."} />
                  </p>
                </div>
              </div>
              <div className="flex gap-3 rounded-xl border border-border/60 bg-muted/20 p-3">
                <div className="size-7 shrink-0 grid place-items-center rounded-xl bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#f3d982] font-black text-xs">
                  3
                </div>
                <div>
                  <p className="font-bold text-foreground"><T source={"Live Wholesale Access"} /></p>
                  <p className="text-muted-foreground text-[11px] mt-0.5 leading-snug">
                    <T source={"Access live inventory, voucher issuance & credit."} />
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <Button
              asChild
              className="fp-primary-action w-full sm:w-auto h-11 px-6 rounded-xl font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer"
            >
              <Link href="/login" className="flex items-center gap-2">
                <span><T source={"Sign In to Portal"} /></span>
                <ArrowRight className="size-4 rtl:rotate-180" />
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setRegisteredData(null);
                setLegalName("");
                setDisplayName("");
                setContactName("");
                setContactEmail("");
                setPassword("");
                setConfirmPassword("");
                setCurrentStep(1);
              }}
              className="w-full sm:w-auto h-11 text-xs font-semibold rounded-xl"
            >
              <T source={"Submit Another Agency"} />
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="rounded-2xl border border-border/80 shadow-2xl bg-card overflow-hidden">
      {/* Top Accent Gradient Line */}
      <div className="h-1.5 w-full bg-gradient-to-r from-[#d4af37]/40 via-[#d4af37] to-[#d4af37]/40" />

      <CardHeader className="pb-4 pt-6">
        {/* Modern 3-Step Wizard Progress Pills */}
        <div className="mb-4">
          <div className="flex items-center justify-between gap-2">
            {[
              { step: 1 as const, icon: Building2, label: "Entity" },
              { step: 2 as const, icon: User, label: "Admin" },
              { step: 3 as const, icon: ShieldCheck, label: "Scope" },
            ].map(({ step, icon: Icon, label }) => {
              const isActive = currentStep === step;
              const isDone = currentStep > step;
              return (
                <button
                  key={step}
                  type="button"
                  onClick={() => {
                    if (step === 1) {
                      setErrorMessage(null);
                      setRejectedIssues([]);
                      setFieldErrors({});
                      setCurrentStep(1);
                    } else if (step === 2) {
                      if (validateStep1()) {
                        setErrorMessage(null);
                        setRejectedIssues([]);
                        setCurrentStep(2);
                      }
                    } else if (step === 3) {
                      if (validateStep1() && validateStep2()) {
                        setErrorMessage(null);
                        setRejectedIssues([]);
                        setCurrentStep(3);
                      }
                    }
                  }}
                  className={cn(
                    "flex-1 flex items-center justify-center gap-2 rounded-xl py-2 px-3 text-xs font-bold transition-all border",
                    isActive
                      ? "border-[#d4af37] bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#f3d982] shadow-xs cursor-default"
                      : isDone
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 cursor-pointer hover:bg-emerald-500/15"
                      : "border-border/60 bg-muted/30 text-muted-foreground/50 cursor-not-allowed opacity-60"
                  )}
                >
                  {isDone ? (
                    <Check className="size-3.5 stroke-[3] text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Icon className="size-3.5" />
                  )}
                  <span>{step}. {translateUi(label)}</span>
                </button>
              );
            })}
          </div>

          {/* Micro Progress Bar */}
          <div className="mt-3 grid grid-cols-3 gap-2 h-1 w-full bg-muted/60 rounded-full overflow-hidden">
            <div className={cn("rounded-full transition-all duration-300", currentStep >= 1 ? "bg-[#d4af37]" : "bg-transparent")} />
            <div className={cn("rounded-full transition-all duration-300", currentStep >= 2 ? "bg-[#d4af37]" : "bg-transparent")} />
            <div className={cn("rounded-full transition-all duration-300", currentStep >= 3 ? "bg-[#d4af37]" : "bg-transparent")} />
          </div>
        </div>

        <CardTitle className="text-xl sm:text-2xl font-black tracking-tight text-foreground">
          {currentStep === 1 && <T source={"Agency & Company Information"} />}
          {currentStep === 2 && <T source={"Primary Administrator Account"} />}
          {currentStep === 3 && <T source={"Operations & Final Review"} />}
        </CardTitle>
        <CardDescription className="text-xs sm:text-sm text-muted-foreground mt-1">
          {currentStep === 1 && <T source={"Provide your organization's legal entity and trading details."} />}
          {currentStep === 2 && <T source={"Set up the primary agency administrator who will manage bookings."} />}
          {currentStep === 3 && <T source={"Select preferred settlement currency and operational parameters."} />}
        </CardDescription>
      </CardHeader>

      <CardContent className="px-6 pb-6">
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {/* STEP 1: AGENCY & COMPANY */}
          {currentStep === 1 && (
            <div className="space-y-4 animate-in fade-in-50 slide-in-from-right-3 duration-200">
              <SocialAuthButtons context="register" callbackUrl="/complete-profile" />

              <div className="relative flex items-center my-2">
                <div className="flex-grow border-t border-border/70" />
                <span className="flex-shrink mx-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <T source="Or register with legal business details" />
                </span>
                <div className="flex-grow border-t border-border/70" />
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground flex items-center justify-between" htmlFor="legalName">
                    <span><T source={"Legal Company Name"} />{" "}<span className="text-destructive">*</span></span>
                  </label>
                  <div className="relative">
                    <Input
                      id="legalName"
                      value={legalName}
                      onChange={(e) => {
                        setLegalName(e.target.value);
                        if (fieldErrors["legalName"]) clearFieldError("legalName");
                      }}
                      placeholder={translateUi("e.g. Red Sea Express Tourism LLC")}
                      required
                      className={cn(
                        "h-11 text-sm ps-10 rounded-xl focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]",
                        fieldErrors["legalName"] && "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40"
                      )}
                      autoFocus
                    />
                    <Building2 className="size-4 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  {fieldErrors["legalName"] && (
                    <p className="text-[11px] text-destructive font-medium flex items-center gap-1 mt-0.5">
                      <AlertTriangle className="size-3 shrink-0" />
                      {fieldErrors["legalName"]}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground flex items-center justify-between" htmlFor="displayName">
                    <span><T source={"Brand / Trading Name"} /></span>
                    <span className="text-[10px] text-muted-foreground font-normal"><T source={"Optional"} /></span>
                  </label>
                  <Input
                    id="displayName"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={translateUi("e.g. Sunrise Nile Tours")}
                    className="h-11 text-sm rounded-xl focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground" htmlFor="businessType">
                    <T source={"Business Category"} />
                  </label>
                  <Select
                    id="businessType"
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    className="w-full h-11 rounded-xl border border-input/80 bg-background px-3 text-xs sm:text-sm font-medium shadow-2xs"
                  >
                    {businessTypes.map((type) => (
                      <option key={type} value={type}>
                        {translateUi(type)}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground" htmlFor="website">
                    <T source={"Agency Website / Portal"} />
                  </label>
                  <div className="relative">
                    <Input
                      id="website"
                      type="url"
                      value={website}
                      onChange={(e) => {
                        setWebsite(e.target.value);
                        if (fieldErrors["website"]) clearFieldError("website");
                      }}
                      onBlur={() => {
                        const val = website.trim();
                        if (val && !/^https?:\/\//i.test(val)) {
                          const fixed = `https://${val}`;
                          setWebsite(fixed);
                          clearFieldError("website");
                        }
                      }}
                      placeholder={translateUi("https://agency.com")}
                      className={cn(
                        "h-11 text-xs sm:text-sm ps-10 rounded-xl focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]",
                        fieldErrors["website"] && "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40"
                      )}
                    />
                    <Link2 className="size-4 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  {fieldErrors["website"] && (
                    <p className="text-[11px] text-destructive font-medium flex items-center gap-1 mt-0.5">
                      <AlertTriangle className="size-3 shrink-0" />
                      {fieldErrors["website"]}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground" htmlFor="country">
                    <T source={"Country of Operation"} />
                  </label>
                  <Input
                    id="country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder={translateUi("e.g. Egypt")}
                    className="h-11 text-xs sm:text-sm rounded-xl focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground" htmlFor="city">
                    <T source={"Primary Office City"} />
                  </label>
                  <Input
                    id="city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder={translateUi("e.g. Cairo")}
                    className="h-11 text-xs sm:text-sm rounded-xl focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: ADMINISTRATOR & CREDENTIALS */}
          {currentStep === 2 && (
            <div className="space-y-4 animate-in fade-in-50 slide-in-from-right-3 duration-200">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center justify-between" htmlFor="contactName">
                  <span><T source={"Primary Administrator Full Name"} /><span className="text-destructive">*</span></span>
                  <span className="text-[11px] text-muted-foreground font-normal"><T source={"Account Holder"} /></span>
                </label>
                <div className="relative">
                  <Input
                    id="contactName"
                    value={contactName}
                    onChange={(e) => {
                      setContactName(e.target.value);
                      if (fieldErrors["contactName"]) clearFieldError("contactName");
                    }}
                    placeholder={translateUi("e.g. Tarek Mansour")}
                    required
                    className={cn(
                      "h-11 text-sm ps-10 rounded-xl focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]",
                      fieldErrors["contactName"] && "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40"
                    )}
                    autoFocus
                  />
                  <User className="size-4 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                {fieldErrors["contactName"] && (
                  <p className="text-[11px] text-destructive font-medium flex items-center gap-1 mt-0.5">
                    <AlertTriangle className="size-3 shrink-0" />
                    {fieldErrors["contactName"]}
                  </p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground" htmlFor="contactEmail">
                    <T source={"Official Work Email"} /><span className="text-destructive">*</span>
                  </label>
                  <div className="relative">
                    <Input
                      id="contactEmail"
                      type="email"
                      value={contactEmail}
                      onChange={(e) => {
                        setContactEmail(e.target.value);
                        if (fieldErrors["contactEmail"]) clearFieldError("contactEmail");
                      }}
                      placeholder={translateUi("tarek@company.com")}
                      required
                      className={cn(
                        "h-11 text-sm ps-10 rounded-xl focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]",
                        fieldErrors["contactEmail"] && "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40"
                      )}
                    />
                    <Mail className="size-4 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  {fieldErrors["contactEmail"] && (
                    <p className="text-[11px] text-destructive font-medium flex items-center gap-1 mt-0.5">
                      <AlertTriangle className="size-3 shrink-0" />
                      {fieldErrors["contactEmail"]}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground" htmlFor="contactPhone">
                    <T source={"Phone / WhatsApp Contact"} />
                  </label>
                  <WhatsAppInput id="contactPhone" value={contactPhone} onChange={(e) => setContactPhone(e)} />
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-foreground" htmlFor="password">
                      <T source={"Portal Password"} /><span className="text-destructive">*</span>
                    </label>
                    {capsLockActive && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="size-3" />
                        <T source={"Caps Lock"} />
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (fieldErrors["password"]) clearFieldError("password");
                      }}
                      onKeyDown={checkCapsLock}
                      onKeyUp={checkCapsLock}
                      placeholder={translateUi("Password (min 12 chars)")}
                      required
                      className={cn(
                        "h-11 text-sm pe-10 ps-10 rounded-xl focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]",
                        fieldErrors["password"] && "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40"
                      )}
                    />
                    <Lock className="size-4 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute end-1.5 top-1/2 -translate-y-1/2 size-8 shadow-none"
                      aria-label={showPassword ? translateUi("Hide password") : translateUi("Show password")}
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </Button>
                  </div>
                  {fieldErrors["password"] && (
                    <p className="text-[11px] text-destructive font-medium flex items-center gap-1 mt-0.5">
                      <AlertTriangle className="size-3 shrink-0" />
                      {fieldErrors["password"]}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground flex items-center justify-between" htmlFor="confirmPassword">
                    <span><T source={"Confirm Password"} /><span className="text-destructive">*</span></span>
                  </label>
                  <div className="relative">
                    <Input
                      id="confirmPassword"
                      type={showConfirmPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (fieldErrors["confirmPassword"]) clearFieldError("confirmPassword");
                      }}
                      onKeyDown={checkCapsLock}
                      onKeyUp={checkCapsLock}
                      placeholder={translateUi("Re-enter password")}
                      required
                      className={cn(
                        "h-11 text-sm pe-10 ps-10 rounded-xl focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]",
                        fieldErrors["confirmPassword"] && "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40"
                      )}
                    />
                    <KeyRound className="size-4 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setShowConfirmPassword((p) => !p)}
                      className="absolute end-1.5 top-1/2 -translate-y-1/2 size-8 shadow-none"
                      aria-label={showConfirmPassword ? translateUi("Hide password") : translateUi("Show password")}
                    >
                      {showConfirmPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </Button>
                  </div>
                  {fieldErrors["confirmPassword"] && (
                    <p className="text-[11px] text-destructive font-medium flex items-center gap-1 mt-0.5">
                      <AlertTriangle className="size-3 shrink-0" />
                      {fieldErrors["confirmPassword"]}
                    </p>
                  )}
                </div>
              </div>

              {/* Password Quality & Match Checklist */}
              <div className="rounded-xl border border-border/70 bg-muted/30 p-3 space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <div
                    className={cn(
                      "size-4 rounded-full grid place-items-center text-[10px]",
                      passwordLengthOk ? "bg-emerald-500 text-white" : "bg-muted text-muted-foreground"
                    )}
                  >
                    <Check className="size-2.5" />
                  </div>
                  <span className={passwordLengthOk ? "text-emerald-700 dark:text-emerald-300 font-semibold" : "text-muted-foreground"}>
                    <T source={"At least 12 characters"} /> ({password.length}/12)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div
                    className={cn(
                      "size-4 rounded-full grid place-items-center text-[10px]",
                      passwordsMatch ? "bg-emerald-500 text-white" : "bg-muted text-muted-foreground"
                    )}
                  >
                    <Check className="size-2.5" />
                  </div>
                  <span className={passwordsMatch ? "text-emerald-700 dark:text-emerald-300 font-semibold" : "text-muted-foreground"}>
                    <T source={"Passwords match"} />
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: OPERATIONS & FINAL SUBMISSION */}
          {currentStep === 3 && (
            <div className="space-y-4 animate-in fade-in-50 slide-in-from-right-3 duration-200">
              {/* Currency Selection Cards */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-foreground">
                  <T source={"Preferred Settlement Currency"} />
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {currencies.map((curr) => {
                    const isSelected = settlementCurrency === curr.code;
                    return (
                      <button
                        key={curr.code}
                        type="button"
                        onClick={() => setSettlementCurrency(curr.code)}
                        className={cn(
                          "flex flex-col items-center justify-center p-3 rounded-xl border text-center transition-all cursor-pointer",
                          isSelected
                            ? "border-[#d4af37] bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#f3d982] shadow-xs"
                            : "border-border/70 bg-card hover:bg-muted/40 text-foreground"
                        )}
                      >
                        <span className="text-base font-black">{curr.symbol} {curr.code}</span>
                        <span className="text-[10px] text-muted-foreground mt-0.5"><T source={curr.name} /></span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Volume Estimate */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground" htmlFor="estimatedMonthlyVolume">
                  <T source={"Expected Booking Volume"} />
                </label>
                <Select
                  id="estimatedMonthlyVolume"
                  value={estimatedMonthlyVolume}
                  onChange={(e) => setEstimatedMonthlyVolume(e.target.value)}
                  className="w-full h-11 rounded-xl border border-input/80 bg-background px-3 text-xs sm:text-sm font-medium shadow-2xs"
                >
                  {volumeEstimates.map((vol) => (
                    <option key={vol} value={vol}>
                      {vol}
                    </option>
                  ))}
                </Select>
              </div>

              {/* Notes */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground" htmlFor="notes">
                  <T source={"Agency Profile / Notes to Platform Administrators"} />
                </label>
                <textarea
                  id="notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={translateUi("Share details about your core markets, preferred tour destinations (Cairo, Luxor, Aswan, Red Sea), or special requirements...")}
                  className="w-full rounded-xl border border-input bg-background p-3.5 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-[#d4af37] resize-none"
                />
              </div>

              {/* Review Summary Card */}
              <div className="rounded-2xl border border-border/80 bg-muted/30 p-4 space-y-2.5 text-xs sm:text-sm">
                <div className="font-bold text-foreground flex items-center justify-between pb-2 border-b border-border/60">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="size-4 text-[#8a6d1f] dark:text-[#d4af37]" />
                    <T source={"Application Summary"} />
                  </span>
                  <Badge variant="outline" className="text-[10px] uppercase tracking-wider font-bold border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10">
                    <T source={"Ready to submit"} />
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-3 text-muted-foreground pt-1">
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">
                      <T source={"Agency:"} />
                    </span>
                    <span className="font-semibold text-foreground">{displayName || legalName}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">
                      <T source={"Admin Contact:"} />
                    </span>
                    <span className="font-semibold text-foreground">{contactName}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">
                      <T source={"Sign-in Email:"} />
                    </span>
                    <span className="font-semibold text-foreground truncate">{contactEmail}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">
                      <T source={"Settlement Currency:"} />
                    </span>
                    <span className="font-semibold text-foreground">{settlementCurrency}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Error Message Alert */}
          {errorMessage && (
            <FormAlert
              variant="error"
              title={translateUi("Please fix the following before continuing")}
              message={translateUi(String(errorMessage ?? ""))}
              issues={rejectedIssues}
              onDismiss={() => {
                setErrorMessage(null);
                setRejectedIssues([]);
                setFieldErrors({});
              }}
            />
          )}

          {/* Navigation & Submit Buttons */}
          <div className="flex items-center justify-between pt-2 border-t border-border/60">
            {currentStep > 1 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handlePrevStep}
                disabled={isSubmitting}
                className="gap-1.5 text-xs h-10 px-4 rounded-xl cursor-pointer"
              >
                <ArrowLeft className="size-3.5 rtl:rotate-180" />
                <span><T source={"Back"} /></span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                asChild
                className="text-xs text-muted-foreground hover:text-foreground h-10 px-3 cursor-pointer"
              >
                <Link href="/login"><T source={"Return to Sign In"} /></Link>
              </Button>
            )}

            {currentStep < 3 ? (
              <Button
                type="button"
                size="sm"
                onClick={handleNextStep}
                className="fp-primary-action gap-1.5 text-xs h-10 rounded-xl px-6 font-bold shadow-md transition-all active:scale-95 cursor-pointer"
              >
                <span><T source={"Continue"} /></span>
                <ArrowRight className="size-3.5 rtl:rotate-180" />
              </Button>
            ) : (
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting}
                className="fp-primary-action gap-2 text-xs h-10 px-6 rounded-xl font-black uppercase tracking-wider shadow-md transition-all active:scale-95 cursor-pointer"
              >
                {isSubmitting ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <ShieldCheck className="size-4" />
                )}
                <span>
                  {isSubmitting ? <T source={"Submitting Application..."} /> : <T source={"Submit Partner Application"} />}
                </span>
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
