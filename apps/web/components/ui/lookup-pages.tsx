"use client";
import { useT } from "@/components/localization-provider";
import { Pagination, type useCursorPagination } from "@/components/ui/pagination";
import { Button } from "./button";
export function LookupPages({ lookup }: { lookup: { pagination: ReturnType<typeof useCursorPagination>; total: number; nextCursor: string | null; loading: boolean; error: string | null; retry?: () => void } }) {
  const t = useT();
  return <>{lookup.error && <div role="alert" className="mt-2 text-xs text-destructive"><p>{t(lookup.error)}</p>{lookup.retry && <Button type="button" size="sm" variant="outline" disabled={lookup.loading} onClick={lookup.retry}>{t("Retry")}</Button>}</div>}
    {(lookup.nextCursor || lookup.pagination.page > 1) && <div className="mt-3"><Pagination label={t("Option pages")} navigation={lookup.pagination} nextCursor={lookup.nextCursor} count={Math.max(0, Math.min(lookup.total - (lookup.pagination.page - 1) * lookup.pagination.size, lookup.pagination.size))} total={lookup.total} busy={lookup.loading} /></div>}</>;
}
