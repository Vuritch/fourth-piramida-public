"use client";

import { useEffect, useRef, useState } from "react";
import { fetchApiResponse as fetch, requestErrorMessage } from "@/lib/api-fetch";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { localizedCode } from "@/components/localized-code";
import { FormAlert } from "@/components/ui/form-alert";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";

type Entry = { id: string; type: string; signedAmount: string; currencyCode: string; memo: string | null; booking: { officialReference: string | null } | null };

export function WalletFinanceEntrySelect({ base, name, label, recoverable = false }: { base: string; name: string; label: string; recoverable?: boolean }) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  const kind = name === "targetId" ? "debt" : recoverable ? "recoverable" : "credit";
  const url = `${base}/finance-entries?kind=${kind}&search=${encodeURIComponent(search.trim())}`;
  useEffect(() => {
    const current = ++generation.current;
    const abort = new AbortController();
    setBusy(true);
    const timer = setTimeout(() => {
      void fetch(url, { signal: abort.signal }).then(async response => {
        const p = await response.json();
        if (!response.ok) throw new Error(p.message ?? t("Finance entries could not be loaded."));
        if (current === generation.current) { setItems(p.data.items); setCursor(p.data.nextCursor); setError(""); }
      }).catch(e => { if (e.name !== "AbortError" && current === generation.current) setError(requestErrorMessage(e,t("Finance entries could not be loaded."))); })
        .finally(() => { if (current === generation.current) setBusy(false); });
    }, 250);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [url, retry, t]);
  const options = selected && !items.some(item => item.id === selected.id) ? [selected,...items] : items;
  return <div className="space-y-2 sm:col-span-2 text-xs">
    <label className="block font-semibold" htmlFor={`wallet-${name}`}>{t(label)}</label>
    <SearchInput aria-label={t("Search Finance entries")} value={search} maxLength={100} onValueChange={setSearch} placeholder={t("Search by booking reference, note, or entry ID")} className="h-9 w-full rounded-xl border bg-background px-3" />
    <Select id={`wallet-${name}`} name={name} required value={selected?.id ?? ""} onChange={e => setSelected(options.find(item => item.id === e.target.value) ?? null)} className="h-10 w-full rounded-xl border bg-background px-3">
      <option value="">{busy ? t("Loading…") : t("Choose an identified Finance entry")}</option>
      {options.map(item => <option key={item.id} value={item.id}>{item.signedAmount} {item.currencyCode} · {item.booking?.officialReference ?? localizedCode(item.type,t)} · {item.memo?.slice(0,65) ?? item.id}</option>)}
    </Select>
    {!busy && !options.length && !error && <p className="text-muted-foreground"><T source="No matching Finance entries. Check the Finance ledger or change the search." /></p>}
    {error && <FormAlert variant="error" message={error} action={{label:<T source="Retry" />,onClick:()=>setRetry(v=>v+1)}} />}
    {cursor && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={async () => {
      const current=generation.current; setBusy(true);
      try { const response=await fetch(`${url}&cursor=${cursor}`); const p=await response.json(); if(!response.ok)throw Error(p.message); if(current===generation.current){setItems(old=>[...old,...p.data.items]);setCursor(p.data.nextCursor);setError("");} }
      catch(e){if(current===generation.current)setError(requestErrorMessage(e,t("Finance entries could not be loaded.")));}
      finally{if(current===generation.current)setBusy(false);}
    }}><T source="Load more entries" /></Button>}
  </div>;
}
