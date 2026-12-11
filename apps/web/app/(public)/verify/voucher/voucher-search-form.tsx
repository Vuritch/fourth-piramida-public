"use client";

import { useT, T } from "@/components/localization-provider";
import { Search } from "lucide-react";

export function VoucherSearchForm() {
  const t = useT();

  return (
    <form method="GET" action="/verify/voucher" className="flex flex-col sm:flex-row gap-2.5 max-w-md mx-auto">
      <input
        type="text"
        name="ref"
        placeholder={t("FP-2026-...")}
        required
        className="flex-1 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-primary shadow-sm"
      />
      <button
        type="submit"
        className="fp-primary-action inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold hover:bg-primary/90 transition shadow-sm"
      >
        <Search className="size-4" />
        <span><T source="Verify Pass" /></span>
      </button>
    </form>
  );
}
