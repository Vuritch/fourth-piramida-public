"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import { requestErrorMessage, apiFetch } from "@/lib/api-fetch";
import { T, useT } from "@/components/localization-provider";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function StaffAccountSetup() {
  const t = useT(), [current, setCurrent] = useState(""), [password, setPassword] = useState(""), [repeat, setRepeat] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); if (password !== repeat) { setError("Passwords do not match."); return; } setBusy(true);
    try { await apiFetch("/api/staff-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ currentPassword: current, newPassword: password }) }); setCurrent(""); setPassword(""); setRepeat(""); setDone(true); } catch(e) { setError(requestErrorMessage(e, "Unable to change password.")); } finally { setBusy(false); }
  }
  return <main className="mx-auto flex min-h-[80vh] max-w-lg items-center p-5"><section className="w-full rounded-2xl border bg-card p-6 shadow-sm"><KeyRound className="mb-4 size-9 text-primary" /><h1 className="text-2xl font-bold"><T source="Set your own password" /></h1><p className="mt-2 text-sm text-muted-foreground"><T source="Replace your temporary password before opening your workspace." /></p>{done ? <div className="mt-6 space-y-4" role="status"><ShieldCheck className="size-8 text-emerald-600" /><p><T source="Your password was changed. Sign in with your new password." /></p><Button asChild><Link href="/login"><T source="Sign in" /></Link></Button></div> : <form className="mt-6 space-y-4" onSubmit={event => void submit(event)}><label className="block space-y-1 text-sm"><span><T source="Temporary password" /></span><Input type="password" autoComplete="current-password" required value={current} onChange={e => setCurrent(e.target.value)} /></label><label className="block space-y-1 text-sm"><span><T source="New password" /></span><Input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)} /></label><label className="block space-y-1 text-sm"><span><T source="Confirm new password" /></span><Input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={repeat} onChange={e => setRepeat(e.target.value)} /></label>{error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}<Button className="w-full" disabled={busy}>{busy && <LoaderCircle className="size-4 animate-spin" />}<T source="Save password" /></Button></form>}</section></main>;
}
