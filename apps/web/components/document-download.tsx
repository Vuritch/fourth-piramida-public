"use client";
import { requestErrorMessage } from "@/lib/api-fetch";

import { Select } from "@/components/ui/select";

import { useId, useRef, useState } from "react";
import { FileDown, LoaderCircle } from "lucide-react";
import { useLocalization, useT } from "@/components/localization-provider";
import { EditorDialog } from "@/components/editor-dialog";
import { Button } from "@/components/ui/button";
import { preparePdfDownload } from "@/lib/pdf-download";
import { cn } from "@/lib/utils";

export function DocumentDownload({ url, kind, iconOnly = false, compactLabel = false, className, open: controlledOpen, onOpenChange, hideTrigger = false }: Readonly<{
  url: string; kind: "voucher" | "statement"; iconOnly?: boolean; compactLabel?: boolean; className?: string;
  open?: boolean; onOpenChange?: (open: boolean) => void; hideTrigger?: boolean;
}>) {
  const t = useT(), localization = useLocalization(), id = useId();
  const [internalOpen, setInternalOpen] = useState(false), [busy, setBusy] = useState(false);
  const open = controlledOpen ?? internalOpen;
  function setOpen(value: boolean) { setInternalOpen(value); onOpenChange?.(value); }
  const [locale, setLocale] = useState(localization.locale), [error, setError] = useState<string | null>(null);
  const downloading = useRef(false);
  const label = kind === "voucher" ? t("Download voucher") : t("Download PDF");
  async function download() {
    if (downloading.current) return;
    downloading.current = true;
    setBusy(true); setError(null);
    try {
      const { downloadUrl, filename } = await preparePdfDownload(url, locale, kind);
      const anchor = document.createElement("a");
      const res = await window.fetch(downloadUrl);
      if (!res.ok) throw new Error("Failed to retrieve document binary.");
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      setOpen(false);
    } catch (cause) { setError(requestErrorMessage(cause, t("Unable to download the PDF. Please try again."))); }
    finally { downloading.current = false; setBusy(false); }
  }
  return <>
    {!hideTrigger && <Button type="button" variant="outline" size="sm" title={label} aria-label={label}
      className={cn(iconOnly ? "h-8 px-2" : "h-10 gap-1.5 text-xs sm:h-8", className)} onClick={() => { setLocale(localization.locale); setError(null); setOpen(true); }}>
      <FileDown className="size-4" />{!iconOnly && (compactLabel && kind === "voucher" ? t("Voucher") : label)}
    </Button>}
    {open && <EditorDialog compact contentClassName="fp-themed-dialog" title={kind === "voucher" ? t("Booking voucher") : t("Partner statement")}
      description={kind === "voucher" ? t("Share this voucher with your customer. They can save it on their phone and show it at pickup or admission.") : t("Download a private statement for your agency's financial records.")}
      onClose={() => setOpen(false)} busy={busy} footer={<>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)} className="rounded-full border-[#0b1329]/20 px-5 font-semibold text-[#0b1329] hover:border-[#d4af37] hover:bg-[#d4af37]/10 dark:border-white/15 dark:text-white">{t("Close")}</Button>
        <Button type="button" disabled={busy || !locale} onClick={() => void download()} className="gap-2 rounded-full bg-[#d4af37] px-5 font-bold text-[#0b1329] hover:bg-[#c29d2b] shadow-xs dark:bg-[#d4af37] dark:text-[#0b1329]">{busy ? <LoaderCircle className="size-4 animate-spin" /> : <FileDown className="size-4" />}{busy ? t("Preparing PDF...") : label}</Button>
      </>}>
      <div className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#e5e0d2] dark:bg-white/5 dark:ring-white/10">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#d4af37]/15 text-[#856313] dark:bg-[#d4af37] dark:text-[#0b1329]"><FileDown className="size-6" aria-hidden="true" /></span>
        <p className="min-w-0 text-sm text-[#5a6378] dark:text-white/70">{kind === "voucher" ? t("PDF voucher with the booking reference, guests and pickup details.") : t("PDF statement for your agency's financial records.")}</p>
      </div>
      <div className="space-y-2"><label htmlFor={id} className="text-[11px] font-bold uppercase tracking-wider text-[#0b1329] dark:text-white">{t("Document language")}</label>
        <Select id={id} value={locale} disabled={busy} onChange={(event) => setLocale(event.target.value)} className="h-11 w-full rounded-xl border border-[#e5e0d2] bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] dark:border-white/10 dark:bg-white/5">
          {localization.languages.map((language) => <option key={language.code} value={language.code}>{language.nativeName} · {t(language.name)}</option>)}
        </Select>
      </div>
      {kind === "voucher" && <p className="rounded-xl border-s-4 border-[#d4af37] bg-[#d4af37]/10 px-3 py-2 text-xs text-[#5a4410] dark:text-[#e6c55a]">{t("If the booking or pickup changes, download and share the latest voucher.")}</p>}
      {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{t(error)}</p>}
    </EditorDialog>}
  </>;
}
