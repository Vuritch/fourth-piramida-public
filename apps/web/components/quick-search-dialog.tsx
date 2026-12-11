"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Search, X } from "lucide-react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogRoot, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { SearchCategories, SearchShortcuts, WorkspaceSearchResults, searchKeyboard, searchUrl, useSearchKinds, type Kind } from "@/components/workspace-search-results";
import { useWorkspaceSearch } from "@/lib/use-workspace-search";
import { safeApplicationLink } from "@/lib/safe-navigation";
import { handoffSearch } from "@/lib/search-handoff";
import { cn } from "@/lib/utils";

export function openQuickSearch(category?: Kind) { window.dispatchEvent(new CustomEvent("open-quick-search", { detail: { category } })); }
export function DesktopNavbarSearchBar({ mode = "platform", placeholder, className }: { mode?: "platform" | "partner"; placeholder?: string; className?: string }) {
  const t = useT();
  const [shortcut,setShortcut] = useState("Ctrl K");
  useEffect(() => { if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘ K"); },[]);
  return <button data-workspace-search-trigger type="button" onClick={() => openQuickSearch()} aria-label={t("Search workspace")} className={cn("flex h-11 w-full min-w-0 items-center gap-2.5 rounded-xl border border-border/80 bg-card/60 px-3.5 text-start text-sm text-muted-foreground shadow-2xs transition-colors hover:border-amber-500/40 hover:bg-card focus-visible:outline-2 focus-visible:outline-ring",className)}><Search className="size-4 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 truncate text-xs">{placeholder ?? t(mode === "platform" ? "Search bookings, tours, partners, finances..." : "Search bookings, catalog, statements, tickets...")}</span><kbd className="shrink-0 rounded-md border bg-muted/50 px-1.5 py-0.5 text-[10px]">{shortcut}</kbd></button>;
}
export function MobileNavbarSearchButton({ className }: { className?: string }) { const t=useT(); return <Button type="button" variant="outline" size="icon" data-workspace-search-trigger className={cn("size-10 rounded-xl",className)} aria-label={t("Open search")} onClick={() => openQuickSearch()}><Search className="size-4" /></Button>; }
export function MobileDrawerSearchBar({ onSearch, className }: { onSearch?: () => void; className?: string }) { const t=useT(); return <button type="button" onClick={() => { onSearch?.(); openQuickSearch(); }} className={cn("flex h-11 w-full items-center gap-2 rounded-xl border px-3 text-sm text-muted-foreground", className)}><Search className="size-4" /><span>{t("Search workspace...")}</span></button>; }
export type QuickSearchDialogProps = Readonly<{ mode: "platform" | "partner"; trigger?: "none" | "desktop" | "mobile" | "both" }>;
export function QuickSearchDialog({ mode, trigger="none" }: QuickSearchDialogProps) {
  const t=useT(), router=useRouter(), listId=useId();
  const input=useRef<HTMLInputElement>(null);
  const returnFocus=useRef<HTMLElement | null>(null);
  const [isOpen,setIsOpen]=useState(false), [query,setQuery]=useState(""), [category,setCategory]=useState<Kind | "ALL">("ALL"), [selected,setSelected]=useState(0);
  const kinds=useSearchKinds(mode);
  const search=useWorkspaceSearch(mode,query,category,isOpen);
  const open = (kind?: Kind) => { if (!isOpen) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setQuery(""); setCategory(kind ?? "ALL"); setSelected(0); setIsOpen(true); };
  useEffect(() => {
    const key=(event: KeyboardEvent) => { if((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); if(isOpen)setIsOpen(false);else open(); } };
    const custom=(event: Event) => open((event as CustomEvent<{category?:Kind}>).detail?.category);
    window.addEventListener("keydown",key); window.addEventListener("open-quick-search",custom);
    return () => { window.removeEventListener("keydown",key); window.removeEventListener("open-quick-search",custom); };
  },[isOpen]);
  const navigate=(item:{href:string}) => { const href=safeApplicationLink(item.href); if(href){setIsOpen(false);router.push(href);} };
  return <>{(trigger === "desktop" || trigger === "both") && <DesktopNavbarSearchBar mode={mode} className="hidden md:flex" />}{(trigger === "mobile" || trigger === "both") && <MobileNavbarSearchButton className="md:hidden" />}
    <DialogRoot open={isOpen} onOpenChange={value => { if(value)open();else setIsOpen(false); }}><DialogContent plain showClose={false} onCloseAutoFocus={event => { event.preventDefault(); const target = returnFocus.current?.isConnected ? returnFocus.current : Array.from(document.querySelectorAll<HTMLElement>("[data-workspace-search-trigger]")).find(element => element.getClientRects().length > 0); target?.focus(); }} onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); }} className="top-[8vh] max-w-3xl -translate-y-0 rounded-2xl border-border bg-card shadow-2xl">
      <DialogTitle className="sr-only"><T source="Search workspace" /></DialogTitle><DialogDescription className="sr-only"><T source="Search records or jump to a workspace" /></DialogDescription>
      <div className="flex shrink-0 items-center gap-3 border-b p-4 sm:px-5">
        <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input ref={input} type="search" value={query} maxLength={100} role="combobox" aria-expanded={Boolean(query.trim())} aria-controls={listId} aria-activedescendant={search.items[selected] ? `${listId}-${selected}` : undefined} aria-autocomplete="list" aria-label={t("Search workspace")} placeholder={t("Search by reference, guest, hotel, note, or date...")} onChange={event => {setQuery(event.target.value);setSelected(0);}} onKeyDown={event => { searchKeyboard(event,search.items,selected,setSelected,navigate); if(event.key === "Enter" && !event.nativeEvent.isComposing && !search.items.length && query.trim() && !search.loading){handoffSearch(mode,query,category);navigate({href:searchUrl(mode,query,category)});} }} className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/70 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden" />
        {search.loading && Boolean(query.trim()) && search.items.length > 0 && <span className="size-4 animate-spin rounded-full border-2 border-amber-500 border-t-transparent shrink-0" aria-hidden="true" />}
        {query && <button type="button" aria-label={t("Clear query")} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors" onClick={() => {setQuery("");setSelected(0);input.current?.focus();}}><X className="size-4" /></button>}
        <button type="button" aria-label={t("Close search")} onClick={() => setIsOpen(false)} className="rounded-lg border border-border/70 bg-muted/40 px-2 py-1 text-xs font-mono text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"><T source="ESC" /></button>
      </div>
      {search.loading && search.items.length > 0 && <div className="h-0.5 w-full bg-muted/40 overflow-hidden shrink-0"><div className="h-full bg-amber-500 animate-pulse w-full" /></div>}
      <div className="shrink-0 border-b px-3">
        <SearchCategories kinds={search.availableKinds ?? kinds} selected={category} onChange={value => {setCategory(value);setSelected(0);input.current?.focus();}} />
      </div>
      {!query.trim() ? <div className="min-h-0 overflow-y-auto p-3"><SearchShortcuts mode={mode} onSelect={() => setIsOpen(false)} /></div> : <WorkspaceSearchResults search={search} query={query} mode={mode} selected={selected} onFocus={setSelected} onSelect={navigate} listId={listId} />}
      <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-muted/20 px-5 py-3">
        <span className="hidden text-xs text-muted-foreground sm:inline-flex items-center gap-2">
          <span>↑↓ <T source="to navigate" /></span>
          <span className="opacity-40">·</span>
          <span>↵ <T source="to select" /></span>
        </span>
        <Button asChild size="sm" className="fp-primary-action ms-auto font-medium shadow-xs">
          <Link href={searchUrl(mode,query,category)} onClick={() => { handoffSearch(mode,query,category); setIsOpen(false); }}>
            <T source="Full Search Workspace" /><ArrowRight className="size-3.5 rtl:rotate-180" />
          </Link>
        </Button>
      </div>
    </DialogContent></DialogRoot>
  </>;
}
