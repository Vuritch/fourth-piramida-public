"use client";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { LookupPages } from "@/components/ui/lookup-pages";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { localizedCode } from "@/components/localized-code";
import { T, useT } from "@/components/localization-provider";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";


import {
  BadgePercent,
  Calendar,
  Check,
  DollarSign,
  Layers,
  Pencil,
  Percent,
  Plus,
  Power,
  Save,
  Search,
  Tag,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useRef, type FormEvent } from "react";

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

type Product = Readonly<{ id: string; code: string; name: string }>;
type Category = Readonly<{ id: string; code: string; name: string }>;

type Promotion = Readonly<{
  localizedName?: string;
  id: string;
  code: string;
  name: string;
  discountKind: "PERCENTAGE" | "FIXED";
  discountValue: string;
  validFrom: string;
  validTo: string;
  serviceFrom: string | null;
  serviceTo: string | null;
  minB2BAmount: string | null;
  minPassengerCount: number | null;
  earlyBookingMinDays: number | null;
  usageLimit: number | null;
  partnerUsageLimit: number | null;
  allowStacking: boolean;
  appliesToAddons: boolean;
  isEnabled: boolean;
  productIds: readonly string[];
  categoryIds: readonly string[];
}>;

type PromotionDraft = {
  code: string;
  name: string;
  discountKind: "PERCENTAGE" | "FIXED";
  discountValue: string;
  validFrom: string;
  validTo: string;
  serviceFrom: string;
  serviceTo: string;
  minB2BAmount: string;
  minPassengerCount: string;
  earlyBookingMinDays: string;
  usageLimit: string;
  partnerUsageLimit: string;
  allowStacking: boolean;
  appliesToAddons: boolean;
  isEnabled: boolean;
  productIds: string[];
  categoryIds: string[];
};

const emptyDraft: PromotionDraft = {
  code: "",
  name: "",
  discountKind: "PERCENTAGE",
  discountValue: "",
  validFrom: "",
  validTo: "",
  serviceFrom: "",
  serviceTo: "",
  minB2BAmount: "",
  minPassengerCount: "",
  earlyBookingMinDays: "",
  usageLimit: "",
  partnerUsageLimit: "",
  allowStacking: false,
  appliesToAddons: false,
  isEnabled: true,
  productIds: [],
  categoryIds: [],
};

function localDateTime(iso: string): string {
  try {
    const date = new Date(iso);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  } catch {
    return "";
  }
}

