"use client";
import { PrivateImage, PrivateFileLink } from "./private-file";

import { useEffect, useState } from "react";
import {
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/access-button";
import { T, useT } from "@/components/localization-provider";
import {
  Download,
  ExternalLink,
  Image as ImageIcon,
  RotateCw,
  ZoomIn,
  ZoomOut,
  CheckCircle2,
  AlertTriangle,
  Clock,
  FileText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { privateImageSource, type PrivatePreviewSize } from "@/lib/private-image-preview";

export function isPdfReceipt(target?: { originalFileName?: string; contentType?: string; mimeType?: string } | null) {
  return Boolean(target?.contentType?.toLowerCase().includes("pdf") ||
    target?.mimeType?.toLowerCase().includes("pdf") || target?.originalFileName?.toLowerCase().endsWith(".pdf"));
}

export type ReceiptPreviewInfo = {
  url: string;
  title?: string | undefined;
  originalFileName?: string | undefined;
  mimeType?: string | undefined;
  amount?: string | undefined;
  currencyCode?: string | undefined;
  reference?: string | undefined;
  badge?: string | undefined;
  badgeVariant?: "default" | "success" | "warning" | "destructive" | "outline" | undefined;
  subtitle?: string | React.ReactNode | undefined;
  reviewedBy?: string | undefined;
  reviewedAt?: string | undefined;
  byteSize?: number | undefined;
  previewEdge?: PrivatePreviewSize;
  nativeDownload?: boolean;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  info: ReceiptPreviewInfo | null;
};

export function ReceiptPreviewDialog({ open, onOpenChange, info }: Props) {
  const translateUi = useT();
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  useEffect(() => { setZoom(1); setRotation(0); setLoadError(false); setShowDetail(false); }, [info?.url, open]);

  if (!info) return null;

  const isBlobOrData = info.url.startsWith("blob:") || info.url.startsWith("data:");
  const inlineUrl = privateImageSource(info.url, showDetail ? 1600 : info.previewEdge);

  const isPdf =
    info.mimeType === "application/pdf" ||
    Boolean(info.originalFileName?.toLowerCase().endsWith(".pdf")) ||
    Boolean(info.url.toLowerCase().split("?")[0]?.endsWith(".pdf"));

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setLoadError(false);
    setShowDetail(false);
  };

  return (
    <DialogRoot
      open={open}
      onOpenChange={(next) => {
        if (!next) handleReset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-3xl sm:max-w-4xl p-0 overflow-hidden z-[70]" overlayClassName="z-[65]">
        {/* Header with Title and Metadata */}
        <DialogHeader className="p-4 sm:p-5 border-b border-border/80 bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary shrink-0 shadow-2xs">
                <ImageIcon className="size-4.5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-sm sm:text-base font-bold text-foreground flex items-center gap-2 flex-wrap">
                  <span className="truncate max-w-sm sm:max-w-md">
                    {info.title || <T source="Document Evidence Image" />}
                  </span>
                  {info.amount && (
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                      {info.amount} {info.currencyCode}
                    </span>
                  )}
                  {info.badge && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border shrink-0",
                        info.badgeVariant === "success"
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                          : info.badgeVariant === "destructive"
                          ? "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25"
                          : info.badgeVariant === "warning"
                          ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25"
                          : "bg-muted text-muted-foreground border-border"
                      )}
                    >
                      {info.badgeVariant === "success" && <CheckCircle2 className="size-3" />}
                      {info.badgeVariant === "destructive" && <AlertTriangle className="size-3" />}
                      {info.badgeVariant === "warning" && <Clock className="size-3" />}
                      <span><T source={info.badge} /></span>
                    </span>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5 mt-0.5">
                  {info.reference && (
                    <>
                      <span>
                        <T source="Reference:" /> <strong className="font-mono text-foreground">{info.reference}</strong>
                      </span>
                      <span>·</span>
                    </>
                  )}
                  {info.subtitle && (
                    <>
                      <span className="font-medium text-foreground/80">{info.subtitle}</span>
                      <span>·</span>
                    </>
                  )}
                  {typeof info.byteSize === "number" && info.byteSize > 0 && (
                    <>
                      <span className="font-mono">{(info.byteSize / 1048576).toFixed(2)} <T source="MB" /></span>
                      <span>·</span>
                    </>
                  )}
                  <span>
                    <T source="Private document evidence" />
                  </span>
                </DialogDescription>
              </div>
            </div>

            {/* Quick Zoom & Rotate Toolbar */}
            {!loadError && !isPdf && (
              <div className="flex items-center gap-1 p-1 rounded-xl border border-border bg-muted/40 text-xs shadow-2xs shrink-0">
                <button
                  type="button"
                  title={translateUi("Zoom Out")}
                  onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                  className="p-1.5 rounded-lg hover:bg-background text-muted-foreground hover:text-foreground transition cursor-pointer"
                >
                  <ZoomOut className="size-3.5" />
                </button>
                <span className="px-1 text-[11px] font-mono font-bold text-muted-foreground">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  title={translateUi("Zoom In")}
                  onClick={() => { setShowDetail(true); setZoom((z) => Math.min(3, z + 0.25)); }}
                  className="p-1.5 rounded-lg hover:bg-background text-muted-foreground hover:text-foreground transition cursor-pointer"
                >
                  <ZoomIn className="size-3.5" />
                </button>
                <div className="w-px h-3.5 bg-border mx-0.5" />
                <button
                  type="button"
                  title={translateUi("Rotate")}
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="p-1.5 rounded-lg hover:bg-background text-muted-foreground hover:text-foreground transition cursor-pointer"
                >
                  <RotateCw className="size-3.5" />
                </button>
              </div>
            )}
          </div>
        </DialogHeader>

        {/* Body: High-resolution Image Viewer / PDF Presentation */}
        <DialogBody className="p-4 sm:p-6 flex items-center justify-center bg-black/5 dark:bg-black/50 min-h-[360px] max-h-[72vh] overflow-auto">
          {isPdf ? (
            <div className="flex flex-col items-center justify-center p-8 text-center space-y-4 max-w-md mx-auto">
              <div className="grid size-16 place-items-center rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 shadow-xs">
                <FileText className="size-8" />
              </div>
              <div className="space-y-1">
                <p className="text-base font-bold text-foreground">
                  <T source="PDF Document Evidence" />
                </p>
                <p className="text-xs text-muted-foreground">
                  <T source="Download the PDF to inspect the original file." />
                </p>
                {info.originalFileName && (
                  <p className="font-mono text-xs text-foreground/80 font-semibold pt-1">
                    {info.originalFileName}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 pt-2">
                <Button type="button" size="sm" asChild className="gap-1.5 h-8 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white">
                  <PrivateFileLink href={info.url} nativeDownload={info.nativeDownload === true} download={info.originalFileName || "document-file.pdf"}>
                    <Download className="size-3.5" />
                    <span><T source="Download PDF" /></span>
                  </PrivateFileLink>
                </Button>
              </div>
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
                <ImageIcon className="size-6" />
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">
                  <T source="Unable to preview file as an image" />
                </p>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                  <T source="This file is not a supported image format or cannot be rendered inline. You can download the file directly to view it." />
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" asChild className="gap-1.5 h-8 text-xs">
                <PrivateFileLink href={info.url} download={info.originalFileName || "document-file"}>
                  <Download className="size-3.5" />
                  <span><T source="Download File" /></span>
                </PrivateFileLink>
              </Button>
            </div>
          ) : (
            <div className="relative flex items-center justify-center transition-all duration-200">
              <PrivateImage
                src={inlineUrl}
                alt={info.title || info.originalFileName || translateUi("Document Evidence Image")}
                style={{
                  transform: `scale(${zoom}) rotate(${rotation}deg)`,
                  transformOrigin: "center center",
                }}
                className="max-h-[64vh] max-w-full object-contain rounded-xl shadow-md transition-transform duration-150 border border-border/30 select-none"
                onLoadError={() => setLoadError(true)}
                draggable={false}
              />
            </div>
          )}
        </DialogBody>

        {/* Footer Actions */}
        <DialogFooter className="p-3 sm:p-4 border-t border-border/80 bg-card flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground truncate">
            {info.reviewedBy ? (
              <span className="font-medium">
                <T source="Reviewed by: {name}" values={{ name: info.reviewedBy }} />
                {info.reviewedAt && <T source={"· {value0}"} values={{ value0: (info.reviewedAt) }} />}
              </span>
            ) : (
              <T source="Evidence inspected directly from secure platform storage." />
            )}
          </div>

          <div className="flex items-center justify-end gap-2">
            {!isPdf && <Button type="button" variant="outline" size="sm" asChild className="gap-1.5 h-8 text-xs font-semibold">
              <PrivateFileLink href={privateImageSource(info.url, isBlobOrData ? undefined : 1600)} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-3.5" />
                <span><T source="Open in New Tab" /></span>
              </PrivateFileLink>
            </Button>}

            <Button type="button" variant="outline" size="sm" asChild className="gap-1.5 h-8 text-xs font-semibold">
              <PrivateFileLink
                href={info.url}
                download={info.originalFileName || "document-file"}
              >
                <Download className="size-3.5" />
                <span><T source="Download File" /></span>
              </PrivateFileLink>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => {
                handleReset();
                onOpenChange(false);
              }}
              className="fp-primary-action h-8 text-xs font-bold px-4"
            >
              <T source="Close" />
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
