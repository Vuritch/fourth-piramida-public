"use client";
import { requestErrorMessage } from "@/lib/api-fetch";


import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  KeyRound,
  LoaderCircle,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Timer,
} from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CodeSlots } from "@/components/ui/code-slots";
import { FormAlert } from "@/components/ui/form-alert";
import { cn } from "@/lib/utils";
import { extractSafeRedirect, resolvePostLoginDestination } from "@/lib/safe-navigation";

function formatRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function TwoFactorChallenge() {
  const translateUi = useT();
  const router = useRouter();

  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [codeStatus, setCodeStatus] = useState<"idle" | "error" | "success">("idle");
  const [trustDevice, setTrustDevice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockoutSecondsLeft, setLockoutSecondsLeft] = useState<number>(0);
  const [lockoutTotalSeconds, setLockoutTotalSeconds] = useState<number>(60);

  // Live ticking countdown for account lockout or rate limiting
  useEffect(() => {
    if (lockoutSecondsLeft <= 0) return;

    const interval = setInterval(() => {
      setLockoutSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [lockoutSecondsLeft]);

  async function submit(event?: FormEvent, directCode?: string) {
    if (event) event.preventDefault();
    if (busy || lockoutSecondsLeft > 0) return;

    const trimmedCode = (directCode ?? code).trim();
    if (!trimmedCode) {
      setError(
        recovery
          ? translateUi("Please enter your emergency recovery code.")
          : translateUi("Please enter your 6-digit authenticator code."),
      );
      setCodeStatus("error");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const result = recovery
        ? await authClient.twoFactor.verifyBackupCode({
            code: trimmedCode,
            trustDevice,
          })
        : await authClient.twoFactor.verifyTotp({
            code: trimmedCode,
            trustDevice,
          });

      if (result.error) {
        setCodeStatus("error");
        const message = result.error.message || "The code could not be verified.";
        const status = (result.error as { status?: number }).status;
        const codeErr = result.error.code || "";

        const isLockoutOrRateLimit =
          status === 429 ||
          codeErr === "RATE_LIMITED" ||
          /too many|locked|try again later/i.test(message);

        if (isLockoutOrRateLimit) {
          const seconds = /locked/i.test(message) ? 900 : 60;
          setLockoutTotalSeconds(seconds);
          setLockoutSecondsLeft(seconds);
        }

        setError(message);
        setBusy(false);
        return;
      }

      setCodeStatus("success");
      await new Promise((resolve) => setTimeout(resolve, 350));

      // Determine correct post-login destination
      const searchParams =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search)
          : null;
      const safeRedirect = extractSafeRedirect(searchParams);

      const sessionResult = await authClient.getSession().catch(() => null);
      const userRole = (sessionResult?.data?.user as { role?: string } | undefined)?.role;

      const destination = resolvePostLoginDestination(safeRedirect, userRole);
      router.replace(destination);
      router.refresh();
      return;
    } catch (failure) {
      setError(
        requestErrorMessage(failure, translateUi("The code could not be verified.")),
      );
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Mode Switcher Segmented Control */}
      <div className="grid grid-cols-2 p-1 rounded-2xl bg-muted/60 dark:bg-white/[0.04] border border-border/60 text-xs font-semibold gap-1">
        <button
          type="button"
          onClick={() => {
            setRecovery(false);
            setCode("");
            setCodeStatus("idle");
            setError(null);
          }}
          className={cn(
            "flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl transition-all cursor-pointer",
            !recovery
              ? "bg-card text-foreground font-bold shadow-xs border border-border/60 dark:border-white/10"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Smartphone className="size-4" />
          <span><T source={"Authenticator App"} /></span>
        </button>
        <button
          type="button"
          onClick={() => {
            setRecovery(true);
            setCode("");
            setCodeStatus("idle");
            setError(null);
          }}
          className={cn(
            "flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl transition-all cursor-pointer",
            recovery
              ? "bg-card text-foreground font-bold shadow-xs border border-border/60 dark:border-white/10"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <KeyRound className="size-4" />
          <span><T source={"Recovery Code"} /></span>
        </button>
      </div>

      <form onSubmit={submit} className="space-y-5" noValidate>
        {/* Dynamic Context Helper Card */}
        {!recovery ? (
          <div className="flex items-start gap-3 rounded-2xl border border-border/70 bg-card/60 p-3.5 sm:p-4 text-xs text-muted-foreground backdrop-blur-xs">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] border border-[#d4af37]/30">
              <Smartphone className="size-4.5" />
            </div>
            <div className="space-y-0.5">
              <p className="font-bold text-foreground text-xs">
                <T source={"Enter 6-digit code"} />
              </p>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                <T source={"Open your authenticator app to view your temporary verification code."} />
              </p>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 sm:p-4 text-xs text-amber-900 dark:text-amber-200 backdrop-blur-xs">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
              <ShieldAlert className="size-4.5" />
            </div>
            <div className="space-y-0.5">
              <p className="font-bold text-xs">
                <T source={"Emergency recovery code"} />
              </p>
              <p className="text-[11px] leading-relaxed opacity-90">
                <T source={"Each backup code can only be used once. Enter any unused code from your emergency recovery list."} />
              </p>
            </div>
          </div>
        )}

        {/* Input Area */}
        <div className="grid gap-2">
          <label
            className="text-xs font-bold uppercase tracking-wider text-foreground"
            htmlFor="two-factor-code"
          >
            {recovery ? <T source={"Recovery code"} /> : <T source={"Authenticator code"} />}
          </label>

          <div className="relative">
            {!recovery ? (
              <div className="flex flex-col items-center justify-center py-2">
                <CodeSlots
                  length={6}
                  value={code}
                  status={codeStatus}
                  disabled={busy || lockoutSecondsLeft > 0}
                  autoFocus
                  onChange={(val) => {
                    setCode(val);
                    if (codeStatus !== "idle") setCodeStatus("idle");
                    if (error) setError(null);
                  }}
                  onComplete={async (fullCode) => {
                    await submit(undefined, fullCode);
                  }}
                  slotSize={48}
                  gap={10}
                  radius={14}
                  bounce={0.2}
                  settle={0.3}
                  rise={8}
                  cascade={20}
                />
              </div>
            ) : (
              <div className="relative">
                <Input
                  id="two-factor-code"
                  name="code"
                  type="text"
                  value={code}
                  onChange={(event) => {
                    setCode(event.target.value);
                    setError(null);
                  }}
                  inputMode="text"
                  autoComplete="off"
                  maxLength={40}
                  placeholder={translateUi("XXXXX-XXXXX")}
                  required
                  disabled={busy || lockoutSecondsLeft > 0}
                  autoFocus
                  className="h-12 rounded-xl border-border bg-card ps-10 font-mono text-sm tracking-widest text-foreground focus-visible:border-[#d4af37] focus-visible:ring-2 focus-visible:ring-[#d4af37]/30 transition-all shadow-2xs"
                />
                <KeyRound className="size-4 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            )}
          </div>
        </div>

        {/* Remember device toggle */}
        <div className="pt-0.5">
          <label className="flex items-center gap-2.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              id="trust-device"
              checked={trustDevice}
              onChange={(e) => setTrustDevice(e.target.checked)}
              className="size-4 rounded border-border bg-card text-[#d4af37] accent-[#d4af37] focus:ring-[#d4af37]/30 cursor-pointer"
            />
            <span><T source={"Remember this device for 30 days"} /></span>
          </label>
        </div>

        {/* Inline Form Error Alert */}
        {error && (
          <FormAlert
            variant="error"
            title={translateUi("Verification Notice")}
            message={translateUi(error)}
            onDismiss={() => {
              if (lockoutSecondsLeft <= 0) setError(null);
            }}
          >
            {lockoutSecondsLeft > 0 && (
              <div className="mt-3 pt-3 border-t border-destructive/20 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-destructive">
                    <Timer className="size-3.5 animate-pulse" aria-hidden="true" />
                    <T source={"Cooldown active"} />
                  </span>
                  <span className="font-mono font-bold text-xs tracking-wider text-destructive tabular-nums bg-destructive/10 px-2.5 py-0.5 rounded-md border border-destructive/25">
                    {formatRemaining(lockoutSecondsLeft)}
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-valuenow={lockoutSecondsLeft}
                  aria-valuemin={0}
                  aria-valuemax={lockoutTotalSeconds}
                  aria-label={translateUi("Rate limit cooldown")}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-destructive/20"
                >
                  <div
                    className="h-full bg-destructive transition-all duration-1000 ease-linear rounded-full"
                    style={{
                      width: `${Math.max(0, Math.min(100, (lockoutSecondsLeft / (lockoutTotalSeconds || 60)) * 100))}%`,
                    }}
                  />
                </div>

                <p className="text-[11px] text-muted-foreground font-normal">
                  <T
                    source={"Please wait {seconds}s before attempting to sign in again."}
                    values={{ seconds: lockoutSecondsLeft }}
                  />
                </p>
              </div>
            )}
          </FormAlert>
        )}

        {/* Primary Submit Button */}
        <Button
          type="submit"
          size="default"
          disabled={busy || lockoutSecondsLeft > 0 || !code.trim()}
          className="fp-primary-action h-12 w-full rounded-full gap-2 text-sm font-bold uppercase tracking-wide shadow-md transition-all hover:bg-[#c29d2b] active:scale-[0.99] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : lockoutSecondsLeft > 0 ? (
            <Timer className="size-4 animate-pulse" aria-hidden="true" />
          ) : (
            <ShieldCheck className="size-4" aria-hidden="true" />
          )}
          {busy ? (
            <T source={"Verifying..."} />
          ) : lockoutSecondsLeft > 0 ? (
            <T source={"Try again in {seconds}s"} values={{ seconds: lockoutSecondsLeft }} />
          ) : (
            <T source={"Verify and sign in"} />
          )}
        </Button>

        {/* Navigation & Secondary Toggle */}
        <div className="flex items-center justify-between gap-3 text-xs pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRecovery(!recovery);
              setCode("");
              setError(null);
            }}
            className="font-medium text-muted-foreground hover:text-foreground dark:hover:text-[#d4af37] transition-colors cursor-pointer"
          >
            {recovery ? (
              <T source={"Use authenticator code"} />
            ) : (
              <T source={"Use a recovery code"} />
            )}
          </button>

          <Link
            href="/login"
            className="group inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-[#8a6d1f] dark:hover:text-[#d4af37]"
          >
            <ArrowLeft className="size-3 text-muted-foreground transition-all group-hover:-translate-x-0.5 group-hover:text-[#8a6d1f] dark:group-hover:text-[#d4af37] rtl:rotate-180 rtl:group-hover:translate-x-0.5" aria-hidden="true" />
            <span className="underline-offset-4 hover:underline">
              <T source={"Return to Sign In"} />
            </span>
          </Link>
        </div>
      </form>

      {/* Security Assurance Footer */}
      <div className="mt-8 flex items-center justify-center gap-2 border-t border-border/60 pt-6 text-[11px] text-muted-foreground/80 dark:border-white/10">
        <Lock className="size-3 text-[#d4af37]" aria-hidden="true" />
        <span>
          <T source={"Protected by two-factor authentication"} />
        </span>
      </div>
    </div>
  );
}
