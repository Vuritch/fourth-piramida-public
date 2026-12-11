"use client";

import { useLocalization, T, useT } from "@/components/localization-provider";
import { Select } from "@/components/ui/select";
import { Plus, X, Languages } from "lucide-react";

export const commonGuestLanguages = [
  "en", "ar", "de", "fr", "es", "it", "ru", "pl", "cs", "nl", "uk", "hu", "ro", "sk", "sv", "da", "no", "fi", "pt", "tr", "zh", "ja", "ko",
];

export function GuestLanguagePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string[];
  onChange: (codes: string[]) => void;
  disabled?: boolean;
}) {
  const { locale } = useLocalization();
  const translateUi = useT();
  const display = new Intl.DisplayNames([locale], { type: "language" });

  const allCodes = Array.from(new Set([...commonGuestLanguages, ...value]));
  const remainingCodes = allCodes.filter((code) => !value.includes(code));

  function addLanguage(code: string) {
    if (!value.includes(code)) {
      onChange([...value, code]);
    }
  }

  function removeLanguage(code: string) {
    onChange(value.filter((c) => c !== code));
  }

  return (
    <div className="space-y-3">
      {/* Active Languages Chips */}
      <div className="flex flex-wrap items-center gap-1.5 min-h-9">
        {value.length === 0 ? (
          <span className="text-xs text-muted-foreground italic">
            <T source="No languages selected. Add at least one language below." />
          </span>
        ) : (
          value.map((code) => {
            const langLabel = display.of(code) ?? code;
            return (
              <span
                key={code}
                className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-foreground shadow-2xs transition-colors"
              >
                <Languages className="size-3.5 text-primary shrink-0" />
                <span>{display.of(code) ?? code}</span>
                <span className="font-mono text-[10px] uppercase text-muted-foreground">({code})</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => removeLanguage(code)}
                  className="grid size-4 place-items-center rounded-full hover:bg-foreground/15 text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:cursor-not-allowed"
                  title={translateUi("Remove {language}", { language: langLabel })}
                  aria-label={translateUi("Remove {language}", { language: langLabel })}
                >
                  <X className="size-3" />
                </button>
              </span>
            );
          })
        )}

        {/* Add Language dropdown */}
        {remainingCodes.length > 0 && (
          <div className="relative inline-flex items-center">
            <Select
              disabled={disabled}
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  addLanguage(e.target.value);
                }
              }}
              className="h-8 w-auto rounded-xl border-dashed px-2.5 text-xs font-medium text-muted-foreground shadow-none hover:text-foreground cursor-pointer"
              aria-label={translateUi("Add guest language")}
            >
              <option value="" disabled>
                + {translateUi("Add language")}…
              </option>
              {remainingCodes.map((code) => (
                <option key={code} value={code}>
                  {display.of(code) ?? code} ({code.toUpperCase()})
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {/* Quick Add Suggestions for Common Languages (if not already added) */}
      {remainingCodes.filter((c) => ["en", "ar", "de", "fr", "es", "it", "ru", "pl"].includes(c)).length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground pt-0.5">
          <span className="me-0.5 font-medium"><T source="Quick add:" /></span>
          {["en", "ar", "de", "fr", "es", "it", "ru", "pl"]
            .filter((c) => remainingCodes.includes(c))
            .slice(0, 5)
            .map((code) => {
              return (
                <button
                  key={code}
                  type="button"
                  disabled={disabled}
                  onClick={() => addLanguage(code)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted/80 hover:border-border transition-colors cursor-pointer"
                >
                  <Plus className="size-2.5 text-primary" />
                  <span>{display.of(code) ?? code}</span>
                </button>
              );
            })}
        </div>
      )}
    </div>
  );
}
