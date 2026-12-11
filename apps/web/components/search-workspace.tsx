"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { searchKinds } from "@fourth-piramida/access";
import { useAccess } from "@/components/access-provider";
import { Badge } from "@/components/ui/badge";
import { T, useT } from "@/components/localization-provider";
import { PageHeader } from "@/components/page-header";
import { SearchCategories, WorkspaceSearchResults, searchKeyboard, searchUrl, useSearchKinds, type Kind } from "@/components/workspace-search-results";
import { useWorkspaceSearch } from "@/lib/use-workspace-search";
import { consumeSearchHandoff } from "@/lib/search-handoff";
export { CATEGORY_CONFIG, highlightMatch, type Kind, type SearchResult } from "@/components/workspace-search-results";

export function SearchWorkspace({ mode, initialQuery="", initialKind="ALL" }: Readonly<{ mode: "platform" | "partner"; initialQuery?: string; initialKind?: string }>) {
  const t=useT(), router=useRouter(), listId=useId(), input=useRef<HTMLInputElement>(null);
  const access = useAccess();
  const isAssignedOnly = access?.bookingScope === "ASSIGNED";
  const [query,setQuery]=useState(initialQuery.slice(0,100)), [category,setCategory]=useState<Kind | "ALL">(searchKinds.includes(initialKind as Kind) ? initialKind as Kind : "ALL"), [selected,setSelected]=useState(0);
  const kinds=useSearchKinds(mode), search=useWorkspaceSearch(mode,query,category);
  const initialHandoff=useRef<ReturnType<typeof consumeSearchHandoff> | undefined>(undefined);
  useEffect(() => {if(initialHandoff.current===undefined)initialHandoff.current=consumeSearchHandoff(mode);const handoff=initialHandoff.current;setQuery(handoff?.query ?? initialQuery.slice(0,100));setCategory(handoff?.kind ?? (searchKinds.includes(initialKind as Kind) ? initialKind as Kind : "ALL"));setSelected(0);},[mode,initialQuery,initialKind]);
  useEffect(() => {const href=searchUrl(mode,"",category);if(location.pathname===href.split("?")[0])history.replaceState(null,"",href);},[mode,category]);
  return <div className="mx-auto w-full max-w-5xl space-y-5">
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <PageHeader title={t("Search")} description={t("Search your workspace by reference, guest, hotel, note, or date.")} />
      {isAssignedOnly && (
        <div className="shrink-0">
          <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-200 font-semibold px-2.5 py-1">
            <T source="Scoped to Assigned Bookings" />
          </Badge>
        </div>
      )}
    </div>
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex items-center gap-3 border-b px-4 py-3 sm:px-5">
        <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input ref={input} type="search" maxLength={100} value={query} role="combobox" aria-expanded={Boolean(query.trim())} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={search.items[selected] ? `${listId}-${selected}` : undefined} aria-label={t("Search records")} placeholder={t("Search by reference, guest, hotel, note, or date...")} onChange={event=>{setQuery(event.target.value);setSelected(0);}} onKeyDown={event=>searchKeyboard(event,search.items,selected,setSelected,item=>router.push(item.href))} className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/70 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden" />
        {search.loading && Boolean(query.trim()) && search.items.length > 0 && <span className="size-4 animate-spin rounded-full border-2 border-amber-500 border-t-transparent shrink-0" aria-hidden="true" />}
        {query && <button type="button" aria-label={t("Clear query")} onClick={()=>{setQuery("");setSelected(0);input.current?.focus();}} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"><X className="size-4" /></button>}
      </div>
      {search.loading && search.items.length > 0 && <div className="h-0.5 w-full bg-muted/40 overflow-hidden shrink-0"><div className="h-full bg-amber-500 animate-pulse w-full" /></div>}
      <div className="border-b px-3">
        <SearchCategories kinds={search.availableKinds ?? kinds} selected={category} onChange={value=>{setCategory(value);setSelected(0);}} />
      </div>
      <WorkspaceSearchResults search={search} query={query} mode={mode} selected={selected} onFocus={setSelected} listId={listId} />
    </section>
    <p className="text-xs text-muted-foreground">
      {isAssignedOnly ? (
        <T source="Your role is scoped to assigned bookings only. Search results display only records explicitly assigned to your account." />
      ) : (
        <T source="Only records available to your workspace and role are shown." />
      )}
    </p>
  </div>;
}
