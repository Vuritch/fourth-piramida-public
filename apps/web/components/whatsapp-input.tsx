"use client";
import { Select } from "@/components/ui/select";

import { useT } from "@/components/localization-provider";
import { Input } from "@/components/ui/input";
import { useId, useState } from "react";
import { AlertCircle } from "lucide-react";
import { normalizeWhatsAppNumber, validateWhatsAppNumber } from "@/lib/booking-contact-validation";
import { cn } from "@/lib/utils";

// Numeric calling codes avoid coupling guest contact to nationality or account email.
const codes = ["1","7","20","27","30","31","32","33","34","36","39","40","41","43","44","45","46","47","48","49",
  "51","52","53","54","55","56","57","58","60","61","62","63","64","65","66","81","82","84","86","90","91","92","93","94","95","98",
  "211","212","213","216","218","220","221","222","223","224","225","226","227","228","229","230","231","232","233","234","235","236","237","238","239","240","241","242","243","244","245","246","247","248","249","250","251","252","253","254","255","256","257","258","260","261","262","263","264","265","266","267","268","269","290","291","297","298","299",
  "350","351","352","353","354","355","356","357","358","359","370","371","372","373","374","375","376","377","378","380","381","382","383","385","386","387","389","420","421","423","500","501","502","503","504","505","506","507","508","509","590","591","592","593","594","595","596","597","598","599","670","672","673","674","675","676","677","678","679","680","681","682","683","685","686","687","688","689","690","691","692","850","852","853","855","856","880","886","960","961","962","963","964","965","966","967","968","970","971","972","973","974","975","976","977","992","993","994","995","996","998"];
const longestCodesFirst = [...codes].sort((a, b) => b.length - a.length);
const callingCodeOptions = codes.map((item) => <option key={item} value={`+${item}`}>+{item}</option>);
export function WhatsAppInput({ value, defaultValue = "", onChange, disabled = false, id, name, required = false }: Readonly<{
  value?: string; defaultValue?: string; onChange?: (value: string) => void; disabled?: boolean; id?: string; name?: string; required?: boolean;
}>) {
  const t = useT(), inputId = useId();
  const [localValue, setLocalValue] = useState(defaultValue);
  const [selectedCode, setSelectedCode] = useState("48");
  const [touched, setTouched] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const currentValue = value ?? localValue;
  const change = (next: string) => { setPasteError(null); setLocalValue(next); onChange?.(next); };
  const digits = normalizeWhatsAppNumber(currentValue);
  const code = longestCodesFirst.find((item) => digits.startsWith(`+${item}`)) ?? selectedCode;
  const number = digits.startsWith(`+${code}`) ? digits.slice(code.length + 1) : digits.replace(/^\+/, "");
  const fieldId = id ?? inputId;
  const error = pasteError ?? validateWhatsAppNumber(currentValue, required);
  const showError = Boolean(error && (touched || currentValue || pasteError));
  return <div className="space-y-1.5">
    <div className="flex gap-2" dir="ltr">
    {name && <input type="hidden" name={name} value={currentValue} disabled={disabled} />}
    <Select aria-label={t("Country calling code")} className="h-10 w-24 shrink-0 rounded-xl border border-input/80 bg-background px-2 text-sm font-medium shadow-2xs"
      value={`+${code}`} disabled={disabled} onChange={(event) => { setSelectedCode(event.target.value.slice(1)); change(number ? `${event.target.value}${number}` : ""); }}>
      {callingCodeOptions}
    </Select>
    <Input id={fieldId} required={required} type="tel" inputMode="tel" autoComplete="tel-national" aria-label={t("WhatsApp number")} value={number} disabled={disabled}
      aria-invalid={showError || undefined} aria-describedby={`${fieldId}-help`} maxLength={40}
      ref={node => { node?.setCustomValidity(error ? t(error) : ""); }}
      className={cn(showError && "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20")}
      onBlur={() => setTouched(true)} onInvalid={() => setTouched(true)}
      onInput={() => setPasteError(null)}
      onChange={(event) => { setSelectedCode(code); const next = normalizeWhatsAppNumber(event.target.value); change(next ? `+${code}${next}` : ""); }}
      onPaste={(event) => {
        const pasted = normalizeWhatsAppNumber(event.clipboardData.getData("text").trim());
        const international = pasted.startsWith("00") ? `+${pasted.slice(2)}` : pasted;
        if (international.startsWith("+")) {
          event.preventDefault(); setTouched(true);
          if (codes.some((item) => international.startsWith(`+${item}`))) change(international);
          else setPasteError("Choose a supported country calling code and enter the WhatsApp number.");
        }
      }} />
    </div>
    <p id={`${fieldId}-help`} role={showError ? "alert" : undefined}
      className={cn("text-[11px] leading-relaxed", showError ? "text-destructive flex items-start gap-1" : "text-muted-foreground")}>
      {showError && <AlertCircle aria-hidden="true" className="size-3 shrink-0 mt-0.5" />}
      {showError ? t(error!) : t("Select the country calling code and enter the number. Use 7–15 digits in total.")}
    </p>
  </div>;
}
