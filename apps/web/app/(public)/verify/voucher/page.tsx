import Link from "next/link";
import type { Metadata } from "next";
import {
  CheckCircle2,
  XCircle,
  Calendar,
  Clock,
  MapPin,
  Users,
  Building2,
  ShieldCheck,
  AlertCircle,
  ArrowLeft,
  Car,
  Sparkles,
  Key,
  Compass,
  Phone,
  Check,
  Search,
  RotateCcw,
  Lock,
} from "lucide-react";
import { T } from "@/components/localization-provider";
import { verifyVoucher } from "@/lib/public-catalog";
import { VerifyVoucherActions } from "./verify-voucher-actions";
import { VoucherManifest } from "./voucher-manifest";
import { VoucherSearchForm } from "./voucher-search-form";
import { VoucherServiceDate } from "./voucher-service-date";

type VerifyPageProps = {
  searchParams: Promise<{ ref?: string | string[]; token?: string | string[] }>;
};

export const metadata: Metadata = {
  title: "Verify Booking Voucher | Fourth Piramida",
  description: "Official voucher verification service for Fourth Piramida travel reservations.",
  robots: { index: false, follow: false },
};

export default async function VoucherVerifyPage({ searchParams }: VerifyPageProps) {
  const params = await searchParams;
  const rawRef = Array.isArray(params?.ref) ? null : params?.ref;
  const rawToken = Array.isArray(params?.token) ? null : params?.token;
  const cleanRef = typeof rawRef === "string" ? rawRef.trim() : "";
  const cleanToken = typeof rawToken === "string" ? rawToken.trim() : "";

  const result = cleanRef ? await verifyVoucher(cleanRef, cleanToken) : null;
  const record = result?.status === "SUCCESS" ? result.data : null;

  return (
    <div className="min-h-[85vh] flex flex-col items-center justify-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-2xl">
        {/* Header Branding */}
        <div className="text-center mb-8 space-y-2.5 print:hidden">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/20 bg-amber-500/10 px-4 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            <ShieldCheck className="size-4 text-amber-600 dark:text-amber-400" />
            <span><T source="Official Reservations Registry" /></span>
            <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
          </div>
          <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-foreground font-serif">
            <T source="Fourth Piramida" />
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground font-medium">
            <T source="Digital Travel Voucher & Pass Verification Portal" />
          </p>
        </div>

        {/* Verification Result Card */}
        {cleanRef && result?.status === "SUCCESS" && record ? (
          <div className="overflow-hidden rounded-3xl border border-border/80 bg-card shadow-2xl transition-all">
            {/* Luxury Ticket Hero Header */}
            <div className="relative bg-gradient-to-br from-[#091024] via-[#101b38] to-[#18274f] text-white p-6 sm:p-8 border-b border-amber-500/30">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black tracking-wide uppercase ${
                        record.status === "CANCELLED"
                          ? "bg-rose-500/25 text-rose-300 border border-rose-500/40"
                          : record.status === "COMPLETED"
                          ? "bg-sky-500/25 text-sky-300 border border-sky-500/40"
                          : record.status === "CONFIRMED"
                          ? "bg-emerald-500/25 text-emerald-300 border border-emerald-500/40"
                          : "bg-amber-500/25 text-amber-300 border border-amber-500/40"
                      }`}
                    >
                      <span
                        className={`size-2 rounded-full ${
                          record.status === "CANCELLED"
                            ? "bg-rose-400"
                            : record.status === "COMPLETED"
                            ? "bg-sky-400"
                            : record.status === "CONFIRMED"
                            ? "bg-emerald-400 animate-pulse"
                            : "bg-amber-400"
                        }`}
                      />
                      {record.status === "CANCELLED" ? (
                        <T source="Booking Cancelled · Void for Admission" />
                      ) : record.status === "COMPLETED" ? (
                        <T source="Trip Completed · Historical Pass" />
                      ) : record.status === "CONFIRMED" ? (
                        <T source="Official Voucher Verified" />
                      ) : (
                        <T source="Awaiting Confirmation" />
                      )}
                    </span>
                  </div>

                  <p className="text-[11px] font-bold uppercase tracking-widest text-amber-300/80 pt-1">
                    <T source="Booking Reference" />
                  </p>
                  <p className="font-mono text-2xl sm:text-3xl font-black tracking-wider text-white">
                    <bdi dir="ltr">{record.officialReference}</bdi>
                  </p>
                </div>

                <div className="flex items-center gap-3 self-start sm:self-auto">
                  <div
                    className={`grid size-12 place-items-center rounded-2xl shrink-0 ${
                      record.status === "CANCELLED"
                        ? "bg-rose-500/20 text-rose-400 border border-rose-500/30"
                        : record.status === "PENDING"
                        ? "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                        : "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                    }`}
                  >
                    {record.status === "CANCELLED" ? (
                      <XCircle className="size-7" />
                    ) : record.status === "PENDING" ? (
                      <Clock className="size-7" />
                    ) : (
                      <CheckCircle2 className="size-7" />
                    )}
                  </div>
                </div>
              </div>

              {/* Tour Title & Quick Tags */}
              <div className="mt-6 pt-5 border-t border-white/10 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300/70">
                  <T source="Confirmed Experience" />
                </span>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-snug">
                  {record.tourName}
                </h2>

                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-slate-200">
                    <MapPin className="size-3 text-amber-400" />
                    <span>{record.serviceLocation}</span>
                  </span>
                  {record.durationMinutes && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-slate-200">
                      <Clock className="size-3 text-amber-400" />
                      <span>
                        {Math.floor(record.durationMinutes / 60) > 0 && record.durationMinutes % 60 > 0 ? (
                          <T
                            source="{hours} h {mins} min duration"
                            values={{
                              hours: String(Math.floor(record.durationMinutes / 60)),
                              mins: String(record.durationMinutes % 60),
                            }}
                          />
                        ) : Math.floor(record.durationMinutes / 60) > 0 ? (
                          <T
                            source="{hours} h duration"
                            values={{ hours: String(Math.floor(record.durationMinutes / 60)) }}
                          />
                        ) : (
                          <T
                            source="{mins} min duration"
                            values={{ mins: String(record.durationMinutes) }}
                          />
                        )}
                      </span>
                    </span>
                  )}
                  {record.tourCode && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 font-mono text-[11px] text-amber-300">
                      #{record.tourCode}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Privacy Shield Notice (if viewing via manual reference without cryptographic token) */}
            {!record.hasPossessionProof && (
              <div className="bg-amber-500/10 border-b border-amber-500/20 px-6 py-3 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                <Lock className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  <T source="Public preview: Guest identity, hotel and room details are masked for traveler privacy. Scan the QR code on your official voucher to view unmasked details." />
                </span>
              </div>
            )}

            {/* Main Content Body */}
            <div className="p-6 sm:p-8 space-y-6">
              {/* Unconfirmed / Pending Booking Alert */}
              {record.status === "PENDING" && (
                <div className="rounded-2xl border-2 border-amber-500/40 bg-amber-500/10 p-5 space-y-2">
                  <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
                    <AlertCircle className="size-5 shrink-0" />
                    <span><T source="Reservation Awaiting Admin Confirmation" /></span>
                  </div>
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    <T source="This reservation request has been submitted but is not yet approved by operations. It is not currently valid for tour admission or hotel pickup." />
                  </p>
                </div>
              )}

              {/* Journey Timeline */}
              {record.status === "CONFIRMED" && (
                <div className="rounded-2xl border border-border/70 bg-muted/30 p-4 sm:p-5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
                    <Compass className="size-3.5 text-primary" />
                    <span><T source="Journey Timeline" /></span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="flex items-start gap-2.5">
                      <div className="size-6 rounded-full bg-primary/10 border border-primary/30 text-primary font-bold flex items-center justify-center shrink-0 text-xs">
                        1
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-foreground"><T source="Pickup & Meeting" /></p>
                        <p className="text-primary font-semibold">
                          {record.pickupArranged && record.pickupTime ? (
                            record.pickupTime
                          ) : (
                            <T source="Pickup time pending reconfirmation" />
                          )}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {record.pickupLocation || record.serviceLocation}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <div className="size-6 rounded-full bg-primary/10 border border-primary/30 text-primary font-bold flex items-center justify-center shrink-0 text-xs">
                        2
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-foreground"><T source="Check-in" /></p>
                        <p className="text-muted-foreground"><T source="15m Prior" /></p>
                        <p className="text-[11px] text-muted-foreground"><T source="Present this pass" /></p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <div className="size-6 rounded-full bg-primary/10 border border-primary/30 text-primary font-bold flex items-center justify-center shrink-0 text-xs">
                        3
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-foreground"><T source="Tour Experience" /></p>
                        <p className="text-foreground font-semibold">
                          {record.departureTime ? <T source={"{value0}"} values={{ value0: (record.departureTime) }} /> : "—"}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {record.tourName}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Dedicated Pickup Section */}
              {record.pickupArranged ? (
                /* Admin Arranged Pickup Card */
                <div className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/5 dark:bg-emerald-950/20 p-5 sm:p-6 space-y-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/20 pb-3">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      <Sparkles className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span><T source="Hotel Pickup Arranged & Confirmed" /></span>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-700/80 dark:text-emerald-300/80">
                      <T source="Admin Verified" />
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Scheduled Pickup Time */}
                    <div className="rounded-xl border border-emerald-500/20 bg-background/80 p-3.5 space-y-1">
                      <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                        <Clock className="size-4" />
                        <span className="text-[11px] font-bold uppercase tracking-wider">
                          <T source="Scheduled Pickup Time" />
                        </span>
                      </div>
                      <p className="text-2xl font-black text-foreground tracking-tight">
                        {record.pickupArranged && record.pickupTime ? record.pickupTime : <T source="Pending Reconfirmation" />}
                      </p>
                      <p className="text-[10px] text-muted-foreground font-medium">
                        <T source="Egypt Local Time (Africa/Cairo)" />
                      </p>
                    </div>

                    {/* Hotel & Room Number */}
                    <div className="rounded-xl border border-emerald-500/20 bg-background/80 p-3.5 space-y-1">
                      <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                        <Car className="size-4" />
                        <span className="text-[11px] font-bold uppercase tracking-wider">
                          <T source="Pickup Location" />
                        </span>
                      </div>
                      <p className="font-bold text-foreground text-sm sm:text-base leading-snug">
                        {record.pickupLocation || (record.hasPossessionProof ? "—" : <T source="Hotel details masked for guest privacy" />)}
                      </p>
                      {record.roomNumber && (
                        <div className="pt-1">
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                            <Key className="size-3" />
                            <span><T source="Room / Suite:" /> {record.roomNumber}</span>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Driver & Meeting Guidance Notes */}
                  {record.pickupNote && (
                    <div className="rounded-xl border border-dashed border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs space-y-1">
                      <span className="font-bold text-emerald-900 dark:text-emerald-200 uppercase text-[10px] tracking-wider block">
                        <T source="Driver & Meeting Notes" />
                      </span>
                      <p className="text-emerald-950 dark:text-emerald-100 font-medium whitespace-pre-line leading-relaxed">
                        {record.pickupNote}
                      </p>
                    </div>
                  )}

                  <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                    <Check className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      <T source="Please wait in your hotel lobby 10–15 minutes before the scheduled pickup time." />
                    </span>
                  </p>
                </div>
              ) : (
                /* Pickup Pending Card */
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 dark:bg-amber-950/20 p-5 space-y-2">
                  <div className="flex items-center gap-2">
                    <Car className="size-4 text-amber-600 dark:text-amber-400" />
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                      <T source="Hotel Pickup Details" />
                    </span>
                  </div>
                  <p className="text-xs text-foreground font-semibold">
                    {record.pickupLocation || <T source="Hotel pickup coordination in progress" />}
                    {record.roomNumber && (
                      <> <T source="· Room {value0}" values={{ value0: record.roomNumber }} /></>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    <T source="The tour start time is scheduled for" />{" "}
                    <strong className="text-foreground">{record.departureTime || "—"}</strong>.{" "}
                    <T source="Your agency or tour operator will coordinate and confirm your exact hotel lobby pickup time before the excursion." />
                  </p>
                </div>
              )}

              {/* Service Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Service Date & Timing */}
                <div className="rounded-2xl border border-border/70 bg-muted/20 p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Calendar className="size-4 text-primary" />
                    <span className="text-xs font-bold uppercase tracking-wider">
                      <T source="Date & Tour Time Slot" />
                    </span>
                  </div>
                  <p className="text-sm sm:text-base font-bold text-foreground">
                    <VoucherServiceDate serviceDate={record.serviceDate} />
                  </p>
                  {record.departureTime && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <Clock className="size-3.5 text-primary" />
                      <span><T source="Tour Time Slot:" /> <strong className="text-foreground">{record.departureTime}</strong></span>
                    </p>
                  )}
                </div>

                {/* Travelers Details */}
                <div className="rounded-2xl border border-border/70 bg-muted/20 p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Users className="size-4 text-primary" />
                    <span className="text-xs font-bold uppercase tracking-wider">
                      <T source="Travelers" />
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <p className="text-sm sm:text-base font-bold text-foreground">
                      {record.guestCount} {record.guestCount === 1 ? <T source="Guest" /> : <T source="Guests" />}
                    </p>
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <span>({record.adultCount} {record.adultCount === 1 ? <T source="Adult" /> : <T source="Adults" />}</span>
                      {record.childCount > 0 && <span>· {record.childCount} {record.childCount === 1 ? <T source="Child" /> : <T source="Children" />}</span>}
                      {record.infantCount > 0 && <span>· {record.infantCount} {record.infantCount === 1 ? <T source="Infant" /> : <T source="Infants" />}</span>}
                      <span>)</span>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    <T source="Lead Traveler:" /> <strong className="text-foreground">{record.leadGuestName}</strong>
                  </p>
                </div>
              </div>

              {/* Passenger Manifest Breakdown */}
              {record.passengers && record.passengers.length > 0 && (
                <VoucherManifest passengers={record.passengers} />
              )}

              {/* Agency & Booking Attribution */}
              <div className="rounded-2xl border border-border/70 bg-muted/20 p-4 space-y-1.5 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Building2 className="size-4 text-primary shrink-0" />
                  <span className="font-semibold text-foreground">
                    <T source="Booked via:" /> {record.agency}
                  </span>
                </div>
                {record.agencyPhone && (
                  <div className="flex items-center gap-2 text-[11px] pt-0.5">
                    <Phone className="size-3.5 text-primary shrink-0" />
                    <span><T source="Agency Contact:" /> {record.agencyPhone}</span>
                  </div>
                )}
              </div>

              {/* Interactive Client Actions */}
              <VerifyVoucherActions reference={record.officialReference} tourName={record.tourName} />
            </div>

            {/* Authenticity Security Footer */}
            <div className="border-t border-border/70 bg-muted/30 px-6 py-4 text-center space-y-1">
              <p className="text-xs font-semibold text-foreground">
                <T source="Verified against Fourth Piramida Central Reservations Registry." />
              </p>
              <p className="text-[11px] text-muted-foreground">
                <T source="Authorized Pass for Egyptian Tourism Authority and Hotel Concierge Inspections." />
              </p>
            </div>
          </div>
        ) : cleanRef && result?.status === "ERROR" ? (
          /* Server / Network Error Card (Resolves AG-08: Not a false 404) */
          <div className="rounded-3xl border border-destructive/30 bg-destructive/5 p-8 sm:p-10 text-center space-y-5 shadow-lg">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-destructive/10 text-destructive border border-destructive/20">
              <AlertCircle className="size-8" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg sm:text-xl font-bold text-foreground">
                <T source="Verification Service Temporarily Unavailable" />
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
                <T source="We could not reach the reservations registry right now. Please refresh or try again in a few moments." />
              </p>
            </div>
            <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
              <Link
                href={`/verify/voucher?ref=${encodeURIComponent(cleanRef)}${cleanToken ? `&token=${encodeURIComponent(cleanToken)}` : ""}`}
                className="fp-primary-action inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold hover:bg-primary/90 transition shadow-sm"
              >
                <RotateCcw className="size-3.5" />
                <span><T source="Retry Verification" /></span>
              </Link>
            </div>
          </div>
        ) : cleanRef ? (
          /* Authoritative 404 / Not Found Card */
          <div className="rounded-3xl border border-destructive/30 bg-destructive/5 p-8 sm:p-10 text-center space-y-5 shadow-lg">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-destructive/10 text-destructive border border-destructive/20">
              <AlertCircle className="size-8" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg sm:text-xl font-bold text-foreground">
                <T source="Voucher Not Found in Registry" />
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
                <T source="No active booking was found with reference" />{" "}
                <span className="font-mono font-bold text-foreground">{cleanRef}</span>
                <T source=". Please verify the code printed on your voucher or contact your issuing agency." />
              </p>
            </div>
            <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/verify/voucher"
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition"
              >
                <Search className="size-3.5" />
                <span><T source="Search Another Reference" /></span>
              </Link>
              <Link
                href="/explore/trips"
                className="fp-primary-action inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold hover:bg-primary/90 transition"
              >
                <ArrowLeft className="size-3.5" />
                <span><T source="Explore Trips" /></span>
              </Link>
            </div>
          </div>
        ) : (
          /* Reference Search Form */
          <div className="rounded-3xl border border-border/80 bg-card p-8 sm:p-10 shadow-2xl space-y-5">
            <div className="space-y-1 text-center">
              <h2 className="text-lg sm:text-xl font-bold text-foreground">
                <T source="Enter Booking Reference" />
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-sm mx-auto">
                <T source="Scan the QR code on your voucher or enter the official booking reference code (e.g." />{" "}
                <code className="font-mono font-bold">FP-2026-89</code>).
              </p>
            </div>

            <VoucherSearchForm />

            <div className="pt-2 text-center">
              <Link
                href="/explore/trips"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition"
              >
                <ArrowLeft className="size-3.5" />
                <span><T source="Back to Fourth Piramida Explore" /></span>
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
