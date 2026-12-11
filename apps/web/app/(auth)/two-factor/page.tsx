import { AuthScenicPhoto } from "@/components/auth-scenic-photo";
import { redirect } from "next/navigation";
import { BadgeCheck, ShieldCheck } from "lucide-react";

import { T } from "@/components/localization-provider";
import { localizedMetadata } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { TwoFactorChallenge } from "@/components/two-factor-challenge";
import { extractSafeRedirect } from "@/lib/safe-navigation";

export const generateMetadata = () => localizedMetadata(
  "Two-Factor Authentication | Fourth Piramida",
  "Enter your verification code to complete sign-in to Fourth Piramida."
);

export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams?: Promise<{ redirect?: string; returnTo?: string; next?: string }>;
}) {
  const session = await getCurrentSession();
  const params = await searchParams;
  const safeRedirect = extractSafeRedirect(params);

  if (["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(session?.user.role ?? "")) {
    redirect(safeRedirect || "/");
  }

  if (["PARTNER_ADMIN", "PARTNER_STAFF"].includes(session?.user.role ?? "")) {
    if (safeRedirect && safeRedirect.startsWith("/explore/trips/")) {
      const code = safeRedirect.replace("/explore/trips/", "").split("?")[0] || "";
      redirect(`/partner/products?tour=${encodeURIComponent(decodeURIComponent(code))}`);
    }
    redirect(safeRedirect || "/partner");
  }

  return (
    <main className="grid min-h-[calc(100vh-4rem)] bg-background text-foreground lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <section className="relative isolate hidden overflow-hidden bg-stone-100 text-white border-e border-border/80 lg:sticky lg:top-16 lg:flex lg:h-[calc(100vh-4rem)] lg:flex-col lg:justify-between lg:p-12 xl:p-14 dark:bg-[#070c1a] dark:text-white dark:border-white/10">
        <AuthScenicPhoto scene="giza" />

        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-black/50 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.2em] text-[#f3d982] shadow-lg backdrop-blur-md">
            <BadgeCheck className="size-3.5 text-[#d4af37]" aria-hidden="true" />
            <T source={"Verified Partner Portal"} />
          </div>
          <span className="font-mono text-xs font-bold text-white/90 drop-shadow-md">
            <T source={"Cairo · Luxor · Red Sea"} />
          </span>
        </div>

        {/* Center decorative security badge */}
        <div className="my-auto max-w-sm rounded-3xl border border-white/20 bg-black/40 p-6 backdrop-blur-md shadow-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#f3d982]">
            <ShieldCheck className="size-4" />
            <T source={"Two-Factor Security"} />
          </div>
          <p className="mt-2 text-sm leading-relaxed text-white/90 font-medium">
            <T source={"Your account is protected by industry-standard multi-factor authentication to ensure maximum security for your company data and bookings."} />
          </p>
        </div>

        <div className="flex items-center justify-between border-t border-white/20 pt-4 text-xs text-white/80 drop-shadow-sm backdrop-blur-[2px]">
          <span className="text-xs font-bold text-[#f3d982]"><T source="Egypt Destination Management" /></span>
        </div>
      </section>

      {/* Two-Factor Challenge Column */}
      <section className="flex min-w-0 flex-col px-6 py-8 sm:px-10 lg:px-14 xl:px-20 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-6">

          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.3em] text-[#8a6d1f] dark:text-[#d4af37]">
            <ShieldCheck className="size-4" aria-hidden="true" />
            <span><T source={"Account Protection"} /></span>
          </div>

          <h1 className="mt-3 text-3xl sm:text-4xl font-black uppercase tracking-tight text-foreground">
            <T source={"Verify your sign-in"} />
          </h1>

          <span aria-hidden="true" className="mt-4 block h-1 w-14 rounded-full bg-[#d4af37]" />

          <p className="mt-5 text-sm leading-relaxed text-muted-foreground">
            <T source={"Enter the 6-digit verification code from your authenticator app to confirm your identity and access your workspace."} />
          </p>

          <div className="mt-8">
            <TwoFactorChallenge />
          </div>

        </div>
      </section>
    </main>
  );
}
