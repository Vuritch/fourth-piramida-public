"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Mail, LoaderCircle, ShieldCheck } from "lucide-react";
import { requestErrorMessage, apiFetch } from "@/lib/api-fetch";
import { T, useT, useLocalization } from "@/components/localization-provider";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
type Invitation = { name: string; email: string; roleName: string; accessExpiresAt: string | null; bookingScope: string };
const malformedInvitation = "This invitation is invalid, expired, or already used.";
export function StaffInvitationForm({ token }: { token: string }) {
  const { locale: interfaceLocale } = useLocalization();
  const validTokenLength = token.length >= 32 && token.length <= 100;
  const t = useT(), [invitation, setInvitation] = useState<Invitation | null>(null), [password, setPassword] = useState(""), [repeat, setRepeat] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), [done, setDone] = useState(false), [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!validTokenLength) return;
    const controller = new AbortController();
    setError("");
    void apiFetch<Invitation>(`/api/staff-invitations?token=${encodeURIComponent(token)}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setInvitation(value); })
      .catch(error => { if (!controller.signal.aborted) setError(requestErrorMessage(error, "Invitation unavailable.")); });
    return () => controller.abort();
  }, [token, retry, validTokenLength]);
  async function submit(event: FormEvent) { event.preventDefault(); setError(""); if (password !== repeat) { setError("Passwords do not match."); return; } setBusy(true); try { await apiFetch("/api/staff-invitations/accept", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, password }) }); setDone(true); setPassword(""); setRepeat(""); } catch(e) { setError(requestErrorMessage(e, "Unable to accept invitation.")); } finally { setBusy(false); } }
  return <main className="mx-auto flex min-h-[80vh] max-w-lg items-center p-5"><section className="w-full rounded-2xl border bg-card p-6 shadow-sm"><Mail className="mb-4 size-9 text-primary" /><h1 className="text-2xl font-bold"><T source="Join your team" /></h1>{!validTokenLength ? <p role="alert" className="mt-5 text-sm text-destructive"><T source="This invitation is invalid, expired, or already used." /></p> : done ? <div className="mt-6 space-y-4" role="status"><ShieldCheck className="size-8 text-emerald-600" /><p><T source="Your account is ready. Verify your email, then sign in with your password." /></p><Button asChild><Link href="/login"><T source="Sign in" /></Link></Button></div> : invitation ? <form className="mt-5 space-y-4" onSubmit={event => void submit(event)}><p className="text-sm">{invitation.name} · {invitation.email}</p><p className="rounded-xl bg-muted p-3 text-sm"><T source="Your role" />: <strong>{invitation.roleName}</strong>{invitation.bookingScope === "ASSIGNED" && <span className="mt-1 block text-xs"><T source="Assigned bookings only" /></span>}</p>{invitation.accessExpiresAt && <p className="text-xs text-muted-foreground"><T source="Access expires" />: {uiDateTimeFormat(interfaceLocale === "und" ? "en" : interfaceLocale, { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" }).format(new Date(invitation.accessExpiresAt))} <T source="(Africa/Cairo)" /></p>}<label className="block space-y-1 text-sm"><span><T source="Password" /></span><Input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} /></label><label className="block space-y-1 text-sm"><span><T source="Confirm password" /></span><Input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={repeat} onChange={e => setRepeat(e.target.value)} /></label>{error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}<Button className="w-full" disabled={busy}>{busy && <LoaderCircle className="size-4 animate-spin" />}<T source="Accept invitation" /></Button></form> : error ? <div className="mt-5 space-y-4"><p role="alert" className="text-sm text-destructive">{t(error)}</p><Button variant="outline" onClick={() => setRetry(n => n + 1)}><T source="Retry" /></Button></div> : <div className="mt-5 space-y-4" aria-label={t("Loading invitation…")} role="status">
    <Skeleton className="h-4 w-48 rounded-md" />
    <Skeleton className="h-16 w-full rounded-xl" />
    <div className="space-y-1.5">
      <Skeleton className="h-3.5 w-20 rounded-md" />
      <Skeleton className="h-10 w-full rounded-xl" />
    </div>
    <div className="space-y-1.5">
      <Skeleton className="h-3.5 w-28 rounded-md" />
      <Skeleton className="h-10 w-full rounded-xl" />
    </div>
    <Skeleton className="h-10 w-full rounded-xl" />
  </div>}</section></main>;
}
