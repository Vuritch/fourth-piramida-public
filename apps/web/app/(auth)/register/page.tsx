import { AuthScenicPhoto } from "@/components/auth-scenic-photo";
import { T } from "@/components/localization-provider";
import { localizedMetadata } from "@/lib/localization-server";

import Link from "next/link";
import { redirect } from "next/navigation";
import { Handshake } from "lucide-react";

import { PartnerRegistrationForm } from "@/components/partner-registration-form";
import { getCurrentSession } from "@/lib/auth-server";

export const generateMetadata = () =>
  localizedMetadata(
    "Partner Registration | Fourth Piramida B2B Travel Network",
    "Apply for direct B2B wholesale tour distribution access with Fourth Piramida destination management."
  );

export default async function RegisterPage() {
  const session = await getCurrentSession();

  if (["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(session?.user.role ?? "")) {
    redirect("/");
  }

  if (["PARTNER_ADMIN", "PARTNER_STAFF"].includes(session?.user.role ?? "")) {
    redirect("/partner");
  }

  if (session) {
    if (!session.user.role || !session.user.partnerCompanyId) {
      redirect("/complete-profile");
    }
    redirect("/access-denied");
  }

  return (
    <main className="grid min-h-[calc(100vh-4rem)] bg-background text-foreground lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)] xl:grid-cols-[47%_minmax(0,1fr)]">
      <section className="relative isolate hidden overflow-hidden bg-stone-100 text-white border-e border-border/80 lg:sticky lg:top-16 lg:flex lg:h-[calc(100vh-4rem)] lg:flex-col lg:justify-between lg:p-10 xl:p-14 dark:bg-[#070c1a] dark:text-white dark:border-white/10">
        <AuthScenicPhoto scene="luxor" />

        {/* Top: Program Tag */}
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-black/50 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.2em] text-[#f3d982] shadow-lg backdrop-blur-md">
            <Handshake className="size-3.5 text-[#d4af37]" aria-hidden="true" />
            <T source={"B2B Partner Program"} />
          </div>
          <span className="font-mono text-xs font-bold text-white/90 drop-shadow-md">
            <T source={"Cairo · Luxor · Red Sea"} />
          </span>
        </div>

        <div className="my-auto" />

        {/* Bottom: Trust & Support info */}
        <div className="flex items-center justify-between border-t border-white/20 pt-4 text-xs text-white/80 drop-shadow-sm backdrop-blur-[2px]">
          <span className="text-xs font-bold text-[#f3d982]"><T source="Egypt Destination Management" /></span>
        </div>
      </section>

      {/* Right side: Modern Clean Registration Form Panel */}
      <section className="flex min-w-0 flex-col justify-between px-4 py-8 sm:px-8 lg:px-10 xl:px-14 overflow-y-auto">
        {/* Main form body container */}
        <div className="mx-auto w-full max-w-2xl">
          <div className="mb-6">
            <h2 className="text-xs sm:text-sm font-bold uppercase tracking-[0.25em] text-[#8a6d1f] dark:text-[#d4af37]">
              <T source="Partner Registration" />
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
              <T source="Provide your agency details to activate direct wholesale booking access." />
            </p>
          </div>

          {/* Form */}
          <PartnerRegistrationForm />

          {/* Sign-in link */}
          <div className="mt-6 text-center text-xs text-muted-foreground">
            <span><T source="Already a registered partner?" /></span>{" "}
            <Link href="/login" className="font-bold text-[#8a6d1f] dark:text-[#f3d982] hover:underline">
              <T source="Sign in to your portal" /> &rarr;
            </Link>
          </div>
        </div>

        {/* Footer legal disclaimer */}
        <div className="pt-8 mt-6 border-t border-border/60 text-center text-[11px] leading-relaxed text-muted-foreground">
          <T source="By registering, your agency agrees to the Fourth Piramida B2B tour distribution terms, standard tour time slot cancellation policies, and operational dispatch guidelines." />
        </div>
      </section>
    </main>
  );
}
