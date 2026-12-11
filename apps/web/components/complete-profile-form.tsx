"use client";
import { WhatsAppInput } from "@/components/whatsapp-input";
import { Select } from "@/components/ui/select";

import { fetchApiResponse as fetch } from "@/lib/api-fetch";


import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Link2,
  LoaderCircle,
  Lock,
  Phone,
  User,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EditorDialog, EditorSection } from "@/components/editor-dialog";
import { Input } from "@/components/ui/input";
import { T, useT } from "@/components/localization-provider";
import { toast } from "@/components/ui/toast";
import {
  reportFormError,
  type FieldErrorRule,
} from "@/lib/form-error-feedback";

export type CompleteProfileFormProps = Readonly<{
  user: {
    id: string;
    name: string;
    email: string;
  };
}>;

type CompletedPartnerData = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
  contactName: string;
  contactEmail: string;
  createdAt: string;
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
  { code: "USD", name: "US Dollar ($)" },
  { code: "EUR", name: "Euro (€)" },
  { code: "GBP", name: "British Pound (£)" },
  { code: "EGP", name: "Egyptian Pound (EGP)" },
] as const;

const volumeEstimates = [
  "Under 50 guests / month",
  "50 - 200 guests / month",
  "200 - 500 guests / month",
  "500+ guests / month",
] as const;

const completeProfileFieldRules: readonly FieldErrorRule[] = [
  { pattern: /legal|company/i, selector: "#legalName" },
  { pattern: /display|brand|trading/i, selector: "#displayName" },
  { pattern: /category|business/i, selector: "#businessType" },
  { pattern: /website|url/i, selector: "#website" },
  { pattern: /country/i, selector: "#country" },
  { pattern: /city/i, selector: "#city" },
  { pattern: /contact.*name|admin.*name|full name/i, selector: "#contactName" },
  { pattern: /phone|whatsapp/i, selector: "#contactPhone" },
  { pattern: /currency/i, selector: "#settlementCurrency" },
  { pattern: /volume/i, selector: "#estimatedMonthlyVolume" },
  { pattern: /note/i, selector: "#notes" },
];