function toCodeSlug(text: string): string {
  const cleaned = text
    .toUpperCase()
    .replace(/[^A-Z0-9\s_-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "_");
  // Code must start with a letter according to backend validation: ^[A-Za-z][A-Za-z0-9_-]*$
  if (cleaned.length > 0 && !/^[A-Z]/.test(cleaned)) {
    return `PROMO_${cleaned}`.slice(0, 50);
  }
  return cleaned.slice(0, 50);
}

function formatDateDisplay(iso: string): string {
  try {
    return uiDateTimeFormat(currentUiLocale(), {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

type ValidityStatus = "ACTIVE" | "UPCOMING" | "EXPIRED";

function getValidityStatus(validFromIso: string, validToIso: string): ValidityStatus {
  const now = Date.now();
  const start = new Date(validFromIso).getTime();
  const end = new Date(validToIso).getTime();

  if (now < start) return "UPCOMING";
  if (now > end) return "EXPIRED";
  return "ACTIVE";
}

const readData = readApiData;

export function PromotionManagement() {
  const translateUi = useT();
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [promotions, setPromotions] = useState<readonly Promotion[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Search & Filter
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "UPCOMING" | "EXPIRED" | "DISABLED">("ALL");

  const searchTerm = useDebouncedValue(search);
  const pagination = useCursorPagination(JSON.stringify([searchTerm, statusFilter]));
  const [pageData, setPageData] = useState<{ total: number; nextCursor: string | null }>({ total: 0, nextCursor: null });
  const [stats, setStats] = useState({ total: 0, active: 0, upcoming: 0, expired: 0, disabled: 0 });

  // Modal State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPromotion, setEditingPromotion] = useState<Promotion | null>(null);
  const [draft, setDraft] = useState<PromotionDraft>({ ...emptyDraft });
  const [codeTouched, setCodeTouched] = useState(false);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  // Product and Category Picker Search in Modal
  const [productSearch, setProductSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");

  const productLookup = usePagedLookup<Product>("/api/platform/catalog/products/lookup", productSearch, "", dialogOpen);
  useEffect(() => setProducts(productLookup.items), [productLookup.items]);
  const requestSequence = useRef(0);
  const loadData = useCallback(async (isRefresh = false) => {
    const sequence = ++requestSequence.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [loadedPromos, loadedCats] = await Promise.all([
        fetch(`/api/platform/catalog/promotions?${new URLSearchParams({ paged: "1", limit: String(pagination.size), search: searchTerm, status: statusFilter, ...(pagination.cursor ? { cursor: pagination.cursor } : {}) })}`, { cache: "no-store" }).then(
          readData<{ items: readonly Promotion[]; total: number; nextCursor: string | null; stats: typeof stats }>,
        ),
        fetch("/api/platform/catalog/categories", { cache: "no-store" }).then(
          readData<readonly Category[]>,
        ),
      ]);

      if (sequence !== requestSequence.current) return;
      setPromotions(loadedPromos.items); setPageData(loadedPromos); setStats(loadedPromos.stats);
      setCategories(loadedCats);
    } catch (err) {
      if (sequence !== requestSequence.current) return;
      setError(requestErrorMessage(err, "Unable to load commercial promotions."));
    } finally {
      if (sequence === requestSequence.current) { setLoading(false); setRefreshing(false); }
    }
  }, [searchTerm, statusFilter, pagination.cursor, pagination.size]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredPromotions = promotions;

  // Product & Category Lookup Maps
  const productMap = useMemo(() => {
    return new Map(products.map((item) => [item.id, item]));
  }, [products]);

  const categoryMap = useMemo(() => {
    return new Map(categories.map((item) => [item.id, item]));
  }, [categories]);

  // Open New Promotion Dialog
  function handleOpenNew() {
    const defaultValidFrom = new Date();
    const defaultValidTo = new Date();
    defaultValidTo.setMonth(defaultValidTo.getMonth() + 1);

    setEditingPromotion(null);
    setCodeTouched(false);
    setProductSearch("");
    setCategorySearch("");
    setDialogError(null);
    setDraft({
      ...emptyDraft,
      validFrom: localDateTime(defaultValidFrom.toISOString()),
      validTo: localDateTime(defaultValidTo.toISOString()),
    });
    setDialogOpen(true);
  }

  // Open Edit Promotion Dialog
  function handleOpenEdit(promo: Promotion) {
    setEditingPromotion(promo);
    setCodeTouched(true);
    setProductSearch("");
    setCategorySearch("");
    setDialogError(null);
    setDraft({
      code: promo.code,
      name: promo.name,
      discountKind: promo.discountKind,
      discountValue: promo.discountValue,
      validFrom: localDateTime(promo.validFrom),
      validTo: localDateTime(promo.validTo),
      serviceFrom: promo.serviceFrom ?? "",
      serviceTo: promo.serviceTo ?? "",
      minB2BAmount: promo.minB2BAmount ?? "",
      minPassengerCount: promo.minPassengerCount?.toString() ?? "",
      earlyBookingMinDays: promo.earlyBookingMinDays?.toString() ?? "",
      usageLimit: promo.usageLimit?.toString() ?? "",
      partnerUsageLimit: promo.partnerUsageLimit?.toString() ?? "",
      allowStacking: promo.allowStacking,
      appliesToAddons: promo.appliesToAddons,
      isEnabled: promo.isEnabled,
      productIds: [...promo.productIds],
      categoryIds: [...promo.categoryIds],
    });
    setDialogOpen(true);
  }

  // Save Promotion
  async function handleSavePromotion(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setDialogBusy(true);
    setDialogError(null);

    try {
      const optionalCount = (value: string) => (value.trim() === "" ? null : Number(value));
      const payload = {
        code: draft.code.trim(),
        name: draft.name.trim(),
        discountKind: draft.discountKind,
        discountValue: draft.discountValue.trim(),
        validFrom: new Date(draft.validFrom).toISOString(),
        validTo: new Date(draft.validTo).toISOString(),
        serviceFrom: draft.serviceFrom.trim() || null,
        serviceTo: draft.serviceTo.trim() || null,
        minB2BAmount: draft.minB2BAmount.trim() || null,
        minPassengerCount: optionalCount(draft.minPassengerCount),
        earlyBookingMinDays: optionalCount(draft.earlyBookingMinDays),
        usageLimit: optionalCount(draft.usageLimit),
        partnerUsageLimit: optionalCount(draft.partnerUsageLimit),
        allowStacking: draft.allowStacking,
        appliesToAddons: draft.appliesToAddons,
        isEnabled: draft.isEnabled,
        productIds: draft.productIds,
        categoryIds: draft.categoryIds,
      };

      const endpoint = editingPromotion
        ? `/api/platform/catalog/promotions/${encodeURIComponent(editingPromotion.id)}`
        : "/api/platform/catalog/promotions";

      await readData<Promotion>(
        await fetch(endpoint, {
          method: editingPromotion ? "PUT" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
      );

      toast.success(
        translateUi(
          editingPromotion
            ? "Promotion rule updated successfully."
            : "Promotion rule created successfully."
        )
      );
      setDialogOpen(false);
      void loadData(true);
    } catch (saveErr) {
      setDialogError(requestErrorMessage(saveErr, "Unable to save promotion."));
    } finally {
      setDialogBusy(false);
    }
  }

  // Quick Toggle Enabled
  async function handleToggleEnabled(promo: Promotion) {
    try {
      const payload = {
        code: promo.code,
        name: promo.name,
        discountKind: promo.discountKind,
        discountValue: promo.discountValue,
        validFrom: new Date(promo.validFrom).toISOString(),
        validTo: new Date(promo.validTo).toISOString(),
        serviceFrom: promo.serviceFrom || null,
        serviceTo: promo.serviceTo || null,
        minB2BAmount: promo.minB2BAmount || null,
        minPassengerCount: promo.minPassengerCount,
        earlyBookingMinDays: promo.earlyBookingMinDays,
        usageLimit: promo.usageLimit,
        partnerUsageLimit: promo.partnerUsageLimit,
        allowStacking: promo.allowStacking,
        appliesToAddons: promo.appliesToAddons,
        isEnabled: !promo.isEnabled,
        productIds: [...promo.productIds],
        categoryIds: [...promo.categoryIds],
      };

      await readData<Promotion>(
        await fetch(`/api/platform/catalog/promotions/${encodeURIComponent(promo.id)}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
      );

      void loadData(true);
    } catch (err) {
      setError(requestErrorMessage(err, "Failed to toggle promotion status."));
    }
  }

  // Toggle selection helpers for products and categories
  function toggleProductId(id: string) {
    setDraft((prev) => {
      const exists = prev.productIds.includes(id);
      return {
        ...prev,
        productIds: exists
          ? prev.productIds.filter((item) => item !== id)
          : [...prev.productIds, id],
      };
    });
  }

  function toggleCategoryId(id: string) {
    setDraft((prev) => {
      const exists = prev.categoryIds.includes(id);
      return {
        ...prev,
        categoryIds: exists
          ? prev.categoryIds.filter((item) => item !== id)
          : [...prev.categoryIds, id],
      };
    });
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
            <BadgePercent className="size-5 text-accent shrink-0" aria-hidden="true" />
            <T source="B2B Commercial Promotions" />
          </h2>
          <p className="mt-1 text-sm text-muted-foreground"><T source={"Configure partner discount rules, date-restricted campaigns, and stacking policies."} /></p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            onClick={handleOpenNew}
            className="h-10 gap-2 px-4 font-semibold shadow-xs"
          >
            <Plus className="size-4" />
            <span><T source={"New Promotion"} /></span>
          </Button>
        </div>
      </div>

      {/* KPI Metric Summary Badges */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-3.5 shadow-2xs">
          <p className="text-xs font-medium text-muted-foreground"><T source={"Total Rules"} /></p>
          <p className="mt-1 text-2xl font-bold tracking-tight">{stats.total}</p>
        </div>
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 shadow-2xs">
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400"><T source={"Active Now"} /></p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-emerald-800 dark:text-emerald-300">
            {stats.active}
          </p>
        </div>
        <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3.5 shadow-2xs">
          <p className="text-xs font-medium text-sky-700 dark:text-sky-400"><T source={"Scheduled / Upcoming"} /></p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-sky-800 dark:text-sky-300">
            {stats.upcoming}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5 shadow-2xs">
          <p className="text-xs font-medium text-muted-foreground"><T source={"Inactive / Expired"} /></p>
          <p className="mt-1 text-2xl font-bold tracking-tight">
            {stats.disabled + stats.expired}
          </p>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={translateUi("Search promotions by code or campaign name…")}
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
            className={[
              "rounded-lg px-3 py-2 font-medium transition",
              statusFilter === "ALL"
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "bg-muted text-muted-foreground hover:text-foreground",
            ].join(" ")}
          ><T source={"All ("} />{promotions.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("ACTIVE")}
            className={[
              "rounded-lg px-3 py-2 font-medium transition",
              statusFilter === "ACTIVE"
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "bg-muted text-muted-foreground hover:text-foreground",
            ].join(" ")}
          ><T source={"Active ("} />{stats.active})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("UPCOMING")}
            className={[
              "rounded-lg px-3 py-2 font-medium transition",
              statusFilter === "UPCOMING"
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "bg-muted text-muted-foreground hover:text-foreground",
            ].join(" ")}
          ><T source={"Scheduled ("} />{stats.upcoming})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("EXPIRED")}
            className={[
              "rounded-lg px-3 py-2 font-medium transition",
              statusFilter === "EXPIRED"
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "bg-muted text-muted-foreground hover:text-foreground",
            ].join(" ")}
          ><T source={"Expired ("} />{stats.expired})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("DISABLED")}
            className={[
              "rounded-lg px-3 py-2 font-medium transition",
              statusFilter === "DISABLED"
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "bg-muted text-muted-foreground hover:text-foreground",
            ].join(" ")}
          ><T source={"Disabled ("} />{stats.disabled})
          </button>
        </div>
      </div>



      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {translateUi(String(error ?? ""))}
        </div>
      )}

      {/* Promotions Presentation */}
      {filteredPromotions.length === 0 ? (
        <Card className="min-h-64">
          <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center">
            <BadgePercent className="size-10 text-muted-foreground/60" />
            <p className="font-semibold text-lg"><T source={"No Promotions Found"} /></p>
            <p className="text-sm text-muted-foreground max-w-md">
              {promotions.length === 0
                ? <T source={"No B2B commercial promotion rules exist yet. Click below to create your first discount campaign."} />
                : <T source={"No promotions match your search query or selected status filter."} />}
            </p>
            {promotions.length === 0 ? (
              <Button permission="tours.pricing" onClick={handleOpenNew} className="mt-2 gap-2 font-semibold">
                <Plus className="size-4" />
                <span><T source={"Create Promotion"} /></span>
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
          <div className="hidden md:block rounded-2xl border border-border/80 bg-card overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-sm">
                <thead>
                  <tr className="bg-muted/40 backdrop-blur-md border-b border-border/80 text-muted-foreground text-[11px] uppercase tracking-wider font-bold">
                    <th className="py-3 px-4 text-start"><T source={"Rule & Campaign"} /></th>
                    <th className="py-3 px-4 text-start"><T source={"Discount"} /></th>
                    <th className="py-3 px-4 text-start"><T source={"Validity Window"} /></th>
                    <th className="py-3 px-4 text-start"><T source={"Scope"} /></th>
                    <th className="py-3 px-4 text-start"><T source={"Conditions"} /></th>
                    <th className="py-3 px-4 text-start"><T source={"Status"} /></th>
                    <th className="py-3 px-4 text-end"><T source={"Actions"} /></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredPromotions.map((p) => {
                    const validity = getValidityStatus(p.validFrom, p.validTo);
                    const scopeProductsCount = p.productIds.length;
                    const scopeCategoriesCount = p.categoryIds.length;

                    return (
                      <tr key={p.id} className="group hover:bg-muted/30 transition-colors">
                        {/* Rule Code & Name */}
                        <td className="py-3.5 px-4 font-semibold text-foreground">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs px-2 py-0.5 rounded bg-muted border border-border font-bold">
                                {p.code}
                              </span>
                              {p.allowStacking && (
                                <span
                                  className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20"
                                  title={translateUi("Stackable with other promotions")}
                                ><T source={"Stackable"} /></span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground line-clamp-1">{p.localizedName ?? p.name}</p>
                          </div>
                        </td>

                        {/* Discount */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {p.discountKind === "PERCENTAGE" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary border border-primary/20">
                              <Percent className="size-3" />
                              {p.discountValue}<T source={"% OFF"} /></span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                              <DollarSign className="size-3" />${Number(p.discountValue).toFixed(2)}<T source={"OFF"} /></span>
                          )}
                        </td>

                        {/* Validity Period */}
                        <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 text-foreground font-medium">
                              <Calendar className="size-3 text-muted-foreground" />
                              <span>
                                {formatDateDisplay(p.validFrom)} – {formatDateDisplay(p.validTo)}
                              </span>
                            </div>
                            <div>
                              {validity === "ACTIVE" && (
                                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400"><T source={"● Active now"} /></span>
                              )}
                              {validity === "UPCOMING" && (
                                <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400"><T source={"○ Scheduled"} /></span>
                              )}
                              {validity === "EXPIRED" && (
                                <span className="text-[11px] font-semibold text-muted-foreground"><T source={"× Expired"} /></span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Scope */}
                        <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                          {scopeProductsCount === 0 && scopeCategoriesCount === 0 ? (
                            <span className="inline-flex items-center gap-1 text-muted-foreground font-medium">
                              <Layers className="size-3.5" /><T source={"Entire Catalog"} /></span>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {scopeProductsCount > 0 && (
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium border border-border">
                                  {scopeProductsCount} {scopeProductsCount === 1 ? <T source={"Product"} /> : <T source={"Products"} />}
                                </span>
                              )}
                              {scopeCategoriesCount > 0 && (
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium border border-border">
                                  {scopeCategoriesCount}{" "}
                                  {scopeCategoriesCount === 1 ? <T source={"Category"} /> : <T source={"Categories"} />}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Conditions */}
                        <td className="py-3.5 px-4 text-xs text-muted-foreground">
                          <div className="space-y-0.5">
                            {p.minB2BAmount && (
                              <p className="text-[11px]"><T source={"Min $"} />{Number(p.minB2BAmount).toFixed(0)}</p>
                            )}
                            {p.minPassengerCount && (
                              <p className="text-[11px]"><T source={"Min"} />{" "}{p.minPassengerCount}{" "}<T source={"pax"} /></p>
                            )}
                            {p.earlyBookingMinDays && (
                              <p className="text-[11px]">{p.earlyBookingMinDays}<T source={"d early booking"} /></p>
                            )}
                            {!p.minB2BAmount && !p.minPassengerCount && !p.earlyBookingMinDays && (
                              <span className="text-muted-foreground/60">—</span>
                            )}
                          </div>
                        </td>

                        {/* Status */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {p.isEnabled ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                              <span className="size-1.5 rounded-full bg-emerald-500" /><T source={"Enabled"} /></span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground border border-border">
                              <span className="size-1.5 rounded-full bg-muted-foreground/60" /><T source={"Disabled"} /></span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-4 text-end whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            <Button permission="tours.pricing"
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleOpenEdit(p)}
                              className="h-8 gap-1.5 px-2.5 text-xs"
                              title={translateUi("Edit promotion details")}
                            >
                              <Pencil className="size-3.5" />
                              <span><T source={"Edit"} /></span>
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleToggleEnabled(p)}
                              className="h-8 px-2 text-muted-foreground hover:text-foreground"
                              title={p.isEnabled ? translateUi("Disable promotion rule") : translateUi("Enable promotion rule")}
                            >
                              <Power className="size-3.5" />
                              <span className="sr-only"><T source={"Toggle Status"} /></span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Card View */}
          <div className="grid gap-3 md:hidden">
            {filteredPromotions.map((p) => {
              const validity = getValidityStatus(p.validFrom, p.validTo);

              return (
                <Card key={p.id}>
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs px-2 py-0.5 rounded bg-muted border border-border font-bold">
                            {p.code}
                          </span>
                          {p.discountKind === "PERCENTAGE" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                              {p.discountValue}<T source={"% OFF"} /></span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-bold text-emerald-700">
                              ${Number(p.discountValue).toFixed(2)}<T source={"OFF"} /></span>
                          )}
                        </div>
                        <p className="font-semibold text-sm text-foreground mt-1">{p.localizedName ?? p.name}</p>
                      </div>

                      {p.isEnabled ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-700"><T source={"Enabled"} /></span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground"><T source={"Disabled"} /></span>
                      )}
                    </div>

                    <div className="text-xs text-muted-foreground space-y-1 pt-2 border-t border-border">
                      <div className="flex items-center justify-between">
                        <span><T source={"Validity:"} /></span>
                        <span className="font-medium text-foreground">
                          {formatDateDisplay(p.validFrom)} – {formatDateDisplay(p.validTo)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span><T source={"Campaign State:"} /></span>
                        <span className="font-semibold text-foreground capitalize">
                          {localizedCode(validity, translateUi)}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 flex items-center gap-2">
                      <Button permission="tours.pricing"
                        type="button"
                        variant="default"
                        size="sm"
                        onClick={() => handleOpenEdit(p)}
                        className="flex-1 h-10 gap-1.5 text-xs font-semibold"
                      >
                        <Pencil className="size-3.5" />
                        <span><T source={"Edit Promotion"} /></span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleToggleEnabled(p)}
                        className="h-10 px-3 text-xs"
                        title={p.isEnabled ? translateUi("Disable") : translateUi("Enable")}
                      >
                        <Power className="size-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* ================================================================== */}
      {/* PROMOTION BUILDER MODAL DIALOG                                     */}
      {/* ================================================================== */}
      <Pagination navigation={pagination} nextCursor={pageData.nextCursor} count={promotions.length} total={pageData.total} busy={loading || refreshing} />
      <DialogRoot open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-3xl">
          <form onSubmit={handleSavePromotion}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <BadgePercent className="size-5 text-accent" />
                <span>{editingPromotion ? <T source={"Edit Promotion Rule"} /> : <T source={"Create New Promotion Rule"} />}</span>
              </DialogTitle>
              <DialogDescription>
                {editingPromotion
                  ? <T source={"Update commercial discount configuration for \"{value0}\"."} values={{ value0: (editingPromotion.code) }} />
                  : <T source={"Configure automated commercial discounts for confirmed B2B partner bookings."} />}
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4 bg-background">
              {dialogError && (
                <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive">
                  {translateUi(String(dialogError ?? ""))}
                </div>
              )}

              {/* 1. Basics & Identifiers */}
              <div className="space-y-4 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground"><T source={"1. General Identification"} /></h4>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-name"><T source={"Campaign / Rule Name *"} /></label>
                    <Input
                      id="promo-name"
                      value={draft.name}
                      onChange={(e) => {
                        setDraft((prev) => ({ ...prev, name: e.target.value }));
                        if (!editingPromotion && !codeTouched) {
                          setDraft((prev) => ({ ...prev, code: toCodeSlug(e.target.value) }));
                        }
                      }}
                      required
                      minLength={2}
                      maxLength={160}
                      placeholder={translateUi("e.g. Early Summer 2026 Special")}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-code"><T source={"Promo Code *"} /></label>
                    <Input
                      id="promo-code"
                      value={draft.code}
                      onChange={(e) => {
                        setCodeTouched(true);
                        setDraft((prev) => ({ ...prev, code: toCodeSlug(e.target.value) }));
                      }}
                      required
                      minLength={2}
                      maxLength={50}
                      pattern="^[A-Za-z][A-Za-z0-9_-]*$"
                      className="font-mono text-xs uppercase"
                      placeholder={translateUi("e.g. SUMMER_2026")}
                    />
                    <p className="text-[11px] text-muted-foreground"><T source={"Must start with a letter and contain letters, numbers, or dashes."} /></p>
                  </div>
                </div>

                <div className="flex">
                  <label className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs font-semibold text-foreground cursor-pointer transition hover:border-accent/60">
                    <input
                      type="checkbox"
                      checked={draft.isEnabled}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, isEnabled: e.target.checked }))
                      }
                      className="size-4 rounded border-input"
                    />
                    <span><T source={"Rule is Enabled & Active for Booking Engine"} /></span>
                  </label>
                </div>
              </div>

              {/* 2. Discount Structure */}
              <div className="space-y-3 pt-2 border-t border-border">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground"><T source={"2. Discount Calculation"} /></h4>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold"><T source={"Discount Calculation Model *"} /></label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, discountKind: "PERCENTAGE" }))
                        }
                        className={[
                          "flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition shadow-2xs",
                          draft.discountKind === "PERCENTAGE"
                            ? "border-[#0b1329] dark:border-[#d4af37] bg-[#0b1329] dark:bg-[#d4af37] text-white dark:text-[#0b1329] shadow-sm font-bold"
                            : "border-[#e5e0d2] bg-white text-[#5a6378] hover:border-[#d4af37] hover:text-[#0b1329] dark:border-white/10 dark:bg-white/5 dark:text-white/70",
                        ].join(" ")}
                      >
                        <Percent className="size-4" />
                        <span><T source={"Percentage (%)"} /></span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, discountKind: "FIXED" }))
                        }
                        className={[
                          "flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition shadow-2xs",
                          draft.discountKind === "FIXED"
                            ? "border-[#0b1329] dark:border-[#d4af37] bg-[#0b1329] dark:bg-[#d4af37] text-white dark:text-[#0b1329] shadow-sm font-bold"
                            : "border-[#e5e0d2] bg-white text-[#5a6378] hover:border-[#d4af37] hover:text-[#0b1329] dark:border-white/10 dark:bg-white/5 dark:text-white/70",
                        ].join(" ")}
                      >
                        <DollarSign className="size-4" />
                        <span><T source={"Fixed Amount ($)"} /></span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-val">
                      {draft.discountKind === "PERCENTAGE"
                        ? <T source={"Percentage Value (%) *"} />
                        : <T source={"Fixed Deduction ($ USD) *"} />}
                    </label>
                    <div className="relative">
                      <Input
                        id="promo-val"
                        value={draft.discountValue}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, discountValue: e.target.value }))
                        }
                        inputMode="decimal"
                        pattern="^[0-9]+(\.[0-9]{1,2})?$"
                        required
                        placeholder={draft.discountKind === "PERCENTAGE" ? "15" : "50.00"}
                        className="pe-9 font-semibold"
                      />
                      <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                        {draft.discountKind === "PERCENTAGE" ? "%" : <T source={"USD"} />}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 pt-1">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.allowStacking}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, allowStacking: e.target.checked }))
                      }
                      className="size-4 rounded border-input"
                    />
                    <span><T source={"Allow stacking with other active promotions"} /></span>
                  </label>

                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.appliesToAddons}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, appliesToAddons: e.target.checked }))
                      }
                      className="size-4 rounded border-input"
                    />
                    <span><T source={"Apply discount to bookable tour add-ons"} /></span>
                  </label>
                </div>
              </div>

              {/* 3. Validity & Scheduling */}
              <div className="space-y-3 pt-2 border-t border-border">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground"><T source={"3. Validity Windows"} /></h4>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-valid-from"><T source={"Booking Valid From (Datetime) *"} /></label>
                    <Input
                      id="promo-valid-from"
                      type="datetime-local"
                      value={draft.validFrom}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, validFrom: e.target.value }))
                      }
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-valid-to"><T source={"Booking Valid Until (Datetime) *"} /></label>
                    <Input
                      id="promo-valid-to"
                      type="datetime-local"
                      value={draft.validTo}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, validTo: e.target.value }))
                      }
                      required
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 pt-1">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-service-from"><T source={"Travel / Service From (Optional)"} /></label>
                    <Input
                      id="promo-service-from"
                      type="date"
                      value={draft.serviceFrom}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, serviceFrom: e.target.value }))
                      }
                    />
                    <p className="text-[11px] text-muted-foreground"><T source={"Only applies to tour time slots on or after this date."} /></p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-service-to"><T source={"Travel / Service Until (Optional)"} /></label>
                    <Input
                      id="promo-service-to"
                      type="date"
                      value={draft.serviceTo}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, serviceTo: e.target.value }))
                      }
                    />
                    <p className="text-[11px] text-muted-foreground"><T source={"Only applies to tour time slots on or before this date."} /></p>
                  </div>
                </div>
              </div>

              {/* 4. Minimums & Redemption Limits */}
              <div className="space-y-3 pt-2 border-t border-border">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground"><T source={"4. Eligibility Constraints & Limits (Optional)"} /></h4>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-min-amount"><T source={"Min B2B Order ($ USD)"} /></label>
                    <Input
                      id="promo-min-amount"
                      value={draft.minB2BAmount}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, minB2BAmount: e.target.value }))
                      }
                      inputMode="decimal"
                      pattern="^[0-9]+(\.[0-9]{1,2})?$"
                      placeholder={translateUi("e.g. 500")}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-min-pax"><T source={"Min Passenger Count"} /></label>
                    <Input
                      id="promo-min-pax"
                      type="number"
                      min={1}
                      value={draft.minPassengerCount}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, minPassengerCount: e.target.value }))
                      }
                      placeholder={translateUi("e.g. 2")}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-early-days"><T source={"Book Days in Advance"} /></label>
                    <Input
                      id="promo-early-days"
                      type="number"
                      min={0}
                      value={draft.earlyBookingMinDays}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, earlyBookingMinDays: e.target.value }))
                      }
                      placeholder={translateUi("e.g. 30")}
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 pt-1">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-limit-total"><T source={"Total Campaign Redemptions Limit"} /></label>
                    <Input
                      id="promo-limit-total"
                      type="number"
                      min={1}
                      value={draft.usageLimit}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, usageLimit: e.target.value }))
                      }
                      placeholder={translateUi("Unlimited")}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="promo-limit-partner"><T source={"Limit Per Individual Partner"} /></label>
                    <Input
                      id="promo-limit-partner"
                      type="number"
                      min={1}
                      value={draft.partnerUsageLimit}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, partnerUsageLimit: e.target.value }))
                      }
                      placeholder={translateUi("Unlimited")}
                    />
                  </div>
                </div>
              </div>

              {/* 5. Catalog Applicability Scope */}
              <div className="space-y-3 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground"><T source={"5. Catalog Scope Target"} /></h4>
                  <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                    {draft.productIds.length === 0 && draft.categoryIds.length === 0
                      ? <T source={"Applies to entire catalog"} />
                      : <T source={"{value0} Products, {value1} Categories"} values={{ value0: (draft.productIds.length), value1: (draft.categoryIds.length) }} />}
                  </span>
                </div>

                {/* Categories Selector */}
                <div className="rounded-xl border border-border p-3 space-y-2 bg-muted/20">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold flex items-center gap-1.5">
                      <Tag className="size-3.5 text-accent" />
                      <span><T source={"Target Categories ("} />{draft.categoryIds.length}{" "}<T source={"selected)"} /></span>
                    </label>
                    {draft.categoryIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, categoryIds: [] }))}
                        className="text-[11px] text-muted-foreground hover:text-foreground underline"
                      ><T source={"Clear All"} /></button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1">
                    {categories.map((cat) => {
                      const isSelected = draft.categoryIds.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => toggleCategoryId(cat.id)}
                          className={[
                            "flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition shadow-2xs",
                            isSelected
                              ? "border border-[#0b1329] dark:border-[#d4af37] bg-[#0b1329] dark:bg-[#d4af37] text-white dark:text-[#0b1329] font-bold shadow-2xs"
                              : "border border-[#e5e0d2] bg-white text-[#5a6378] hover:border-[#d4af37] hover:text-[#0b1329] dark:border-white/10 dark:bg-white/5 dark:text-white/70",
                          ].join(" ")}
                        >
                          {isSelected && <Check className="size-3" />}
                          <span>{translateUi(cat.name)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Products Selector */}
                <div className="rounded-xl border border-border p-3 space-y-2 bg-muted/20">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold flex items-center gap-1.5">
                      <Layers className="size-3.5 text-accent" />
                      <span><T source={"Target Specific Products ("} />{draft.productIds.length}{" "}<T source={"selected)"} /></span>
                    </label>
                    {draft.productIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, productIds: [] }))}
                        className="text-[11px] text-muted-foreground hover:text-foreground underline"
                      ><T source={"Clear All"} /></button>
                    )}
                  </div>

                  <Input
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder={translateUi("Search products by title or SKU…")}
                    className="h-8 text-xs"
                  />

                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                    {products
                      .filter((prod) => {
                        if (!productSearch.trim()) return true;
                        const q = productSearch.toLowerCase();
                        return (
                          prod.name.toLowerCase().includes(q) ||
                          prod.code.toLowerCase().includes(q)
                        );
                      })
                      .map((prod) => {
                        const isSelected = draft.productIds.includes(prod.id);
                        return (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => toggleProductId(prod.id)}
                            className={[
                              "flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition shadow-2xs",
                              isSelected
                                ? "border border-[#0b1329] dark:border-[#d4af37] bg-[#0b1329] dark:bg-[#d4af37] text-white dark:text-[#0b1329] font-bold shadow-2xs"
                                : "border border-[#e5e0d2] bg-white text-[#5a6378] hover:border-[#d4af37] hover:text-[#0b1329] dark:border-white/10 dark:bg-white/5 dark:text-white/70",
                            ].join(" ")}
                          >
                            {isSelected && <Check className="size-3" />}
                            <span>{translateUi(prod.name)}</span>
                            <span className="text-[10px] opacity-75 font-mono">({prod.code})</span>
                          </button>
                        );
                      })}
                  </div><LookupPages lookup={productLookup} />
                </div>

                <p className="text-[11px] text-muted-foreground"><T source={"* Tip: If no specific products or categories are chosen, this promotion applies universally across your entire catalog."} /></p>
              </div>
            </DialogBody>

            <DialogFooter className="pt-4">
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={dialogBusy}><T source={"Cancel"} /></Button>
              </DialogClose>
              <Button permission="tours.pricing" type="submit" disabled={dialogBusy} className="gap-2 font-semibold">
                <Save className="size-4" />
                <span>{dialogBusy ? <T source={"Saving Rule…"} /> : <T source={"Save Promotion Rule"} />}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>
    </div>
  );
}
