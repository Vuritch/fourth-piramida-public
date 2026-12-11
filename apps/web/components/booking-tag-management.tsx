"use client";
import { completeSavedCallback, refreshAfterSave } from "@/lib/saved-refresh";
import { Can } from "@/components/access-provider";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";


import { useEffect, useState, useCallback, useRef } from "react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/access-button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertCircle, Check, Pencil, Plus, Search, Tag as TagIcon, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CatalogEditorElement } from "@/lib/catalog-editor-form";
import { useConfirm } from "@/components/confirmation-provider";

export type BookingTag = {
  localizedLabel?: string;
  id: string;
  label: string;
  isActive: boolean;
};

export function BookingTagManagement({
  embedded = false,
  onSaved,
}: {
  embedded?: boolean;
  onSaved?: () => void;
}) {
  const t = useT();
  const [tags, setTags] = useState<BookingTag[]>([]);
  const [id, setId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [active, setActive] = useState(true);
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(!embedded);
  const searchTerm = useDebouncedValue(search);
  const pagination = useCursorPagination(searchTerm);
  const [pageData, setPageData] = useState<{ total: number; nextCursor: string | null }>({ total: 0, nextCursor: null });
  const [loading, setLoading] = useState(true);
  const [readFailure, setReadFailure] = useState<{ key: string; message: string } | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const listKey = JSON.stringify([embedded, searchTerm, pagination.cursor, pagination.size]);
  const listError = readFailure?.key === listKey ? readFailure.message : null;
  const listPending = !listError && (loading || loadedKey !== listKey);
  const loadSequence = useRef(0);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    setReadFailure(null);
    try {
      const url = embedded
        ? `/api/platform/booking-tags${searchTerm ? `?${new URLSearchParams({ search: searchTerm })}` : ""}`
        : `/api/platform/booking-tags?${new URLSearchParams({ paged: "1", limit: String(pagination.size), search: searchTerm, ...(pagination.cursor ? { cursor: pagination.cursor } : {}) })}`;
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("Booking tags could not be loaded.");
      const json = (await response.json()) as { data: BookingTag[] | { items: BookingTag[]; total: number; nextCursor: string | null } };
      if (sequence !== loadSequence.current) return;
      setLoadedKey(listKey);
      if (Array.isArray(json.data)) {
        setTags(json.data);
        setPageData({ total: json.data.length, nextCursor: null });
      } else {
        setTags(json.data.items);
        setPageData(json.data);
      }
      return true;
    } catch (cause) {
      if (sequence === loadSequence.current) setReadFailure({ key: listKey, message: requestErrorMessage(cause, "Booking tags could not be loaded.") });
      return false;
    } finally { if (sequence === loadSequence.current) setLoading(false); }
  }, [embedded, searchTerm, pagination.cursor, pagination.size, listKey]);

  useEffect(() => {
    void load();
    return () => { loadSequence.current++; };
  }, [load]);

  async function save(): Promise<boolean> {
    if (busy) return false;
    if (label.trim().length < 2 || label.trim().length > 80) { setError(t("Tag label must be between 2 and 80 characters.")); return false; }
    setBusy(true);
    setError("");
    const cleanReason = reason.trim() || (id ? "Updated booking tag configuration" : "Configured during product setup");





    try {
      const response = await fetch(`/api/platform/booking-tags${id ? `/${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: label.trim(), isActive: active, reason: cleanReason }),
      });
      if (!response.ok) {
        const body = (await response.json()) as { message?: string };
        throw new Error(body.message ?? "Unable to save booking tag.");
      }
      await refreshAfterSave(load);
      setId(null);
      setLabel("");
      setReason("");
      setActive(true);
      setShowCreateForm(!embedded);
      await completeSavedCallback(() => onSaved?.());
      return true;
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to save booking tag. Your edits are retained. Please try again."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function startEdit(tag: BookingTag) {
    setId(tag.id);
    setLabel(tag.label);
    setActive(tag.isActive);
    setReason("");
    setShowCreateForm(true);
  }

  function cancelEdit() {
    setId(null);
    setLabel("");
    setReason("");
    setActive(true);
    setShowCreateForm(!embedded);
  }

  const confirm = useConfirm();

  async function deleteTag(tag: BookingTag) {
    const confirmed = await confirm({
      title: t("Delete booking tag"),
      message: t("Are you sure you want to permanently delete this tag? This action cannot be undone."),
      confirmLabel: t("Delete tag"),
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/platform/booking-tags/${tag.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = (await response.json()) as { message?: string };
        throw new Error(body.message ?? "Unable to delete booking tag.");
      }
      await refreshAfterSave(load);
      if (id === tag.id) {
        cancelEdit();
      }
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to delete booking tag."));
    } finally {
      setBusy(false);
    }
  }

  const filteredTags = loadedKey === listKey ? tags : [];

  return (
    <div id="product-tags-editor" ref={node => { if (node) (node as CatalogEditorElement).__submitAsync = async () => showCreateForm ? save() : true; }} className="space-y-6">
      {!embedded ? (
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            <T source="Dynamic Booking Tags" />
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            <T source="Manage reusable tags. Translate tag labels in the language editor or JSON import. Partners may also add custom tags for one booking." />
          </p>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <TagIcon className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">
                <T source="Dynamic booking tags" />
              </h3>
              <p className="text-xs text-muted-foreground">
                <T source="Global operational tags available across all tours. Partners can select them during booking." />
              </p>
            </div>
          </div>
          {!showCreateForm && (
            <Button permission="tags.edit"
              type="button"
              size="sm"
              onClick={() => {
                cancelEdit();
                setShowCreateForm(true);
              }}
              className="gap-1.5 self-start sm:self-auto text-xs font-semibold"
            >
              <Plus className="size-3.5" />
              <span><T source="Create Tag" /></span>
            </Button>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(error)}</span>
        </div>
      )}

      {showCreateForm && (
        <div className="rounded-2xl border border-primary/25 bg-card p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <h4 className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-1.5">
              <TagIcon className="size-3.5 text-primary" />
              {id ? <T source="Edit booking tag" /> : <T source="Create new booking tag" />}
            </h4>
            <Button type="button" variant="ghost" size="icon" onClick={cancelEdit} className="size-7">
              <X className="size-4" />
              <span className="sr-only"><T source="Cancel" /></span>
            </Button>
          </div>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-xs font-semibold">
                <span className="text-foreground"><T source="Tag label" /> *</span>
                <Input
                  maxLength={80}
                  value={label}
                  disabled={busy}
                  placeholder={t("e.g. Vegetarian, Wheelchair, VIP, Front Row")}
                  onChange={(e) => setLabel(e.target.value)}
                  className="text-xs"
                />
              </label>

              <label className="grid gap-1.5 text-xs font-semibold">
                <span className="text-foreground"><T source="Change reason (optional)" /></span>
                <Input
                  value={reason}
                  maxLength={1000}
                  disabled={busy}
                  placeholder={t("Optional note (e.g. Configured for tour operations)")}
                  onChange={(e) => setReason(e.target.value)}
                  className="text-xs"
                />
              </label>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="tag-is-active"
                checked={active}
                disabled={busy}
                onChange={(e) => setActive(e.target.checked)}
                className="size-4 rounded border-input text-primary focus:ring-primary cursor-pointer"
              />
              <label htmlFor="tag-is-active" className="text-xs font-medium cursor-pointer text-foreground">
                <T source="Active (available for partners to select)" />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
              <Button type="button" variant="outline" size="sm" onClick={cancelEdit} className="text-xs font-semibold">
                <T source="Cancel" />
              </Button>
              <Button permission="tags.edit"
                type="button"
                size="sm"
                disabled={busy || !label.trim()}
                onClick={() => void save()}
                className="gap-1.5 text-xs font-semibold"
              >
                <Check className="size-3.5" />
                <span>{id ? <T source="Update tag" /> : <T source="Save tag" />}</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              aria-label={t("Search tags")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("Search tags…")}
              className="pl-8 text-xs"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {filteredTags.length} {filteredTags.length === 1 ? t("tag") : t("tags")}
            </span>
          </div>
        </div>

        {listError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 p-3 text-sm text-destructive">
          <div><p>{t(listError)}</p>{filteredTags.length > 0 && <p><T source="Showing the last loaded results." /></p>}</div>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}><T source="Retry" /></Button>
        </div>}
        <p role="status" className="sr-only">{listPending && <T source="Loading records…" />}</p>
        {listPending && filteredTags.length === 0 ? (
          <div aria-busy="true" className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map(index => <Skeleton key={index} className="h-14 w-full" />)}
          </div>
        ) : filteredTags.length === 0 ? (
          !listError && <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
            {search ? <T source="No tags matching your search." /> : <T source="No booking tags created yet. Click 'Create Tag' above to add one." />}
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTags.map((tag) => (
              <div
                key={tag.id}
                className="flex items-center justify-between gap-2.5 rounded-xl border border-border bg-card p-3 shadow-2xs hover:shadow-xs transition"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      "size-2 rounded-full shrink-0",
                      tag.isActive ? "bg-emerald-500" : "bg-muted-foreground/40",
                    )}
                  />
                  <span className="font-semibold text-xs text-foreground truncate" title={tag.localizedLabel ?? tag.label}>
                    {tag.localizedLabel ?? tag.label}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={cn(
                      "text-[10px] font-semibold px-2 py-0.5 rounded-full border",
                      tag.isActive
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                        : "bg-muted text-muted-foreground border-border",
                    )}
                  >
                    {tag.isActive ? <T source="Active" /> : <T source="Archived" />}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => startEdit(tag)}
                    className="h-7 px-2 text-xs"
                    title={t("Edit tag")}
                  >
                    <Pencil className="size-3" />
                    <span className="sr-only"><T source="Edit" /></span>
                  </Button>
                  <Button permission="tags.edit"
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void deleteTag(tag)}
                    disabled={busy}
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                    title={t("Delete tag")}
                  >
                    <Trash2 className="size-3" />
                    <span className="sr-only"><T source="Delete tag" /></span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {!embedded && (
        <Pagination navigation={pagination} nextCursor={pageData.nextCursor} count={tags.length} total={loadedKey === listKey ? pageData.total : undefined}
          busy={listPending || busy} countPending={listPending && loadedKey !== listKey} />
      )}
    </div>
  );
}

export function ProductBookingTagsSection() {
  const t = useT();
  const [tags, setTags] = useState<BookingTag[]>([]);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/platform/booking-tags", { cache: "no-store" });
      if (!response.ok) throw new Error("Booking tags could not be loaded.");
      const json = (await response.json()) as { data: BookingTag[] };
      setTags(json.data.filter((item) => item.isActive));
      setError(""); return true;
    } catch (cause) {
      setError(requestErrorMessage(cause, "Booking tags could not be loaded.")); return false;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleQuickAdd() {
    const trimmed = newLabel.trim();
    if (!trimmed) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/platform/booking-tags", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: trimmed,
          isActive: true,
          reason: "Configured during tour product setup",
        }),
      });
      if (!response.ok) {
        const body = (await response.json()) as { message?: string };
        throw new Error(body.message ?? "Unable to create booking tag.");
      }
      setNewLabel("");
      setShowQuickAdd(false);
      await refreshAfterSave(load);
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to create booking tag."));
    } finally {
      setSaving(false);
    }
  }

  const confirm = useConfirm();

  async function deleteTag(tag: BookingTag) {
    const confirmed = await confirm({
      title: t("Delete booking tag"),
      message: t("Are you sure you want to permanently delete this tag? This action cannot be undone."),
      confirmLabel: t("Delete tag"),
      destructive: true,
    });
    if (!confirmed) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/platform/booking-tags/${tag.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = (await response.json()) as { message?: string };
        throw new Error(body.message ?? "Unable to delete booking tag.");
      }
      await refreshAfterSave(load);
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to delete booking tag."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 md:col-span-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <TagIcon className="size-4 text-primary" />
            <h4 className="text-sm font-semibold text-foreground">
              <T source="Dynamic Booking Tags" />
            </h4>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            <T source="Reusable tags available for reservations of this tour (e.g. Dietary, Accessibility, VIP)." />
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowQuickAdd(!showQuickAdd)}
          className="gap-1.5 self-start sm:self-auto text-xs font-semibold h-8"
        >
          {showQuickAdd ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
          <span>{showQuickAdd ? <T source="Cancel" /> : <T source="Add Booking Tag" />}</span>
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {t(error)}
        </p>
      )}

      {showQuickAdd && (
        <div className="flex items-center gap-2 pt-1">
          <Input
            value={newLabel}
            maxLength={80}
            disabled={saving}
            placeholder={t("e.g. Vegetarian, Wheelchair, VIP, Front Row")}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleQuickAdd();
              }
            }}
            className="text-xs max-w-sm"
          />
          <Button permission="tags.edit"
            type="button"
            size="sm"
            disabled={saving || !newLabel.trim()}
            onClick={() => void handleQuickAdd()}
            className="text-xs font-semibold h-9"
          >
            <T source="Save" />
          </Button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        {tags.length === 0 ? (
          <span className="text-xs text-muted-foreground italic">
            <T source="No active booking tags yet. Click 'Add Booking Tag' to create one." />
          </span>
        ) : (
          tags.map((tag) => (
            <Badge
              key={tag.id}
              variant="outline"
              className="text-xs py-1 px-2.5 bg-background font-medium gap-1.5 text-foreground group pr-1.5"
            >
              <TagIcon className="size-3 text-muted-foreground" />
              <span>{tag.localizedLabel ?? tag.label}</span>
              <Can permission="tags.edit"><button
                type="button"
                onClick={() => void deleteTag(tag)}
                disabled={saving}
                className="opacity-40 hover:opacity-100 hover:text-destructive transition-opacity p-0.5 rounded cursor-pointer"
                title={t("Delete tag")}
              >
                <Trash2 className="size-3" />
                <span className="sr-only"><T source="Delete tag" /></span>
              </button></Can>
            </Badge>
          ))
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">
        <T source="Manage all booking tags in the product's Operations tab under Booking Tags." />
      </p>
    </div>
  );
}
