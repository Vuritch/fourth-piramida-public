"use client";
import { useCan } from "@/components/access-provider";
import { useMediaQuery } from "@/lib/use-media-query";
import { MemoizedListItem } from "@/components/ui/memoized-list-item";
import { useStableRecords } from "@/lib/use-stable-records";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";

import { requestErrorMessage, fetchApiResponse as fetch, fetchApiPageResponse as fetchPage, readApiData, ApiRequestError } from "@/lib/api-fetch";

import { formatTourHours } from "@/lib/tour-hours";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { ModernImage } from "@/components/ui/modern-image";


import {
  Archive,
  Boxes,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  LoaderCircle,
  MapPin,
  MoreHorizontal,
  Plus,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { useConfirm } from "@/components/confirmation-provider";
import { toast } from "@/components/ui/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import { Card, CardContent } from "@/components/ui/card";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";
import { ActionMenu, ActionMenuItem, ActionMenuSeparator } from "@/components/ui/action-menu";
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
import { SearchInput } from "@/components/ui/search-input";
import { cn } from "@/lib/utils";

type ProductStatus =
  | "DRAFT"
  | "PUBLISHED"
  | "UNPUBLISHED"
  | "ARCHIVED";

type BookingUnit = "PER_PERSON" | "PER_VEHICLE" | "PER_GROUP" | "MIXED";

type Category = Readonly<{
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}>;

type Product = Readonly<{
  coverImage?: Readonly<{ sourceUrl: string; altText: string }> | null;
  id: string;
  code: string;
  name: string;
  localizedName?: string;
  categoryId: string;
  category: Category;
  serviceLocation: string;
  bookingUnit: BookingUnit;
  status: ProductStatus;
  hidePriceOnLanding?: boolean;
  bookingCutoffMinutes: number | null;
  durationMinutes: number | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

function statusBadge(status: ProductStatus) {
  switch (status) {
    case "PUBLISHED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
          <span className="size-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
          <T source={"Published"} />
        </span>
      );
    case "UNPUBLISHED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 border border-rose-500/25 px-2.5 py-0.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
          <span className="size-1.5 rounded-full bg-rose-500 dark:bg-rose-400" />
          <T source={"Unpublished"} />
        </span>
      );
    case "ARCHIVED":
      return <Badge variant="outline" className="text-muted-foreground"><T source="Archived" /></Badge>;
    case "DRAFT":
    default:
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/80 border border-border/70 px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
          <span className="size-1.5 rounded-full bg-muted-foreground/60" />
          <T source={"Draft"} />
        </span>
      );
  }
}


function formatDuration(minutes: number | null, t: ReturnType<typeof useT>, locale: string): string {
  if (minutes === null || minutes <= 0) return "—";
  return t("{hours} h", { hours: formatTourHours(minutes, locale) });
}

function parseRetryAfterMs(retryAfter: string | null | undefined): number {
  if (!retryAfter) return 60000;
  const seconds = Number(retryAfter);
  if (!isNaN(seconds) && seconds >= 0) return seconds * 1000;
  const parsedDate = Date.parse(retryAfter);
  if (!isNaN(parsedDate)) return Math.max(0, parsedDate - Date.now());
  return 60000;
}

import type { ProductEditorSection } from "./product-dialog";

