"use client";
import { requestErrorMessage } from "@/lib/api-fetch";


import { useState, type FormEvent } from "react";
import QRCode from "react-qr-code";
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Lock,
  LoaderCircle,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smartphone,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { T, useT } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CodeSlots } from "@/components/ui/code-slots";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";

export function TwoFactorSettings() {
  const t = useT();
  const { data: session, isPending } = authClient.useSession();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeStatus, setCodeStatus] = useState<"idle" | "error" | "success">("idle");
  const [uri, setUri] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [savedCodes, setSavedCodes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [isDisableOpen, setIsDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [disabling, setDisabling] = useState(false);
  const [disableError, setDisableError] = useState<string | null>(null);

  async function enable(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await authClient.twoFactor.enable({ password, method: "totp" });
      if (result.error) throw new Error(result.error.message);
      if (!result.data || !("totpURI" in result.data)) throw new Error("Authenticator setup could not start.");
      setUri(result.data.totpURI);
      setBackupCodes(result.data.backupCodes);
      setPassword("");
      setSavedCodes(false);
    } catch (failure) {
      setError(requestErrorMessage(failure, "Authenticator setup failed."));
    } finally {
      setBusy(false);
    }
  }

  async function verify(event?: FormEvent, directCode?: string) {
    if (event) event.preventDefault();
    const codeToVerify = (directCode ?? code).trim();
    if (busy || !savedCodes || codeToVerify.length < 6) return;
    setBusy(true);
    setError(null);
    try {
      const result = await authClient.twoFactor.verifyTotp({ code: codeToVerify, trustDevice: false });
      if (result.error) throw new Error(result.error.message);
      setCodeStatus("success");
      setTimeout(() => {
        setUri(null);
        setCode("");
        setBackupCodes([]);
        setCodeStatus("idle");
        toast.success(t("Two-factor authentication is enabled."));
      }, 400);
      await authClient.getSession({ query: { disableCookieCache: true } });
    } catch (failure) {
      setCodeStatus("error");
      const msg = requestErrorMessage(failure, "The code could not be verified.");
      toast.error(t(msg));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable(event: FormEvent) {
    event.preventDefault();
    if (disabling || !disablePassword) return;
    setDisabling(true);
    setDisableError(null);
    try {
      const result = await authClient.twoFactor.disable({ password: disablePassword });
      if (result.error) throw new Error(result.error.message);
      setIsDisableOpen(false);
      setDisablePassword("");
      setError(null);
      toast.success(t("Two-factor authentication has been removed."));
      await authClient.getSession({ query: { disableCookieCache: true } });
    } catch (failure) {
      const msg = requestErrorMessage(failure, "Unable to remove two-factor authentication.");
      setDisableError(msg);
      toast.error(t(msg));
    } finally {
      setDisabling(false);
    }
  }

  function handleCloseDisable() {
    if (disabling) return;
    setIsDisableOpen(false);
    setDisablePassword("");
    setDisableError(null);
  }

  const is2FaActive = Boolean(session?.user.twoFactorEnabled && !uri);

  return (
    <>
      <Card className="border-border/80 shadow-xs overflow-hidden">
      <CardHeader className="pb-3 border-b border-border/70 bg-card/60">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`grid size-10 place-items-center rounded-xl border ${
                is2FaActive
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "border-primary/20 bg-primary/10 text-primary"
              }`}
            >
              {is2FaActive ? (
                <ShieldCheck className="size-5" />
              ) : (
                <KeyRound className="size-5" />
              )}
            </div>
            <div>
              <CardTitle className="text-base font-bold text-foreground">
                <T source="Two-factor authentication" />
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                <T source="Enhance login defense with TOTP authenticator codes and emergency recovery keys." />
              </CardDescription>
            </div>
          </div>

          <div>
            {isPending ? (
              <Skeleton className="h-6 w-24 rounded-full" />
            ) : is2FaActive ? (
              <Badge className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold px-2.5 py-1 text-xs gap-1.5 shadow-2xs">
                <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <T source="Active & Protected" />
              </Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground text-xs gap-1">
                <ShieldAlert className="size-3 text-amber-500" />
                <T source="Not Configured" />
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive font-medium animate-in fade-in-50"
          >
            <AlertCircle className="size-4 shrink-0" />
            <span>{t(error)}</span>
          </div>
        )}

        {isPending ? (
          <div className="space-y-3 py-2">
            <Skeleton className="h-4 w-72 rounded" />
            <Skeleton className="h-9 w-40 rounded-xl" />
          </div>
        ) : is2FaActive ? (
          <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.03] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="grid size-9 place-items-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                  <ShieldCheck className="size-4.5" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-foreground">
                    <T source="Two-Factor Protection Enabled" />
                  </h4>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    <T source="Your authenticator protects password sign-ins. Keep your recovery codes in a safe place." />
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDisableError(null);
                  setDisablePassword("");
                  setIsDisableOpen(true);
                }}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/30 text-xs shrink-0 self-start sm:self-center gap-1.5"
              >
                <ShieldOff className="size-3.5" />
                <span><T source="Remove Two-Factor" /></span>
              </Button>
            </div>

            <div className="grid gap-2 sm:grid-cols-3 pt-2 text-[11px] text-muted-foreground border-t border-emerald-500/15">
              <div className="flex items-center gap-1.5">
                <Check className="size-3.5 text-emerald-500" />
                <span><T source="TOTP Time-based OTP" /></span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="size-3.5 text-emerald-500" />
                <span><T source="Device Isolation Active" /></span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="size-3.5 text-emerald-500" />
                <span><T source="Recovery Codes Stored" /></span>
              </div>
            </div>
          </div>
        ) : uri ? (
          <div className="space-y-5 animate-in fade-in-50 duration-200">
            {/* Step 1: Scan QR */}
            <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 space-y-3.5 shadow-2xs">
              <div className="flex items-center gap-2 pb-2 border-b border-border/60">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold">
                  1
                </span>
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  <T source="Scan Authenticator QR Code" />
                </span>
              </div>

              <p className="text-xs text-muted-foreground leading-relaxed">
                <T source="Scan this code with your authenticator app. It is generated locally on this page." />
              </p>

              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 pt-1">
                <div className="rounded-2xl border border-border bg-white p-3.5 shadow-sm shrink-0">
                  <QRCode value={uri} size={168} aria-label={t("Authenticator setup QR code")} />
                </div>

                <div className="space-y-3 w-full min-w-0">
                  <details className="group rounded-xl border border-border/80 bg-muted/30 p-3 text-xs transition-all">
                    <summary className="cursor-pointer font-semibold text-foreground flex items-center justify-between select-none">
                      <span><T source="Enter the setup key manually" /></span>
                      <Smartphone className="size-3.5 text-muted-foreground group-open:rotate-12 transition-transform" />
                    </summary>
                    <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between gap-2">
                      <code dir="ltr" className="font-mono text-xs text-foreground select-all break-all bg-card p-2 rounded-lg border border-border flex-1">
                        {new URL(uri).searchParams.get("secret")}
                      </code>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-8 shrink-0"
                        onClick={() => {
                          const secret = new URL(uri).searchParams.get("secret") ?? "";
                          void navigator.clipboard.writeText(secret);
                          setCopiedKey(true);
                          setTimeout(() => setCopiedKey(false), 2000);
                        }}
                        title={t("Copy setup key")}
                      >
                        {copiedKey ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                      </Button>
                    </div>
                  </details>
                </div>
              </div>
            </div>

            {/* Step 2: Save Recovery Codes */}
            <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 space-y-3.5 shadow-2xs">
              <div className="flex items-center gap-2 pb-2 border-b border-border/60">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold">
                  2
                </span>
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  <T source="Save Emergency Recovery Codes" />
                </span>
              </div>

              <p className="text-xs text-muted-foreground leading-relaxed">
                <T source="Save these recovery codes before continuing. Each code works once." />
              </p>

              <div className="rounded-xl border border-border/80 bg-muted/40 p-3.5">
                <ul dir="ltr" className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                  {backupCodes.map((value) => (
                    <li
                      key={value}
                      className="rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-center font-bold text-foreground shadow-2xs select-all"
                    >
                      {value}
                    </li>
                  ))}
                </ul>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={savedCodes}
                  onChange={(event) => setSavedCodes(event.target.checked)}
                  className="size-4 mt-0.5 rounded border-input accent-primary"
                />
                <span className="font-semibold leading-normal">
                  <T source="I saved my recovery codes securely." />
                </span>
              </label>
            </div>

            {/* Step 3: Enter Authenticator Code */}
            <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 space-y-3.5 shadow-2xs">
              <div className="flex items-center gap-2 pb-2 border-b border-border/60">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold">
                  3
                </span>
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  <T source="Confirm 6-Digit Authenticator Code" />
                </span>
              </div>

              <form onSubmit={verify} className="space-y-4 max-w-sm">
                <div className="space-y-2">
                  <label htmlFor="2fa-auth-code" className="text-xs font-semibold text-foreground">
                    <T source="Authenticator code" />
                  </label>
                  <div className="pt-1">
                    <CodeSlots
                      length={6}
                      value={code}
                      status={codeStatus}
                      disabled={busy || !savedCodes}
                      onChange={(val) => {
                        setCode(val);
                        if (codeStatus !== "idle") setCodeStatus("idle");
                        if (error) setError(null);
                      }}
                      onComplete={async (fullCode) => {
                        if (savedCodes) {
                          await verify(undefined, fullCode);
                        }
                      }}
                      slotSize={44}
                      gap={8}
                      radius={12}
                      bounce={0.2}
                      settle={0.3}
                      rise={8}
                      cascade={20}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <Button
                    type="submit"
                    disabled={busy || !savedCodes || code.length < 6}
                    className="h-9 px-5 text-xs font-semibold gap-1.5 shadow-xs"
                  >
                    {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                    <span><T source="Verify and enable" /></span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setUri(null);
                      setBackupCodes([]);
                      setCode("");
                      setSavedCodes(false);
                      setError(null);
                    }}
                    className="h-9 px-3 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <T source="Cancel setup" />
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : (
          <form onSubmit={enable} className="space-y-4 max-w-lg animate-in fade-in-50 duration-200">
            <div className="rounded-xl border border-border/70 bg-muted/30 p-3.5 flex items-start gap-3">
              <ShieldAlert className="size-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-xs text-muted-foreground leading-relaxed">
                <T source="Add an authenticator app and recovery codes to protect your account." />
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="two-factor-current-password" className="text-xs font-semibold text-foreground">
                <T source="Current password" />
              </label>
              <div className="relative">
                <Input
                  id="two-factor-current-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  placeholder="••••••••••••"
                  className="h-9.5 text-xs ps-8 rounded-xl"
                />
                <Lock className="size-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <Button
              type="submit"
              disabled={busy || !session || !password}
              className="h-9 px-4 text-xs font-semibold gap-1.5 shadow-xs"
            >
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}
              <span><T source="Set up authenticator" /></span>
            </Button>
          </form>
        )}
      </CardContent>
    </Card>

    <DialogRoot
      open={isDisableOpen}
      onOpenChange={(open) => {
        if (!open) handleCloseDisable();
      }}
    >
      <DialogContent plain className="max-w-md p-0 overflow-hidden rounded-2xl border border-border shadow-2xl bg-card">
        <form onSubmit={handleDisable}>
          <DialogHeader className="border-b border-border/70 p-5 bg-muted/20">
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-xl bg-destructive/10 text-destructive border border-destructive/20 shrink-0">
                <ShieldAlert className="size-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-foreground">
                  <T source="Remove Two-Factor Authentication" />
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  <T source="To remove two-factor protection from your account, confirm your current password." />
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <DialogBody className="p-5 space-y-4">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex items-start gap-3">
              <AlertCircle className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed font-medium">
                <T source="Warning: Disabling two-factor authentication significantly reduces your account security. Anyone with your password will be able to sign in." />
              </p>
            </div>

            {disableError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive font-medium"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{t(disableError)}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="disable-2fa-password" className="text-xs font-semibold text-foreground">
                <T source="Confirm your password" />
              </label>
              <div className="relative">
                <Input
                  id="disable-2fa-password"
                  type="password"
                  autoComplete="current-password"
                  value={disablePassword}
                  onChange={(event) => setDisablePassword(event.target.value)}
                  required
                  disabled={disabling}
                  placeholder="••••••••••••"
                  className="h-9.5 text-xs ps-8 rounded-xl"
                />
                <Lock className="size-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </DialogBody>

          <DialogFooter className="border-t border-border/70 p-4 bg-muted/20 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCloseDisable}
              disabled={disabling}
              className="h-9 px-4 text-xs"
            >
              <T source="Cancel" />
            </Button>
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              disabled={disabling || !disablePassword}
              className="h-9 px-4 text-xs font-semibold gap-1.5 shadow-xs"
            >
              {disabling ? <LoaderCircle className="size-3.5 animate-spin" /> : <ShieldOff className="size-3.5" />}
              <span><T source="Remove Two-Factor" /></span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </DialogRoot>
    </>
  );
}