export function CompleteProfileForm({ user }: CompleteProfileFormProps) {
  const translateUi = useT();
  const router = useRouter();

  const [dialogOpen, setDialogOpen] = useState(true);
  const [activeSection, setActiveSection] = useState<number | null>(0);

  // Form fields
  const [legalName, setLegalName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [businessType, setBusinessType] = useState<string>("Tour Operator / Wholesaler");
  const [country, setCountry] = useState("Egypt");
  const [city, setCity] = useState("Cairo");
  const [website, setWebsite] = useState("");

  const [contactName, setContactName] = useState(user.name || "");
  const [contactPhone, setContactPhone] = useState("");
  const [settlementCurrency, setSettlementCurrency] = useState("USD");
  const [estimatedMonthlyVolume, setEstimatedMonthlyVolume] = useState("50 - 200 guests / month");
  const [notes, setNotes] = useState("");

  // Submission state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completedData, setCompletedData] = useState<CompletedPartnerData | null>(null);

  function validateCompany(): boolean {
    if (!legalName.trim() || legalName.trim().length < 2) {
      const msg = "Please enter your official company legal name (at least 2 characters).";
      setActiveSection(0);
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Company name required"),
        targetSelector: "#legalName",
        fieldRules: completeProfileFieldRules,
      });
      return false;
    }
    return true;
  }

  function validateContact(): boolean {
    if (!contactName.trim() || contactName.trim().length < 2) {
      const msg = "Please provide the primary administrator's full name.";
      setActiveSection(1);
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Contact name required"),
        targetSelector: "#contactName",
        fieldRules: completeProfileFieldRules,
      });
      return false;
    }
    return true;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    if (!validateCompany()) { setActiveSection(0); return; }
    if (!validateContact()) { setActiveSection(1); return; }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/partner/complete-profile", {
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
          contactPhone: contactPhone.trim() || null,
          settlementCurrency: settlementCurrency.trim().toUpperCase() || null,
          estimatedMonthlyVolume: estimatedMonthlyVolume.trim() || null,
          notes: notes.trim() || null,
        }),
      });

      const json = (await response.json().catch(() => null)) as {
        data?: CompletedPartnerData;
        error?: string;
        message?: string;
      } | null;

      if (!response.ok || !json?.data) {
        throw new Error(
          json?.message ?? "Unable to complete profile onboarding. Please verify your details.",
        );
      }

      toast.success(translateUi("Agency profile registered successfully!"));
      setCompletedData(json.data);
    } catch (err) {
      reportFormError({
        error: err,
        translate: translateUi,
        title: translateUi("Registration failed"),
        fieldRules: completeProfileFieldRules,
        fallbackMessage: "Unable to complete profile onboarding. Please verify your details.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  // SUCCESS CONFIRMATION SCREEN
  if (completedData) {
    return (
      <Card className="border-border/80 shadow-2xl backdrop-blur-sm bg-card/95">
        <CardHeader className="text-center pb-4">
          <div className="mx-auto mb-3 grid size-16 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shadow-xs">
            <CheckCircle2 className="size-8" />
          </div>
          <Badge className="mx-auto border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 font-semibold px-3 py-1">
            <T source={"Status: Pending Cairo Desk Review"} />
          </Badge>
          <CardTitle className="text-2xl font-bold tracking-tight text-foreground mt-2">
            <T source={"Agency Profile Registered!"} />
          </CardTitle>
          <CardDescription className="max-w-md mx-auto text-sm text-muted-foreground mt-1">
            <T
              source={
                "Your partner agency entity has been successfully registered and linked to your authenticated account."
              }
            />
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Reference Details Box */}
          <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-border/60">
              <span className="text-muted-foreground"><T source={"Agency Trading Name:"} /></span>
              <span className="font-semibold text-foreground">
                {completedData.displayName ?? completedData.legalName}
              </span>
            </div>
            <div className="flex items-center justify-between pb-2 border-b border-border/60">
              <span className="text-muted-foreground"><T source={"Partner Reference ID:"} /></span>
              <span className="font-mono font-medium text-foreground">{completedData.id}</span>
            </div>
            <div className="flex items-center justify-between pb-2 border-b border-border/60">
              <span className="text-muted-foreground"><T source={"Admin Account:"} /></span>
              <span className="font-medium text-foreground">{completedData.contactEmail}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground"><T source={"Settlement Currency:"} /></span>
              <span className="font-semibold text-foreground">{settlementCurrency}</span>
            </div>
          </div>

          {/* Operational Timeline Guidance */}
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-2 text-xs text-muted-foreground leading-relaxed">
            <div className="flex items-center gap-2 font-semibold text-foreground">
              <Clock className="size-4 text-primary" />
              <span><T source={"What happens next?"} /></span>
            </div>
            <p>
              1. <strong><T source={"Cairo Compliance Desk Review:"} /></strong>{" "}
              <T
                source={
                  "Our destination operations team reviews partner applications within 24 hours to assign your wholesale booking tier."
                }
              />
            </p>
            <p>
              2. <strong><T source={"Partner Workspace Access:"} /></strong>{" "}
              <T
                source={
                  "You can now access your Partner Workspace to explore Egypt tour catalogs, preview destinations, and configure agency settings."
                }
              />
            </p>
            <p>
              3. <strong><T source={"Live Booking Activation:"} /></strong>{" "}
              <T
                source={
                  "Live tour time slots and atomic capacity locking become active as soon as compliance approval is granted."
                }
              />
            </p>
          </div>

          {/* Action Button */}
          <Button
            asChild
            className="w-full h-11 font-bold gap-2 bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors shadow-sm"
          >
            <Link href="/partner">
              <span><T source={"Enter Partner Workspace"} /></span>
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const companyReady = legalName.trim().length >= 2;
  const contactReady = contactName.trim().length >= 2;
  return <>
    <Card><CardHeader><CardTitle><T source="Complete Partner Profile" /></CardTitle><CardDescription><T source="Open the form to add your company and contact information." /></CardDescription></CardHeader>
      <CardContent><Button onClick={() => setDialogOpen(true)}><T source="Open form" /></Button></CardContent>
    </Card>
    {dialogOpen && <EditorDialog title={translateUi("Complete Partner Profile")} description={user.email}
      onClose={() => setDialogOpen(false)} busy={isSubmitting} footer={<>
        <Button variant="outline" asChild className="sm:me-auto"><Link href="/login"><T source="Return to Sign In" /></Link></Button>
        <Button type="submit" form="partner-profile-form" disabled={isSubmitting}>{isSubmitting && <LoaderCircle className="size-4 animate-spin" />}<T source="Complete Partner Profile" /></Button>
      </>}>

      <form id="partner-profile-form" noValidate onSubmit={handleSubmit} className="space-y-3">
        <EditorSection title={translateUi("Company details")} number={1} summary={displayName || legalName} open={activeSection === 0 || !companyReady} onOpenChange={(open) => { if (open || companyReady) setActiveSection(open ? 0 : null); }}>
          <div className="space-y-4 animate-in fade-in-50 duration-200">
              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold text-foreground flex items-center justify-between"
                  htmlFor="legalName"
                >
                  <span>
                    <T source={"Official Legal Company Name"} />{" "}
                    <span className="text-destructive">*</span>
                  </span>
                  <span className="text-[11px] text-muted-foreground font-normal">
                    <T source={"As on commercial license"} />
                  </span>
                </label>
                <div className="relative">
                  <Input
                    id="legalName"
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    placeholder={translateUi("Company name on registration documents")}
                    required
                    className="h-10 text-sm ps-9"
                    autoFocus
                  />
                  <Building2 className="size-4 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold text-foreground flex items-center justify-between"
                  htmlFor="displayName"
                >
                  <span><T source={"Trading / Brand Name"} /></span>
                  <span className="text-[11px] text-muted-foreground font-normal">
                    <T source={"Displayed to clients and staff"} />
                  </span>
                </label>
                <Input
                  id="displayName"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={translateUi("Name displayed in the portal")}
                  className="h-10 text-sm"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="businessType">
                    <T source={"Business Category"} />
                  </label>
                  <Select
                    id="businessType"
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {businessTypes.map((type) => (
                      <option key={type} value={type}>
                        {translateUi(type)}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="website">
                    <T source={"Agency Website / Portal"} />
                  </label>
                  <div className="relative">
                    <Input
                      id="website"
                      type="url"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder={translateUi("https://agency.com")}
                      className="h-10 text-xs ps-9"
                    />
                    <Link2 className="size-4 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="country">
                    <T source={"Country of Operation"} />
                  </label>
                  <Input
                    id="country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder={translateUi("e.g. Egypt")}
                    className="h-10 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="city">
                    <T source={"Primary Office City"} />
                  </label>
                  <Input
                    id="city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder={translateUi("e.g. Cairo")}
                    className="h-10 text-xs"
                  />
                </div>
              </div>
            </div>
          <Button className="fp-primary-action ms-auto flex w-fit mt-4 rounded-full px-5 border-[#d4af37] font-bold disabled:opacity-40" type="button" onClick={() => { if (validateCompany()) setActiveSection(1); }}><T source="Continue to contact details" /></Button>
        </EditorSection>
        <EditorSection title={translateUi("Contact & preferences")} number={2} summary={contactName} open={activeSection === 1 && companyReady} onOpenChange={(open) => setActiveSection(open ? 1 : null)} disabled={!companyReady || isSubmitting} lockedReason={translateUi("Enter the legal company name first.")}>
          <div className="space-y-4 animate-in fade-in-50 duration-200">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground" htmlFor="contactName">
                  <T source={"Primary Administrator Contact Name"} />{" "}
                  <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <Input
                    id="contactName"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder={translateUi("Full Name")}
                    required
                    className="h-10 text-sm ps-9"
                    autoFocus
                  />
                  <User className="size-4 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="contactEmail">
                    <T source={"Registered Account Email"} />
                  </label>
                  <div className="relative">
                    <Input
                      id="contactEmail"
                      type="email"
                      value={user.email}
                      disabled
                      className="h-10 text-sm ps-9 bg-muted/60 text-muted-foreground cursor-not-allowed"
                    />
                    <Lock className="size-4 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="contactPhone">
                    <T source={"Phone / WhatsApp Contact"} />
                  </label>
                  <div className="relative">
                    <WhatsAppInput id="contactPhone" value={contactPhone} onChange={(e) => setContactPhone(e)} />
                    <Phone className="size-4 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="settlementCurrency">
                    <T source={"Preferred Settlement Currency"} />
                  </label>
                  <Select
                    id="settlementCurrency"
                    value={settlementCurrency}
                    onChange={(e) => setSettlementCurrency(e.target.value)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {currencies.map((curr) => (
                      <option key={curr.code} value={curr.code}>
                        {<T source={curr.name} />}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="estimatedMonthlyVolume">
                    <T source={"Expected Booking Volume"} />
                  </label>
                  <Select
                    id="estimatedMonthlyVolume"
                    value={estimatedMonthlyVolume}
                    onChange={(e) => setEstimatedMonthlyVolume(e.target.value)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {volumeEstimates.map((vol) => (
                      <option key={vol} value={vol}>
                        {vol}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground" htmlFor="notes">
                  <T source={"Operational Notes / Target Destinations"} />
                </label>
                <textarea
                  id="notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={translateUi("Tell us about your core travel products, key destinations (Cairo, Luxor, Aswan, Red Sea), or special requirements...")}
                  className="w-full rounded-lg border border-input bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                />
              </div>

              {/* Review Snapshot */}
              <div className="rounded-xl border border-border bg-muted/40 p-3 space-y-1.5 text-xs">
                <div className="font-semibold text-foreground flex items-center justify-between">
                  <span><T source={"Profile Snapshot"} /></span>
                  <Badge variant="outline" className="text-[10px]"><T source={"Ready"} /></Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 text-muted-foreground pt-1">
                  <div>
                    <span className="text-[10px] uppercase text-muted-foreground/80 block"><T source={"Agency:"} /></span>
                    <span className="font-medium text-foreground truncate">{displayName || legalName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-muted-foreground/80 block"><T source={"Admin:"} /></span>
                    <span className="font-medium text-foreground truncate">{contactName}</span>
                  </div>
                </div>
              </div>
            </div>

        </EditorSection>
      </form>
    </EditorDialog>}
  </>;
}
