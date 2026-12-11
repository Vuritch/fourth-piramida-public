"use client";
import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";

import { useEffect, useState, type ReactNode } from "react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { smoothScrollToTop } from "@/components/ui/pagination";

type Props<Row extends { id: string }> = Readonly<{
  endpoint: string; renderItem: (row: Row) => ReactNode; itemsKey?: "items" | "history";
  validateRow?: (value: unknown) => value is Row; emptyMessage?: string;
  groupLabel?: (row: Row) => string;
}>;
function validRecordedRow(value: Record<string, unknown>, endpoint: string, itemsKey: string) {
  const record = (item: unknown) => item && typeof item === "object" && !Array.isArray(item);
  const date = itemsKey === "history" ? value["effectiveFrom"] : value["createdAt"];
  if (typeof date !== "string" || !Number.isFinite(Date.parse(date))) return false;
  if (endpoint.includes("exception-rules")) return Array.isArray(value["rules"]);
  if (itemsKey === "history") return typeof value["mode"] === "string" && typeof value["reason"] === "string" && (value["offsetDays"] === null || Number.isInteger(value["offsetDays"]));
  return typeof value["reason"] === "string" && record(value["before"]) && record(value["after"]) &&
    (!endpoint.includes("admin-corrections") || record(value["actor"]) && typeof (value["actor"] as Record<string, unknown>)["name"] === "string");
}
export function PagedHistory<Row extends { id: string }>(props: Props<Row>) {
  return <HistoryPages key={props.endpoint} {...props} />;
}
function HistoryPages<Row extends { id: string }>({ endpoint, renderItem, itemsKey = "items", validateRow, emptyMessage = "No history recorded.", groupLabel }: Props<Row>) {
  const t = useT();
  const [cursors, setCursors] = useState<(string | null)[]>([null]), [index, setIndex] = useState(0);
  const [rows, setRows] = useState<Row[]>([]), [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(true), [error, setError] = useState<string | null>(null), [retry, setRetry] = useState(0);
  const cursor = cursors[index] ?? null;
  useEffect(() => {
    const controller = new AbortController(); setBusy(true); setError(null); setRows([]); setNext(null);
    const url = new URL(endpoint, window.location.origin); url.searchParams.set("paged", "1");
    if (cursor) url.searchParams.set("cursor", cursor); else url.searchParams.delete("cursor");
    fetch(url, { signal: controller.signal }).then(response => readApiData<unknown>(response, "History could not be loaded.")).then(value => {
      const data = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
      const items = data?.[itemsKey], nextCursor = data?.["nextCursor"];
      if (!Array.isArray(items) || items.length > 100 || !items.every(row => row && typeof row === "object" && typeof row.id === "string" && (validateRow ? validateRow(row) : validRecordedRow(row, endpoint, itemsKey))) ||
        !(nextCursor === null || typeof nextCursor === "string" && nextCursor.length > 0 && nextCursor.length <= 4000) || new Set(items.map(row => row.id)).size !== items.length)
        throw new Error("The service returned invalid history. Retry before continuing.");
      if (!controller.signal.aborted) { setRows(items as Row[]); setNext(nextCursor as string | null); }
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(requestErrorMessage(cause, "History could not be loaded.")); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [endpoint, cursor, itemsKey, retry, validateRow]);
  return <div className="min-w-0 space-y-3" aria-busy={busy}>
    {error ? <div role="alert"><p>{t(error)}</p><Button type="button" disabled={busy} onClick={() => setRetry((value) => value + 1)}><T source="Retry" /></Button></div> :
      busy ? <p role="status" className="text-sm text-muted-foreground"><T source="Loading history…" /></p> : rows.length ? rows.map((row, index) => <div key={row.id} className="min-w-0">
        {groupLabel && (index === 0 || groupLabel(row) !== groupLabel(rows[index - 1]!)) && <h3 className="mb-3 mt-5 text-xs font-semibold text-muted-foreground first:mt-0">{groupLabel(row)}</h3>}
        {renderItem(row)}</div>) : <p role="status" className="text-sm text-muted-foreground py-1">{t(emptyMessage)}</p>}
    {(index > 0 || Boolean(next)) && (
      <nav className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/90 backdrop-blur-sm px-4 py-3 shadow-2xs transition-all" aria-label={t("History pages")}>
        <div className="flex items-center gap-2">
          <span className="size-1.5 shrink-0 rounded-full bg-primary/70 animate-pulse" aria-hidden="true" />
          <span className="text-xs font-semibold text-muted-foreground tabular-nums"><T source="Page {number}" values={{ number: index + 1 }} /></span>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy || index === 0} onClick={() => { smoothScrollToTop(); setIndex((value) => value - 1); }} className="h-9 min-w-24 gap-1.5 rounded-xl border-border/80 bg-background/80 text-foreground hover:bg-muted text-xs font-semibold shadow-2xs transition-all active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"><ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" /><T source="Previous" /></Button>
          <Button type="button" size="sm" variant="outline" disabled={busy || !next || Boolean(error)} onClick={() => {
            smoothScrollToTop(); setCursors((values) => [...values.slice(0, index + 1), next]); setIndex((value) => value + 1);
          }} className="h-9 min-w-24 gap-1.5 rounded-xl border-border/80 bg-background/80 text-foreground hover:bg-muted text-xs font-semibold shadow-2xs transition-all active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"><T source="Next" /><ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" /></Button>
        </div>
      </nav>
    )}
  </div>;
}
