"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Lock,
} from "lucide-react";

import { BrandLogo } from "@/components/brand-logo";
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
import { T, useT } from "@/components/localization-provider";
import { authClient } from "@/lib/auth-client";
import { toast } from "@/components/ui/toast";
import {
  reportFormError,
  type FieldErrorRule,
} from "@/lib/form-error-feedback";

const HERO_IMAGE = "https://images.unsplash.com/photo-1539650116574-8efeb43e2750?w=2000&q=80&fm=jpg";

const resetPasswordFieldRules: readonly FieldErrorRule[] = [
  { pattern: /match|verify|confirm/i, selector: "#confirm-password" },
  { pattern: /password|length|character/i, selector: "#new-password" },
];

export function ResetPasswordForm({ token }: Readonly<{ token: string }>) {
  const translateUi = useT();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  // Password criteria
  const isLengthValid = password.length >= 12;
  const hasLetterAndNumber = /[a-zA-Z]/.test(password) && /[0-9]/.test(password);
  const isMatch = password === confirm && confirm.length > 0;
  const isFormValid = isLengthValid && isMatch;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!token) {
      const msg = "The password reset token is missing or incomplete.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Invalid reset token"),
        fieldRules: resetPasswordFieldRules,
        showAction: false,
      });
      return;
    }

    if (!isLengthValid) {
      const msg = "Your password must contain at least 12 characters.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Password too short"),
        targetSelector: "#new-password",
        fieldRules: resetPasswordFieldRules,
        showAction: false,
      });
      return;
    }

    if (!isMatch) {
      const msg = "The passwords entered do not match. Please verify.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Passwords mismatch"),
        targetSelector: "#confirm-password",
        fieldRules: resetPasswordFieldRules,
        showAction: false,
      });
      return;
    }

    setBusy(true);

    try {
      const result = await authClient.resetPassword({
        token,
        newPassword: password,
      });

      if (result.error) {
        throw new Error(result.error.message || "Failed to reset password.");
      }

      toast.success(translateUi("Password updated successfully. You can now sign in."));
      setDone(true);
    } catch (err) {
      reportFormError({
        error: err,
        translate: translateUi,
        title: translateUi("Password reset failed"),
        fieldRules: resetPasswordFieldRules,
        showAction: false,
        fallbackMessage: "This reset link is invalid or has expired. Please request a new one.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-[calc(100vh-4rem)] bg-background text-foreground lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* Photo panel: crystal-clear scenic Egypt showcase matching login */}
      <section className="relative isolate hidden overflow-hidden bg-stone-100 text-white border-e border-border/80 lg:sticky lg:top-16 lg:flex lg:h-[calc(100vh-4rem)] lg:flex-col lg:justify-between lg:p-12 xl:p-14 dark:bg-[#070c1a] dark:text-white dark:border-white/10">
        {/* eslint-disable-next-line @next/next/no-img-element -- decorative external hero photo */}
        <img
          src={HERO_IMAGE}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 -z-20 size-full object-cover opacity-90 contrast-[1.08] brightness-[1.02] dark:opacity-75 dark:contrast-[1.12] dark:brightness-[1.1]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/20 to-black/35 backdrop-blur-[0.5px]"
        />

        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-black/50 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.2em] text-[#f3d982] shadow-lg backdrop-blur-md">
            <BadgeCheck className="size-3.5 text-[#d4af37]" aria-hidden="true" />
            <T source={"Verified Partner Portal"} />
          </div>
          <span className="font-mono text-xs font-bold text-white/90 drop-shadow-md">
            <T source={"Cairo · Luxor · Red Sea"} />
          </span>
        </div>

        {/* Center area left clear so the high-resolution Egyptian photography shines cleanly */}
        <div className="my-auto" />

        <div className="flex items-center justify-between border-t border-white/20 pt-4 text-xs text-white/80 drop-shadow-sm backdrop-blur-[2px]">
          <span className="text-xs font-bold text-[#f3d982]"><T source="Egypt Destination Management" /></span>
        </div>
      </section>

      {/* Interactive Form Column */}
      <section className="relative flex min-w-0 flex-col items-center justify-center bg-gradient-to-b from-slate-50/70 via-background to-slate-100/40 px-4 py-8 sm:px-6 lg:px-10 xl:px-14 dark:from-[#0b1329]/80 dark:via-background dark:to-[#070e1c]">
        {/* Ambient Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(212,175,55,0.04),transparent_60%)]"
        />

        <div className="relative z-10 w-full max-w-md py-6">
          {/* Mobile Header */}
          <div className="mb-6 flex flex-col items-center text-center lg:hidden">
            <BrandLogo size="md" portalName={translateUi("Account Security & Access")} />
            <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-amber-500/20 bg-amber-500/10 px-2.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
              <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span><T source={"Cairo Operations Desk (Africa/Cairo)"} /></span>
            </div>
          </div>

          <Card className="border-border/80 shadow-xl backdrop-blur-sm bg-card/95">
            <CardHeader className="gap-3 pb-4">
              <div className="flex items-center justify-between">
                <div className="grid size-12 place-items-center rounded-2xl border border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400 shadow-xs">
                  <KeyRound className="size-6" aria-hidden="true" />
                </div>
                <Badge variant="outline" className="border-border/80 text-[11px] font-semibold px-2.5 py-1">
                  <T source={"Single-Use Token"} />
                </Badge>
              </div>

              <div>
                <CardTitle className="text-2xl font-bold tracking-tight text-foreground">
                  {done ? <T source={"Password Updated"} /> : <T source={"Choose a new password"} />}
                </CardTitle>
                <CardDescription className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  {done
                    ? <T source={"Your password has been securely reset. You can now sign in with your new credentials."} />
                    : <T source={"Enter your new password below. It must be at least 12 characters long."} />}
                </CardDescription>
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              {/* Token Missing Warning */}
              {!token && (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 space-y-2 text-xs text-destructive"
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertCircle className="size-4" />
                    <span><T source={"Invalid or Missing Token"} /></span>
                  </div>
                  <p>
                    <T
                      source={
                        "This password reset link is incomplete or missing its verification token. Please request a fresh reset link."
                      }
                    />
                  </p>
                  <Button asChild size="sm" variant="outline" className="w-full mt-2">
                    <Link href="/forgot-password"><T source={"Request a new link"} /></Link>
                  </Button>
                </div>
              )}

              {/* SUCCESS STATE */}
              {done && (
                <div className="space-y-4 animate-in fade-in-50 duration-200">
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4.5 space-y-2.5 text-center">
                    <div className="mx-auto grid size-12 place-items-center rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="size-6" />
                    </div>
                    <h4 className="text-base font-semibold text-emerald-800 dark:text-emerald-300">
                      <T source={"Password changed successfully"} />
                    </h4>
                    <p className="text-xs text-emerald-900/80 dark:text-emerald-200/80">
                      <T source={"Your account credentials have been updated and existing sessions have been terminated."} />
                    </p>
                  </div>

                  <Button
                    asChild
                    className="w-full h-10 font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 gap-2"
                  >
                    <Link href="/login">
                      <span><T source={"Sign in with New Password"} /></span>
                      <ArrowRight className="size-4" />
                    </Link>
                  </Button>
                </div>
              )}

              {/* FORM STATE */}
              {token && !done && (
                <form onSubmit={(e) => void submit(e)} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="new-password">
                      <T source={"New password"} />
                    </label>
                    <div className="relative">
                      <Input
                        id="new-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={12}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={translateUi("Enter secure password (12+ chars)")}
                        className="h-10 text-sm pe-10 ps-9"
                        autoFocus
                      />
                      <Lock className="size-4 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setShowPassword((p) => !p)}
                        className="absolute end-1 top-1/2 -translate-y-1/2 size-8 shadow-none"
                        aria-label={showPassword ? translateUi("Hide password") : translateUi("Show password")}
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="confirm-password">
                      <T source={"Confirm new password"} />
                    </label>
                    <div className="relative">
                      <Input
                        id="confirm-password"
                        type={showConfirm ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={12}
                        required
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                        placeholder={translateUi("Confirm new password")}
                        className="h-10 text-sm pe-10 ps-9"
                      />
                      <Lock className="size-4 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setShowConfirm((p) => !p)}
                        className="absolute end-1 top-1/2 -translate-y-1/2 size-8 shadow-none"
                        aria-label={showConfirm ? translateUi("Hide password") : translateUi("Show password")}
                      >
                        {showConfirm ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </Button>
                    </div>
                  </div>

                  {/* Password Checklist */}
                  <div className="rounded-xl border border-border bg-muted/40 p-3 space-y-1.5 text-xs">
                    <div className="flex items-center gap-2">
                      <span className={`size-4 grid place-items-center rounded-full text-[10px] ${isLengthValid ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold" : "bg-muted text-muted-foreground"}`}>
                        {isLengthValid ? "✓" : "•"}
                      </span>
                      <span className={isLengthValid ? "text-foreground font-medium" : "text-muted-foreground"}>
                        <T source={"At least 12 characters in length"} />
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`size-4 grid place-items-center rounded-full text-[10px] ${isMatch ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold" : "bg-muted text-muted-foreground"}`}>
                        {isMatch ? "✓" : "•"}
                      </span>
                      <span className={isMatch ? "text-foreground font-medium" : "text-muted-foreground"}>
                        <T source={"Passwords match"} />
                      </span>
                    </div>
                  </div>


                  <Button
                    type="submit"
                    disabled={busy}
                    className="w-full h-10 font-bold gap-2 shadow-sm bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors"
                  >
                    {busy ? (
                      <LoaderCircle className="size-4 animate-spin" />
                    ) : (
                      <KeyRound className="size-4" />
                    )}
                    <span>{busy ? <T source={"Saving new password…"} /> : <T source={"Set New Password"} />}</span>
                  </Button>
                </form>
              )}

              {/* Navigation Back */}
              <div className="pt-2 border-t border-border/80 flex items-center justify-center text-xs">
                <Link
                  href="/login"
                  className="font-semibold text-primary hover:underline"
                >
                  <T source={"Return to Sign In"} />
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
