"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Eye, EyeOff, LoaderCircle, Lock, LogIn, Mail, RefreshCw, Timer } from "lucide-react";
import { useRouter } from "next/navigation";

import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormAlert } from "@/components/ui/form-alert";
import { AccountRecoveryDialog } from "@/components/account-recovery-dialog";
import { authClient } from "@/lib/auth-client";
import { SocialAuthButtons } from "@/components/social-auth-buttons";
import { highlightAndScrollToField } from "@/lib/form-error-feedback";
import { AuthLoadingOverlay } from "@/components/auth-loading-overlay";
import { extractSafeRedirect, resolvePostLoginDestination } from "@/lib/safe-navigation";

function formatRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function LoginForm() {
  const translateUi = useT();
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const emailInput = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [capsLockActive, setCapsLockActive] = useState(false);
  const [rateLimitSecondsLeft, setRateLimitSecondsLeft] = useState<number>(0);
  const [rateLimitTotalSeconds, setRateLimitTotalSeconds] = useState<number>(60);

  // Email verification state
  const [emailNotVerified, setEmailNotVerified] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Modern Recovery Dialog state
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  // Open recovery dialog if query parameter indicates recovery request
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (
      params.get("forgot") === "1" ||
      params.get("mode") === "reset" ||
      params.get("recovery") === "password"
    ) {
      setRecoveryOpen(true);
    }
  }, []);

  // Check persisted lockout on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const storedUntil = Number(sessionStorage.getItem("fp_login_lockout_until") || "0");
    const storedTotal = Number(sessionStorage.getItem("fp_login_lockout_total") || "60");
    if (storedUntil > Date.now()) {
      const left = Math.ceil((storedUntil - Date.now()) / 1000);
      if (left > 0) {
        setRateLimitTotalSeconds(storedTotal > 0 ? storedTotal : 60);
        setRateLimitSecondsLeft(left);
        setErrorMessage("Too many requests. Please try again later.");
      }
    } else if (storedUntil > 0) {
      sessionStorage.removeItem("fp_login_lockout_until");
      sessionStorage.removeItem("fp_login_lockout_total");
    }
  }, []);

  // Live ticking countdown for rate limit cooldown
  useEffect(() => {
    if (rateLimitSecondsLeft <= 0) return;

    const interval = setInterval(() => {
      const storedUntil =
        typeof window !== "undefined"
          ? Number(sessionStorage.getItem("fp_login_lockout_until") || "0")
          : 0;

      const remaining =
        storedUntil > 0
          ? Math.max(0, Math.ceil((storedUntil - Date.now()) / 1000))
          : 0;

      if (remaining <= 0) {
        clearInterval(interval);
        setRateLimitSecondsLeft(0);
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("fp_login_lockout_until");
          sessionStorage.removeItem("fp_login_lockout_total");
        }
        setErrorMessage(null);
        setNotice(translateUi("Rate limit cleared. You may now try signing in."));
      } else {
        setRateLimitSecondsLeft(remaining);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [rateLimitSecondsLeft > 0, translateUi]);

  // Resend verification cooldown ticker
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  async function handleResendVerification() {
    const emailVal = emailInput.current?.value.trim() ?? email.trim();
    if (!emailVal || resendingVerification || resendCooldown > 0) return;
    setResendingVerification(true);
    try {
      await fetch("/api/auth/send-verification-email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: emailVal }),
      });
      setNotice(translateUi("Verification email sent! Please check your inbox and spam folder."));
      setEmailNotVerified(false);
      setErrorMessage(null);
      setResendCooldown(60);
    } catch {
      setNotice(translateUi("Failed to resend. Please try again in a moment."));
    } finally {
      setResendingVerification(false);
    }
  }

  function checkCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    if (typeof event.getModifierState === "function") {
      setCapsLockActive(event.getModifierState("CapsLock"));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting || rateLimitSecondsLeft > 0) {
      return;
    }

    // Read the actual controls so browser autofill and typing before hydration
    // are retained even when React has not observed an input event yet.
    const values = new FormData(event.currentTarget);
    const emailValue = String(values.get("email") ?? "").trim();
    const passwordValue = String(values.get("password") ?? "");

    if (!emailValue) {
      setErrorMessage(translateUi("Please enter your email address."));
      highlightAndScrollToField("#email");
      return;
    }

    if (!passwordValue) {
      setErrorMessage(translateUi("Please enter your account password."));
      highlightAndScrollToField("#password");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setEmailNotVerified(false);

    try {
      let retryAfterHeaderSeconds: number | null = null;

      const result = await authClient.signIn.email({
        email: emailValue,
        password: passwordValue,
        fetchOptions: {
          onError(ctx) {
            const rawHeader =
              ctx.response?.headers?.get("x-retry-after") ||
              ctx.response?.headers?.get("retry-after");
            if (rawHeader) {
              const parsed = parseInt(rawHeader, 10);
              if (!isNaN(parsed) && parsed > 0) {
                retryAfterHeaderSeconds = parsed;
              }
            }
          },
        },
      });

      if (result.error) {
        const status = (result.error as { status?: number }).status;
        const statusText = (result.error as { statusText?: string }).statusText || "";
        const code = result.error.code || "";
        const message = result.error.message || "";

        const isRateLimited =
          status === 429 ||
          code === "RATE_LIMITED" ||
          /too many requests|rate.?limit|try again later/i.test(message) ||
          /too many requests/i.test(statusText);

        if (isRateLimited) {
          let seconds = 60;
          if (retryAfterHeaderSeconds && retryAfterHeaderSeconds > 0) {
            seconds = retryAfterHeaderSeconds;
          } else {
            const match = message.match(/\b(\d+)\s*(?:seconds|secs|s)\b/i);
            if (match && match[1]) {
              const parsed = parseInt(match[1], 10);
              if (!isNaN(parsed) && parsed > 0) {
                seconds = parsed;
              }
            }
          }

          const until = Date.now() + seconds * 1000;
          if (typeof window !== "undefined") {
            sessionStorage.setItem("fp_login_lockout_until", String(until));
            sessionStorage.setItem("fp_login_lockout_total", String(seconds));
          }
          setRateLimitTotalSeconds(seconds);
          setRateLimitSecondsLeft(seconds);
          setErrorMessage(
            result.error.message || "Too many requests. Please try again later.",
          );
          setIsSubmitting(false);
          return;
        }

        if (result.error.code === "EMAIL_NOT_VERIFIED") {
          setEmailNotVerified(true);
          setErrorMessage(
            translateUi(
              "Your password is correct, but your email is not verified yet. Check your inbox for the activation link or request a new one below.",
            ),
          );
          setIsSubmitting(false);
          highlightAndScrollToField("#email");
          return;
        }

        const credsMsg =
          result.error.message ||
          "Invalid email or password. Please verify your credentials or check your agency review status.";
        setErrorMessage(credsMsg);
        setIsSubmitting(false);
        highlightAndScrollToField("#password");
        return;
      }

      if (result.data && "twoFactorRedirect" in result.data && result.data.twoFactorRedirect) {
        router.replace("/two-factor");
        return;
      }

      const searchParams =
        typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
      const safeRedirect = extractSafeRedirect(searchParams);

      // Check user role from session to direct partner directly to partner portal
      const sessionResult = await authClient.getSession().catch(() => null);
      const userRole = (sessionResult?.data?.user as { role?: string } | undefined)?.role;

      const destination = resolvePostLoginDestination(safeRedirect, userRole);
      router.replace(destination);
      router.refresh();
      return;
    } catch (err: unknown) {
      const errObj = err as { status?: number; message?: string } | undefined;
      if (
        errObj?.status === 429 ||
        /too many requests|rate.?limit/i.test(errObj?.message || "")
      ) {
        const seconds = 60;
        const until = Date.now() + seconds * 1000;
        if (typeof window !== "undefined") {
          sessionStorage.setItem("fp_login_lockout_until", String(until));
          sessionStorage.setItem("fp_login_lockout_total", String(seconds));
        }
        setRateLimitTotalSeconds(seconds);
        setRateLimitSecondsLeft(seconds);
        setErrorMessage("Too many requests. Please try again later.");
        setIsSubmitting(false);
        return;
      }
      setErrorMessage("Authentication failed. Please check your network and try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <SocialAuthButtons context="login" callbackUrl="/complete-profile" />

      <form className="grid gap-5" onSubmit={handleSubmit} noValidate>
        <div className="grid gap-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center justify-between" htmlFor="email">
            <span><T source={"Email address"} /></span>
            <span className="text-[11px] normal-case tracking-normal text-muted-foreground font-normal"><T source={"Admin or Partner email"} /></span>
          </label>
          <div className="relative">
            <Input
              id="email"
              name="email"
              ref={emailInput}
              defaultValue=""
              onChange={(event) => {
                setEmail(event.target.value);
                if (emailNotVerified) {
                  setEmailNotVerified(false);
                  setErrorMessage(null);
                }
              }}
              type="email"
              autoComplete="username"
              inputMode="email"
              placeholder={translateUi("name@company.com")}
              required
              disabled={isSubmitting}
              autoFocus
              className="h-12 rounded-xl border-border bg-card text-foreground text-base sm:text-sm ps-10 focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]/30 transition-all shadow-2xs"
            />
            <Mail className="size-4 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        <div className="grid gap-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-foreground" htmlFor="password">
              <T source={"Password"} />
            </label>
            {capsLockActive && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 animate-in fade-in duration-150">
                <AlertTriangle className="size-3" />
                <T source={"Caps Lock is on"} />
              </span>
            )}
          </div>
          <div className="relative">
            <Input
              id="password"
              name="password"
              defaultValue=""
              onKeyDown={checkCapsLock}
              onKeyUp={checkCapsLock}
              onChange={() => {
                if (emailNotVerified) {
                  setEmailNotVerified(false);
                  setErrorMessage(null);
                }
              }}
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              disabled={isSubmitting}
              placeholder={translateUi("Enter your account password")}
              className="h-12 rounded-xl border-border bg-card text-foreground text-base sm:text-sm pe-11 ps-10 focus-visible:border-[#d4af37] focus-visible:ring-[#d4af37]/30 transition-all shadow-2xs"
              required
            />
            <Lock className="size-4 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute end-2 top-1/2 -translate-y-1/2 size-8 shadow-none"
              aria-label={showPassword ? translateUi("Hide password") : translateUi("Show password")}
              onClick={() => setShowPassword((current) => !current)}
            >
              {showPassword ? (
                <EyeOff className="size-4" aria-hidden="true" />
              ) : (
                <Eye className="size-4" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>

        {/* Selected Inline Error Message */}
        {errorMessage && emailNotVerified && (
          <FormAlert
            variant="warning"
            title={translateUi("Email Verification Required")}
            message={translateUi(
              "Your password is correct, but your email is not verified yet. Check your inbox for the activation link or request a new one below."
            )}
            onDismiss={() => {
              setErrorMessage(null);
              setEmailNotVerified(false);
            }}
          >
            <div className="mt-3 pt-3 border-t border-amber-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-amber-900/90 dark:text-amber-200/90 min-w-0">
                <Mail className="size-3.5 shrink-0 opacity-70" />
                <span className="truncate">
                  <T source="Sent to:" />{" "}
                  <strong className="font-semibold text-foreground font-mono text-[11px]">
                    {emailInput.current?.value || email}
                  </strong>
                </span>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResendVerification}
                disabled={resendingVerification || resendCooldown > 0}
                className="h-8 px-3 text-xs font-semibold rounded-lg border-amber-500/35 bg-background/80 hover:bg-background text-amber-900 dark:text-amber-100 shadow-2xs gap-1.5 cursor-pointer shrink-0"
              >
                {resendingVerification ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                <span>
                  {resendingVerification ? (
                    <T source="Sending link..." />
                  ) : resendCooldown > 0 ? (
                    <T source="Resend in {seconds}s" values={{ seconds: resendCooldown }} />
                  ) : (
                    <T source="Resend verification email" />
                  )}
                </span>
              </Button>
            </div>
          </FormAlert>
        )}

        {errorMessage && !emailNotVerified && (
          <FormAlert
            variant="error"
            title={translateUi("Sign In Notice")}
            message={translateUi(String(errorMessage ?? ""))}
            onDismiss={() => {
              if (rateLimitSecondsLeft <= 0) {
                setErrorMessage(null);
              }
            }}
          >
            {rateLimitSecondsLeft > 0 && (
              <div className="mt-3 pt-3 border-t border-destructive/20 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-destructive">
                    <Timer className="size-3.5 animate-pulse" aria-hidden="true" />
                    <T source={"Cooldown active"} />
                  </span>
                  <span
                    data-testid="rate-limit-timer"
                    className="font-mono font-bold text-xs tracking-wider text-destructive tabular-nums bg-destructive/10 px-2.5 py-0.5 rounded-md border border-destructive/25"
                  >
                    {formatRemaining(rateLimitSecondsLeft)}
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-valuenow={rateLimitSecondsLeft}
                  aria-valuemin={0}
                  aria-valuemax={rateLimitTotalSeconds}
                  aria-label={translateUi("Rate limit cooldown")}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-destructive/20"
                >
                  <div
                    className="h-full bg-destructive transition-all duration-1000 ease-linear rounded-full"
                    style={{
                      width: `${Math.max(0, Math.min(100, (rateLimitSecondsLeft / (rateLimitTotalSeconds || 60)) * 100))}%`,
                    }}
                  />
                </div>

                <p className="text-[11px] text-muted-foreground font-normal">
                  <T
                    source={"Try again in {seconds}s"}
                    values={{ seconds: rateLimitSecondsLeft }}
                  />
                </p>
              </div>
            )}
          </FormAlert>
        )}

        {/* Selected Inline Status Notice */}
        {notice && (
          <FormAlert
            variant="success"
            title={
              notice.includes("Rate limit cleared")
                ? translateUi("Ready to Sign In")
                : translateUi("Verification Dispatched")
            }
            message={translateUi(String(notice ?? ""))}
            onDismiss={() => setNotice(null)}
          />
        )}

        <div className="flex items-center justify-between gap-3 text-xs">
          <Link
            href="/register"
            className="group inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-[#8a6d1f] dark:hover:text-[#d4af37]"
          >
            <span className="text-muted-foreground/80 font-normal hidden sm:inline">
              <T source={"New to Fourth Piramida?"} />
            </span>
            <span className="font-semibold text-foreground transition-colors group-hover:text-[#8a6d1f] dark:group-hover:text-[#d4af37] underline-offset-4 hover:underline">
              <T source={"Become a partner"} />
            </span>
            <ArrowRight className="size-3 text-muted-foreground transition-all group-hover:translate-x-0.5 group-hover:text-[#8a6d1f] dark:group-hover:text-[#d4af37] rtl:rotate-180 rtl:group-hover:-translate-x-0.5" aria-hidden="true" />
          </Link>

          <button
            type="button"
            onClick={() => { setEmail(emailInput.current?.value ?? email); setRecoveryOpen(true); }}
            className="font-medium text-muted-foreground transition-colors hover:text-foreground dark:hover:text-[#d4af37] cursor-pointer"
          >
            <T source={"Forgot password?"} />
          </button>
        </div>

        <Button
          type="submit"
          size="default"
          disabled={isSubmitting || rateLimitSecondsLeft > 0}
          className="fp-primary-action h-12 rounded-full gap-2 text-sm font-bold uppercase tracking-wide shadow-md transition-all hover:bg-[#c29d2b] active:scale-[0.99] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isSubmitting ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : rateLimitSecondsLeft > 0 ? (
            <Timer className="size-4 animate-pulse" aria-hidden="true" />
          ) : (
            <LogIn className="size-4" aria-hidden="true" />
          )}
          {isSubmitting ? (
            <T source={"Signing in..."} />
          ) : rateLimitSecondsLeft > 0 ? (
            <T source={"Try again in {seconds}s"} values={{ seconds: rateLimitSecondsLeft }} />
          ) : (
            <T source={"Sign in to Workspace"} />
          )}
        </Button>
      </form>

      {/* Modern Pop-up Dialog for Forgot Password */}
      <AccountRecoveryDialog
        open={recoveryOpen}
        onOpenChange={setRecoveryOpen}
        initialEmail={email}
      />

      {/* Modern High-End Sign-In Loading Overlay */}
      <AuthLoadingOverlay open={isSubmitting} mode="signing-in" />
    </div>
  );
}
