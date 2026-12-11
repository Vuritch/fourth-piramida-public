"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCursorPagination } from "@/components/ui/pagination";
import { requestErrorMessage, fetchApiResponse } from "@/lib/api-fetch";
import { useDebouncedValue } from "@/lib/use-debounced-value";

export function usePagedLookup<T extends { id: string }>(endpoint: string, search: string, selectedId = "", enabled = true, initialSize = 50, pinSelected = true, debounceDelay = 200) {
  const term = useDebouncedValue(search, debounceDelay);
  const pagination = useCursorPagination(JSON.stringify([endpoint, term]), initialSize);
  const [state, setState] = useState<{ items: T[]; total: number; nextCursor: string | null; selected?: T | null; loading: boolean; error: string | null }>({ items: [], total: 0, nextCursor: null, loading: true, error: null });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled) { setState({ items: [], total: 0, nextCursor: null, loading: false, error: null }); return; }
    const controller = new AbortController(); setState((current) => ({ ...current, loading: true, error: null }));
    const url = new URL(endpoint, window.location.origin);
    url.searchParams.set("paged", "1"); url.searchParams.set("limit", String(pagination.size));
    if (term) url.searchParams.set("search", term);
    if (selectedId) url.searchParams.set("selectedId", selectedId);
    if (pagination.cursor) url.searchParams.set("cursor", pagination.cursor);
    void fetchApiResponse(url, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      const payload = await response.json() as { data?: { items: T[]; selected?: T | null; total: number; nextCursor: string | null }; message?: string };
      if (!response.ok || !payload.data) throw new Error(payload.message ?? "Options could not be loaded.");
      const page = payload.data;
      const validItem = (item: unknown) => item && typeof item === "object" && "id" in item && typeof item.id === "string";
      if (!Array.isArray(page.items) || page.items.length > 200 || !page.items.every(validItem) || !Number.isInteger(page.total) || page.total < 0 ||
        !(page.nextCursor === null || typeof page.nextCursor === "string" && page.nextCursor.length > 0) || !(page.selected == null || validItem(page.selected)))
        throw new Error("The service returned invalid options. Retry before continuing.");
      if (!controller.signal.aborted) setState({ items: pinSelected && page.selected && !page.items.some(row=>row.id===page.selected?.id) ? [page.selected,...page.items] : page.items, selected: page.selected ?? null, total: page.total, nextCursor: page.nextCursor, loading: false, error: null });
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setState({ items: [], total: 0, nextCursor: null, loading: false, error: requestErrorMessage(cause, "Options could not be loaded.") }); });
    return () => controller.abort();
  }, [endpoint, term, selectedId, pagination.cursor, pagination.size, enabled, retry, pinSelected]);
  const retryLookup = useCallback(() => setRetry(value => value + 1), []);
  return useMemo(() => ({ ...state, pagination, retry: retryLookup }), [state, pagination, retryLookup]);
}
