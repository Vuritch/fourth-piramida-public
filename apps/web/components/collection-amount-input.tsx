"use client";

import { useId, useState } from "react";
import { AlertCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useT } from "@/components/localization-provider";
import { validateCollectionAmount } from "@/lib/booking-contact-validation";
import { cn } from "@/lib/utils";

export function CollectionAmountInput({ id, value, onChange, required = false, disabled = false }: Readonly<{
  id?: string; value: string; onChange: (value: string) => void; required?: boolean; disabled?: boolean;
}>) {
  const t = useT(), generatedId = useId(), inputId = id ?? generatedId;
  const [touched, setTouched] = useState(false);
  const error = validateCollectionAmount(value, required);
  const showError = Boolean(error && (touched || value));
  return <div className="space-y-1.5">
    <Input id={inputId} inputMode="decimal" value={value} required={required} disabled={disabled}
      onChange={event => onChange(event.target.value)} onBlur={() => setTouched(true)} onInvalid={() => setTouched(true)}
      ref={node => { node?.setCustomValidity(error ? t(error) : ""); }}
      aria-invalid={showError || undefined} aria-describedby={`${inputId}-help`}
      placeholder="0.00" className={cn("h-10 text-sm rounded-xl font-mono", showError && "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20")} />
    <p id={`${inputId}-help`} role={showError ? "alert" : undefined}
      className={cn("text-[11px] leading-relaxed", showError ? "text-destructive flex items-start gap-1" : "text-muted-foreground")}>
      {showError && <AlertCircle aria-hidden="true" className="size-3 shrink-0 mt-0.5" />}
      {showError ? t(error!) : required ? t("Enter a positive amount with up to 2 decimal places.")
        : t("Optional. Leave blank if no collection is needed; otherwise enter a positive amount with up to 2 decimal places.")}
    </p>
  </div>;
}
