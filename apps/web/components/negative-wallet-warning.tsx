"use client";
import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { T } from "./localization-provider";

export function NegativeWalletWarning({ mode, partnerId, active }: { mode: "platform" | "partner"; partnerId?: string; active?: boolean }) {
  const [warning, setWarning] = useState(false);
  useEffect(() => {
    if (active !== undefined || mode === "platform" && !partnerId) return;
    let alive = true; const abort = new AbortController();
    const load = () => fetch(`/api/${mode === "platform" ? "platform" : "partner"}/wallet/accounts/${partnerId || "self"}/booking-context`, { signal: abort.signal, cache: "no-store" })
      .then(readApiData<{ warningActive?: boolean }>).then(data => { if (alive) setWarning(data.warningActive === true); }).catch(() => {});
    setWarning(false); void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); },15000);
    for (const name of ["wallet:updated","finance:updated","partner:updated","focus"]) window.addEventListener(name,load);
    return () => { alive=false; abort.abort(); clearInterval(timer); for (const name of ["wallet:updated","finance:updated","partner:updated","focus"]) window.removeEventListener(name,load); };
  }, [mode,partnerId,active]);
  if (!(active ?? warning)) return null;
  return <aside role="alert" data-negative-wallet-warning className="fp-red-glow sticky top-16 sm:top-[4.5rem] z-30 flex items-start gap-3 rounded-xl border-2 border-rose-400 bg-rose-50 p-4 text-rose-950 shadow-md dark:border-rose-600 dark:bg-rose-950 dark:text-rose-100">
    <AlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0 text-rose-600 motion-safe:animate-pulse" />
    <div className="space-y-1"><p className="text-sm font-bold"><T source="Negative Wallet Balance" /></p><p className="text-xs leading-relaxed"><T source="Your wallet balance is below zero. Please top up your Wallet to settle the outstanding balance. You can continue submitting bookings; monthly billing still applies." /></p></div>
  </aside>;
}
