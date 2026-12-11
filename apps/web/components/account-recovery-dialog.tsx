"use client";
import { ApiRequestError, requestErrorMessage } from "@/lib/api-fetch";

import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LoaderCircle,
  Mail,
  RotateCcw,
  Timer,
} from "lucide-react";

import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import {
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { highlightAndScrollToField } from "@/lib/form-error-feedback";

function formatRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export interface AccountRecoveryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialEmail?: string | undefined;
}

export function AccountRecoveryDialog({
  open,
  onOpenChange,
  initialEmail = "",
}: Readonly<AccountRecoveryDialogProps>) {
  const translateUi = useT();

  const [email, setEmail] = useState(initialEmail);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{ email: string } | null>(null);
  const [rateLimitSecondsLeft, setRateLimitSecondsLeft] = useState<number>(0);
  const [rateLimitTotalSeconds, setRateLimitTotalSeconds] = useState<number>(60);

  // Sync initial state when dialog opens
  useEffect(() => {
    if (open) {
      if (initialEmail && !email) {
        setEmail(initialEmail);
      }
      setErrorMessage(null);
      setSuccessInfo(null);
    }
  }, [open, initialEmail, email]);

  // Live countdown timer for rate limit
  useEffect(() => {
    if (rateLimitSecondsLeft <= 0) return;
    const interval = setInterval(() => {
      setRateLimitSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setErrorMessage(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [rateLimitSecondsLeft]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting || rateLimitSecondsLeft > 0) {
      return;
    }

    const emailValue = email.trim();
    if (!emailValue) {
      const msg = "Please enter your email address.";
      setErrorMessage(msg);
      highlightAndScrollToField("#recovery-email");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailValue)) {
      const msg = "Please provide a valid work email address.";
      setErrorMessage(msg);
      highlightAndScrollToField("#recovery-email");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/auth-recovery/request-password-reset", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: emailValue }),
      });

      const json = (await response.json().catch(() => null)) as {
        data?: { status: boolean; message: string };
        error?: string;
        message?: string;
      } | null;

      if (!response.ok || !json?.data) {
        if (response.status === 429 || json?.error === "RATE_LIMITED") {
          const rawHeader =
            response.headers.get("x-retry-after") ||
            response.headers.get("retry-after");
          const seconds = rawHeader ? parseInt(rawHeader, 10) || 60 : 60;
          setRateLimitTotalSeconds(seconds);
          setRateLimitSecondsLeft(seconds);
          const rateMsg = "Too many password reset requests. Please wait before trying again.";
          setErrorMessage(rateMsg);
          return;
        }

        const failMsg = json?.message || "Failed to process password reset request. Please try again.";
        setErrorMessage(requestErrorMessage(new ApiRequestError(failMsg, response.status, response.headers.get("x-request-id"), response.headers.get("retry-after"))));
        highlightAndScrollToField("#recovery-email");
        return;
      }

      setSuccessInfo({ email: emailValue });
    } catch {
      setErrorMessage("Unable to connect to the authentication server. Please check your network and try again.");
      highlightAndScrollToField("#recovery-email");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent plain className="max-w-md sm:max-w-lg border border-border bg-card text-card-foreground p-0 shadow-2xl rounded-3xl overflow-hidden dark:border-white/10">
        <DialogHeader className="p-6 sm:p-7 pb-4 sm:pb-5 border-b border-border/60 bg-muted/30 dark:bg-white/[0.02]">
          <div className="flex items-start gap-4">
            <div className="grid size-12 place-items-center rounded-2xl bg-[#d4af37]/15 text-[#8a6d1f] shrink-0 border border-[#d4af37]/30 shadow-xs dark:bg-[#d4af37]/20 dark:text-[#e6c55a]">
              <KeyRound className="size-5" />
            </div>
            <div className="space-y-1 pe-6">
              <DialogTitle className="text-xl font-bold tracking-tight text-foreground">
                <T source={"Forgot Password"} />
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                <T source={"Please enter your email address."} />
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <DialogBody className="p-6 sm:p-7">
          {successInfo ? (
            <div className="space-y-6 py-2 text-center animate-in fade-in-50 duration-300">
              <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shadow-xs">
                <CheckCircle2 className="size-8" />
              </div>
              <div className="space-y-2">
                <h4 className="text-xl font-bold text-foreground">
                  <T source={"Check your inbox"} />
                </h4>
                <p className="text-xs sm:text-sm text-muted-foreground max-w-sm mx-auto leading-relaxed">
                  <T source={"If an account exists for this email address, a password reset link has been dispatched. The link expires in 60 minutes."} />
                </p>
                <div className="pt-2">
                  <span className="inline-block px-4 py-1.5 rounded-full bg-muted font-mono text-xs font-semibold text-foreground border border-border/60">
                    {successInfo.email}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-3 max-w-sm mx-auto">
                <Button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="fp-primary-action flex-1 rounded-xl hover:bg-[#c29d2b] text-xs font-bold uppercase tracking-wider h-11 shadow-sm transition-all"
                >
                  <T source={"Return to Sign In"} />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSuccessInfo(null)}
                  className="rounded-xl text-xs gap-2 h-11 border-border/80 text-muted-foreground hover:text-foreground font-medium"
                >
                  <RotateCcw className="size-3.5" />
                  <span><T source={"Send again"} /></span>
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              <div className="space-y-2">
                <label
                  htmlFor="recovery-email"
                  className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center justify-between"
                >
                  <span><T source={"Registered Email Address"} /></span>
                  <span className="text-[11px] normal-case tracking-normal text-muted-foreground font-normal">
                    <T source={"Associated account email"} />
                  </span>
                </label>
                <div className="relative">
                  <Input
                    id="recovery-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={translateUi("name@company.com")}
                    autoFocus
                    required
                    disabled={isSubmitting}
                    className="h-12 rounded-xl border border-border bg-background text-foreground text-sm ps-11 focus-visible:border-[#d4af37] focus-visible:ring-2 focus-visible:ring-[#d4af37]/20 transition-all shadow-2xs dark:border-white/15 dark:bg-white/[0.04]"
                  />
                  <Mail className="size-4.5 text-muted-foreground absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {errorMessage && (
                <FormAlert
                  variant="error"
                  title={translateUi("Request Unsuccessful")}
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
                        <span className="font-mono font-bold text-xs tracking-wider text-destructive tabular-nums bg-destructive/10 px-2.5 py-0.5 rounded-md border border-destructive/25">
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

              <div className="flex items-center justify-between gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="default"
                  onClick={() => onOpenChange(false)}
                  className="text-xs font-semibold text-muted-foreground hover:text-foreground rounded-xl h-11 px-5 border-border/80 dark:border-white/10"
                >
                  <T source={"Cancel"} />
                </Button>
                <Button
                  type="submit"
                  size="default"
                  disabled={isSubmitting || rateLimitSecondsLeft > 0}
                  className="fp-primary-action h-11 rounded-xl gap-2 text-xs font-bold uppercase tracking-wider shadow-sm transition-all hover:bg-[#c29d2b] active:scale-95 px-6 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : rateLimitSecondsLeft > 0 ? (
                    <Timer className="size-4 animate-pulse" />
                  ) : (
                    <ArrowRight className="size-4 rtl:rotate-180" />
                  )}
                  {isSubmitting ? (
                    <T source={"Checking system..."} />
                  ) : rateLimitSecondsLeft > 0 ? (
                    <T source={"Try again in {seconds}s"} values={{ seconds: rateLimitSecondsLeft }} />
                  ) : (
                    <T source={"Send Reset Link"} />
                  )}
                </Button>
              </div>
            </form>
          )}
        </DialogBody>
      </DialogContent>
    </DialogRoot>
  );
}
