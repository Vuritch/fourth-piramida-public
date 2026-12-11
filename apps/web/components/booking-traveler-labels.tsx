"use client";
import { memo, useMemo } from "react";
import { useCommittedCallback } from "@/lib/use-committed-callback";
import { T, useT } from "@/components/localization-provider";
import { Input } from "@/components/ui/input";
const TravelerLabel = memo(function TravelerLabel({ ordinal, name, kind, number, disabled, onChange }: Readonly<{
  ordinal: number; name: string; kind: "Adult {number}" | "Child {number}" | "Infant {number}"; number: number;
  disabled: boolean; onChange: (ordinal: number, name: string | null) => void;
}>) {
  const t = useT();
  return <label className="grid gap-1">{t(kind, { number })}<Input value={name} maxLength={200} disabled={disabled} placeholder={t("Optional label / name")} onChange={(event) => onChange(ordinal, event.target.value || null)} /></label>;
});

export const BookingTravelerLabels = memo(function BookingTravelerLabels({ adultCount, childCount, infantCount, passengers, disabled, onChange }: Readonly<{
  adultCount: number; childCount: number; infantCount: number; passengers: readonly { ordinal: number; name?: string | null; ageYears?: number }[];
  disabled: boolean; onChange: (ordinal: number, name: string | null) => void;
}>) {
  const handleChange = useCommittedCallback(onChange);
  const names = useMemo(() => {
    const result = new Map<number, string>();
    for (const item of passengers) if (!result.has(item.ordinal)) result.set(item.ordinal, item.name ?? "");
    return result;
  }, [passengers]);
  return <details className="rounded-lg border p-3 text-sm"><summary className="cursor-pointer"><T source="Optional traveler labels for documents" /></summary><p className="my-3 text-xs text-muted-foreground"><T source="Names are optional labels. Full traveler details are not required." /></p><div className="grid gap-3 sm:grid-cols-2">{Array.from({ length: Math.min(adultCount + childCount + infantCount, 100) }, (_, ordinal) => {
    return <TravelerLabel key={ordinal} ordinal={ordinal} name={names.get(ordinal) ?? ""} kind={ordinal < adultCount ? "Adult {number}" : ordinal < adultCount + childCount ? "Child {number}" : "Infant {number}"} number={ordinal < adultCount ? ordinal + 1 : ordinal < adultCount + childCount ? ordinal - adultCount + 1 : ordinal - adultCount - childCount + 1} disabled={disabled} onChange={handleChange} />;
  })}</div></details>;
});
