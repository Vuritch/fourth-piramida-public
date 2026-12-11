"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Clock,
  Compass,
  LayoutGrid,
  Link2,
  List,
  MapPin,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { PublicFooter, PublicHeader } from "@/components/public-site";
import { PublicTripDialogController, type PublicTripDialogHandle } from "@/components/public-trip-dialog";
import {
  formatRate,
  signInHref,
  TripCover,
  tripUrl,
} from "@/components/public-trip-details";
import { TiltCard } from "@/components/mouse-spotlight";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { PublicTripResultsSkeleton } from "@/components/ui/public-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTourHours } from "@/lib/tour-hours";
import { cn } from "@/lib/utils";
import { usePublicCatalog } from "@/lib/use-public-catalog";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import type { PublicCatalogPage, PublicTrip } from "@/lib/public-catalog";

const DURATIONS = [
  { value: "UP_TO_2H", label: "Up to 2 h" },
  { value: "2_TO_4H", label: "2–4 h" },
  { value: "4H_PLUS", label: "4 h or more" },
] as const;

const SORTS = [
  { value: "RECOMMENDED", label: "Recommended" },
  { value: "PRICE_ASC", label: "Price: low to high" },
  { value: "PRICE_DESC", label: "Price: high to low" },
  { value: "DURATION_ASC", label: "Shortest first" },
  { value: "NAME_ASC", label: "Name A–Z" },
] as const;

const PRICE_PATTERN = /^\d{1,7}(\.\d{1,2})?$/;

