"use client";
import Link from "next/link";
import { useEffect, type KeyboardEvent, type RefObject } from "react";
import { ArrowUpRight, Building2, CalendarCheck, Compass, CreditCard, FileSpreadsheet, Layers, LayoutDashboard, LoaderCircle, PackageOpen, Search, ShieldAlert, Users, WalletCards } from "lucide-react";
import { hasPermission, pagePermission, searchKinds, searchPermissions, workspaceSearchPages, type SearchKind, type SearchResult } from "@fourth-piramida/access";
import { useAccess } from "@/components/access-provider";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { searchResultKey, useWorkspaceSearch } from "@/lib/use-workspace-search";
import { cn } from "@/lib/utils";

export type Kind = SearchKind;
export type { SearchResult };

export const CATEGORY_CONFIG: Record<Kind, { label: string; pluralLabel: string; icon: typeof CalendarCheck; color: string }> = {
  BOOKING: { label: "Booking", pluralLabel: "Bookings", icon: CalendarCheck, color: "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/25" },
  PRODUCT: { label: "Tour", pluralLabel: "Products", icon: PackageOpen, color: "text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/25" },
  PARTNER: { label: "Partner", pluralLabel: "Partners", icon: Building2, color: "text-blue-700 dark:text-blue-400 bg-blue-500/10 border-blue-500/25" },
  STATEMENT: { label: "Statement", pluralLabel: "Statements", icon: FileSpreadsheet, color: "text-indigo-700 dark:text-indigo-400 bg-indigo-500/10 border-indigo-500/25" },
  PAYMENT_REFERENCE: { label: "Payment", pluralLabel: "Payments", icon: CreditCard, color: "text-violet-700 dark:text-violet-400 bg-violet-500/10 border-violet-500/25" },
  LEDGER_ENTRY: { label: "Ledger entry", pluralLabel: "Ledger", icon: Layers, color: "text-purple-700 dark:text-purple-400 bg-purple-500/10 border-purple-500/25" },
  WALLET: { label: "Wallet", pluralLabel: "Wallets", icon: WalletCards, color: "text-teal-700 dark:text-teal-400 bg-teal-500/10 border-teal-500/25" },
  DISPUTE: { label: "Dispute", pluralLabel: "Disputes", icon: ShieldAlert, color: "text-rose-700 dark:text-rose-400 bg-rose-500/10 border-rose-500/25" },
  USER: { label: "User", pluralLabel: "Users", icon: Users, color: "text-sky-700 dark:text-sky-400 bg-sky-500/10 border-sky-500/25" },
  PAGE: { label: "Page", pluralLabel: "Pages", icon: LayoutDashboard, color: "text-slate-700 dark:text-slate-300 bg-slate-500/10 border-slate-500/25" },
};

export function highlightMatch(text: string, query: string) {
  const terms = [...new Set(query.trim().split(/\s+/).filter(Boolean))].sort((a,b) => b.length-a.length);
  if (!terms.length) return text;
  const escaped = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return text.split(new RegExp(`(${escaped})`, "gi")).map((part,index) => index % 2 ? <mark key={index} className="rounded-xs bg-amber-400/25 dark:bg-amber-400/35 text-foreground font-semibold px-0.5">{part}</mark> : part);
}

export function useSearchKinds(mode: "platform" | "partner") {
  const access = useAccess();
  return searchKinds.filter(kind => !(mode === "partner" && kind === "PARTNER") && (!access || (searchPermissions[kind] === "OWNER" ? access.owner : !searchPermissions[kind] || hasPermission(access, searchPermissions[kind]) || kind === "PAYMENT_REFERENCE" && hasPermission(access,"collections.view"))));
}

export function SearchCategories({ kinds, selected, onChange }: { kinds: readonly Kind[]; selected: Kind | "ALL"; onChange: (kind: Kind | "ALL") => void }) {
  const t = useT();
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto py-2 px-1 no-scrollbar scroll-smooth" aria-label={t("Search categories")}>
      {(["ALL", ...kinds] as const).map(kind => {
        const isAll = kind === "ALL";
        const isSelected = kind === selected;
        const config = !isAll ? CATEGORY_CONFIG[kind] : null;
        const Icon = config ? config.icon : null;
        return (
          <button
            type="button"
            key={kind}
            aria-pressed={isSelected}
            onClick={() => onChange(kind)}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-2 focus-visible:outline-ring",
              isSelected
                ? "bg-foreground text-background shadow-2xs font-semibold ring-1 ring-border/20"
                : "text-muted-foreground hover:bg-muted/80 hover:text-foreground"
            )}
          >
            {Icon && <Icon className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />}
            <T source={isAll ? "All" : CATEGORY_CONFIG[kind].pluralLabel} />
          </button>
        );
      })}
    </div>
  );
}

