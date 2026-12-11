"use client";

import { useState, useEffect } from "react";
import { Printer, Copy, Check, Share2 } from "lucide-react";
import { useT } from "@/components/localization-provider";

export function VerifyVoucherActions({ reference, tourName }: { reference: string; tourName: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      setCanShare(true);
    }
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reference);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: t("{tourName} - Booking Voucher {reference}", { tourName, reference }),
          text: t("Official Fourth Piramida verification pass for {tourName} ({reference})", { tourName, reference }),
          url: window.location.href,
        });
      } catch {
        // user dismissed
      }
    } else {
      handleCopy();
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-center gap-2 pt-2 print:hidden">
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-1.5 rounded-xl border border-border/70 bg-background/80 px-3.5 py-2 text-xs font-semibold text-foreground shadow-sm transition hover:bg-muted active:scale-95"
      >
        {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5 text-muted-foreground" />}
        <span>{copied ? t("Reference Copied") : t("Copy Ref Code")}</span>
      </button>

      <button
        type="button"
        onClick={handlePrint}
        className="inline-flex items-center gap-1.5 rounded-xl border border-border/70 bg-background/80 px-3.5 py-2 text-xs font-semibold text-foreground shadow-sm transition hover:bg-muted active:scale-95"
      >
        <Printer className="size-3.5 text-muted-foreground" />
        <span>{t("Print Pass")}</span>
      </button>

      {canShare && (
        <button
          type="button"
          onClick={handleShare}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border/70 bg-background/80 px-3.5 py-2 text-xs font-semibold text-foreground shadow-sm transition hover:bg-muted active:scale-95"
        >
          <Share2 className="size-3.5 text-muted-foreground" />
          <span>{t("Share")}</span>
        </button>
      )}
    </div>
  );
}