export function PublicTripsCatalog({ initialPage, initialFilters, initialTripCode, errorMessage }: Readonly<{
  initialPage: PublicCatalogPage;
  initialFilters: { query: string; category: string; city: string };
  initialTripCode: string;
  errorMessage: string | null;
}>) {
  const t = useT();
  const { locale } = useLocalization();

  const [search, setSearch] = useState(initialFilters.query);
  const [category, setCategory] = useState(initialFilters.category);
  const [city, setCity] = useState(initialFilters.city);
  const [duration, setDuration] = useState("");
  const [sort, setSort] = useState("RECOMMENDED");
  const [minPriceInput, setMinPriceInput] = useState("");
  const [maxPriceInput, setMaxPriceInput] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterPanelId = useId();
  const [view, setView] = useState<"grid" | "list">("grid");
  const tripDialog = useRef<PublicTripDialogHandle>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const { data: session } = authClient.useSession();

  const role = (session?.user as { role?: string } | undefined)?.role;
  const isPartner = ["PARTNER_ADMIN", "PARTNER_STAFF"].includes(role ?? "");
  const isPlatformAdmin = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(role ?? "");

  function openTripDetails(event: React.MouseEvent<HTMLAnchorElement>, trip: PublicTrip) {
    if (!tripDialog.current || event.defaultPrevented || event.button !== 0 || event.metaKey ||
      event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    tripDialog.current.open(trip, event.currentTarget);
  }

  function copyTripLink(trip: PublicTrip) {
    const url = typeof window !== "undefined"
      ? `${window.location.origin}${tripUrl(trip)}`
      : tripUrl(trip);
    if (typeof navigator?.clipboard?.writeText === "function") {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    setCopiedCode(trip.code);
    window.setTimeout(() => setCopiedCode(null), 2500);
  }

  const searchTerm = search.trim().slice(0, 200).toLowerCase();
  const debouncedSearch = useDebouncedValue(searchTerm, 180);
  const debouncedMin = useDebouncedValue(minPriceInput.trim(), 180);
  const debouncedMax = useDebouncedValue(maxPriceInput.trim(), 180);
  const query = searchTerm ? debouncedSearch : "";
  const min = minPriceInput.trim() && PRICE_PATTERN.test(debouncedMin) ? Number(debouncedMin) : null;
  const max = maxPriceInput.trim() && PRICE_PATTERN.test(debouncedMax) ? Number(debouncedMax) : null;
  const pagination = useCursorPagination(JSON.stringify([query, category, city, duration, min, max, sort]), 12);
  const catalog = usePublicCatalog(initialPage, { query, category, city, duration, sort,
    ...(min === null ? {} : { min: String(min) }), ...(max === null ? {} : { max: String(max) }),
    page: String(pagination.page), limit: String(pagination.size) }, locale, errorMessage);
  const { categories, cities, items: trips } = catalog.page;
  const resultsBusy = catalog.busy || query !== searchTerm;
  const pagedTrips = trips;
  const priorityCoverId = pagedTrips.find(trip => trip.coverImage)?.id;
  const nextCursor = catalog.page.nextPage ? String(catalog.page.nextPage) : null;
  const priceActive = min !== null || max !== null;
  const advancedFilterActive = !!duration || priceActive;
  const filtered = !!search || category !== "ALL" || !!city || !!duration || priceActive || sort !== "RECOMMENDED";
  const priceLabel =
    min !== null && max !== null
      ? t("${min}–${max}", { min, max })
      : min !== null
      ? t("From ${amount}", { amount: min })
      : t("Up to ${amount}", { amount: max ?? "" });


  function clearFilters() {
    setSearch("");
    setCategory("ALL");
    setCity("");
    setDuration("");
    setSort("RECOMMENDED");
    setMinPriceInput("");
    setMaxPriceInput("");
    pagination.reset();
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <PublicHeader />

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
        <div className="space-y-6">
          {/* Sleek, Modern, Minimal Page Header */}
          <header className="py-2 sm:py-3">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d4af37]/40 bg-[#d4af37]/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#8a6d1f] dark:text-[#f3d982]">
                    <Compass className="size-3 text-[#d4af37]" aria-hidden="true" />
                    <T source="Egypt Tour Marketplace" />
                  </span>
                  {resultsBusy ? <Skeleton className="h-5 w-28 rounded-full" /> : !catalog.error && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                      <span className="tabular-nums"><T source="{count} trips available" values={{ count: catalog.page.total }} /></span>
                    </span>
                  )}
                </div>
                <h1 className="mt-2 text-2xl sm:text-3xl font-black uppercase tracking-tight text-foreground">
                  <T source="Trips & Experiences" />
                </h1>
                <p className="mt-1 max-w-2xl text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  <T source="Browse our curated collection of guided tours, Nile cruises, day excursions, and private airport transfers across Egypt with live pricing." />
                </p>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <Link
                  href="/register"
                  className="fp-primary-action inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wide transition-all duration-200 hover:scale-105 active:scale-95 shadow-xs"
                >
                  <T source="Become a partner" />
                  <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </header>

          <PublicTripDialogController ref={tripDialog} initialTripCode={initialTripCode} />

          {/* Quick Category Filter Strip (1-Tap instant selection) */}
          <section aria-label={t("Filter by category")}>
            <div className="overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist">
              <AnimatedTabs
                activeId={category}
                className="flex items-center gap-2 min-w-max"
                gliderClassName="shadow-md rounded-full"
              >
                <button
                  type="button"
                  role="tab"
                  data-tab-id="ALL"
                  aria-selected={category === "ALL"}
                  onClick={() => {
                    setCategory("ALL");
                    pagination.reset();
                  }}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition-colors cursor-pointer shadow-2xs",
                    category === "ALL"
                      ? "text-[#0b1329]"
                      : "border border-border/80 bg-card text-muted-foreground hover:border-[#d4af37] hover:text-foreground dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
                  )}
                >
                  <span><T source="All trips" /></span>
                  <span data-slot="tab-badge"
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                      category === "ALL" ? "bg-[#0b1329]/15 text-[#0b1329]" : "bg-muted text-muted-foreground"
                    )}
                  >
                    {catalog.page.catalogTotal}
                  </span>
                </button>
                {categories.map((item) => {
                  const count = item.count;
                  const isSelected = category === item.code;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      role="tab"
                      data-tab-id={item.code}
                      aria-selected={isSelected}
                      onClick={() => {
                        setCategory(item.code);
                        pagination.reset();
                      }}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition-colors cursor-pointer shadow-2xs",
                        isSelected
                          ? "text-[#0b1329]"
                          : "border border-border/80 bg-card text-muted-foreground hover:border-[#d4af37] hover:text-foreground dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
                      )}
                    >
                      <span>{item.name}</span>
                      <span data-slot="tab-badge"
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                          isSelected ? "bg-[#0b1329]/15 text-[#0b1329]" : "bg-muted text-muted-foreground"
                        )}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </AnimatedTabs>
            </div>
          </section>

          {/* Search, Filter Toolbar & Controls */}
          <section aria-label={t("Search and filter trips")} className="space-y-3">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              {/* Main Search Input */}
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-[#8a6d1f] dark:text-[#d4af37]"
                  aria-hidden="true"
                />
                <Input
                  aria-label={t("Search trips")}
                  disabled={!catalog.ready}
                  maxLength={200}
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                  placeholder={t("Search trips, cities or categories...")}
                  className="h-11 rounded-2xl border-border/80 bg-card ps-10 pe-10 text-sm shadow-xs transition-all focus-visible:border-[#d4af37] focus-visible:ring-2 focus-visible:ring-[#d4af37]/40 dark:border-white/10 dark:bg-[#0c1427]/90"
                />
                {search && (
                  <button
                    type="button"
                    aria-label={t("Clear search")}
                    onClick={() => {
                      setSearch("");
                      pagination.reset();
                    }}
                    className="absolute end-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Quick Controls: City, Sort, Advanced Filter Toggle, and View Toggle */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Quick City Dropdown */}
                <div className="min-w-[10rem]">
                  <Select
                    value={city}
                    onChange={(event) => {
                      setCity(event.target.value);
                      pagination.reset();
                    }}
                    className="h-11 rounded-2xl border-border/80 bg-card text-xs font-semibold shadow-xs hover:border-[#d4af37] focus-visible:border-[#d4af37] dark:border-white/10 dark:bg-[#0c1427]/90"
                  >
                    <option value="">{t("All cities")}</option>
                    {cities.map((item) => (
                      <option key={item.name} value={item.name}>
                        {t("{city} ({count})", { city: item.name, count: item.count })}
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Quick Sort Dropdown */}
                <div className="min-w-[10.5rem]">
                  <Select
                    value={sort}
                    onChange={(event) => {
                      setSort(event.target.value);
                      pagination.reset();
                    }}
                    className="h-11 rounded-2xl border-border/80 bg-card text-xs font-semibold shadow-xs hover:border-[#d4af37] focus-visible:border-[#d4af37] dark:border-white/10 dark:bg-[#0c1427]/90"
                  >
                    {SORTS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {t(item.label)}
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Advanced Filters Toggle */}
                <Button
                  variant="outline"
                  aria-expanded={filtersOpen}
                  aria-controls={filterPanelId}
                  onClick={() => setFiltersOpen((value) => !value)}
                  className={cn(
                    "h-11 gap-2 rounded-2xl border-border/80 bg-card px-4 text-xs font-bold shadow-xs hover:border-[#d4af37] dark:border-white/10 dark:bg-[#0c1427]/90 cursor-pointer",
                    (filtersOpen || advancedFilterActive) && "border-[#d4af37] bg-[#d4af37]/10 text-[#8a6d1f] dark:text-[#e6c55a]"
                  )}
                >
                  <SlidersHorizontal className="size-4" aria-hidden="true" />
                  <span><T source="Filters" /></span>
                  {advancedFilterActive && (
                    <span className="size-2 rounded-full bg-[#d4af37] animate-pulse" aria-hidden="true" />
                  )}
                </Button>

                {/* View Toggle */}
                <AnimatedTabs
                  activeId={view}
                  className="flex items-center rounded-2xl border border-border/80 bg-card p-1 shadow-xs dark:border-white/10 dark:bg-[#0c1427]/90"
                  gliderClassName="shadow-2xs rounded-xl"
                >
                  <button
                    type="button"
                    data-tab-id="grid"
                    aria-label={t("Grid view")}
                    aria-pressed={view === "grid"}
                    onClick={() => setView("grid")}
                    className={cn(
                      "grid size-9 place-items-center rounded-xl transition-colors cursor-pointer",
                      view === "grid"
                        ? "text-[#0b1329] font-bold"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <LayoutGrid className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-tab-id="list"
                    aria-label={t("List view")}
                    aria-pressed={view === "list"}
                    onClick={() => setView("list")}
                    className={cn(
                      "grid size-9 place-items-center rounded-xl transition-colors cursor-pointer",
                      view === "list"
                        ? "text-[#0b1329] font-bold"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <List className="size-4" aria-hidden="true" />
                  </button>
                </AnimatedTabs>
              </div>
            </div>

            {/* Collapsible Advanced Filters Drawer */}
            {filtersOpen && (
              <div
                id={filterPanelId}
                className="animate-in fade-in-50 slide-in-from-top-2 rounded-2xl border border-border/80 bg-card p-5 shadow-lg dark:border-white/10 dark:bg-[#0d162d]"
              >
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {/* Duration Filter */}
                  <div>
                    <label className="mb-2 block text-xs font-black uppercase tracking-wider text-[#8a6d1f] dark:text-[#d4af37]">
                      <T source="Duration" />
                    </label>
                    <Select
                      value={duration}
                      onChange={(event) => {
                        setDuration(event.target.value);
                        pagination.reset();
                      }}
                      className="h-10 rounded-xl"
                    >
                      <option value="">{t("Any duration")}</option>
                      {DURATIONS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {t(item.label)}
                        </option>
                      ))}
                    </Select>
                  </div>

                  {/* Price Range Filter */}
                  <fieldset>
                    <legend className="mb-2 block text-xs font-black uppercase tracking-wider text-[#8a6d1f] dark:text-[#d4af37]">
                      <T source="Price (USD)" />
                    </legend>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="1"
                        aria-label={t("Minimum price")}
                        placeholder={t("Min")}
                        value={minPriceInput}
                        onChange={event => setMinPriceInput(event.target.value)}
                        className="h-10 rounded-xl"
                      />
                      <span aria-hidden="true" className="text-muted-foreground font-bold">–</span>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="1"
                        aria-label={t("Maximum price")}
                        placeholder={t("Max")}
                        value={maxPriceInput}
                        onChange={event => setMaxPriceInput(event.target.value)}
                        className="h-10 rounded-xl"
                      />
                    </div>
                  </fieldset>

                  {/* Quick Reset Action inside panel */}
                  <div className="flex items-end sm:col-span-2 lg:col-span-1">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={clearFilters}
                      className="h-10 w-full gap-2 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                      <T source="Reset all filters" />
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Active Filter Chips Strip */}
            {filtered && (
              <div className="flex min-w-0 flex-wrap items-center gap-2 pt-1 text-xs">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <T source="Active filters:" />
                </span>

                {category !== "ALL" && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#d4af37]/40 bg-[#d4af37]/15 px-3 py-1 font-semibold text-[#8a6d1f] dark:text-[#f3d982]">
                    {categories.find((item) => item.code === category)?.name ?? category}
                    <button
                      type="button"
                      aria-label={t("Remove category filter")}
                      onClick={() => {
                        setCategory("ALL");
                        pagination.reset();
                      }}
                      className="rounded-full hover:bg-[#d4af37]/30 p-0.5"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                )}

                {city && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#d4af37]/40 bg-[#d4af37]/15 px-3 py-1 font-semibold text-[#8a6d1f] dark:text-[#f3d982]">
                    <MapPin className="size-3" aria-hidden="true" />
                    {city}
                    <button
                      type="button"
                      aria-label={t("Remove city filter")}
                      onClick={() => {
                        setCity("");
                        pagination.reset();
                      }}
                      className="rounded-full hover:bg-[#d4af37]/30 p-0.5"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                )}

                {duration && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#d4af37]/40 bg-[#d4af37]/15 px-3 py-1 font-semibold text-[#8a6d1f] dark:text-[#f3d982]">
                    <Clock className="size-3" aria-hidden="true" />
                    {t(DURATIONS.find((item) => item.value === duration)?.label ?? duration)}
                    <button
                      type="button"
                      aria-label={t("Remove duration filter")}
                      onClick={() => {
                        setDuration("");
                        pagination.reset();
                      }}
                      className="rounded-full hover:bg-[#d4af37]/30 p-0.5"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                )}

                {priceActive && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#d4af37]/40 bg-[#d4af37]/15 px-3 py-1 font-semibold text-[#8a6d1f] dark:text-[#f3d982]">
                    {priceLabel}
                    <button
                      type="button"
                      aria-label={t("Remove price filter")}
                      onClick={() => {
                        setMinPriceInput("");
                        setMaxPriceInput("");
                        pagination.reset();
                      }}
                      className="rounded-full hover:bg-[#d4af37]/30 p-0.5"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                )}

                {sort !== "RECOMMENDED" && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted/60 px-3 py-1 font-semibold text-muted-foreground">
                    {t(SORTS.find((item) => item.value === sort)?.label ?? sort)}
                    <button
                      type="button"
                      aria-label={t("Reset sort")}
                      onClick={() => {
                        setSort("RECOMMENDED");
                        pagination.reset();
                      }}
                      className="rounded-full hover:bg-muted p-0.5"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                )}

                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold text-rose-600 hover:bg-rose-50 hover:underline dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  <T source="Clear all filters" />
                </button>
              </div>
            )}
          </section>

          <p role="status" className="min-h-4 text-xs text-muted-foreground">
            {resultsBusy && <T source={trips.length ? "Updating trips…" : "Loading trips…"} />}
          </p>
          {!resultsBusy && catalog.error && trips.length > 0 && <p role="alert" className="text-sm text-destructive">{catalog.error}</p>}
          {/* Catalog Results Grid / List */}
          <section aria-busy={resultsBusy} aria-label={t("Trip results")} className="min-w-0">
            {resultsBusy && !trips.length ? <PublicTripResultsSkeleton list={view === "list"} /> : !catalog.page.total ? (
              catalog.error && !trips.length ? (
                <div className="flex flex-col items-center rounded-3xl border border-amber-500/30 bg-amber-500/10 px-6 py-16 text-center sm:py-24">
                  <span className="grid size-16 place-items-center rounded-2xl bg-amber-500/20 text-amber-600 dark:text-amber-400">
                    <Compass className="size-8 stroke-[1.4]" aria-hidden="true" />
                  </span>
                  <h2 className="mt-5 text-2xl font-extrabold uppercase tracking-tight text-foreground">
                    <T source="Catalog temporarily unavailable" />
                  </h2>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                    <T source="We are having difficulty reaching our tours catalog right now. Please refresh or try again in a moment." />
                  </p>
                  <Button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="fp-primary-action mt-6 rounded-full px-6 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer shadow-sm"
                  >
                    <T source="Refresh page" />
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col items-center rounded-3xl border border-dashed border-border/80 bg-card/40 px-6 py-16 text-center sm:py-24">
                  <span className="grid size-16 place-items-center rounded-2xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37]">
                    <Compass className="size-8 stroke-[1.4]" aria-hidden="true" />
                  </span>
                  <h2 className="mt-5 text-2xl font-extrabold uppercase tracking-tight text-foreground">
                    <T source="No trips found" />
                  </h2>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                    {t(
                      filtered
                        ? "No trips matched your search criteria. Try removing some filters or search for another destination."
                        : "New trips are coming soon. Check back shortly."
                    )}
                  </p>
                  {filtered && (
                    <Button
                      type="button"
                      onClick={clearFilters}
                      className="fp-primary-action mt-6 rounded-full px-6 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer shadow-sm"
                    >
                      <T source="Clear all filters" />
                    </Button>
                  )}
                </div>
              )
            ) : (
              <div
                className={cn(
                  view === "grid"
                    ? "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
                    : "flex flex-col gap-5"
                )}
              >
                {pagedTrips.map(trip => (
                  <TiltCard key={trip.id} className="h-full" maxTilt={view === "list" ? 1.5 : 4}>
                    <Card
                      className={cn(
                        "group flex h-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs transition-colors duration-300 hover:border-[#d4af37] hover:shadow-xl hover:shadow-[#d4af37]/10 dark:border-white/10 dark:bg-[#0c1427]/90 dark:hover:border-[#d4af37]",
                        view === "list" && "md:flex-row"
                      )}
                    >
                    {/* Card Cover with Image, Category Chip, Location and Duration */}
                    <div
                      className={cn(
                        "relative block overflow-hidden text-start cursor-pointer group-hover:opacity-95 transition-opacity",
                        view === "list" ? "w-full md:w-80 md:shrink-0 aspect-[16/10]" : "w-full aspect-[16/10]"
                      )}
                    >
                      <TripCover trip={trip} eager={trip.id === priorityCoverId} list={view === "list"} />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent transition-opacity group-hover:opacity-95"
                      />
                      <Link
                        href={tripUrl(trip)} prefetch={false}
                        aria-label={t("View details for {name}", { name: trip.name })}
                        onClick={event => openTripDetails(event, trip)}
                        className="absolute inset-0 z-[1] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      />

                      {/* Frosted Glass Category Chip */}
                      <span className="absolute start-3 top-3 inline-flex items-center rounded-full bg-black/65 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#f3d982] shadow-xs backdrop-blur-md border border-white/15">
                        {trip.category.name}
                      </span>

                      {/* 1-Click Copy Link Button on Top Right with hover tooltip */}
                      <div className="absolute end-3 top-3 z-10 group/cardcopy">
                        <button
                          type="button"
                          onClick={() => copyTripLink(trip)}
                          aria-label={t("Copy link for {name}", { name: trip.name })}
                          className="inline-flex size-7 items-center justify-center rounded-full bg-black/65 text-white/90 shadow-xs backdrop-blur-md border border-white/15 hover:bg-black/90 hover:text-[#d4af37] active:scale-90 transition-all cursor-pointer"
                        >
                          {copiedCode === trip.code ? (
                            <Check className="size-3.5 text-emerald-400 stroke-[3]" />
                          ) : (
                            <Link2 className="size-3.5" />
                          )}
                        </button>
                        <div className="pointer-events-none absolute end-0 top-full mt-1.5 hidden group-hover/cardcopy:flex flex-col items-end z-20 animate-in fade-in zoom-in-95 duration-150">
                          <span className="rounded-md bg-[#070c1a]/95 px-2.5 py-1 text-[10px] font-semibold text-white shadow-xl border border-white/20 whitespace-nowrap backdrop-blur-md">
                            {copiedCode === trip.code ? <T source="Link Copied!" /> : <T source="Copy Trip Link" />}
                          </span>
                        </div>
                      </div>

                      {/* Location and Duration on bottom edge of photo */}
                      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 p-3 text-xs text-white">
                        <span className="flex min-w-0 items-center gap-1.5 font-medium drop-shadow-sm">
                          <MapPin className="size-3.5 shrink-0 text-[#d4af37]" aria-hidden="true" />
                          <span className="truncate">{trip.serviceLocation}</span>
                        </span>
                        {trip.durationMinutes !== null && (
                          <span className="inline-flex shrink-0 items-center gap-1 font-medium drop-shadow-sm">
                            <Clock className="size-3.5 text-[#d4af37]" aria-hidden="true" />
                            <T source="{hours} h" values={{ hours: formatTourHours(trip.durationMinutes, locale) }} />
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Card Body & Actions */}
                    <div className="flex flex-1 flex-col justify-between p-5">
                      <div>
                        <Link
                          href={tripUrl(trip)} prefetch={false}
                          onClick={event => openTripDetails(event, trip)}
                          className="block w-full text-start group/title cursor-pointer"
                        >
                          <h3 className="line-clamp-2 text-lg font-bold leading-snug text-foreground transition-colors group-hover/title:text-[#8a6d1f] dark:group-hover/title:text-[#e6c55a]">
                            {trip.name}
                          </h3>
                        </Link>

                        {trip.shortDescription ? (
                          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {trip.shortDescription}
                          </p>
                        ) : (
                          <p className="mt-2 line-clamp-1 text-xs text-muted-foreground">
                            <T source="Guided Egypt experience with guaranteed tour time slots and professional local guides." />
                          </p>
                        )}
                      </div>

                      {/* Card Bottom: Price and Dual Symmetrical Buttons */}
                      <div className="mt-5 border-t border-border/60 pt-4 dark:border-white/10">
                        {!trip.hidePriceOnLanding && (
                          <div className="flex items-baseline justify-between gap-2">
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                <T source="From" />
                              </span>
                              <p className="text-xl font-black tabular-nums text-foreground dark:text-[#e6c55a]">
                                {trip.fromPrice
                                  ? formatRate(trip.fromPrice.amount, trip.fromPrice.currencyCode, locale)
                                  : t("Price on request")}
                              </p>
                            </div>
                            <span className="text-[11px] font-semibold text-muted-foreground">
                              / <T source="Adult" />
                            </span>
                          </div>
                        )}

                        <div className="mt-4 grid grid-cols-2 gap-2">
                          <Link
                            href={tripUrl(trip)} prefetch={false}
                            onClick={event => openTripDetails(event, trip)}
                            className="inline-flex h-9 items-center justify-center rounded-xl border border-border/80 bg-card px-3 text-xs font-bold text-foreground transition-all hover:border-[#d4af37] hover:bg-[#d4af37]/10 active:scale-95 cursor-pointer dark:border-white/15 dark:bg-white/5 dark:hover:bg-white/10"
                          >
                            <T source="View details" />
                          </Link>
                          {isPartner ? (
                            <Button
                              asChild
                              className="fp-primary-action h-9 rounded-xl px-3 text-xs font-bold shadow-xs active:scale-95 transition-all cursor-pointer"
                            >
                              <Link href={`/partner/products?tour=${encodeURIComponent(trip.code)}`}>
                                <span><T source="Book" /></span>
                                <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                              </Link>
                            </Button>
                          ) : isPlatformAdmin ? (
                            <Button
                              asChild
                              className="fp-primary-action h-9 rounded-xl px-3 text-xs font-bold shadow-xs active:scale-95 transition-all cursor-pointer"
                            >
                              <Link href="/products">
                                <span><T source="Manage" /></span>
                                <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                              </Link>
                            </Button>
                          ) : (
                            <Button
                              asChild
                              className="fp-primary-action h-9 rounded-xl px-3 text-xs font-bold shadow-xs active:scale-95 transition-all cursor-pointer"
                            >
                              <Link href={signInHref(trip)}>
                                <span><T source="Sign in to book" /></span>
                                <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                              </Link>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </Card>
                </TiltCard>
              ))}
              </div>
            )}

            {catalog.page.total > 0 && (
              <div className="mt-10">
                <Pagination
                  pageSizes={[12, 24, 48]}
                  navigation={pagination}
                  nextCursor={nextCursor}
                  count={pagedTrips.length}
                  total={catalog.page.total} busy={resultsBusy} countPending={resultsBusy}
                />
              </div>
            )}
          </section>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