function getWorkspaceIcon(id: string) {
  switch (id) {
    case "overview": return LayoutDashboard;
    case "bookings": return CalendarCheck;
    case "products": return PackageOpen;
    case "pickups": return Compass;
    case "wallet":
    case "wallets": return WalletCards;
    case "finance": return Layers;
    case "statements": return FileSpreadsheet;
    case "partners":
    case "partner-groups": return Building2;
    case "disputes": return ShieldAlert;
    case "team": return Users;
    default: return LayoutDashboard;
  }
}

export function SearchShortcuts({ mode, onSelect }: { mode: "platform" | "partner"; onSelect?: () => void }) {
  const access = useAccess();
  const pages = workspaceSearchPages(mode === "partner").filter(page => {
    const permission = pagePermission(page.href);
    return !access || (permission === "OWNER" ? access.owner : !permission || hasPermission(access,permission));
  });

  return (
    <div className="space-y-4 p-2 sm:p-3">
      <div>
        <p className="mb-2.5 text-xs font-medium text-muted-foreground">
          <T source="Search records or jump to a workspace" />
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {pages.slice(0, 6).map(page => {
            const Icon = getWorkspaceIcon(page.id);
            return (
              <Link
                key={page.href}
                href={page.href}
                onClick={() => onSelect?.()}
                className="group flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/40 p-3 text-sm font-medium transition-all hover:border-amber-500/40 hover:bg-muted/40 hover:shadow-2xs focus-visible:outline-2 focus-visible:outline-ring"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border/70 bg-muted/40 text-muted-foreground group-hover:text-foreground">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <span className="truncate block font-semibold text-foreground group-hover:text-amber-600 dark:group-hover:text-amber-400">
                      <T source={page.title} />
                    </span>
                    <span className="truncate block text-xs font-normal text-muted-foreground">
                      <T source={page.subtitle} />
                    </span>
                  </div>
                </div>
                <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
              </Link>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <Search className="size-3 text-amber-500" aria-hidden="true" />
          <T source="Try searching for" />
        </p>
        <div className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
          <span className="rounded-md border bg-card/80 px-2 py-0.5 font-mono text-[11px]"><T source="FP-2026-104" /></span>
          <span className="rounded-md border bg-card/80 px-2 py-0.5 text-[11px]"><T source="Guest name" /></span>
          <span className="rounded-md border bg-card/80 px-2 py-0.5 text-[11px]"><T source="Hotel or room" /></span>
          <span className="rounded-md border bg-card/80 px-2 py-0.5 font-mono text-[11px]">+20 100...</span>
          <span className="rounded-md border bg-card/80 px-2 py-0.5 font-mono text-[11px]">24-10-2026</span>
          <span className="rounded-md border bg-card/80 px-2 py-0.5 font-mono text-[11px]"><T source="Tour code" /></span>
        </div>
      </div>
    </div>
  );
}

export function searchUrl(mode: "platform" | "partner", _query: string, kind: Kind | "ALL") {
  const params = new URLSearchParams({ ...(kind === "ALL" ? {} : { kind }) });
  return `${mode === "partner" ? "/partner/search" : "/search"}${params.size ? `?${params}` : ""}`;
}

export function searchKeyboard(event: KeyboardEvent<HTMLInputElement>, items: readonly SearchResult[], selected: number, select: (index: number) => void, navigate: (item: SearchResult) => void) {
  if (event.nativeEvent.isComposing) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    select(items.length ? (selected + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length : 0);
  } else if (event.key === "Enter" && items[selected]) {
    event.preventDefault();
    navigate(items[selected]);
  }
}

export function WorkspaceSearchResults({ search, query, mode, selected = -1, onFocus, onSelect, listId, containerRef }: { search: ReturnType<typeof useWorkspaceSearch>; query: string; mode: "platform" | "partner"; selected?: number; onFocus?: (index: number) => void; onSelect?: (item: SearchResult) => void; listId: string; containerRef?: RefObject<HTMLDivElement | null> }) {
  const t = useT();
  useEffect(() => {
    if (selected >= 0) document.getElementById(`${listId}-${selected}`)?.scrollIntoView({ block: "nearest" });
  }, [selected, listId]);

  return (
    <div ref={containerRef} className="min-h-0 overflow-y-auto p-2" onScroll={event => { const el=event.currentTarget; if (el.scrollHeight-el.scrollTop-el.clientHeight < 120) void search.loadMore(); }}>
      <p role="status" className="sr-only">{search.loading ? t("Searching records...") : t("{count} results loaded", { count: search.items.length })}</p>
      {search.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-destructive/5 p-4 text-sm text-destructive">
          <span>{t(search.error)}</span>
          <Button size="sm" variant="outline" onClick={search.retry}><T source="Try again" /></Button>
        </div>
      ) : null}
      {search.loading && !search.items.length ? (
        <div role="status" aria-label={t("Searching records...")} className="space-y-2 p-2">
          {[0, 1, 2].map(n => <Skeleton key={n} className="h-16 w-full rounded-xl" />)}
        </div>
      ) : !query.trim() ? (
        <SearchShortcuts mode={mode} onSelect={() => undefined} />
      ) : !search.error && search.items.length === 0 && !search.loading ? (
        <div className="p-10 text-center text-sm text-muted-foreground">
          <div className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl border border-dashed bg-muted/30">
            <Search aria-hidden="true" className="size-6 text-muted-foreground" />
          </div>
          <p className="font-semibold text-foreground text-base"><T source="No matches found" /></p>
          <p className="mt-1 text-xs max-w-sm mx-auto text-muted-foreground/80"><T source="Try a reference, guest, hotel, room, note, or date." /></p>
        </div>
      ) : null}
      <div role="listbox" id={listId} aria-label={t("Search results")} className="space-y-1">
        {search.items.map((item, index) => {
          const config = CATEGORY_CONFIG[item.kind];
          const Icon = config.icon;
          const isSelected = selected === index;
          return (
            <Link
              role="option"
              aria-selected={isSelected}
              id={`${listId}-${index}`}
              key={searchResultKey(item)}
              href={item.href}
              onMouseEnter={() => onFocus?.(index)}
              onClick={event => {
                if (onSelect) {
                  event.preventDefault();
                  onSelect(item);
                }
              }}
              className={cn(
                "group relative flex items-start gap-3 rounded-xl border px-3 py-3 transition-all focus-visible:outline-2 focus-visible:outline-ring",
                isSelected
                  ? "border-amber-500/40 bg-amber-500/10 shadow-2xs"
                  : "border-transparent hover:bg-muted/60"
              )}
            >
              <span className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border shadow-2xs", config.color)}>
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <h3 className={cn("break-words text-sm font-semibold text-foreground group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors", item.kind === "BOOKING" && "font-mono tracking-tight")}>
                    {highlightMatch(item.kind === "PAGE" ? t(item.title) : item.title, query)}
                  </h3>
                  <span className="rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    <T source={config.label} />
                  </span>
                </div>
                <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">
                  {highlightMatch(item.subtitle, query)}
                </p>
                {item.snippet && item.snippet !== item.subtitle && (
                  <div className="mt-1.5 rounded-lg border border-border/60 bg-muted/40 px-2.5 py-1 text-xs">
                    <p className="line-clamp-2 break-words text-xs leading-5 text-foreground/85">
                      {highlightMatch(item.snippet, query)}
                    </p>
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5 self-center sm:self-start mt-1">
                {isSelected ? (
                  <kbd className="hidden sm:inline-flex items-center rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground shadow-2xs">
                    ↵
                  </kbd>
                ) : null}
                <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:text-foreground" aria-hidden="true" />
              </div>
            </Link>
          );
        })}
      </div>
      {search.moreError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm text-destructive">
          <span>{t(search.moreError)}</span>
          <Button variant="outline" size="sm" onClick={search.retry}><T source="Try again" /></Button>
        </div>
      )}
      {search.nextCursor && !search.moreError && (
        <div className="flex justify-center p-3">
          <Button variant="outline" size="sm" aria-label={t("Load more records")} disabled={search.loadingMore} onClick={() => void search.loadMore()}>
            {search.loadingMore && <LoaderCircle className="size-4 animate-spin" />}
            <T source={search.loadingMore ? "Loading more results..." : "Load more records"} />
          </Button>
        </div>
      )}
    </div>
  );
}