export function ProductTable({
  onConfigureProduct,
  onNewProduct,
  onPreviewProduct,
  refreshKey = 0,
}: Readonly<{
  onConfigureProduct: (productId: string, section?: ProductEditorSection | undefined) => void;
  onNewProduct: () => void;
  onPreviewProduct?: (product: Product) => void;
  refreshKey?: number;
}>) {
  const translateUi = useT();
  const { locale } = useLocalization();
  const canEditTours = useCan("tours.edit");
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [stats, setStats] = useState({ total: 0, published: 0, unpublished: 0, draft: 0, archived: 0 });
  const [loadingMore, setLoadingMore] = useState(false);
  const requestSequence = useRef(0);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const searchTerm = search.trim();
  const [searchReset, setSearchReset] = useState(0);
  function resetSearch() { setSearch(""); setSearchReset((value) => value + 1); }
  const [statusFilter, setStatusFilter] = useState<"ALL" | ProductStatus>("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const pagination = useCursorPagination(JSON.stringify([searchTerm, statusFilter, categoryFilter]));
  const pageUrl = useCallback((cursor = pagination.cursor) => `/api/platform/catalog/products?${new URLSearchParams({
    paged: "1", limit: String(pagination.size), locale, ...(cursor ? { cursor } : {}),
    ...(searchTerm ? { search: searchTerm } : {}),
    ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
    ...(categoryFilter !== "ALL" ? { categoryId: categoryFilter } : {}),
  })}`, [searchTerm, statusFilter, categoryFilter, pagination.cursor, pagination.size, locale]);

  // Duplicate dialog state
  const [duplicateTarget, setDuplicateTarget] = useState<Product | null>(null);
  const [duplicateCode, setDuplicateCode] = useState("");
  const [duplicateName, setDuplicateName] = useState("");
  const [duplicateBusy, setDuplicateBusy] = useState(false);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);

  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const confirm = useConfirm();

  function openDuplicate(product: Product) {
    setDuplicateTarget(product);
    setDuplicateCode(`${product.code}_COPY`);
    setDuplicateName(`${product.name} (Copy)`);
    setDuplicateError(null);
  }

  async function deleteDraft(product: Product) {
    const confirmed = await confirm({
      title: translateUi("Delete this draft tour?"),
      confirmLabel: translateUi("Delete tour"),
      message: translateUi("This permanently deletes the draft tour and its setup. This can't be undone."),
      destructive: true,
    });
    if (!confirmed) return;
    setStatusBusyId(product.id);
    try {
      const response = await fetch(`/api/platform/catalog/products/${encodeURIComponent(product.id)}`, { method: "DELETE" });
      if (!response.ok) await readApiData(response);
      toast.success(translateUi("Draft tour deleted."));
    } catch (cause) {
      toast.error(cause instanceof Error ? translateUi(cause.message) : translateUi("Unable to delete the tour."));
    } finally {
      setStatusBusyId(null);
      void loadData(true);
    }
  }

  async function changeStatus(product: Product, target: "PUBLISHED" | "UNPUBLISHED" | "DRAFT" | "ARCHIVED") {
    if (
      target === "UNPUBLISHED" &&
      !(await confirm({
        title: translateUi("Unpublish this tour?"),
        confirmLabel: translateUi("Unpublish"),
        message: translateUi("Partners will no longer see or book it. You can publish it again later."),
      }))
    ) {
      return;
    }
    if (target === "DRAFT" && !(await confirm({
      title: translateUi("Restore this tour to draft?"),
      confirmLabel: translateUi("Restore to draft"),
      message: translateUi("The tour will remain hidden from partners until you publish it."),
    }))) return;
    if (target === "ARCHIVED" && !(await confirm({
      title: translateUi("Archive this tour?"),
      confirmLabel: translateUi("Archive tour"),
      message: translateUi("This tour will be hidden from partners and the public catalog. Existing bookings will be kept. You can restore it to draft later."),
    }))) return;

    setStatusBusyId(product.id);
    try {
      const post = async (status: ProductStatus) => {
        const response = await fetch(`/api/platform/catalog/products/${encodeURIComponent(product.id)}/status`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        });
        if (!response.ok) await readApiData(response);
      };

      await post(target);
      toast.success(
        translateUi(target === "PUBLISHED" ? "Tour published." : target === "DRAFT" ? "Tour restored to draft." : target === "ARCHIVED" ? "Tour archived." : "Tour unpublished.")
      );
      void loadData(true);
    } catch (cause) {
      toast.error(
        cause instanceof Error ? translateUi(cause.message) : translateUi("Unable to change the tour status.")
      );
      void loadData(true);
      if (target === "PUBLISHED") {
        onConfigureProduct(product.id, "publish");
      }
    } finally {
      setStatusBusyId(null);
    }
  }

  const [bulkBusy, setBulkBusy] = useState(false);

  async function bulkToggleLandingPrice(hide: boolean) {
    setBulkBusy(true);
    try {
      const response = await fetch("/api/platform/catalog/products/bulk-landing-price", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hidePriceOnLanding: hide }),
      });
      const data = await readApiData<{ count: number }>(response);
      const count = data?.count ?? 0;
      toast.success(
        translateUi(
          hide
            ? "All tour prices are now hidden on the landing page ({count} tours updated)."
            : "All tour prices now appear on the landing page ({count} tours updated).",
          { count }
        )
      );
      void loadData(true);
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? translateUi(cause.message)
          : translateUi("Unable to update prices visibility.")
      );
    } finally {
      setBulkBusy(false);
    }
  }

  async function toggleLandingPrice(product: Product, hide: boolean) {
    setStatusBusyId(product.id);
    try {
      const response = await fetch(`/api/platform/catalog/products/${encodeURIComponent(product.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hidePriceOnLanding: hide }),
      });
      if (!response.ok) await readApiData(response);
      toast.success(
        translateUi(
          hide
            ? "Tour price will be hidden on the landing page."
            : "Tour price will appear on the landing page."
        )
      );
      void loadData(true);
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? translateUi(cause.message)
          : translateUi("Unable to update price visibility.")
      );
    } finally {
      setStatusBusyId(null);
    }
  }

  const serverCooldownUntilRef = useRef<number>(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const activeRead = useRef<{ url: string; sequence: number } | null>(null);
  const latestLoad = useRef<(refresh?: boolean) => Promise<void>>(async () => {});

  const applyCooldown = useCallback((retryAfter: string | null | undefined) => {
    const until = Math.max(serverCooldownUntilRef.current, Date.now() + parseRetryAfterMs(retryAfter));
    serverCooldownUntilRef.current = until;
    setCooldownUntil(until);
    setCooldownSeconds(Math.max(1, Math.ceil((until - Date.now()) / 1000)));
  }, []);

  const fetchWithRetry = useCallback(async (url: string, retries = 2, signal?: AbortSignal): Promise<Response> => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (signal?.aborted) throw new Error("Aborted");
      if (Date.now() < serverCooldownUntilRef.current) throw new Error("Too many requests. Please wait before trying again.");
      try {
        const res = await fetchPage(url, { cache: "no-store", ...(signal ? { signal } : {}) });
        if (res.status === 429) {
          applyCooldown(res.headers.get("retry-after"));
          return res;
        }
        if ([502, 503, 504].includes(res.status) && attempt < retries) {
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
        return res;
      } catch (err) {
        lastError = err;
        if (signal?.aborted) throw err;
        if (err instanceof ApiRequestError) {
          if (err.status === 429) {
            applyCooldown(err.retryAfter);
            throw err;
          }
          if ([401, 403].includes(err.status) || (err.status >= 400 && err.status < 500)) {
            throw err;
          }
          if (![0, 502, 503, 504].includes(err.status)) {
            throw err;
          }
        }
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
      }
    }
    throw lastError ?? new Error("Network request failed.");
  }, [applyCooldown]);

  const loadData = useCallback(async (isRefresh = false) => {
    // Every entry point (filters, paging, Retry, focus and online) shares this gate.
    // The expiry timer reads latestLoad so it uses the latest filters, not a stale URL.
    if (Date.now() < serverCooldownUntilRef.current) return;
    const url = pageUrl();
    if (activeRead.current?.url === url) return;
    const sequence = ++requestSequence.current;
    activeRead.current = { url, sequence };
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [prodRes, catRes] = await Promise.all([
        fetchWithRetry(url),
        fetchWithRetry("/api/platform/catalog/categories"),
      ]);

      if (!prodRes.ok) throw new Error("Failed to load products.");
      if (!catRes.ok) throw new Error("Failed to load categories. Retry before relying on catalog filters.");
      if (Date.now() >= serverCooldownUntilRef.current) {
        serverCooldownUntilRef.current = 0;
      }
      const prodJson = (await prodRes.json()) as { data: { items: readonly Product[];
        nextCursor: string | null; total: number; stats: typeof stats } };
      if (!prodJson.data || !Array.isArray(prodJson.data.items) || !prodJson.data.items.every(item => item && typeof item.id === "string" && typeof item.name === "string" && typeof item.code === "string" && typeof item.status === "string") ||
        !Number.isInteger(prodJson.data.total) || prodJson.data.total < 0 || !(prodJson.data.nextCursor === null || typeof prodJson.data.nextCursor === "string") || !prodJson.data.stats || ["total", "published", "draft"].some(key => !Number.isInteger(prodJson.data.stats[key as keyof typeof stats]) || prodJson.data.stats[key as keyof typeof stats] < 0)) throw new Error("The service returned invalid Tours. Retry before continuing.");
      if (sequence !== requestSequence.current) return;
      setProducts(prodJson.data.items); setNextCursor(prodJson.data.nextCursor);
      setFilteredTotal(prodJson.data.total);
      setStats({ ...prodJson.data.stats,
        unpublished: prodJson.data.stats.unpublished ?? Math.max(0, prodJson.data.stats.total - prodJson.data.stats.published - prodJson.data.stats.draft - (prodJson.data.stats.archived ?? 0)),
        archived: prodJson.data.stats.archived ?? 0,
      });

      if (catRes.ok) {
        const catJson = (await catRes.json()) as { data: readonly Category[] };
        if (!Array.isArray(catJson.data) || !catJson.data.every(item => item && typeof item.id === "string" && typeof item.name === "string")) throw new Error("The service returned invalid categories. Retry before continuing.");
        setCategories(catJson.data);
      }
    } catch (err) {
      if (sequence !== requestSequence.current) return;
      setError(requestErrorMessage(err, "Unable to load product catalog."));
    } finally {
      if (activeRead.current?.sequence === sequence) activeRead.current = null;
      if (sequence === requestSequence.current) { setInitialLoading(false); setLoading(false); setRefreshing(false); }
    }
  }, [pageUrl, fetchWithRetry]);
  latestLoad.current = loadData;

  useEffect(() => {
    if (!cooldownUntil) return;
    const remaining = Math.max(0, cooldownUntil - Date.now());
    const timer = window.setTimeout(() => {
      setCooldownUntil(0);
      setCooldownSeconds(0);
      void latestLoad.current(true);
    }, Math.min(remaining, 2147483647));
    const ticker = window.setInterval(() => setCooldownSeconds(Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000))), 1000);
    return () => { window.clearTimeout(timer); window.clearInterval(ticker); };
  }, [cooldownUntil]);

  useEffect(() => () => { requestSequence.current++; activeRead.current = null; }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  useEffect(() => {
    function handleRecovery() {
      if (Date.now() < serverCooldownUntilRef.current) return;
      if (error) {
        void loadData(true);
      }
    }
    window.addEventListener("online", handleRecovery);
    window.addEventListener("focus", handleRecovery);
    return () => {
      window.removeEventListener("online", handleRecovery);
      window.removeEventListener("focus", handleRecovery);
    };
  }, [error, loadData]);

  const filteredProducts = useStableRecords(products);



  // Handle Duplication
  async function handleDuplicate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!duplicateTarget) return;

    setDuplicateBusy(true);
    setDuplicateError(null);

    try {
      const res = await fetch(
        `/api/platform/catalog/products/${encodeURIComponent(duplicateTarget.id)}/duplicate`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            code: duplicateCode.trim().toUpperCase(),
            name: duplicateName.trim(),
          }),
        },
      );

      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message ?? "Unable to duplicate product.");
      }

      const payload = (await res.json()) as { data: Product };
      setDuplicateTarget(null);
      void loadData(true);
      // Immediately open new duplicated product in the dialog!
      onConfigureProduct(payload.data.id);
    } catch (dupErr) {
      setDuplicateError(requestErrorMessage(dupErr, "Duplication failed."));
    } finally {
      setDuplicateBusy(false);
    }
  }

  const desktop = useMediaQuery("(min-width: 768px)");
    const renderDesktopRow = useCallback((p: Product) => (
                    <tr
                      key={p.id}
                      data-product-id={p.id}
                      className="group hover:bg-muted/30 transition-colors"
                    >
                      {/* Product Name, SKU & Location */}
                      <td className="py-3.5 px-4 max-w-0 overflow-hidden">
                        <div className="flex items-center gap-3 min-w-0">
                          {p.coverImage ? (
                            <button
                              type="button"
                              onClick={() => onConfigureProduct(p.id, "media")}
                              aria-label={translateUi("View tour photos")}
                              className="shrink-0 overflow-hidden rounded-xl border border-border/60 shadow-2xs hover:opacity-90 transition-opacity block"
                            >
                              <ModernImage
                                optimizePublic
                                sizes="64px"
                                src={p.coverImage.sourceUrl}
                                alt={p.coverImage.altText}
                                loading="lazy"
                                width={64}
                                height={48}
                                className="h-12 w-16 object-cover"
                                containerClassName="h-12 w-16"
                                showLoader={false}
                              />
                            </button>
                          ) : (
                            <div className="h-12 w-16 rounded-xl bg-muted/40 border border-border/50 flex items-center justify-center shrink-0 text-muted-foreground/50 shadow-2xs">
                              <Boxes className="size-5" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => onConfigureProduct(p.id)}
                              className="font-bold text-sm text-foreground hover:text-accent transition-colors text-start hover:underline cursor-pointer block w-full truncate"
                              title={p.localizedName ?? p.name}
                            >
                              {p.localizedName ?? p.name}
                            </button>
                            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground min-w-0">
                              <span className="font-mono text-[11px] bg-muted/70 px-1.5 py-0.5 rounded-md border border-border/60 text-muted-foreground font-semibold shrink-0">
                                {p.code}
                              </span>
                              <span className="text-muted-foreground/40 shrink-0">•</span>
                              <span className="flex items-center gap-1 text-xs text-muted-foreground truncate min-w-0">
                                <MapPin className="size-3 shrink-0 text-muted-foreground/70" />
                                <span className="truncate">{p.serviceLocation}</span>
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3.5 px-4 max-w-0 overflow-hidden">
                        <span className="inline-flex items-center gap-1.5 max-w-full rounded-lg bg-muted/50 border border-border/60 px-2.5 py-1 text-xs font-semibold text-foreground">
                          <Tag className="size-3 shrink-0 text-accent" />
                          <span className="truncate" title={p.category?.name ?? "—"}>
                            {p.category?.name ?? "—"}
                          </span>
                        </span>
                      </td>

                      {/* Duration & Cutoff */}
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-muted-foreground">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <Clock className="size-3.5 text-muted-foreground/70" />
                          <span>{formatDuration(p.durationMinutes, translateUi, locale)}</span>
                        </div>
                        <p className="text-[11px] mt-0.5 text-muted-foreground">
                          {p.bookingCutoffMinutes !== null
                            ? <T source="{hours} h cutoff" values={{ hours: formatTourHours(p.bookingCutoffMinutes, locale) }} />
                            : <T source={"No cutoff"} />}
                        </p>
                      </td>

                      {/* Status Badge */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1 items-start">
                          {statusBadge(p.status)}
                          {p.hidePriceOnLanding && (
                            <span
                              className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300"
                              title={translateUi("Price is hidden on public landing page")}
                            >
                              <EyeOff className="size-2.5" />
                              <T source="Price hidden" />
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-end whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => onConfigureProduct(p.id)}
                            className="h-8 gap-1.5 px-3 text-xs font-semibold rounded-lg border-border/80 hover:bg-accent/10 hover:border-accent hover:text-accent-foreground shadow-2xs cursor-pointer"
                          >
                            <SlidersHorizontal className="size-3.5 text-accent" />
                            <span><T source={"Configure"} /></span>
                          </Button>

                          <ActionMenu
                            trigger={
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 cursor-pointer"
                                aria-label={translateUi("Actions")}
                                title={translateUi("Actions")}
                              >
                                <MoreHorizontal className="size-4" />
                              </Button>
                            }
                          >
                            {p.status === "PUBLISHED" ? (
                              <ActionMenuItem permission="tours.publish"
                                disabled={statusBusyId === p.id}
                                onSelect={() => void changeStatus(p, "UNPUBLISHED")}
                              >
                                {statusBusyId === p.id ? (
                                  <LoaderCircle className="size-4 animate-spin text-amber-600 dark:text-amber-400" />
                                ) : (
                                  <EyeOff className="size-4 text-amber-600 dark:text-amber-400" />
                                )}
                                <span><T source={"Unpublish tour"} /></span>
                              </ActionMenuItem>
                            ) : (
                              <ActionMenuItem permission="tours.publish"
                                disabled={statusBusyId === p.id}
                                onSelect={() => void changeStatus(p, p.status === "ARCHIVED" ? "DRAFT" : "PUBLISHED")}
                              >
                                {statusBusyId === p.id ? (
                                  <LoaderCircle className="size-4 animate-spin text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                                )}
                                <span>{p.status === "ARCHIVED" ? <T source="Restore to draft" /> : <T source="Publish tour" />}</span>
                              </ActionMenuItem>
                            )}

                            {p.status !== "ARCHIVED" && (
                              <ActionMenuItem permission="tours.publish" disabled={statusBusyId === p.id}
                                onSelect={() => void changeStatus(p, "ARCHIVED")}>
                                <Archive className="size-4 text-amber-600 dark:text-amber-400" />
                                <span><T source="Archive tour" /></span>
                              </ActionMenuItem>
                            )}
                            <ActionMenuSeparator />

                            <ActionMenuItem onSelect={() => onPreviewProduct ? onPreviewProduct(p) : onConfigureProduct(p.id, "preview")}>
                              <Eye className="size-4" />
                              <span><T source="Preview as Partner" /></span>
                            </ActionMenuItem>

                            <ActionMenuItem onSelect={() => openDuplicate(p)}>
                              <Copy className="size-4" />
                              <span><T source={"Duplicate tour"} /></span>
                            </ActionMenuItem>

                            <ActionMenuSeparator />
                            <ActionMenuItem
                              permission="tours.edit"
                              disabled={statusBusyId === p.id}
                              onSelect={() => void toggleLandingPrice(p, !p.hidePriceOnLanding)}
                            >
                              {p.hidePriceOnLanding ? (
                                <>
                                  <Eye className="size-4 text-emerald-600 dark:text-emerald-400" />
                                  <span><T source="Show price on landing page" /></span>
                                </>
                              ) : (
                                <>
                                  <EyeOff className="size-4 text-amber-600 dark:text-amber-400" />
                                  <span><T source="Hide price on landing page" /></span>
                                </>
                              )}
                            </ActionMenuItem>
                            {p.status === "DRAFT" && !p.publishedAt && (
                              <>
                                <ActionMenuSeparator />
                                <ActionMenuItem permission="tours.edit" className="text-destructive focus:text-destructive" disabled={statusBusyId === p.id} onSelect={() => void deleteDraft(p)}>
                                  <Trash2 className="size-4" />
                                  <span><T source={"Delete tour"} /></span>
                                </ActionMenuItem>
                              </>
                            )}
                          </ActionMenu>
                        </div>
                      </td>
                    </tr>
                  ), [translateUi, onConfigureProduct, onPreviewProduct, changeStatus, statusBusyId, openDuplicate, toggleLandingPrice]);

  const renderMobileRow = useCallback((p: Product) => (
              <Card key={p.id} data-product-id={p.id} className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-2xs hover:shadow-xs transition-shadow">
                {p.coverImage ? (
                  <button type="button" onClick={() => onConfigureProduct(p.id, "media")} aria-label={translateUi("View tour photos")} className="block w-full">
                    <ModernImage
                      optimizePublic
                      sizes="(max-width: 640px) calc(100vw - 48px), 400px"
                      src={p.coverImage.sourceUrl}
                      alt={p.coverImage.altText}
                      loading="lazy"
                      width={400}
                      height={180}
                      className="h-36 w-full object-cover"
                      containerClassName="h-36 w-full"
                      loadingLabel={translateUi("Loading cover photo…")}
                    />
                  </button>
                ) : null}
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onConfigureProduct(p.id)}
                        className="font-bold text-base text-foreground leading-snug hover:underline text-start block w-full truncate"
                        title={p.localizedName ?? p.name}
                      >
                        {p.localizedName ?? p.name}
                      </button>
                      <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground min-w-0">
                        <span className="font-mono text-[10px] bg-muted/70 px-1.5 py-0.5 rounded-md border border-border/60 shrink-0">
                          {p.code}
                        </span>
                        <span className="shrink-0">•</span>
                        <span className="truncate">{translateUi(p.category?.name ?? "")}</span>
                      </div>
                    </div>
                    <div className="shrink-0 flex flex-col items-end gap-1">
                      {statusBadge(p.status)}
                      {p.hidePriceOnLanding && (
                        <span
                          className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300"
                          title={translateUi("Price is hidden on public landing page")}
                        >
                          <EyeOff className="size-2.5" />
                          <T source="Price hidden" />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-2 border-t border-border/50">
                    <span className="flex items-center gap-1">
                      <MapPin className="size-3 text-muted-foreground" />
                      {p.serviceLocation}
                    </span>
                    <span>{formatDuration(p.durationMinutes, translateUi, locale)}</span>
                  </div>

                  {/* Clean Touch-Friendly Action Buttons */}
                  <div className="pt-2 flex items-center gap-2">
                    <Button
                      type="button"
                      onClick={() => onConfigureProduct(p.id)}
                      className="flex-1 h-9 font-semibold text-xs gap-2 rounded-xl shadow-2xs"
                    >
                      <SlidersHorizontal className="size-3.5" />
                      <span><T source={"Configure"} /></span>
                    </Button>

                    <ActionMenu
                      trigger={
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="size-9 shrink-0 rounded-xl text-muted-foreground hover:text-foreground cursor-pointer"
                          aria-label={translateUi("Actions")}
                          title={translateUi("Actions")}
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      }
                    >
                      {p.status === "PUBLISHED" ? (
                        <ActionMenuItem permission="tours.publish"
                          disabled={statusBusyId === p.id}
                          onSelect={() => void changeStatus(p, "UNPUBLISHED")}
                        >
                          {statusBusyId === p.id ? (
                            <LoaderCircle className="size-4 animate-spin text-amber-600 dark:text-amber-400" />
                          ) : (
                            <EyeOff className="size-4 text-amber-600 dark:text-amber-400" />
                          )}
                          <span><T source={"Unpublish tour"} /></span>
                        </ActionMenuItem>
                      ) : (
                        <ActionMenuItem permission="tours.publish"
                          disabled={statusBusyId === p.id}
                          onSelect={() => void changeStatus(p, p.status === "ARCHIVED" ? "DRAFT" : "PUBLISHED")}
                        >
                          {statusBusyId === p.id ? (
                            <LoaderCircle className="size-4 animate-spin text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                          )}
                          <span>{p.status === "ARCHIVED" ? <T source="Restore to draft" /> : <T source="Publish tour" />}</span>
                        </ActionMenuItem>
                      )}

                      {p.status !== "ARCHIVED" && (
                        <ActionMenuItem permission="tours.publish" disabled={statusBusyId === p.id}
                          onSelect={() => void changeStatus(p, "ARCHIVED")}>
                          <Archive className="size-4 text-amber-600 dark:text-amber-400" />
                          <span><T source="Archive tour" /></span>
                        </ActionMenuItem>
                      )}
                      <ActionMenuSeparator />

                      <ActionMenuItem onSelect={() => onPreviewProduct ? onPreviewProduct(p) : onConfigureProduct(p.id, "preview")}>
                        <Eye className="size-4" />
                        <span><T source="Preview as Partner" /></span>
                      </ActionMenuItem>

                      <ActionMenuItem onSelect={() => openDuplicate(p)}>
                        <Copy className="size-4" />
                        <span><T source={"Duplicate tour"} /></span>
                      </ActionMenuItem>

                      <ActionMenuSeparator />
                      <ActionMenuItem
                        permission="tours.edit"
                        disabled={statusBusyId === p.id}
                        onSelect={() => void toggleLandingPrice(p, !p.hidePriceOnLanding)}
                      >
                        {p.hidePriceOnLanding ? (
                          <>
                            <Eye className="size-4 text-emerald-600 dark:text-emerald-400" />
                            <span><T source="Show price on landing page" /></span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="size-4 text-amber-600 dark:text-amber-400" />
                            <span><T source="Hide price on landing page" /></span>
                          </>
                        )}
                      </ActionMenuItem>
                      {p.status === "DRAFT" && !p.publishedAt && (
                        <>
                          <ActionMenuSeparator />
                          <ActionMenuItem permission="tours.edit" className="text-destructive focus:text-destructive" disabled={statusBusyId === p.id} onSelect={() => void deleteDraft(p)}>
                            <Trash2 className="size-4" />
                            <span><T source={"Delete tour"} /></span>
                          </ActionMenuItem>
                        </>
                      )}
                    </ActionMenu>
                  </div>
                </CardContent>
              </Card>
            ), [translateUi, onConfigureProduct, onPreviewProduct, changeStatus, statusBusyId, openDuplicate, toggleLandingPrice]);

  if (initialLoading) {
    return <TablePageSkeleton rowCount={7} />;
  }

  return (
    <div className="space-y-4">
      {/* KPI cards: each one filters the table */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label={translateUi("Filter tours by status")}>
        {([
          { id: "ALL", label: "Total Tours", value: stats.total, tone: "border-border bg-card", labelTone: "text-muted-foreground", valueTone: "" },
          { id: "PUBLISHED", label: "Published Live", value: stats.published, tone: "border-emerald-500/20 bg-emerald-500/5", labelTone: "text-emerald-700 dark:text-emerald-400", valueTone: "text-emerald-800 dark:text-emerald-300" },
          { id: "UNPUBLISHED", label: "Unpublished", value: stats.unpublished ?? Math.max(0, stats.total - stats.published - stats.draft), tone: "border-rose-500/20 bg-rose-500/5", labelTone: "text-rose-700 dark:text-rose-400", valueTone: "text-rose-800 dark:text-rose-300" },
          { id: "DRAFT", label: "Drafts", value: stats.draft, tone: "border-border bg-card", labelTone: "text-muted-foreground", valueTone: "" },
          { id: "ARCHIVED", label: "Archived", value: stats.archived, tone: "border-border bg-muted/40", labelTone: "text-muted-foreground", valueTone: "" },
        ] as const).map((card) => {
          const selected = statusFilter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setStatusFilter(card.id)}
              className={cn(
                "cursor-pointer rounded-xl border p-3.5 text-start shadow-2xs transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]",
                card.tone,
                selected && "border-[#0b1329]/25 shadow-[0_10px_28px_-6px_rgb(11_19_41/0.35)] dark:border-[#d4af37] dark:ring-2 dark:ring-[#d4af37]/70 dark:shadow-md dark:shadow-[#d4af37]/15"
              )}
            >
              <span className={cn("block text-xs font-medium", card.labelTone)}><T source={card.label} /></span>
              <span className={cn("mt-1 block text-2xl font-bold tracking-tight", card.valueTone)}>{card.value}</span>
            </button>
          );
        })}
      </div>

      {/* Unified Table Controls Container */}
      <div className="min-w-0 rounded-2xl border border-border/80 bg-card shadow-xs">
        {/* Search, Category, and Action Toolbar */}
        <div className="flex flex-col gap-2.5 p-3 sm:p-4 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            {loading || refreshing ? (
              <LoaderCircle className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-primary animate-spin" />
            ) : (
              <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-[#8a6d1f] dark:text-[#d4af37]" />
            )}
            <SearchInput
              value={search}
              resetKey={searchReset}
              onValueChange={setSearch}
              placeholder={translateUi("Search tours by title, SKU, or location…")}
              className="h-10 w-full rounded-xl bg-background ps-9 pe-8 text-xs"
            />
            {search ? (
              <button
                type="button"
                onClick={resetSearch}
                aria-label={translateUi("Clear search")}
                className="absolute end-2 top-1/2 -translate-y-1/2 flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-[#d4af37]/15 hover:text-foreground cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute end-3 top-1/2 hidden -translate-y-1/2 select-none items-center gap-1 rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:flex">
                /
              </kbd>
            )}
          </div>

          <div className="w-full sm:w-52 shrink-0">
            <Select
              aria-label={translateUi("Filter by category")}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="ALL"><T source={"All Categories ("} />{categories.length})</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {<T source={c.name} />}
                </option>
              ))}
            </Select>
          </div>

          {/* Bulk Landing Page Prices Visibility */}
          <div className="shrink-0">
            <ActionMenu
              heading={<T source="Landing Page Prices" />}
              trigger={
                <Button
                  type="button"
                  variant="outline"
                  disabled={bulkBusy}
                  className="h-10 gap-2 rounded-xl border border-input bg-background px-3 text-xs font-semibold hover:bg-muted/60"
                >
                  {bulkBusy ? (
                    <LoaderCircle className="size-4 animate-spin text-primary" />
                  ) : (
                    <Eye className="size-4 text-[#8a6d1f] dark:text-[#d4af37]" />
                  )}
                  <span><T source="Landing Prices" /></span>
                </Button>
              }
            >
              <ActionMenuItem
                permission="tours.edit"
                disabled={bulkBusy}
                onSelect={() => void bulkToggleLandingPrice(false)}
              >
                <Eye className="size-4 text-emerald-600 dark:text-emerald-400" />
                <span><T source="Show all prices on landing page" /></span>
              </ActionMenuItem>
              <ActionMenuItem
                permission="tours.edit"
                disabled={bulkBusy}
                onSelect={() => void bulkToggleLandingPrice(true)}
              >
                <EyeOff className="size-4 text-amber-600 dark:text-amber-400" />
                <span><T source="Hide all prices on landing page" /></span>
              </ActionMenuItem>
            </ActionMenu>
          </div>
        </div>
      </div>

      <p role="status" className={refreshing ? "text-xs text-muted-foreground" : "sr-only"}>
        {loading ? <T source="Loading tours…" /> : refreshing && <T source="Updating tours…" />}
      </p>
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {translateUi(String(error ?? ""))}
          {cooldownSeconds > 0 && <p className="mt-2 text-muted-foreground">{translateUi("Retrying automatically in {seconds} seconds. Your latest filters will be used.", { seconds: cooldownSeconds })}</p>}
          <Button type="button" variant="outline" disabled={loading || refreshing || cooldownSeconds > 0} className="mt-2" onClick={() => void loadData(true)}><T source="Retry Tours" /></Button>
        </div>
      )}

      {/* Main Products Presentation */}
      {filteredProducts.length === 0 ? (
        error ? null : (
        <Card className="min-h-64">
          <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center">
            <Boxes className="size-10 text-muted-foreground/60" />
            <p className="font-semibold text-lg"><T source={"No Products Found"} /></p>
            <p className="text-sm text-muted-foreground max-w-md">
              {stats.total === 0
                ? <T source={"Your product catalog is empty. Click below to create your first tour using the modern setup dialog."} />
                : <T source={"No products match the selected search criteria or filters. Try adjusting your query."} />}
            </p>
            {stats.total === 0 ? (
              <Button permission="tours.edit" onClick={onNewProduct} className="mt-2 gap-2">
                <Plus className="size-4" />
                <span><T source={"Create First Product"} /></span>
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  resetSearch();
                  setStatusFilter("ALL");
                  setCategoryFilter("ALL");
                }}
                className="mt-2"
              ><T source={"Clear All Filters"} /></Button>
            )}
          </CardContent>
        </Card>
        )
      ) : (
        <div aria-busy={loading || refreshing}>
          {/* Desktop Modern Table View (hidden on mobile) */}
          <div className="hidden md:block rounded-2xl border border-border/80 bg-card shadow-xs overflow-x-clip">
            <table className="w-full table-fixed border-separate border-spacing-0 text-start text-sm" aria-label={translateUi("Tour Products")}>
              <thead className="select-none bg-muted/40">
                <tr className="select-none">
                  <th scope="col" className="px-4 py-3.5 text-start w-[38%] border-b border-border/80 text-muted-foreground text-[11px] font-bold uppercase tracking-wider first:rounded-tl-2xl">
                    <T source={"Tour Product"} />
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-start w-[20%] border-b border-border/80 text-muted-foreground text-[11px] font-bold uppercase tracking-wider">
                    <T source={"Category"} />
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-start w-[14%] border-b border-border/80 text-muted-foreground text-[11px] font-bold uppercase tracking-wider">
                    <T source={"Duration & Cutoff"} />
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-start w-[12%] border-b border-border/80 text-muted-foreground text-[11px] font-bold uppercase tracking-wider">
                    <T source={"Status"} />
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-end w-[16%] min-w-[150px] border-b border-border/80 text-muted-foreground text-[11px] font-bold uppercase tracking-wider last:rounded-tr-2xl">
                    <T source={"Actions"} />
                  </th>
                </tr>
              </thead>
              <tbody className="[&_td]:border-b [&_td]:border-border/60 [&_tr:last-child_td]:border-b-0 [&_tr:last-child_td:first-child]:rounded-bl-2xl [&_tr:last-child_td:last-child]:rounded-br-2xl">
                {desktop && filteredProducts.map((p) => <MemoizedListItem key={p.id} item={p} render={renderDesktopRow} />)}
              </tbody>
            </table>
          </div>

          {/* Mobile High-Density Cards (visible only on < 768px) */}
          <div className="grid gap-3 md:hidden">
            {!desktop && filteredProducts.map((p) => <MemoizedListItem key={p.id} item={p} render={renderMobileRow} />)}
          </div>
        </div>
      )}

      <Pagination navigation={pagination} nextCursor={nextCursor} count={products.length} total={filteredTotal} busy={loading || refreshing} />
      {filteredProducts.length > 0 && <p className="text-xs text-muted-foreground">
        <T source={"Showing"} /> {filteredProducts.length} / {filteredTotal}
      </p>}

      {/* Duplicate Product Dialog */}
      <DialogRoot
        open={duplicateTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDuplicateTarget(null);
            setDuplicateError(null);
          }
        }}
      >
        <DialogContent>
          <form onSubmit={handleDuplicate}>
            <DialogHeader>
              <DialogTitle><T source={"Duplicate Tour Product"} /></DialogTitle>
              <DialogDescription><T source={"Create a cloned draft of “"} />{translateUi(duplicateTarget?.name ?? "")}<T source={"” with its categories, pricing structure, and configuration."} /></DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4 pt-2">
              {duplicateError && (
                <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive">
                  {translateUi(String(duplicateError ?? ""))}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold" htmlFor="dup-code"><T source={"New Product SKU Code *"} /></label>
                <Input
                  id="dup-code"
                  value={duplicateCode}
                  onChange={(e) => setDuplicateCode(e.target.value.toUpperCase())}
                  required
                  maxLength={50}
                  className="font-mono text-xs uppercase"
                  placeholder={translateUi("e.g. LUXOR_DAY_TOUR_V2")}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold" htmlFor="dup-name"><T source={"New Product Title / Name *"} /></label>
                <Input
                  id="dup-name"
                  value={duplicateName}
                  onChange={(e) => setDuplicateName(e.target.value)}
                  required
                  maxLength={160}
                  placeholder={translateUi("e.g. Luxor Day Tour with Lunch")}
                />
              </div>
            </DialogBody>

            <DialogFooter className="pt-4">
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={duplicateBusy}><T source={"Cancel"} /></Button>
              </DialogClose>
              <Button permission="tours.edit" type="submit" disabled={duplicateBusy} className="gap-2 font-semibold">
                <Copy className="size-4" />
                <span>{duplicateBusy ? <T source={"Cloning…"} /> : <T source={"Duplicate & Open Dialog"} />}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>
    </div>
  );
}
