"use client";

import { T } from "@/components/localization-provider";

export function VoucherManifest({
  passengers,
}: {
  passengers: readonly { readonly name: string; readonly ageGroup?: string | null | undefined }[];
}) {
  if (!passengers.length) return null;

  return (
    <div className="rounded-2xl border border-border/80 bg-muted/30 p-4 space-y-2">
      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
        <T source="Registered Travelers Manifest" />
      </span>
      <div className="flex flex-wrap gap-2 pt-1">
        {passengers.map((p, idx) => (
          <span
            key={idx}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-background px-2.5 py-1 text-xs text-foreground"
          >
            <span className="font-semibold">{p.name}</span>
            {p.ageGroup && (
              <span className="text-[10px] text-muted-foreground">
                (
                {(() => {
                  const norm = p.ageGroup.trim().toLowerCase();
                  if (norm === "adult") return <T source="Adult" />;
                  if (norm === "child") return <T source="Child" />;
                  if (norm === "infant") return <T source="Infant" />;
                  return p.ageGroup;
                })()}
                )
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
