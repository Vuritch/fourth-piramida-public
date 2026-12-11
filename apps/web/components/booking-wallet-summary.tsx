"use client";
import { useCan } from "@/components/access-provider";
import Link from "next/link";
import { useEffect, useState } from "react";
import { WalletCards } from "lucide-react";
import { fetchApiResponse as fetch } from "@/lib/api-fetch";
import { T, useT } from "@/components/localization-provider";

export function BookingWalletSummary({ base, bookingId, refreshKey }: { base: string; bookingId: string; refreshKey: string | number }) {
  const canWallet = useCan("wallet.view");
  const t = useT(), [item, setItem] = useState<{ partnerCompanyId: string; source: string; capturedUsd: string; refundedUsd: string; appliedUsd: string; reserved: string } | null>(null), [failed, setFailed] = useState(false), [retry, setRetry] = useState(0);
  useEffect(() => { const abort = new AbortController(); setFailed(false); void fetch(`${base.replace(/\/bookings$/, "/wallet")}/funding/${bookingId}`, { signal: abort.signal }).then(async r => { const p = await r.json(); if (!r.ok) throw Error(); setItem(p.data); }).catch(e => { if (e.name !== "AbortError") setFailed(true); }); return () => abort.abort(); }, [base, bookingId, refreshKey, retry]);
  if (failed) return <button type="button" className="rounded-xl border p-3 text-start text-xs text-muted-foreground" onClick={() => setRetry(n => n + 1)}><T source="Wallet funding could not be loaded. Click to retry." /></button>;
  if (!item || item.source !== "WALLET") return null;
  const retained = (Number(item.capturedUsd) - Number(item.refundedUsd) - Number(item.appliedUsd)).toFixed(2);
  return <section className="rounded-xl border bg-card p-4"><div className="flex items-center justify-between gap-3"><h3 className="flex items-center gap-2 text-sm font-semibold"><WalletCards className="size-4" /><T source="Wallet booking payment" /></h3>{canWallet && <Link className="text-xs font-medium underline" href={base.includes("/platform/") ? `/wallets?partnerId=${item.partnerCompanyId}` : "/partner/wallet"}><T source="View Wallet" /></Link>}</div><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">{[["Reserved", item.reserved], ["Paid from Wallet", item.capturedUsd], ["Restored to Wallet", item.refundedUsd], ["Awaiting settlement", retained]].map(([label, value]) => <div key={label}><p className="text-[11px] text-muted-foreground">{t(label!)}</p><p className="mt-1 text-sm font-semibold tabular-nums">{value} <T source="USD" /></p></div>)}</div><p className="mt-3 text-xs text-muted-foreground"><T source="Wallet booking funding and guest collections are tracked separately. Only reconciled collections restore wallet funds." /></p></section>;
}
