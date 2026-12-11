import { localizedMetadata } from "@/lib/localization-server";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  LockKeyhole,
} from "lucide-react";

import { AuthHeroPanel } from "@/components/auth-hero-panel";
import { BrandLogo } from "@/components/brand-logo";
import { CompleteProfileForm } from "@/components/complete-profile-form";
import { SocialAuthButtons } from "@/components/social-auth-buttons";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { T } from "@/components/localization-provider";
import { getCurrentSession } from "@/lib/auth-server";

export const generateMetadata = () => localizedMetadata(
  "Complete Partner Profile | Fourth Piramida B2B Travel Network",
  "Complete your travel agency entity details to activate wholesale tour distribution and confidential B2B rates.");

export default async function CompleteProfilePage() {
  const session = await getCurrentSession();

  if (["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(session?.user.role ?? "")) {
    redirect("/");
  }

  if (["PARTNER_ADMIN", "PARTNER_STAFF"].includes(session?.user.role ?? "") && session?.user.partnerCompanyId) {
    redirect("/partner");
  }

  return (
    <main className="grid min-h-screen bg-background text-foreground lg:grid-cols-[minmax(26rem,0.95fr)_minmax(0,1.05fr)]">
      <AuthHeroPanel
        portalName="Partner Onboarding & Setup"
        badgeLabel="AGENCY PROFILE"
        title="Complete your agency profile"
        subtitle="Submit your company and contact details for review."
      />

      {/* Interactive Form Column */}
      <section className="relative flex min-w-0 flex-col items-center justify-center bg-gradient-to-b from-slate-50/70 via-background to-slate-100/40 px-4 py-8 sm:px-6 lg:px-10 xl:px-14 dark:from-[#0b1329]/80 dark:via-background dark:to-[#070e1c]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(212,175,55,0.04),transparent_60%)]"
        />

        <div className="absolute end-4 top-4 sm:end-6 sm:top-6 flex items-center gap-3 z-20">
          <ThemeToggle />
        </div>

        <div className="relative z-10 w-full max-w-xl py-6">
          {/* Mobile Header */}
          <div className="mb-6 flex flex-col items-center text-center lg:hidden">
            <BrandLogo size="md" portalName="Partner Onboarding" />
          </div>

          {session ? (
            <CompleteProfileForm user={session.user} />
          ) : (
            /* Unauthenticated Prompt State */
            <Card className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-sm bg-card/95">
              <CardHeader className="text-center pb-4">
                <div className="mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  <LockKeyhole className="size-7" />
                </div>
                <CardTitle className="text-2xl font-bold tracking-tight text-foreground">
                  <T source={"Sign in to Complete Profile"} />
                </CardTitle>
                <CardDescription className="max-w-md mx-auto text-xs text-muted-foreground mt-1">
                  <T
                    source={
                      "To complete agency profile onboarding, authenticate with your work account first using Google or email."
                    }
                  />
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <SocialAuthButtons context="login" callbackUrl="/complete-profile" />
                <Button asChild className="w-full h-10 font-bold bg-amber-500 hover:bg-amber-600 text-slate-950">
                  <Link href="/login">
                    <span><T source={"Sign In with Email & Password"} /></span>
                    <ArrowRight className="size-4 ms-2" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          )}

          <p className="mt-6 text-center text-xs leading-5 text-muted-foreground">
            <T
              source={
                "By submitting your agency profile, you agree to the Fourth Piramida B2B tour distribution terms, standard tour time slot cancellation policies, and operational dispatch guidelines."
              }
            />
          </p>
        </div>
      </section>
    </main>
  );
}
