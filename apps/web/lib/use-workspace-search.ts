"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { searchKinds, type SearchKind, type SearchResult } from "@fourth-piramida/access";
import { requestErrorMessage, ApiRequestError, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { safeApplicationLink } from "@/lib/safe-navigation";
import { useAccess } from "@/components/access-provider";

type SearchPage = { items: readonly SearchResult[]; nextCursor: string | null; availableKinds?: readonly SearchKind[] };
export async function readSearchPage(response: Response): Promise<SearchPage> {
  const page = await readApiData<SearchPage>(response, "Unable to search records.");
  if (!page || !Array.isArray(page.items) || !(page.nextCursor === null || typeof page.nextCursor === "string" && page.nextCursor.length > 0) ||
      !page.items.every(row => row && searchKinds.includes(row.kind) && [row.id, row.title, row.subtitle, row.href].every(value => typeof value === "string") && safeApplicationLink(row.href) && (row.snippet === undefined || typeof row.snippet === "string") && (row.source === undefined || typeof row.source === "string")) ||
      page.availableKinds && (!Array.isArray(page.availableKinds) || !page.availableKinds.every(kind => searchKinds.includes(kind)))) {
    throw new Error("The service returned invalid search results. Please try again.");
  }
  return page;
}
export const searchResultKey = (row: SearchResult) => `${row.kind}:${row.source ?? ""}:${row.id}`;
function unique(rows: readonly SearchResult[]) { return [...new Map(rows.map(row => [searchResultKey(row), row])).values()]; }

export function useWorkspaceSearch(mode: "platform" | "partner", query: string, kind: SearchKind | "ALL", enabled = true) {
  const access = useAccess();
  const [retryKey, setRetryKey] = useState(0);
  const trimmed = query.trim();
  const scope = JSON.stringify([mode, trimmed, kind, enabled, retryKey, access?.userId, access?.partnerCompanyId, access?.owner, access?.permissions, access?.bookingScope, access?.suspended, access?.expired]);
  const current = useRef(scope); current.current = scope;
  const authority = JSON.stringify([mode,access?.userId,access?.partnerCompanyId,access?.owner,access?.permissions,access?.bookingScope,access?.suspended,access?.expired]);
  const previousAuthority = useRef(authority);
  const pageRequest = useRef<AbortController | null>(null);
  const loadingPage = useRef(false);
  const [state, setState] = useState<{ scope: string; items: readonly SearchResult[]; nextCursor: string | null; availableKinds?: readonly SearchKind[]; loading: boolean; loadingMore: boolean; error: string | null; moreError: string | null; restartRequired?: boolean }>({ scope, items: [], nextCursor: null, loading: false, loadingMore: false, error: null, moreError: null });
  const active = enabled && Boolean(trimmed) && !access?.suspended && !access?.expired;

  useEffect(() => {
    const controller = new AbortController();
    pageRequest.current?.abort(); loadingPage.current = false;

    if (!active) {
      setState({ scope, items: [], nextCursor: null, loading: false, loadingMore: false, error: null, moreError: null });
      return () => controller.abort();
    }

    const sameAuthority = previousAuthority.current === authority;
    previousAuthority.current = authority;

    // Keep existing items while typing to eliminate flickering/lag, only clearing if transitioning from empty
    setState(prev => ({
      scope,
      items: sameAuthority && prev.scope.startsWith(`["${mode}",`) && prev.items.length > 0 ? prev.items : [],
      nextCursor: null,
      loading: true,
      loadingMore: false,
      error: null,
      moreError: null
    }));

    const timer = setTimeout(async () => {
      try {
        const page = await readSearchPage(await fetch(`/api/${mode}/search`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: trimmed, paged: "1", limit: 25, kind }), cache: "no-store", signal: controller.signal }));
        if (!controller.signal.aborted && current.current === scope) {
          const items = unique(page.items);
          const result: SearchPage = {
            items,
            nextCursor: page.nextCursor,
            ...(page.availableKinds ? { availableKinds: page.availableKinds } : {}),
          };
          setState({ scope, ...result, loading: false, loadingMore: false, error: null, moreError: null });
        }
      } catch (cause) {
        if (!controller.signal.aborted && current.current === scope) {
          setState(value => ({ ...value, loading: false, error: requestErrorMessage(cause, "Unable to search records.") }));
        }
      }
    }, 150);

    return () => { clearTimeout(timer); controller.abort(); pageRequest.current?.abort(); };
  }, [scope, active, trimmed, kind, mode, retryKey, access?.userId, access?.partnerCompanyId]);
  useEffect(() => { try { localStorage.removeItem("fp_recent_searches_platform"); localStorage.removeItem("fp_recent_searches_partner"); } catch { /* Storage can be unavailable. */ } }, []);

  const loadMore = useCallback(async (retry = false) => {
    if (current.current !== scope || !active || state.scope !== scope || state.loading || loadingPage.current || !state.nextCursor || state.moreError && !retry) return;
    loadingPage.current = true;
    const controller = new AbortController(); pageRequest.current?.abort(); pageRequest.current = controller;
    setState(value => ({ ...value, loadingMore: true, moreError: null }));
    try {
      const page = await readSearchPage(await fetch(`/api/${mode}/search`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: query.trim(), paged: "1", limit: 25, cursor: state.nextCursor, kind }), cache: "no-store", signal: controller.signal }));
      if (page.nextCursor === state.nextCursor) throw new Error("Search could not advance to the next page. Please try again.");
      if (!controller.signal.aborted && current.current === scope) setState(value => ({ ...value, items: unique([...value.items, ...page.items]), nextCursor: page.nextCursor, loadingMore: false }));
    } catch (cause) {
      if (!controller.signal.aborted && current.current === scope) setState(value => ({ ...value, loadingMore: false, moreError: requestErrorMessage(cause, "Unable to load more records."), restartRequired: cause instanceof ApiRequestError && cause.status === 400 }));
    } finally { if (pageRequest.current === controller) loadingPage.current = false; }
  }, [scope, active, state, query, kind, mode]);
  return {
    ...(state.scope === scope ? state : { items: [], nextCursor: null, availableKinds: undefined, loading: active, loadingMore: false, error: null, moreError: null }),
    loadMore,
    retry: () => {
      return state.moreError && !state.restartRequired ? void loadMore(true) : setRetryKey(value => value + 1);
    }
  };
}
