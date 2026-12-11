"use client";
import { useEffect, useRef, useState } from "react";
import { apiFetch, requestErrorMessage } from "./api-fetch";
import type { PublicCatalogPage } from "./public-catalog";

export function usePublicCatalog(initial: PublicCatalogPage, filters: Record<string, string>, locale: string, initialError: string | null = null) {
  const key = new URLSearchParams({ ...filters, locale }).toString();
  const [state, setState] = useState({ key, page: initial, error: initialError });
  const [ready, setReady] = useState(false);
  const initialKey = useRef<string | null>(key);

  useEffect(() => {
    setReady(true);
    if (initialKey.current === key) return;
    initialKey.current = null;
    const controller = new AbortController();
    apiFetch<PublicCatalogPage>("/api/public/catalog/browse?" + key, { signal: controller.signal }, 25000)
      .then(page => { if (!controller.signal.aborted) setState({ key, page, error: null }); })
      .catch(error => {
        if (!controller.signal.aborted) setState(previous => ({ ...previous, key, error: requestErrorMessage(error) }));
      });
    return () => controller.abort();
  }, [key]);

  const busy = state.key !== key;
  return { page: state.page, error: busy ? null : state.error, busy, ready };
}
