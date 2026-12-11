"use client";
import { NumericDraftInput } from "@/components/ui/numeric-draft-input";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";

import { T, useT } from "@/components/localization-provider";


import {
  CheckCircle2,
  Languages,
  LoaderCircle,
  Pencil,
  Plus,
  Power,
  Save,
  Search,
  Tag,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, useRef, type FormEvent } from "react";

import { TablePageSkeleton } from "@/components/ui/page-skeletons";
import { Button } from "@/components/access-button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAdminLanguages } from "@/components/use-admin-languages";

type Category = Readonly<{
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}>;

type CategoryTranslation = Readonly<{
  locale: string;
  name: string;
}>;

function toCodeSlug(text: string): string {
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 50);
}

export function CategoryManagement() {
  const translateUi = useT();
  const supportedLocales = useAdminLanguages();
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Search & Filter
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");

  const searchTerm = useDebouncedValue(search);
  const pagination = useCursorPagination(JSON.stringify([searchTerm, statusFilter]));
  const [pageData, setPageData] = useState<{ total: number; nextCursor: string | null }>({ total: 0, nextCursor: null });
  const [stats, setStats] = useState({ total: 0, active: 0, inactive: 0 });
  const loadSequence = useRef(0);
  // Create / Edit Dialog State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [catName, setCatName] = useState("");
  const [catCode, setCatCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const [catSort, setCatSort] = useState(0);
  const [catActive, setCatActive] = useState(true);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  // Translations Dialog State
  const [transDialogOpen, setTransDialogOpen] = useState(false);
  const [transCategory, setTransCategory] = useState<Category | null>(null);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [transLoading, setTransLoading] = useState(false);
  const [transBusy, setTransBusy] = useState(false);
  const [transError, setTransError] = useState<string | null>(null);
  const [transSuccess, setTransSuccess] = useState<string | null>(null);

  const loadCategories = useCallback(async (isRefresh = false) => {
    const sequence = ++loadSequence.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/platform/catalog/categories?${new URLSearchParams({ paged: "1", limit: String(pagination.size), search: searchTerm, status: statusFilter, ...(pagination.cursor ? { cursor: pagination.cursor } : {}) })}`, { cache: "no-store" });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      if (!res.ok) throw new Error("Failed to load categories.");
      const json = (await res.json()) as { data: { items: readonly Category[]; total: number; nextCursor: string | null; stats: typeof stats } };
      if (sequence !== loadSequence.current) return;
      setCategories(json.data.items); setPageData(json.data); setStats(json.data.stats);
    } catch (err) {
      if (sequence !== loadSequence.current) return;
      setError(requestErrorMessage(err, "Unable to load categories."));
    } finally {
      if (sequence === loadSequence.current) { setLoading(false); setRefreshing(false); }
    }
  }, [searchTerm, statusFilter, pagination.cursor, pagination.size]);

  useEffect(() => {
    void loadCategories();
    return () => { loadSequence.current++; };
  }, [loadCategories]);

  const filteredCategories = categories;

  // Open New Category Modal
  function handleOpenNew() {
    setEditingCategory(null);
    setCatName("");
    setCatCode("");
    setCodeTouched(false);
    setCatSort(stats.total);
    setCatActive(true);
    setDialogError(null);
    setDialogOpen(true);
  }

  // Open Edit Category Modal
  function handleOpenEdit(cat: Category) {
    setEditingCategory(cat);
    setCatName(cat.name);
    setCatCode(cat.code);
    setCodeTouched(true);
    setCatSort(cat.sortOrder);
    setCatActive(cat.isActive);
    setDialogError(null);
    setDialogOpen(true);
  }

  // Save Category (Create or Edit)
  async function handleSaveCategory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setDialogBusy(true);
    setDialogError(null);

    try {
      if (!editingCategory) {
        // CREATE: POST /api/platform/catalog/categories
        const res = await fetch("/api/platform/catalog/categories", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            code: catCode.trim().toUpperCase(),
            name: catName.trim(),
            sortOrder: Number(catSort),
          }),
        });

        if (!res.ok) {
          const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
          throw new Error(errJson?.message ?? "Unable to create category.");
        }

        setNotice("🎉 Category created successfully!");
      } else {
        // EDIT: PATCH /api/platform/catalog/categories/:id
        const res = await fetch(
          `/api/platform/catalog/categories/${encodeURIComponent(editingCategory.id)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              name: catName.trim(),
              sortOrder: Number(catSort),
              isActive: catActive,
            }),
          },
        );

        if (!res.ok) {
          const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
          throw new Error(errJson?.message ?? "Unable to update category.");
        }

        setNotice("Category updated successfully.");
      }

      setDialogOpen(false);
      void loadCategories(true);
    } catch (saveErr) {
      setDialogError(requestErrorMessage(saveErr, "Save failed."));
    } finally {
      setDialogBusy(false);
    }
  }

  // Quick Toggle Active State
  async function handleToggleActive(cat: Category) {
    try {
      const res = await fetch(
        `/api/platform/catalog/categories/${encodeURIComponent(cat.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            isActive: !cat.isActive,
          }),
        },
      );

      if (!res.ok) throw new Error("Failed to change category status.");
      void loadCategories(true);
    } catch (err) {
      setError(requestErrorMessage(err, "Failed to toggle status."));
    }
  }

  // Open Translations Modal
  async function handleOpenTranslations(cat: Category) {
    setTransCategory(cat);
    setTransError(null);
    setTransSuccess(null);
    setTransLoading(true);
    setTransDialogOpen(true);

    try {
      const res = await fetch(
        `/api/platform/catalog/categories/${encodeURIComponent(cat.id)}/translations`,
        {
          cache: "no-store",
        },
      );

      const defaultCode = supportedLocales.find((item) => item.isDefault)?.code;
      const map: Record<string, string> = defaultCode ? { [defaultCode]: cat.name } : {};
      if (res.ok) {
        const json = (await res.json()) as { data: readonly CategoryTranslation[] };
        for (const t of json.data) {
          map[t.locale] = t.name;
        }
      }
      setTranslations(map);
    } catch {
      const defaultCode = supportedLocales.find((item) => item.isDefault)?.code;
      setTranslations(defaultCode ? { [defaultCode]: cat.name } : {});
    } finally {
      setTransLoading(false);
    }
  }

  // Save Specific Translation
  async function handleSaveTranslation(locale: string) {
    if (!transCategory) return;
    const value = translations[locale]?.trim();
    if (!value) return;

    setTransBusy(true);
    setTransError(null);
    setTransSuccess(null);

    try {
      const res = await fetch(
        `/api/platform/catalog/categories/${encodeURIComponent(transCategory.id)}/translations/${encodeURIComponent(locale)}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: value }),
        },
      );

      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message ?? `Failed to save ${locale.toUpperCase()} name.`);
      }

      setTransSuccess(`Saved ${locale.toUpperCase()} name successfully.`);
      if (locale === supportedLocales.find((item) => item.isDefault)?.code) {
        void loadCategories(true);
      }
    } catch (tErr) {
      setTransError(requestErrorMessage(tErr, "Translation save failed."));
    } finally {
      setTransBusy(false);
    }
  }

  if (loading) {
    return <TablePageSkeleton />;
  }


  return (
    <div className="space-y-6">
      {/* Top Header & New Action */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between [&>*:last-child]:self-end sm:[&>*:last-child]:self-auto">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Tag className="size-5 text-accent shrink-0" aria-hidden="true" />
            <T source="Categories Taxonomy" />
          </h2>
          <p className="mt-1 text-sm text-muted-foreground"><T source={"Manage reusable classification tags, display sorting order, and multi-lingual naming."} /></p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            onClick={handleOpenNew}
            className="h-10 gap-2 px-4 font-semibold shadow-xs"
          >
            <Plus className="size-4" />
            <span><T source={"New Category"} /></span>
          </Button>
        </div>
      </div>

      {/* KPI Metric Summary Badges */}
      <div role="group" aria-label={translateUi("Filter by status")} className="grid grid-cols-3 gap-3">
        <button type="button" aria-pressed={statusFilter === "ALL"} onClick={() => setStatusFilter("ALL")}
          className={`flex min-w-0 flex-col justify-between text-start rounded-2xl border p-3 sm:p-4 shadow-sm transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] ${statusFilter === "ALL" ? "fp-selected-control border-[#d4af37] bg-gradient-to-br from-[#faf6eb] to-[#f4ebd6] shadow-md dark:border-[#d4af37] dark:bg-none" : "border-[#e5e0d2] bg-white hover:border-[#d4af37] dark:border-white/10 dark:bg-white/5"}`}>
          <span className={`flex items-start gap-1.5 text-[10px] font-bold uppercase leading-tight tracking-[0.06em] sm:items-center sm:gap-2 sm:text-[11px] sm:tracking-[0.12em] ${statusFilter === "ALL" ? "text-[#856313] dark:text-white/80" : "text-[#5a6378] dark:text-white/60"}`}><span aria-hidden="true" className="mt-[3px] size-2 shrink-0 rounded-full sm:mt-0 bg-[#d4af37] dark:bg-white" /><T source={"Total Categories"} /></span>
          <span className={`mt-2 block text-2xl font-black tracking-tight sm:mt-1.5 sm:text-3xl ${statusFilter === "ALL" ? "text-[#0b1329] dark:text-[#d4af37]" : "text-[#0b1329] dark:text-white"}`}>{stats.total}</span>
        </button>
        <button type="button" aria-pressed={statusFilter === "ACTIVE"} onClick={() => setStatusFilter("ACTIVE")}
          className={`flex min-w-0 flex-col justify-between text-start rounded-2xl border p-3 sm:p-4 shadow-sm transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] ${statusFilter === "ACTIVE" ? "fp-selected-control border-[#d4af37] bg-gradient-to-br from-[#faf6eb] to-[#f4ebd6] shadow-md dark:border-[#d4af37] dark:bg-none" : "border-[#e5e0d2] bg-white hover:border-[#d4af37] dark:border-white/10 dark:bg-white/5"}`}>
          <span className={`flex items-start gap-1.5 text-[10px] font-bold uppercase leading-tight tracking-[0.06em] sm:items-center sm:gap-2 sm:text-[11px] sm:tracking-[0.12em] ${statusFilter === "ACTIVE" ? "text-[#856313] dark:text-white/80" : "text-[#5a6378] dark:text-white/60"}`}><span aria-hidden="true" className="mt-[3px] size-2 shrink-0 rounded-full sm:mt-0 bg-emerald-500" /><T source={"Active in Catalog"} /></span>
          <span className={`mt-2 block text-2xl font-black tracking-tight sm:mt-1.5 sm:text-3xl ${statusFilter === "ACTIVE" ? "text-[#0b1329] dark:text-[#d4af37]" : "text-[#0b1329] dark:text-white"}`}>
            {stats.active}
          </span>
        </button>
        <button type="button" aria-pressed={statusFilter === "INACTIVE"} onClick={() => setStatusFilter("INACTIVE")}
          className={`flex min-w-0 flex-col justify-between text-start rounded-2xl border p-3 sm:p-4 shadow-sm transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] ${statusFilter === "INACTIVE" ? "fp-selected-control border-[#d4af37] bg-gradient-to-br from-[#faf6eb] to-[#f4ebd6] shadow-md dark:border-[#d4af37] dark:bg-none" : "border-[#e5e0d2] bg-white hover:border-[#d4af37] dark:border-white/10 dark:bg-white/5"}`}>
          <span className={`flex items-start gap-1.5 text-[10px] font-bold uppercase leading-tight tracking-[0.06em] sm:items-center sm:gap-2 sm:text-[11px] sm:tracking-[0.12em] ${statusFilter === "INACTIVE" ? "text-[#856313] dark:text-white/80" : "text-[#5a6378] dark:text-white/60"}`}><span aria-hidden="true" className="mt-[3px] size-2 shrink-0 rounded-full sm:mt-0 bg-muted-foreground" /><T source={"Inactive"} /></span>
          <span className={`mt-2 block text-2xl font-black tracking-tight sm:mt-1.5 sm:text-3xl ${statusFilter === "INACTIVE" ? "text-[#0b1329] dark:text-[#d4af37]" : "text-[#0b1329] dark:text-white"}`}>{stats.inactive}</span>
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={translateUi("Search categories by title or SKU code…")}
            className="ps-9 pe-8 h-10 w-full"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setStatusFilter("ALL")}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              statusFilter === "ALL"
                ? "fp-selected-control border border-accent shadow-xs font-bold hover:bg-accent/90"
                : "bg-background text-muted-foreground border border-border/80 hover:border-accent/60 hover:text-foreground hover:bg-accent/10 dark:hover:bg-accent/15"
            )}
          ><T source={"All ("} />{categories.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("ACTIVE")}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              statusFilter === "ACTIVE"
                ? "fp-selected-control border border-accent shadow-xs font-bold hover:bg-accent/90"
                : "bg-background text-muted-foreground border border-border/80 hover:border-accent/60 hover:text-foreground hover:bg-accent/10 dark:hover:bg-accent/15"
            )}
          ><T source={"Active ("} />{stats.active})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("INACTIVE")}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              statusFilter === "INACTIVE"
                ? "fp-selected-control border border-accent shadow-xs font-bold hover:bg-accent/90"
                : "bg-background text-muted-foreground border border-border/80 hover:border-accent/60 hover:text-foreground hover:bg-accent/10 dark:hover:bg-accent/15"
            )}
          ><T source={"Inactive ("} />{stats.inactive})
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600" />
            <span>{translateUi(String(notice ?? ""))}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {translateUi(String(error ?? ""))}
        </div>
      )}

      {/* Categories Presentation */}
      {filteredCategories.length === 0 ? (
        <Card className="min-h-64">
          <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center">
            <Tag className="size-10 text-muted-foreground/60" />
            <p className="font-semibold text-lg"><T source={"No Categories Found"} /></p>
            <p className="text-sm text-muted-foreground max-w-md">
              {categories.length === 0
                ? <T source={"No product categories exist yet. Click below to add your first classification."} />
                : <T source={"No categories match the active filter or search query."} />}
            </p>
            {categories.length === 0 ? (
              <Button permission="tours.edit" onClick={handleOpenNew} className="mt-2 gap-2 font-semibold">
                <Plus className="size-4" />
                <span><T source={"Create Category"} /></span>
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("ALL");
                }}
                className="mt-2"
              ><T source={"Clear Filters"} /></Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="hidden md:block rounded-2xl border border-border/80 bg-card overflow-x-auto shadow-xs">
            <table className="w-full min-w-[700px] border-separate border-spacing-0 text-start text-sm">
              <thead className="select-none bg-muted/40">
                <tr className="select-none">
                  <th scope="col" className="py-3 px-4 text-start border-b border-border/80 text-[11px] uppercase tracking-wider font-bold text-muted-foreground first:rounded-tl-2xl">
                    <T source={"Category Name"} />
                  </th>
                  <th scope="col" className="py-3 px-4 text-start border-b border-border/80 text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
                    <T source={"SKU Code"} />
                  </th>
                  <th scope="col" className="py-3 px-4 text-start border-b border-border/80 text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
                    <T source={"Sort Order"} />
                  </th>
                  <th scope="col" className="py-3 px-4 text-start border-b border-border/80 text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
                    <T source={"Status"} />
                  </th>
                  <th scope="col" className="py-3 px-4 text-end border-b border-border/80 text-[11px] uppercase tracking-wider font-bold text-muted-foreground last:rounded-tr-2xl">
                    <T source={"Actions"} />
                  </th>
                </tr>
              </thead>
              <tbody className="[&_td]:border-b [&_td]:border-border/60 [&_tr:last-child_td]:border-b-0 [&_tr:last-child_td:first-child]:rounded-bl-2xl [&_tr:last-child_td:last-child]:rounded-br-2xl">
                  {filteredCategories.map((c) => (
                    <tr key={c.id} className="group hover:bg-muted/30 transition-colors">
                      <td className="py-3.5 px-4 font-semibold text-foreground">
                        <div className="flex items-center gap-2.5">
                          <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary shrink-0">
                            <Tag className="size-4" />
                          </span>
                          <span>{translateUi(c.name)}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-xs text-muted-foreground whitespace-nowrap">
                        <span className="bg-muted px-2 py-0.5 rounded border border-border">
                          {c.code}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-xs text-muted-foreground whitespace-nowrap">
                        <span className="rounded-md bg-muted px-2 py-1 font-medium text-foreground"><T source={"Order #"} />{c.sortOrder}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {c.isActive ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            <span className="size-1.5 rounded-full bg-emerald-500" /><T source={"Active"} /></span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground border border-border">
                            <span className="size-1.5 rounded-full bg-muted-foreground/60" /><T source={"Inactive"} /></span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-end whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenTranslations(c)}
                            className="h-8 gap-1.5 px-2.5 text-xs"
                            title={translateUi("Translate category name")}
                          >
                            <Languages className="size-3.5" />
                            <span><T source={"Translations"} /></span>
                          </Button>

                          <Button permission="tours.edit"
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenEdit(c)}
                            className="h-8 gap-1.5 px-2.5 text-xs"
                            title={translateUi("Edit category details")}
                          >
                            <Pencil className="size-3.5" />
                            <span><T source={"Edit"} /></span>
                          </Button>

                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleToggleActive(c)}
                            className={cn("size-8 rounded-full border p-0 shadow-sm",
                              c.isActive ? "border-red-300 bg-red-100 text-red-600 hover:bg-red-200 hover:text-red-700" : "border-emerald-300 bg-emerald-100 text-emerald-700 hover:bg-emerald-200 hover:text-emerald-800")}
                            title={c.isActive ? translateUi("Deactivate category") : translateUi("Activate category")}
                            aria-label={c.isActive ? translateUi("Deactivate category") : translateUi("Activate category")}
                          >
                            <Power className="size-3.5" />
                            <span className="sr-only"><T source={"Toggle Status"} /></span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
          </div>

          {/* Mobile Card View */}
          <div className="grid gap-3 md:hidden">
            {filteredCategories.map((c) => (
              <Card key={c.id}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-base text-foreground leading-snug">{translateUi(c.name)}</p>
                      <p className="font-mono text-xs text-muted-foreground mt-0.5">{c.code}</p>
                    </div>
                    {c.isActive ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-700"><T source={"Active"} /></span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground"><T source={"Inactive"} /></span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t border-border">
                    <span><T source={"Display Sequence:"} /></span>
                    <span className="font-medium text-foreground"><T source={"Order #"} />{c.sortOrder}</span>
                  </div>

                  <div className="pt-2 flex items-center gap-2">
                    <Button permission="tours.edit"
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={() => handleOpenEdit(c)}
                      className="flex-1 h-10 gap-1.5 text-xs font-semibold"
                    >
                      <Pencil className="size-3.5" />
                      <span><T source={"Edit Category"} /></span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenTranslations(c)}
                      className="h-10 px-3 text-xs"
                      title={translateUi("Translations")}
                    >
                      <Languages className="size-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* ================================================================== */}
      <Pagination navigation={pagination} total={pageData.total} nextCursor={pageData.nextCursor} count={categories.length} busy={loading || refreshing} />
      {/* CATEGORY CREATE / EDIT DIALOG                                      */}
      {/* ================================================================== */}
      <DialogRoot open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <form onSubmit={handleSaveCategory}>
            <DialogHeader>
              <DialogTitle>
                {editingCategory ? <T source={"Edit Category Details"} /> : <T source={"Create New Category"} />}
              </DialogTitle>
              <DialogDescription>
                {editingCategory
                  ? <T source={"Update category naming, display order, or catalog visibility."} />
                  : <T source={"Create a reusable classification code for products and filters."} />}
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4 pt-2">
              {dialogError && (
                <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive">
                  {translateUi(String(dialogError ?? ""))}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold" htmlFor="cat-name"><T source={"Category Name *"} /></label>
                <Input
                  id="cat-name"
                  value={catName}
                  onChange={(e) => {
                    setCatName(e.target.value);
                    if (!editingCategory && !codeTouched) {
                      setCatCode(toCodeSlug(e.target.value));
                    }
                  }}
                  required
                  maxLength={120}
                  placeholder={translateUi("e.g. Nile River Cruises")}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold" htmlFor="cat-code"><T source={"SKU Identifier Code *"} /></label>
                <Input
                  id="cat-code"
                  value={catCode}
                  onChange={(e) => {
                    setCodeTouched(true);
                    setCatCode(toCodeSlug(e.target.value));
                  }}
                  required
                  disabled={editingCategory !== null}
                  maxLength={50}
                  className="font-mono text-xs uppercase"
                  placeholder={translateUi("e.g. NILE_RIVER_CRUISES")}
                />
                {editingCategory ? (
                  <p className="text-[11px] text-muted-foreground"><T source={"Code is permanent and cannot be changed after creation."} /></p>
                ) : (
                  <p className="text-[11px] text-muted-foreground"><T source={"Stable system identifier (uppercase with underscores)."} /></p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold" htmlFor="cat-sort"><T source={"Display Sort Order"} /></label>
                <NumericDraftInput
                  id="cat-sort"

                  min={0}
                  max={9999}
                  value={catSort}
                  onValueChange={setCatSort}
                  required
                />
                <p className="text-[11px] text-muted-foreground"><T source={"Lower numbers appear first in customer search and menus."} /></p>
              </div>

              {editingCategory && (
                <div className="pt-2 border-t border-border">
                  <label className="flex items-center gap-2.5 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={catActive}
                      onChange={(e) => setCatActive(e.target.checked)}
                      className="size-4 rounded border-input"
                    />
                    <span><T source={"Active in Catalog & Customer Filters"} /></span>
                  </label>
                </div>
              )}
            </DialogBody>

            <DialogFooter className="pt-4">
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={dialogBusy}><T source={"Cancel"} /></Button>
              </DialogClose>
              <Button permission="tours.edit" type="submit" disabled={dialogBusy} className="gap-2 font-semibold">
                <Save className="size-4" />
                <span>{dialogBusy ? <T source={"Saving…"} /> : <T source={"Save Category"} />}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      {/* ================================================================== */}
      {/* CATEGORY TRANSLATIONS DIALOG                                       */}
      {/* ================================================================== */}
      <DialogRoot open={transDialogOpen} onOpenChange={setTransDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Languages className="size-5 text-primary" />
              <span><T source={"Category Translations"} /></span>
            </DialogTitle>
            <DialogDescription><T source={"Translate “"} />{translateUi(transCategory?.name ?? "")}<T source={"” across supported partner languages. Complete translations resolve product readiness publication blockers."} /></DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4 pt-2">
            {transError && (
              <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive">
                {translateUi(String(transError ?? ""))}
              </div>
            )}

            {transSuccess && (
              <div className="rounded-lg bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300">
                {translateUi(String(transSuccess ?? ""))}
              </div>
            )}

            {transLoading ? (
              <div className="py-8 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
                <LoaderCircle className="size-5 animate-spin text-primary" />
                <span><T source={"Loading language records…"} /></span>
              </div>
            ) : (
              <div className="space-y-3 divide-y divide-border">
                {supportedLocales.map((loc) => {
                  const currentVal = translations[loc.code] ?? (loc.isDefault ? transCategory?.name ?? "" : "");

                  return (
                    <div
                      key={loc.code}
                      className="pt-3 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2 min-w-36">
                        <span className="text-xs font-semibold text-foreground">
                          {loc.nativeName} ({loc.code.toUpperCase()})
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-1">
                        <Input
                          value={currentVal}
                          onChange={(e) =>
                            setTranslations((prev) => ({
                              ...prev,
                              [loc.code]: e.target.value,
                            }))
                          }
                          placeholder={translateUi("Enter name in {language}…", { language: loc.nativeName })}
                          className="h-9 text-xs"
                          dir={loc.direction.toLowerCase()}
                        />
                        <Button permission="tours.edit"
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={transBusy || !currentVal.trim()}
                          onClick={() => void handleSaveTranslation(loc.code)}
                          className="h-9 px-3 text-xs shrink-0"
                        >
                          <Save className="size-3.5" />
                          <span><T source={"Save"} /></span>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </DialogBody>

          <DialogFooter className="pt-4">
            <DialogClose asChild>
              <Button type="button" variant="outline"><T source={"Close"} /></Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
    </div>
  );
}
