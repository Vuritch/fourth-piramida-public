"use client";
import { fetchApiResponse as fetch } from "@/lib/api-fetch";
import { useEffect, useId, useState } from "react";
import { T, useT } from "@/components/localization-provider";
import { Check, ChevronDown, ChevronUp, Tag as TagIcon, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Tag = { id: string; label: string; localizedLabel?: string; isActive?: boolean };

function formatTagDisplay(raw: string): string {
  const demoMatch = raw.match(/^([a-zA-Z\s]+?)\s+Demo\s+\d+$/i);
  if (demoMatch && demoMatch[1]) {
    const root = demoMatch[1].trim();
    if (/accessibility/i.test(root)) return "Accessibility Assistance";
    if (/airport/i.test(root)) return "Airport Transfer";
    if (/vip/i.test(root)) return "VIP Handling";
    if (/urgent/i.test(root)) return "Urgent Priority";
    if (/family/i.test(root)) return "Family / Children";
    if (/group/i.test(root)) return "Group Booking";
    if (/arabic/i.test(root)) return "Arabic Speaker";
    if (/german/i.test(root)) return "German Speaker";
    return root;
  }
  return raw;
}

export function BookingTagsPicker({
  mode,
  ids,
  custom,
  onChange,
  disabled = false,
  notes = "",
  onNotesChange,
  notesInputId,
}: Readonly<{
  mode: "partner" | "platform";
  ids: string[];
  custom: string[];
  onChange: (ids: string[], custom: string[]) => void;
  disabled?: boolean;
  notes?: string;
  onNotesChange?: (value: string) => void;
  notesInputId?: string;
}>) {
  const t = useT();
  const generatedNotesId = useId(), notesId = notesInputId ?? generatedNotesId;
  const [tags, setTags] = useState<Tag[]>([]);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/${mode}/booking-tags`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Booking tags could not be loaded.");
        return (await response.json() as { data: Tag[] }).data;
      })
      .then(setTags)
      .catch(() => {
        if (!controller.signal.aborted) setError("Booking tags could not be loaded.");
      });
    return () => controller.abort();
  }, [mode]);

  function toggleTag(tagId: string, isChecked: boolean) {
    if (isChecked) {
      onChange([...ids, tagId], custom);
    } else {
      onChange(ids.filter((id) => id !== tagId), custom);
    }
  }

  function removeCustomTag(tagToRemove: string) {
    onChange(ids, custom.filter((tag) => tag !== tagToRemove));
  }

  const availableTags: Tag[] = [
    ...tags.filter((tag) => tag.isActive !== false || ids.includes(tag.id)),
    ...ids
      .filter((id) => !tags.some((tag) => tag.id === id))
      .map((id) => ({ id, label: t("Archived tag"), isActive: false })),
  ];

  // Show selected tags first, plus top tags up to 6 when collapsed
  const visibleTags = expanded
    ? availableTags
    : availableTags.filter((tag, idx) => ids.includes(tag.id) || idx < 6);

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card/60 p-4 shadow-2xs">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="size-6 rounded-lg bg-primary/10 text-primary grid place-items-center">
            <TagIcon className="size-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h5 className="font-bold text-xs text-foreground tracking-tight">
                <T source="Special Requests & Notes" />
              </h5>
            </div>
            <p className="text-[11px] text-muted-foreground">
              <T source="Special requirements for operations, guides, or dietary preferences." />
            </p>
          </div>
        </div>
        {(ids.length > 0 || custom.length > 0) && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 shrink-0">
            <T source="{count} selected" values={{ count: ids.length + custom.length }} />
          </span>
        )}
      </div>

      {error && <p role="alert" className="text-xs text-destructive">{t(error)}</p>}
      {onNotesChange && (
        <div className="space-y-1.5 text-xs">
          <label htmlFor={notesId} className="font-semibold text-foreground">
            <T source="Notes & special instructions" />
          </label>
          <textarea
            id={notesId}
            aria-label={t("Notes")}
            value={notes}
            onChange={(event) => onNotesChange(event.target.value)}
            disabled={disabled}
            maxLength={10000}
            placeholder={t("Dietary requirements, accessibility assistance, anniversary notes…")}
            className="h-20 w-full rounded-xl border border-input bg-background p-3 text-xs leading-relaxed"
          />
        </div>
      )}

      {/* Pre-configured Reusable Tag Chips */}
      {availableTags.length > 0 && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground">
              <T source="Quick operational tags" />:
            </span>
            {availableTags.length > 6 && (
              <button
                type="button"
                onClick={() => setExpanded(!expanded)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
              >
                {expanded ? (
                  <>
                    <ChevronUp className="size-3" />
                    <span><T source="Show fewer tags" /></span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3" />
                    <span><T source="Show all ({count})" values={{ count: availableTags.length }} /></span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {visibleTags.map((tag) => {
              const isSelected = ids.includes(tag.id);
              const isDisabled = disabled || (tag.isActive === false && !isSelected);
              return (
                <button
                  key={tag.id}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => toggleTag(tag.id, !isSelected)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-medium transition-all cursor-pointer select-none",
                    isSelected
                      ? "border border-primary bg-primary/15 text-primary ring-1 ring-primary/40 shadow-2xs font-semibold"
                      : "border border-border bg-background text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                    isDisabled && "opacity-50 cursor-not-allowed"
                  )}
                >
                  <span
                    className={cn(
                      "size-3 rounded-md grid place-items-center transition-colors text-[9px]",
                      isSelected
                        ? "bg-primary text-primary-foreground"
                        : "border border-border/80 bg-muted/40"
                    )}
                  >
                    {isSelected && <Check className="size-2.5 stroke-[3]" />}
                  </span>
                  <span>{formatTagDisplay(tag.localizedLabel ?? tag.label)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected Custom Tags Badges (if any exist) */}
      {custom.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border/50">
          {custom.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary shadow-2xs"
            >
              <span>#{tag}</span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => removeCustomTag(tag)}
                aria-label={t("Remove custom tag {tag}", { tag })}
                className="rounded-full p-0.5 hover:bg-primary/20 text-primary/80 hover:text-primary transition-colors cursor-pointer"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
