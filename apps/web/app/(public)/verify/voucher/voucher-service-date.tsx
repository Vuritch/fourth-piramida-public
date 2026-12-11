"use client";

import { uiDateTimeFormat } from "@/lib/locale-format";
import { T, useLocalization } from "@/components/localization-provider";

export function VoucherServiceDate({ serviceDate }: { serviceDate: string | null }) {
  const localization = typeof useLocalization === "function" ? useLocalization() : null;
  const locale = localization?.locale;
  const defaultLocale = localization?.defaultLocale;
  const effectiveLocale = !locale || locale === "und" ? (defaultLocale && defaultLocale !== "und" ? defaultLocale : "en") : locale;

  if (!serviceDate) return <span><T source="Date pending" /></span>;
  try {
    const [year, month, day] = serviceDate.split("-").map(Number);
    if (year && month && day) {
      const date = new Date(Date.UTC(year, month - 1, day));
      const formattedDate = uiDateTimeFormat(effectiveLocale, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(date);
      return <span>{formattedDate}</span>;
    }
    return <span>{serviceDate}</span>;
  } catch {
    return <span>{serviceDate}</span>;
  }
}
